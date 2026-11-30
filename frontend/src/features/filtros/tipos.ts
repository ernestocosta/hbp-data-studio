/**
 * Filtros do painel em níveis (estilo Power BI) + barra de filtros de quem visualiza
 * (estilo weKnow). A configuração fica em layout.filtros (PostgreSQL da ferramenta) e o
 * backend é quem transforma cada filtro em WHERE com bind no Oracle — ver
 * backend/app/services/filtros_painel.py (mesmas listas fechadas daqui).
 */
import { descreverRelativo, ehPeriodoRelativo, type PeriodoRelativo } from "@/features/studio/periodos";
import { simNao } from "@/features/studio/campos";
import type { TipoCampo } from "@/features/studio/types";

export type NivelFiltro = "painel" | "pagina" | "visual";
export type TipoFiltro = "lista" | "avancado" | "data" | "topn";
export type OperadorAvancado = "contains" | "starts_with" | "eq" | "ne" | "is_empty" | "not_empty" | "gt" | "lt" | "gte" | "lte";
export type ValorEscalar = string | number | boolean | null;

export type ValorLista = { valores: ValorEscalar[]; excluir?: boolean };
export type ValorAvancado = { operador: OperadorAvancado; valor: ValorEscalar };
export type ValorData = { modo: "nenhum" } | { modo: "relativo"; relativo: PeriodoRelativo } | { modo: "absoluto"; de: string | null; ate: string | null };
export type AgregacaoTopN = "count" | "sum" | "avg" | "min" | "max";
export type ValorTopN = { n: number; direcao: "top" | "bottom"; por: string; agregacao: AgregacaoTopN };
export type ValorFiltro = ValorLista | ValorAvancado | ValorData | ValorTopN;

export type ItemFiltro = {
  id: string;
  nivel: NivelFiltro;
  /** Só nível "pagina": a seção/aba. */
  secao?: string;
  /** Só nível "visual": o card. */
  tile_id?: string;
  /** Metadado do campo; null = campo de mesmo nome em cada fonte (painéis antigos). */
  dataset: string | null;
  campo: string;
  /** Nome amigável no chip (padrão: rótulo do campo no metadado). */
  rotulo?: string;
  tipo: TipoFiltro;
  /** false = filtro oculto (regra fixa, nunca aparece para quem visualiza). */
  visivel: boolean;
  /** Quem visualiza vê, mas não muda. */
  travado: boolean;
  /** Valor com que o painel abre. */
  padrao: ValorFiltro;
  /** Painel/página: "Aplicar a" — todos (padrão, inclui visuais novos) ou só os selecionados. */
  alvo?: AlvoFiltro;
  /** alvo "selecionados": os visuais (cards) que recebem o filtro. */
  visuais?: string[];
  /** alvo "todos": visuais que desmarcaram o filtro (ignoram). */
  ignorar?: string[];
};

export type ConfigFiltros = {
  versao: 1;
  permitir_extras: boolean;
  barra: string[];
  itens: ItemFiltro[];
  /** "Editar interações": card de origem do filtro cruzado -> cards que ele NÃO filtra. */
  interacoes?: Record<string, string[]>;
};

export const CONFIG_VAZIA: ConfigFiltros = { versao: 1, permitir_extras: false, barra: [], itens: [] };

/** Filtro como aparece na barra (resposta do backend para quem visualiza). */
export type FiltroDaBarra = {
  id: string;
  nivel: NivelFiltro;
  secao?: string | null;
  tile_id?: string | null;
  dataset: string | null;
  campo: string;
  rotulo: string;
  tipo: TipoFiltro;
  tipo_campo?: string | null;
  travado: boolean;
  valor: ValorFiltro;
  padrao: ValorFiltro;
  alvo?: AlvoFiltro;
  visuais?: string[];
  ignorar?: string[];
  /** Dica do chip ("Aplica-se a: …"), montada no navegador com os títulos dos visuais. */
  aplicaA?: string;
};

/** Campo que o visualizador pode usar no "+" (só com permitir_extras). */
export type CampoExtra = { dataset: string; fonte: string; campo: string; rotulo: string; tipo_campo?: string | null };

