/**
 * Migração de gráficos do weKnow para o Studio de indicadores.
 *
 * Duas etapas separadas de propósito:
 *  - `planejar`: função pura que traduz um componente do export (13-x) e o metadado dele
 *    (6-x) nos payloads de fonte e de indicador do Studio, com os avisos do que foi inferido
 *    ou não tem equivalente. Nada é enviado.
 *  - `migrar`: executa os planos na API. Idempotente — a fonte é `weknow-6-<id>` e o
 *    indicador `weknow-13-<id>`; o que já existe é reaproveitado, nunca duplicado. Tudo
 *    entra como rascunho (`status: "draft"`) e passa pela governança que já existe.
 *
 * Os mapeamentos de agregação e de tipo de série vêm da análise do export real (títulos
 * dos componentes); os marcados como inferidos saem como aviso para conferir no piloto.
 */

import { ApiError, apiFetch } from "@/lib/api";
import type { WkPacote } from "@/features/weknow/parseWkdata";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const lista = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** measureFunction do weKnow → agregação do Studio (1 contagem … 6 média). */
export const AGREGACAO_WEKNOW: Record<number, string> = {
  1: "count",
  2: "count_distinct",
  3: "sum",
  4: "max",
  5: "min",
  6: "avg",
};

/** fieldType do weKnow → data_type do Studio. */
const TIPO_CAMPO: Record<number, string> = { 37: "number", 3: "number", 8: "integer", 11: "datetime", 36: "date", 6: "date", 9: "date" };
/** Partes de data que o backend sabe calcular (weknow_formula.PARTES_DE_DATA). */
const PARTES_DE_DATA = new Set([3, 4, 5, 6, 7, 8, 9, 10, 14, 19, 33, 34]);

const BINDS_INICIO = new Set(["INI", "P_DTINIC", "DT_INICIO", "DT_INIC", "DT_INI", "DATA"]);
const BINDS_FIM = new Set(["FIN", "P_DTFIM", "DT_FIM"]);
const BINDS_EMPRESA = new Set(["P_CD_MULTI_EMPRESA", "CD_MULTI_EMPRESA", "EMPRESA", "VC_CD_EMPRESA_MV"]);
/** SQL do Postgres interno do weKnow (logs e usuários dele): não roda no Oracle MV. */
const SQL_WEKNOW_INTERNO = /\bwk(logapi|usuario|grupousuario)\b|::\s*\w|->>/i;

const CHAVE = /^[a-z][a-z0-9_]*$/;

export type OpcoesMigracao = { ini: string; fin: string; empresa: string };

export type CampoFonte = {
  key: string;
  label: string;
  data_type: string;
  semantic_type: "dimension" | "measure";
  formula?: string;
  derived_from?: string;
  date_part?: number;
};

export type PlanoMigracao = {
  componenteOid: string;
  titulo: string;
  area: string;
  metadadoOid: string | null;
  metadadoNome: string;
  /** Motivo para não migrar (fonte interna do weKnow, campo inexistente…). */
  bloqueio?: string;
  avisos: string[];
  fonte?: {
    slug: string;
    name: string;
    description: string;
    sql_text: string;
    default_parameters: Record<string, string | number>;
    fields: CampoFonte[];
  };
  indicador?: {
    slug: string;
    name: string;
    description: string;
    definition: Obj;
    visualization: Obj;
    formula_description: string | null;
    known_limitations: string | null;
  };
  /** Campos da fonte que o indicador usa — se algum cair na validação, não há indicador. */
  camposUsados: string[];
};

function nomeArea(pacote: WkPacote, metadadoOid: string): string {
  const areaOid = pacote.porOid.get(metadadoOid)?.dependencias.find((d) => d.startsWith("5-"));
  return areaOid ? texto(pacote.porOid.get(areaOid)?.campos.nome) : "";
}