/** Filtro que o visualizador acrescentou pelo "+": nunca é gravado no painel. */
export type FiltroExtra = { id: string; dataset: string; campo: string; rotulo: string; tipo: TipoFiltro; tipo_campo?: string | null; valor: ValorFiltro };

/** Categoria clicada num gráfico (filtro cruzado, temporário). */
export type CruzadoAtivo = {
  tile_id: string;
  dataset: string;
  campo: string;
  valor: string | number;
  granularidade?: string;
  /** Clique em "Outros": filtra o que NÃO está nestas categorias. */
  excluir?: (string | number)[];
  /** "Convênio" */
  campoRotulo: string;
  /** "SUS" */
  rotulo: string;
};

export const OPERADORES: { value: OperadorAvancado; label: string; semValor?: boolean; comparacao?: boolean }[] = [
  { value: "contains", label: "contém" },
  { value: "starts_with", label: "começa com" },
  { value: "eq", label: "é" },
  { value: "ne", label: "não é" },
  { value: "is_empty", label: "está vazio", semValor: true },
  { value: "not_empty", label: "não está vazio", semValor: true },
  { value: "gt", label: "maior que", comparacao: true },
  { value: "lt", label: "menor que", comparacao: true },
  { value: "gte", label: "maior ou igual a", comparacao: true },
  { value: "lte", label: "menor ou igual a", comparacao: true },
];

export const TIPOS_FILTRO: { value: TipoFiltro; label: string }[] = [
  { value: "lista", label: "Lista de valores" },
  { value: "avancado", label: "Avançado" },
  { value: "data", label: "Data" },
  { value: "topn", label: "Top N" },
];

export function ehCampoData(tipoCampo: string | null | undefined): boolean {
  return tipoCampo === "data" || tipoCampo === "data_hora";
}

export function ehCampoNumerico(tipoCampo: string | null | undefined): boolean {
  return tipoCampo === "inteiro" || tipoCampo === "decimal" || tipoCampo === "moeda";
}

/** Tipo de filtro que nasce ao arrastar o campo: data -> Data; número -> Avançado; resto -> Lista. */
export function tipoDeFiltroDoCampo(tipoCampo: TipoCampo | string | null | undefined): TipoFiltro {
  if (ehCampoData(tipoCampo)) return "data";
  if (ehCampoNumerico(tipoCampo)) return "avancado";
  return "lista";
}

export function valorInicial(tipo: TipoFiltro, tipoCampo?: string | null): ValorFiltro {
  if (tipo === "lista") return { valores: [], excluir: false };
  if (tipo === "avancado") return { operador: ehCampoNumerico(tipoCampo) || ehCampoData(tipoCampo) ? "gte" : "contains", valor: null };
  if (tipo === "data") return { modo: "nenhum" };
  return { n: 10, direcao: "top", por: "*", agregacao: "count" };
}

export function novoIdFiltro(): string {
  return "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

const dataBr = (iso: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? m[3] + "/" + m[2] + "/" + m[1] : (iso ?? "");
};

/** Valor da lista para exibir: Sim/Não em booleano, "(Vazio)" no nulo. */
export function rotuloDoValor(valor: ValorEscalar, tipoCampo?: string | null): string {
  if (valor === null || valor === "") return "(Vazio)";
  if (tipoCampo === "booleano") return simNao(valor) ?? String(valor);
  if (ehCampoData(tipoCampo) && typeof valor === "string") return dataBr(valor) + (valor.length > 10 && !/T00:00(:00)?$/.test(valor) ? " " + valor.slice(11, 16) : "");
  return String(valor);
}

export function descreverData(valor: ValorData): string | null {
  if (valor.modo === "relativo") return descreverRelativo(valor.relativo);
  if (valor.modo === "absoluto") {
    if (valor.de && valor.ate) return dataBr(valor.de) + " – " + dataBr(valor.ate);
    if (valor.de) return "Desde " + dataBr(valor.de);
    if (valor.ate) return "Até " + dataBr(valor.ate);
  }
  return null;
}

/** Texto curto do chip: "Todos", "SUS", "SUS +2", "01/04/2026 – 23/10/2026"… */
export function resumoDoValor(tipo: TipoFiltro, valor: ValorFiltro, tipoCampo?: string | null): string {
  if (tipo === "lista") {
    const lista = valor as ValorLista;
    const valores = lista.valores ?? [];
    if (!valores.length) return "Todos";
    const texto = rotuloDoValor(valores[0], tipoCampo) + (valores.length > 1 ? " +" + (valores.length - 1) : "");
    return lista.excluir ? "Exceto " + texto : texto;
  }
  if (tipo === "data") return descreverData(valor as ValorData) ?? "Todos";
  if (tipo === "avancado") {
    const avancado = valor as ValorAvancado;
    const op = OPERADORES.find((item) => item.value === avancado.operador);
    if (op?.semValor) return op.label;
    if (avancado.valor === null || avancado.valor === "") return "Todos";
    return (op?.label ?? avancado.operador) + " " + (ehCampoData(tipoCampo) ? dataBr(String(avancado.valor)) : String(avancado.valor));
  }
  const top = valor as ValorTopN;
  return (top.direcao === "bottom" ? "Últimos " : "Top ") + top.n;
}

/** O filtro não restringe nada ("Todos"). */
export function ehTodos(tipo: TipoFiltro, valor: ValorFiltro): boolean {
  return resumoDoValor(tipo, valor) === "Todos";
}

// ---------------------------------------------------------------------------
// Leitura do layout salvo (com conversão dos painéis antigos — mesma regra do backend)

const ID_VALIDO = /^[A-Za-z0-9_.:-]{1,64}$/;
const CAMPO_VALIDO = /^[A-Za-z_][A-Za-z0-9_$#]{0,127}$/;
const OPERADORES_VALIDOS = new Set<string>(OPERADORES.map((item) => item.value));

function lerValor(tipo: TipoFiltro, bruto: unknown): ValorFiltro {
  const v = bruto && typeof bruto === "object" ? (bruto as Record<string, unknown>) : {};
  if (tipo === "lista") {
    const valores = Array.isArray(v.valores) ? (v.valores.filter((x) => x === null || ["string", "number", "boolean"].includes(typeof x)) as ValorEscalar[]) : [];
    return { valores, excluir: v.excluir === true };
  }
  if (tipo === "avancado") {
    const operador = OPERADORES_VALIDOS.has(String(v.operador)) ? (v.operador as OperadorAvancado) : "contains";
    const valor = v.valor === undefined ? null : (v.valor as ValorEscalar);
    return { operador, valor };
  }
  if (tipo === "data") {
    if (v.modo === "relativo" && ehPeriodoRelativo(v.relativo)) return { modo: "relativo", relativo: v.relativo };
    if (v.modo === "absoluto") return { modo: "absoluto", de: typeof v.de === "string" ? v.de : null, ate: typeof v.ate === "string" ? v.ate : null };
    return { modo: "nenhum" };
  }
  const n = typeof v.n === "number" && Number.isInteger(v.n) && v.n >= 1 && v.n <= 1000 ? v.n : 10;
  const agregacao = ["count", "sum", "avg", "min", "max"].includes(String(v.agregacao)) ? (v.agregacao as AgregacaoTopN) : "count";
  return { n, direcao: v.direcao === "bottom" ? "bottom" : "top", por: typeof v.por === "string" && v.por ? v.por : "*", agregacao };
}

export function normalizarConfig(bruto: unknown): ConfigFiltros {
  if (!bruto || typeof bruto !== "object") return CONFIG_VAZIA;
  const raw = bruto as Record<string, unknown>;
  const itens: ItemFiltro[] = [];
  for (const entrada of Array.isArray(raw.itens) ? raw.itens : []) {
    if (!entrada || typeof entrada !== "object") continue;
    const e = entrada as Record<string, unknown>;
    const tipo = (["lista", "avancado", "data", "topn"].includes(String(e.tipo)) ? e.tipo : null) as TipoFiltro | null;
    const nivel = (["painel", "pagina", "visual"].includes(String(e.nivel)) ? e.nivel : null) as NivelFiltro | null;
    const id = String(e.id ?? "");
    const campo = String(e.campo ?? "");
    if (!tipo || !nivel || !ID_VALIDO.test(id) || (campo && !CAMPO_VALIDO.test(campo))) continue;
    if (itens.some((item) => item.id === id)) continue;
    const item: ItemFiltro = {
      id,
      nivel,
      dataset: e.dataset === null || e.dataset === undefined || e.dataset === "" ? null : String(e.dataset),
      campo,
      tipo,
      visivel: e.visivel !== false,
      travado: e.travado === true,
      padrao: lerValor(tipo, e.padrao),
    };
    if (typeof e.rotulo === "string" && e.rotulo.trim()) item.rotulo = e.rotulo.trim().slice(0, 120);
    if (nivel === "pagina") item.secao = typeof e.secao === "string" && e.secao.trim() ? e.secao.trim() : "Geral";
    if (nivel === "visual") {
      if (typeof e.tile_id !== "string" || !e.tile_id) continue;
      item.tile_id = e.tile_id;
    } else if (e.alvo === "selecionados") {
      item.alvo = "selecionados";
      item.visuais = listaDeTiles(e.visuais);
    } else {
      const ignorar = listaDeTiles(e.ignorar);
      if (ignorar.length) item.ignorar = ignorar;
    }
    itens.push(item);
  }
  const ids = new Set(itens.map((item) => item.id));
  const barra = Array.isArray(raw.barra) ? [...new Set(raw.barra.filter((id): id is string => typeof id === "string" && ids.has(id)))] : [];
  const interacoes = lerInteracoes(raw.interacoes);
  return { versao: 1, permitir_extras: raw.permitir_extras === true, barra, itens, ...(Object.keys(interacoes).length ? { interacoes } : {}) };
}

/** layout.filtros, ou a conversão do "Filtro do painel"/"Filtro do card" antigos. */
export function configDoLayout(rawLayout: unknown, rawFilters: unknown): ConfigFiltros {
  const layout = rawLayout && typeof rawLayout === "object" && !Array.isArray(rawLayout) ? (rawLayout as Record<string, unknown>) : {};
  if (layout.filtros && typeof layout.filtros === "object") return normalizarConfig(layout.filtros);
  const itens: Record<string, unknown>[] = [];
  const barra: string[] = [];
  const periodo = layout.periodo && typeof layout.periodo === "object" ? (layout.periodo as Record<string, unknown>) : {};
  const alvo = periodo.campo && typeof periodo.campo === "object" ? (periodo.campo as Record<string, unknown>) : null;
  let de: string | null = null;
  let ate: string | null = null;
  const deCampo: Record<string, unknown>[] = [];
  for (const item of Array.isArray(rawFilters) ? (rawFilters as Record<string, unknown>[]) : []) {
    if (!item || typeof item !== "object") continue;
    if (item.field === "dt_inicio" && item.value) de = String(item.value).slice(0, 10);
    else if (item.field === "dt_fim" && item.value) ate = String(item.value).slice(0, 10);
    else if (item.field && item.value !== "" && item.value != null) deCampo.push(item);
  }
  const campoData = alvo && typeof alvo.campo === "string" ? alvo.campo : "";
  const padrao = ehPeriodoRelativo(periodo.relativo) ? { modo: "relativo", relativo: periodo.relativo } : de || ate ? { modo: "absoluto", de, ate } : { modo: "nenhum" };
  if (campoData || padrao.modo !== "nenhum") {
    itens.push({ id: "periodo", nivel: "painel", dataset: alvo?.dataset ?? null, campo: campoData, tipo: "data", visivel: Boolean(campoData), travado: false, padrao });
    if (campoData) barra.push("periodo");
  }
  const legado = (id: string, nivel: NivelFiltro, item: Record<string, unknown>, tileId?: string) => {
    const operador = String(item.operator ?? "eq");
    const lista = operador === "in";
    if (!lista && !["eq", "ne", "gte", "lte", "contains"].includes(operador)) return;
    itens.push({
      id: id.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 64),
      nivel,
      dataset: null,
      campo: String(item.field ?? ""),
      tipo: lista ? "lista" : "avancado",
      visivel: false,
      travado: true,
      padrao: lista ? { valores: Array.isArray(item.value) ? item.value : [item.value] } : { operador, valor: item.value },
      ...(tileId ? { tile_id: tileId } : {}),
    });
  };
  deCampo.forEach((item, indice) => legado("painel_" + indice, "painel", item));
  for (const tile of Array.isArray(layout.items) ? (layout.items as Record<string, unknown>[]) : []) {
    if (!tile || typeof tile !== "object") continue;
    const tileId = String(tile.id ?? tile.indicatorId ?? "");
    (Array.isArray(tile.filters) ? (tile.filters as Record<string, unknown>[]) : []).forEach((item, indice) => {
      if (item && item.field && item.value !== "" && item.value != null) legado(("card_" + indice + "_" + tileId).slice(0, 64), "visual", item, tileId);
    });
  }
  return normalizarConfig({ versao: 1, permitir_extras: false, barra, itens });
}

/** Barra = visíveis, na ordem escolhida por quem edita (os que faltam vão para o fim). */
export function ordemDaBarra(config: ConfigFiltros): ItemFiltro[] {
  const visiveis = config.itens.filter((item) => item.visivel);
  const posicao = new Map(config.barra.map((id, indice) => [id, indice] as const));
  return [...visiveis].sort((a, b) => (posicao.get(a.id) ?? 1000 + config.itens.indexOf(a)) - (posicao.get(b.id) ?? 1000 + config.itens.indexOf(b)));
}

/** Mantém layout.filtros.barra coerente: só visíveis, sem repetição, novos no fim. */
export function comBarraCoerente(config: ConfigFiltros): ConfigFiltros {
  return { ...config, barra: ordemDaBarra(config).map((item) => item.id) };
}

/** O que vale na seção aberta: todas as páginas + a página atual + os dos cards dela. */
export function valeNaSecao(filtro: { nivel: NivelFiltro; secao?: string | null; tile_id?: string | null }, secao: string, tilesDaSecao: Set<string>): boolean {
  if (filtro.nivel === "painel") return true;
  if (filtro.nivel === "pagina") return (filtro.secao || "Geral") === secao;
  return Boolean(filtro.tile_id && tilesDaSecao.has(filtro.tile_id));
}

/** Corpo dos filtros extras para o backend (só o que ele aceita). */
export function extrasParaEnvio(extras: FiltroExtra[]): { dataset: string; campo: string; tipo: TipoFiltro; valor: ValorFiltro }[] {
  return extras.map((item) => ({ dataset: item.dataset, campo: item.campo, tipo: item.tipo, valor: item.valor }));
}

export function cruzadoParaEnvio(cruzado: CruzadoAtivo | null): Record<string, unknown> | null {
  if (!cruzado) return null;
  return { tile_id: cruzado.tile_id, dataset: cruzado.dataset, campo: cruzado.campo, valor: cruzado.valor, granularidade: cruzado.granularidade ?? null, ...(cruzado.excluir?.length ? { excluir: cruzado.excluir } : {}) };
}

// ---------------------------------------------------------------------------
// "Aplicar a" (alvo do filtro) e "Editar interações" — mesma regra do backend
// (filtros_painel.aplica_ao_tile / filtra_no_cruzado). Fica em layout.filtros.

export type AlvoFiltro = "todos" | "selecionados";
type AlvoDoItem = { nivel: NivelFiltro; tile_id?: string | null; alvo?: AlvoFiltro; visuais?: string[]; ignorar?: string[] };
export type VisualDoPainel = { id: string; titulo: string };

function listaDeTiles(bruto: unknown): string[] {
  if (!Array.isArray(bruto)) return [];
  const ids = bruto.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 80);
  return [...new Set(ids)].slice(0, 200);
}