/** Componentes do tipo gráfico (5), com área e metadado, para a lista de seleção. */
export function graficosMigraveis(pacote: WkPacote) {
  return pacote.componentes
    .filter((c) => c.tipo === 5)
    .map((c) => ({
      oid: c.oid,
      titulo: c.titulo,
      metadadoOid: c.metadadoOid,
      metadadoNome: c.metadadoOid ? (pacote.porOid.get(c.metadadoOid)?.descricao ?? "") : "",
      area: c.metadadoOid ? nomeArea(pacote, c.metadadoOid) : "",
    }));
}

function bindsDoSql(sql: string): string[] {
  const limpo = sql.replace(/'(?:[^']|'')*'|--.*$|\/\*[\s\S]*?\*\//gm, " ");
  return [...new Set([...limpo.matchAll(/(?<!:):([a-zA-Z_]\w*)/g)].map((m) => m[1]))];
}

function serialParaIso(valor: string): string | null {
  const dias = Number(valor);
  if (!Number.isFinite(dias) || dias < 1) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(dias) * 86_400_000).toISOString().slice(0, 10);
}

function parametrosPadrao(sql: string, pacote: WkPacote, opcoes: OpcoesMigracao) {
  const variaveis = new Map(pacote.variaveis.map((v) => [v.nome.toUpperCase(), v]));
  const params: Record<string, string | number> = {};
  const semValor: string[] = [];
  for (const bind of bindsDoSql(sql)) {
    const nome = bind.toUpperCase();
    const variavel = variaveis.get(nome);
    if (BINDS_INICIO.has(nome)) params[bind.toLowerCase()] = opcoes.ini;
    else if (BINDS_FIM.has(nome)) params[bind.toLowerCase()] = opcoes.fin;
    else if (BINDS_EMPRESA.has(nome)) params[bind.toLowerCase()] = Number(opcoes.empresa);
    else if (variavel) params[bind.toLowerCase()] = variavel.data ? (serialParaIso(variavel.valor) ?? variavel.valor) : variavel.valor;
    else semValor.push(`:${bind}`);
  }
  return { params, semValor };
}

function camposDaFonte(conteudo: Obj, avisos: string[]): CampoFonte[] {
  const campos: CampoFonte[] = [];
  const vistos = new Set<string>();
  const adicionar = (campo: CampoFonte, original: string) => {
    if (!CHAVE.test(campo.key) || campo.key.length > 80) {
      avisos.push(`Campo "${original}" ignorado: nome inválido para o Studio.`);
      return;
    }
    if (vistos.has(campo.key)) return;
    vistos.add(campo.key);
    campos.push({ ...campo, label: (campo.label || original).slice(0, 160) });
  };
  for (const f of lista(conteudo.fields)) {
    const nome = texto(f.completeName || f.name);
    const pai = texto(f.parentField);
    const tipo = typeof f.type === "number" ? f.type : null;
    if (pai) {
      if (tipo === null || !PARTES_DE_DATA.has(tipo)) continue; // parte de data sem equivalente
      const dataType = tipo === 33 ? "string" : tipo === 3 || tipo === 34 ? "date" : "integer";
      adicionar({ key: nome.toLowerCase(), label: texto(f.title), data_type: dataType, semantic_type: "dimension", derived_from: pai.toLowerCase(), date_part: tipo }, nome);
      continue;
    }
    const dataType = TIPO_CAMPO[Number(f.fieldType)] ?? "string";
    const medida = dataType === "number";
    adicionar({ key: nome.toLowerCase(), label: texto(f.title), data_type: dataType, semantic_type: medida ? "measure" : "dimension" }, nome);
  }
  for (const f of lista(conteudo.calculatedFields)) {
    const nome = texto(f.completeName || f.name);
    adicionar({ key: nome.toLowerCase(), label: texto(f.title), data_type: "number", semantic_type: "measure", formula: texto(f.formula) }, nome);
  }
  return campos;
}

type TipoVisual = { type: string; orientation?: "vertical" | "horizontal"; aviso?: string };