function lerInteracoes(bruto: unknown): Record<string, string[]> {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return {};
  const saida: Record<string, string[]> = {};
  for (const [origem, destinos] of Object.entries(bruto as Record<string, unknown>)) {
    const lista = listaDeTiles(destinos);
    if (origem && origem.length <= 80 && lista.length) saida[origem] = lista;
  }
  return saida;
}

/** O filtro vale para este visual? (nível + "Aplicar a"; não olha seção nem campo). */
export function aplicaAoVisual(item: AlvoDoItem, tileId: string): boolean {
  if (item.nivel === "visual") return item.tile_id === tileId;
  if (item.alvo === "selecionados") return (item.visuais ?? []).includes(tileId);
  return !(item.ignorar ?? []).includes(tileId);
}

/** Liga/desliga o filtro neste visual respeitando o "Aplicar a" (Todos: lista de quem
 * ignora; Selecionados: lista de quem recebe). */
export function comVisualNoFiltro(item: ItemFiltro, tileId: string, aplicar: boolean): ItemFiltro {
  if (item.nivel === "visual") return item;
  if (item.alvo === "selecionados") {
    const visuais = (item.visuais ?? []).filter((id) => id !== tileId);
    return { ...item, visuais: aplicar ? [...visuais, tileId] : visuais };
  }
  const ignorar = (item.ignorar ?? []).filter((id) => id !== tileId);
  const novo: ItemFiltro = { ...item, ignorar: aplicar ? ignorar : [...ignorar, tileId] };
  if (!novo.ignorar?.length) delete novo.ignorar;
  return novo;
}

/** Troca o "Aplicar a". Todos = todos os visuais, inclusive os criados depois;
 * Selecionados começa com os visuais em que o filtro já valia. */
export function comAlvo(item: ItemFiltro, alvo: AlvoFiltro, tilesAtuais: string[]): ItemFiltro {
  const novo: ItemFiltro = { ...item };
  delete novo.alvo;
  delete novo.visuais;
  delete novo.ignorar;
  if (alvo === "todos" || item.nivel === "visual") return novo;
  return { ...novo, alvo: "selecionados", visuais: tilesAtuais.filter((id) => aplicaAoVisual(item, id)) };
}

/** Filtros de painel/página que valeriam para o visual mas ele ignora (aviso "Ignora: …"). */
export function filtrosIgnorados(config: ConfigFiltros, tileId: string, secao: string): ItemFiltro[] {
  return config.itens.filter((item) => item.nivel !== "visual" && valeNaSecao(item, secao, new Set([tileId])) && !aplicaAoVisual(item, tileId));
}

/** O filtro cruzado que sai do visual `origem` filtra o visual `destino`? (padrão: sim). */
export function filtraNoCruzado(config: ConfigFiltros, origem: string, destino: string): boolean {
  return !(config.interacoes?.[origem] ?? []).includes(destino);
}