function tipoVisual(tipoSerie: number | null): TipoVisual {
  switch (tipoSerie) {
    case null:
    case 1:
      return { type: "bar", orientation: "vertical" };
    case 2:
      return { type: "line" };
    case 3:
      return { type: "line", aviso: "Gráfico de área desenhado como linha (o Studio ainda não tem área)." };
    case 4:
      return { type: "donut", aviso: "Pizza desenhada como rosca (o Studio ainda não tem pizza)." };
    case 5:
      return { type: "bar", orientation: "horizontal", aviso: "Série tipo 5 migrada como barra horizontal (inferido — conferir)." };
    default:
      return { type: "bar", orientation: "vertical", aviso: `Série tipo ${tipoSerie} sem equivalente conhecido; migrada como barra.` };
  }
}

/** Traduz um gráfico do weKnow nos payloads do Studio. Não chama a API. */
export function planejar(pacote: WkPacote, componenteOid: string, opcoes: OpcoesMigracao): PlanoMigracao {
  const componente = pacote.porOid.get(componenteOid);
  const conteudo = obj(componente?.campos.conteudo);
  const dados = obj(conteudo.data);
  const titulo = texto(obj(conteudo.title).text) || componente?.descricao || componenteOid;
  const metadadoOid = componente?.dependencias.find((d) => d.startsWith("6-")) ?? null;
  const metadado = metadadoOid ? pacote.porOid.get(metadadoOid) : undefined;
  const base: PlanoMigracao = {
    componenteOid,
    titulo,
    area: metadadoOid ? nomeArea(pacote, metadadoOid) : "",
    metadadoOid,
    metadadoNome: metadado ? texto(metadado.campos.nome) || metadado.descricao : "",
    avisos: [],
    camposUsados: [],
  };
  if (!componente || conteudo.type !== 5) return { ...base, bloqueio: "Não é um gráfico do weKnow." };
  if (!metadado || !metadadoOid) return { ...base, bloqueio: "Gráfico sem metadado no arquivo." };

  const conteudoMeta = obj(metadado.campos.conteudo);
  const sql = texto(conteudoMeta.sql);
  if (!sql) return { ...base, bloqueio: "Metadado sem SQL." };
  if (SQL_WEKNOW_INTERNO.test(sql)) return { ...base, bloqueio: "Fonte interna do weKnow (Postgres): não roda no Oracle MV." };

  const avisos: string[] = [];
  const campos = camposDaFonte(conteudoMeta, avisos);
  const porChave = new Map(campos.map((c) => [c.key, c]));
  const { params, semValor } = parametrosPadrao(sql, pacote, opcoes);
  if (semValor.length) avisos.push(`Parâmetros sem valor padrão (vão nulos): ${semValor.join(", ")}.`);

  // Dimensões: todos os itens de todos os grupos de rótulo.
  const dimensoes = lista(dados.labels).flatMap((g) => lista(g.items)).map((i) => texto(i.completeName).toLowerCase());
  if (dimensoes.length > 1) avisos.push(`Gráfico com ${dimensoes.length} dimensões; o Studio desenha a primeira como eixo.`);

  // Medidas.
  const itensValor = lista(dados.values).flatMap((g) => lista(g.items));
  const tiposSerie = new Set<number | null>();
  const medidas: Obj[] = [];
  const formulas: string[] = [];
  const usados = new Set<string>(dimensoes);
  for (const [i, item] of itensValor.entries()) {
    const campo = texto(item.completeName).toLowerCase();
    const def = porChave.get(campo);
    const mf = typeof item.measureFunction === "number" ? item.measureFunction : null;
    let agregacao = def?.formula ? "sum" : mf !== null ? AGREGACAO_WEKNOW[mf] : undefined;
    if (!agregacao) {
      agregacao = "sum";
      avisos.push(`Medida "${campo}" sem agregação conhecida (measureFunction ${mf ?? "ausente"}); usada soma.`);
    }
    if (def?.formula) formulas.push(`${def.key} = ${def.formula}`);
    usados.add(campo);
    // O alias vira nome de coluna do resultado: não pode repetir uma dimensão (o weKnow
    // conta "por setor" com dimensão SETOR e medida count(SETOR)) nem outra medida.
    let alias = campo;
    if (dimensoes.includes(alias)) alias = `${campo}_${agregacao}`;
    if (itensValor.length > 1) alias = `${alias}_${i + 1}`;
    medidas.push({
      field: campo,
      aggregation: agregacao,
      alias: alias.slice(0, 80),
      label: texto(item.title) || def?.label || campo,
    });
    tiposSerie.add(typeof item.type === "number" ? item.type : typeof dados.baseSerieType === "number" ? dados.baseSerieType : null);
  }
  if (!medidas.length) return { ...base, bloqueio: "Gráfico sem medida." };
  const inexistentes = [...usados].filter((c) => !porChave.has(c));
  if (inexistentes.length) {
    return { ...base, avisos, bloqueio: `Campo(s) que não existem no metadado: ${inexistentes.join(", ")}.` };
  }

  const [primeiroTipo] = tiposSerie;
  const visual = dimensoes.length ? tipoVisual(primeiroTipo ?? null) : { type: "kpi" };
  if (visual.aviso) avisos.push(visual.aviso);
  if (tiposSerie.size > 1) avisos.push("Gráfico combinado (barra + linha); o Studio ainda não tem combo — usado o tipo da 1ª medida.");

  const definicao: Obj = { dimensions: dimensoes, measures: medidas, filters: [] };
  const ordem = lista(dados.sort)[0];
  if (ordem) {
    const alvo = texto(ordem.completeName).toLowerCase();
    const medida = medidas.find((m) => m.field === alvo);
    const campoOrdem = medida ? String(medida.alias) : dimensoes.includes(alvo) ? alvo : null;
    if (campoOrdem) definicao.sort = { field: campoOrdem, direction: ordem.direction === 1 ? "desc" : "asc" };
  }
  const filtrosPainel = lista(obj(dados.whereFilters).filters).length;
  if (filtrosPainel) avisos.push(`${filtrosPainel} filtro(s) ligados a filtros de painel do weKnow não migrados (vazios, não filtram).`);
  if (lista(obj(conteudo.appearance).colors).length || itensValor.some((i) => lista(obj(i.color).list).length)) {
    avisos.push("Cores do weKnow não migradas (o Studio usa a paleta dele).");
  }

  const id = metadadoOid.split("-")[1];
  return {
    ...base,
    avisos,
    camposUsados: [...usados],
    fonte: {
      slug: `weknow-6-${id}`,
      name: `[weKnow] ${base.metadadoNome}`.slice(0, 160),
      description: `Migrada do metadado ${metadadoOid} do weKnow (${base.area || "sem área"}).`,
      sql_text: sql,
      default_parameters: params,
      fields: campos,
    },
    indicador: {
      slug: `weknow-${componenteOid}`,
      name: `[weKnow] ${titulo}`.slice(0, 180),
      description: `Migrado do gráfico ${componenteOid} do weKnow (metadado ${metadadoOid}).`,
      definition: definicao,
      visualization: { type: visual.type, orientation: visual.orientation ?? "vertical", showDataLabels: true, numberFormat: "number" },
      formula_description: formulas.length ? `Fórmulas originais do weKnow:\n${formulas.join("\n")}`.slice(0, 4000) : null,
      known_limitations: avisos.length ? avisos.join("\n").slice(0, 2000) : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Execução

export type StatusMigracao =
  | "ok"
  | "atualizado"
  | "ja_migrado"
  | "nao_migravel"
  | "formula_nao_suportada"
  | "erro_sql"
  | "erro"
  | "nao_processado";

export type ResultadoMigracao = {
  componenteOid: string;
  titulo: string;
  area: string;
  status: StatusMigracao;
  mensagem: string;
  avisos: string[];
  fonteId?: number;
  indicadorId?: number;
};

type CampoApi = { key: string; label: string; data_type: string; semantic_type?: string; formula?: string | null; derived_from?: string | null; date_part?: number | null };
type Validacao = { key: string; ok: boolean; motivo: string | null; agregada?: boolean | null };
type FonteApi = { id: number; slug: string; fields: CampoApi[] };
type IndicadorApi = { id: number; slug: string; status: string };
type SqlPreviewApi = { columns: { key: string }[] };

const mensagemDeErro = (e: unknown) =>
  e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Erro inesperado.";

/** Oracle fora ou sobrecarregado: parar a migração em vez de insistir (cada tentativa
 * ocupa uma conexão de um pool de 4, compartilhado com o sistema inteiro). */
const ORACLE_INDISPONIVEL = /Circuit breaker Oracle aberto|Oracle ocupado|DPY-4005|DPY-4024|ORA-12\d{3}/;

/** Fonte do Studio para um metadado: campos recusados (com motivo) e campos calculados
 * que já agregam — nesses a medida vai com `aggregation: "formula"`. */
type FonteObtida = { fonte?: FonteApi; erro?: string; recusados: Map<string, string>; agregadas: Set<string> };

export async function migrar(
  planos: PlanoMigracao[],
  domainId: number | null,
  aoAvancar: (feitos: number, resultado: ResultadoMigracao) => void,
): Promise<ResultadoMigracao[]> {
  const indicadores = new Map((await apiFetch<IndicadorApi[]>("/studio/indicators")).map((i) => [i.slug, i]));
  const fontes = new Map<string, FonteObtida>();
  const resultados: ResultadoMigracao[] = [];
  let interrompido: string | null = null;

  for (const plano of planos) {
    const r: ResultadoMigracao = { componenteOid: plano.componenteOid, titulo: plano.titulo, area: plano.area, status: "erro", mensagem: "", avisos: [...plano.avisos] };
    if (interrompido) {
      Object.assign(r, { status: "nao_processado", mensagem: `Não processado: ${interrompido} Rode de novo depois — o que já foi feito é reaproveitado.` });
    } else {
      try {
        await migrarUm(plano, domainId, fontes, indicadores, r);
      } catch (e) {
        Object.assign(r, { status: "erro", mensagem: mensagemDeErro(e) });
      }
      if (ORACLE_INDISPONIVEL.test(r.mensagem)) interrompido = "o Oracle ficou indisponível e a migração parou para não sobrecarregá-lo.";
    }
    resultados.push(r);
    aoAvancar(resultados.length, r);
  }
  return resultados;
}

async function migrarUm(
  plano: PlanoMigracao,
  domainId: number | null,
  fontes: Map<string, FonteObtida>,
  indicadores: Map<string, IndicadorApi>,
  r: ResultadoMigracao,
): Promise<void> {
  if (plano.bloqueio || !plano.fonte || !plano.indicador) {
    Object.assign(r, { status: "nao_migravel", mensagem: plano.bloqueio ?? "Sem plano." });
    return;
  }
  let obtida = fontes.get(plano.fonte.slug);
  if (!obtida) {
    obtida = await obterFonte(plano.fonte, domainId);
    fontes.set(plano.fonte.slug, obtida);
  }
  const existentes = new Set(obtida.fonte?.fields.map((f) => f.key) ?? []);
  const faltando = plano.camposUsados.filter((c) => !existentes.has(c));
  if (obtida.fonte) r.fonteId = obtida.fonte.id;
  if (!obtida.fonte || faltando.length) {
    const recusados = faltando.filter((c) => obtida.recusados.has(c));
    if (recusados.length) {
      Object.assign(r, { status: "formula_nao_suportada", mensagem: recusados.map((c) => `${c}: ${obtida.recusados.get(c)}`).join("; ") });
    } else {
      Object.assign(r, { status: "erro", mensagem: obtida.erro ?? `Campo(s) fora da fonte: ${faltando.join(", ")}.` });
    }
    return;
  }

  // Campo calculado que já agrega (aggCnt, aggSum…): a agregação da medida não se aplica.
  const medidas = (plano.indicador.definition.measures as Record<string, unknown>[]).map((m) =>
    obtida.agregadas.has(String(m.field)) ? { ...m, aggregation: "formula" } : m,
  );
  const indicador = { ...plano.indicador, definition: { ...plano.indicador.definition, measures: medidas } };

  const existente = indicadores.get(indicador.slug);
  let indicadorId: number;
  if (!existente) {
    const criado = await apiFetch<IndicadorApi>("/studio/indicators", {
      method: "POST",
      body: JSON.stringify({ ...indicador, dataset_id: obtida.fonte.id, domain_id: domainId, status: "draft", data_classification: "interno" }),
    });
    indicadores.set(indicador.slug, criado);
    indicadorId = criado.id;
    r.status = "ok";
  } else if (existente.status === "draft") {
    // Rascunho de uma rodada anterior: reaplica o plano atual (correções do importador).
    await apiFetch<IndicadorApi>(`/studio/indicators/${existente.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: indicador.name,
        description: indicador.description,
        dataset_id: obtida.fonte.id,
        definition: indicador.definition,
        visualization: indicador.visualization,
        formula_description: indicador.formula_description,
        known_limitations: indicador.known_limitations,
        change_justification: "Reimportado do weKnow.",
      }),
    });
    indicadorId = existente.id;
    r.status = "atualizado";
  } else {
    // Já saiu do rascunho: alguém revisou; o importador não mexe.
    indicadorId = existente.id;
    r.status = "ja_migrado";
  }
  r.indicadorId = indicadorId;
  try {
    // Só valida a consulta (WHERE 1 = 0): a prévia com dados de centenas de indicadores
    // esgotava o pool do Oracle. A prévia real roda quando alguém abre o indicador.
    await apiFetch(`/studio/indicators/${indicadorId}/preview`, { method: "POST", body: JSON.stringify({ limit: 1, validate_only: true }) });
    const acao = { ok: "Criado", atualizado: "Rascunho atualizado", ja_migrado: "Já revisado, mantido como está" }[r.status as "ok" | "atualizado" | "ja_migrado"];
    r.mensagem = `${acao}; consulta válida no Oracle.`;
  } catch (e) {
    Object.assign(r, { status: "erro_sql", mensagem: `Indicador gravado, mas a consulta falhou: ${mensagemDeErro(e)}` });
  }
}

async function validar(campos: CampoApi[]): Promise<Validacao[]> {
  const derivados = campos.filter((c) => c.formula || c.derived_from);
  if (!derivados.length) return [];
  return apiFetch<Validacao[]>("/studio/catalog/validate-fields", { method: "POST", body: JSON.stringify({ fields: campos }) });
}

/** Reaproveita a fonte `weknow-6-<id>` se já existir. Senão: pergunta ao SQL quais colunas
 * ele devolve de verdade (a lista de campos do weKnow pode estar desatualizada), valida as
 * fórmulas e cria a fonte só com o que passa. */
async function obterFonte(fonte: NonNullable<PlanoMigracao["fonte"]>, domainId: number | null): Promise<FonteObtida> {
  try {
    const existente = await apiFetch<FonteApi>(`/studio/catalog/${fonte.slug}`);
    const agregadas = new Set((await validar(existente.fields)).filter((v) => v.ok && v.agregada).map((v) => v.key));
    return { fonte: existente, recusados: new Map(), agregadas };
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 404) throw e;
  }
  const recusados = new Map<string, string>();
  // "WHERE 1 = 0": o Oracle valida o SQL e devolve as colunas sem ler nenhuma linha.
  let reais: Set<string>;
  try {
    const amostra = await apiFetch<SqlPreviewApi>("/studio/catalog/sql-preview", {
      method: "POST",
      body: JSON.stringify({ sql_text: `SELECT * FROM (\n${fonte.sql_text}\n) WHERE 1 = 0`, parameters: fonte.default_parameters, limit: 1 }),
    });
    reais = new Set(amostra.columns.map((c) => c.key.toLowerCase()));
  } catch (e) {
    return { erro: `O SQL do metadado não roda no Oracle: ${mensagemDeErro(e)}`, recusados, agregadas: new Set() };
  }
  const colunas = fonte.fields.filter((f) => !f.formula && !f.derived_from);
  for (const f of colunas) if (!reais.has(f.key)) recusados.set(f.key, "coluna declarada no weKnow, mas o SQL não a devolve");
  for (const f of fonte.fields) if (f.derived_from && recusados.has(f.derived_from)) recusados.set(f.key, `coluna de origem ${f.derived_from} não existe no SQL`);
  const candidatos = fonte.fields.filter((f) => !recusados.has(f.key));

  const validacao = await validar(candidatos);
  for (const v of validacao) if (!v.ok) recusados.set(v.key, v.motivo ?? "não suportado");
  const agregadas = new Set(validacao.filter((v) => v.ok && v.agregada).map((v) => v.key));
  try {
    const criada = await apiFetch<FonteApi>("/studio/catalog", {
      method: "POST",
      body: JSON.stringify({ ...fonte, fields: candidatos.filter((f) => !recusados.has(f.key)), domain_id: domainId, status: "active" }),
    });
    return { fonte: criada, recusados, agregadas };
  } catch (e) {
    return { erro: `Não foi possível criar a fonte: ${mensagemDeErro(e)}`, recusados, agregadas };
  }
}

// ---------------------------------------------------------------------------
// Painéis

/** Tamanho padrão do card no grid de 12 colunas — o mesmo do Studio (defaultTileSize). */
function tamanhoCard(tipo: string): { w: number; h: number } {
  if (tipo === "kpi") return { w: 4, h: 3 };
  if (tipo === "gauge" || tipo === "donut") return { w: 4, h: 5 };
  return { w: 8, h: 5 };
}

type IndicadorPainelApi = { id: number; slug: string; name: string; status: string; dataset_id: number; visualization: Record<string, unknown> };
type FonteCatalogoApi = { id: number; slug: string; name: string };
type CardPainel = Record<string, unknown> & { indicatorId: number; x: number; y: number; w: number; h: number };
type PainelApi = { id: number; slug: string; status: string; layout: { items?: CardPainel[] } };

export type ResultadoPainel = {
  slug: string;
  nome: string;
  status: "criado" | "atualizado" | "sem_mudanca" | "ja_revisado" | "erro";
  mensagem: string;
  painelId?: number;
  cards: number;
};

/** Encaixa os cards da esquerda para a direita, abaixo de `yInicial`, quebrando a linha
 * quando não cabem nas 12 colunas. */
function posicionar(indicadores: IndicadorPainelApi[], yInicial: number): CardPainel[] {
  const cards: CardPainel[] = [];
  let x = 0;
  let y = yInicial;
  let alturaLinha = 0;
  for (const ind of indicadores) {
    const tipo = String(ind.visualization.type ?? "kpi");
    const { w, h } = tamanhoCard(tipo);
    if (x + w > 12) {
      x = 0;
      y += alturaLinha;
      alturaLinha = 0;
    }
    cards.push({
      id: `weknow-${ind.id}`,
      indicatorId: ind.id,
      title: ind.name,
      visualization: tipo,
      visualizationSettings: {
        showDataLabels: ind.visualization.showDataLabels !== false,
        numberFormat: ind.visualization.numberFormat ?? "number",
        orientation: ind.visualization.orientation === "horizontal" ? "horizontal" : "vertical",
      },
      x,
      y,
      w,
      h,
      section: "Geral",
      filters: [],
      comments: [],
    });
    x += w;
    alturaLinha = Math.max(alturaLinha, h);
  }
  return cards;
}

/** Um painel por metadado (fonte `weknow-6-<id>`) com os indicadores já migrados dos
 * gráficos de `componentes`. Idempotente: painel em rascunho só ganha os indicadores que
 * faltam, no fim (ajustes manuais de posição são mantidos); painel fora do rascunho não
 * é tocado. */
export async function montarPaineis(
  componentes: string[],
  domainId: number | null,
  aoAvancar: (resultado: ResultadoPainel) => void,
): Promise<ResultadoPainel[]> {
  const alvo = new Set(componentes.map((oid) => `weknow-${oid}`));
  const ordem = new Map(componentes.map((oid, i) => [`weknow-${oid}`, i]));
  const [indicadores, catalogo, paineis] = await Promise.all([
    apiFetch<IndicadorPainelApi[]>("/studio/indicators"),
    apiFetch<{ datasets: FonteCatalogoApi[] }>("/studio/catalog"),
    apiFetch<PainelApi[]>("/studio/dashboards"),
  ]);
  const fontes = new Map(catalogo.datasets.filter((d) => d.slug.startsWith("weknow-6-")).map((d) => [d.id, d]));
  const porSlug = new Map(paineis.map((p) => [p.slug, p]));

  const grupos = new Map<number, IndicadorPainelApi[]>();
  for (const ind of indicadores) {
    if (!alvo.has(ind.slug) || !fontes.has(ind.dataset_id)) continue;
    grupos.set(ind.dataset_id, [...(grupos.get(ind.dataset_id) ?? []), ind]);
  }

  const resultados: ResultadoPainel[] = [];
  for (const [datasetId, lista] of grupos) {
    const fonte = fontes.get(datasetId)!;
    lista.sort((a, b) => (ordem.get(a.slug) ?? 0) - (ordem.get(b.slug) ?? 0));
    const slug = fonte.slug.replace(/^weknow-6-/, "weknow-painel-6-");
    const nome = fonte.name.startsWith("[weKnow]") ? fonte.name : `[weKnow] ${fonte.name}`;
    const r: ResultadoPainel = { slug, nome, status: "erro", mensagem: "", cards: lista.length };
    try {
      const existente = porSlug.get(slug);
      if (!existente) {
        const criado = await apiFetch<PainelApi>("/studio/dashboards", {
          method: "POST",
          body: JSON.stringify({
            slug,
            name: nome.slice(0, 180),
            description: `Montado a partir dos gráficos do metadado ${fonte.slug.replace("weknow-", "")} do weKnow. O layout do weKnow não vem no export: organize à vontade.`,
            domain_id: domainId,
            status: "draft",
            layout: { items: posicionar(lista, 0) },
            filters: [],
          }),
        });
        Object.assign(r, { status: "criado", painelId: criado.id, mensagem: `${lista.length} card(s).` });
      } else if (existente.status !== "draft") {
        Object.assign(r, { status: "ja_revisado", painelId: existente.id, cards: existente.layout.items?.length ?? 0, mensagem: "Já saiu do rascunho; mantido como está." });
      } else {
        const atuais = existente.layout.items ?? [];
        const jaNoPainel = new Set(atuais.map((c) => Number(c.indicatorId)));
        const novos = lista.filter((ind) => !jaNoPainel.has(ind.id));
        if (!novos.length) {
          Object.assign(r, { status: "sem_mudanca", painelId: existente.id, cards: atuais.length, mensagem: "Já tinha todos os indicadores." });
        } else {
          const fundo = atuais.reduce((max, c) => Math.max(max, (Number(c.y) || 0) + (Number(c.h) || 0)), 0);
          await apiFetch<PainelApi>(`/studio/dashboards/${existente.id}`, {
            method: "PATCH",
            body: JSON.stringify({ layout: { ...existente.layout, items: [...atuais, ...posicionar(novos, fundo)] } }),
          });
          Object.assign(r, { status: "atualizado", painelId: existente.id, cards: atuais.length + novos.length, mensagem: `${novos.length} card(s) acrescentado(s) no fim.` });
        }
      }
    } catch (e) {
      r.mensagem = mensagemDeErro(e);
    }
    resultados.push(r);
    aoAvancar(r);
  }
  return resultados;
}