/** Marca, no "Editar interações", se o filtro cruzado de `origem` filtra `destino`. */
export function comInteracao(config: ConfigFiltros, origem: string, destino: string, filtrar: boolean): ConfigFiltros {
  const atuais = (config.interacoes?.[origem] ?? []).filter((id) => id !== destino);
  const proximos = filtrar ? atuais : [...atuais, destino];
  const interacoes: Record<string, string[]> = { ...(config.interacoes ?? {}) };
  if (proximos.length) interacoes[origem] = proximos;
  else delete interacoes[origem];
  const novo: ConfigFiltros = { ...config, interacoes };
  if (!Object.keys(interacoes).length) delete novo.interacoes;
  return novo;
}

/** Dica do chip: "Aplica-se a: Atestados por setor". */
export function textoAplicaA(item: AlvoDoItem, visuais: VisualDoPainel[]): string {
  if (item.nivel !== "visual" && item.alvo !== "selecionados" && !(item.ignorar ?? []).length) return "Aplica-se a: todos os visuais";
  const alvos = visuais.filter((visual) => aplicaAoVisual(item, visual.id));
  if (!alvos.length) return "Aplica-se a: nenhum visual";
  return "Aplica-se a: " + alvos.map((visual) => visual.titulo || "Visual sem título").join(", ");
}
