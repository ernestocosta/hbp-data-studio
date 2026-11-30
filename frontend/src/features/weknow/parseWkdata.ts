/**
 * Leitura de exports do weKnow BI (.wkdata).
 *
 * O .wkdata é um JSON único: `{ serverVersion, meta, data }`. Cada item de `data` tem um
 * `oid` no formato "<tipo>-<id>" (ex.: "6-12" = metadado 12) e um array `data` posicional
 * cujos nomes de coluna vêm de `meta[tipo]` (ex.: meta["6"] = ["conteudo", "areanegocio",
 * "nome", "documentacao"]). Tudo é lido no navegador — o arquivo inclui hash de senha dos
 * usuários do weKnow, então nada é enviado ao backend.
 *
 * Também aceita .zip (store/deflate, inclusive zip dentro de zip) e .gz. Dentro do zip, o
 * export é reconhecido pelo conteúdo — a extensão do arquivo não importa — e os demais
 * arquivos são listados para download.
 */

export type WkRawRecord = {
  oid: string;
  description?: string;
  dependencies?: string[];
  dependents?: string[];
  data: unknown[];
};

export type WkRecord = {
  oid: string;
  tipo: string;
  id: string;
  descricao: string;
  dependencias: string[];
  dependentes: string[];
  /** `data` posicional já nomeado a partir de `meta` (colunas sem nome viram "campo_N"). */
  campos: Record<string, unknown>;
};

export type WkCampo = {
  nome: string;
  titulo: string;
  categoria: string;
  tipo: number | null;
  formula?: string;
  calculado: boolean;
};

export type WkFiltro = { nome: string; valor: string };

export type WkMetadado = {
  oid: string;
  id: string;
  nome: string;
  area: string;
  documentacao: string;
  sql: string;
  campos: WkCampo[];
  filtros: WkFiltro[];
  componentes: string[];
};

export type WkComponente = {
  oid: string;
  id: string;
  titulo: string;
  tipo: number | null;
  tipoLabel: string;
  metadadoOid: string | null;
  colunas: string[];
};

/** `data` = valor como data, quando é uma variável de data guardada como número de série. */
export type WkVariavel = { nome: string; valor: string; data?: string };

export type WkUsuario = { oid: string; nome: string; login: string; ativo: boolean | null; grupos: string[] };

export type WkPacote = {
  arquivo: string;
  tamanhoBytes: number;
  versaoServidor: string;
  meta: Record<string, string[]>;
  registros: WkRecord[];
  porOid: Map<string, WkRecord>;
  contagemPorTipo: { tipo: string; label: string; total: number }[];
  metadados: WkMetadado[];
  componentes: WkComponente[];
  usuarios: WkUsuario[];
  grupos: { oid: string; nome: string }[];
  areas: { oid: string; nome: string }[];
  variaveis: WkVariavel[];
  funcoes: { oid: string; nome: string; sintaxe: string }[];
};

/** Nomes dos tipos de objeto do weKnow (inferidos do conteúdo do export). */
export const TIPOS_OBJETO: Record<string, string> = {
  "2": "Grupos",
  "3": "Usuários",
  "5": "Áreas de negócio",
  "6": "Metadados",
  "7": "Funções SQL",
  "13": "Componentes",
  "26": "Temas",
  "27": "Visões (pivot)",
  "29": "Paletas de cor",
  "30": "Imagens",
  "35": "Variáveis",
  "39": "Permissões de objetos",
  "40": "Permissões de metadados",
};

/** Tipos de componente (`conteudo.type`), inferidos pela estrutura de cada um. */
export const TIPOS_COMPONENTE: Record<number, string> = {
  1: "Texto / indicador",
  2: "Imagem",
  3: "Tabela",
  5: "Gráfico",
  6: "Velocímetro / meta",
  7: "Filtro",
  8: "Mapa",
  10: "Cards",
};

const CAMPOS_SENSIVEIS = new Set(["passwordHash", "passwordSalt"]);

export function tipoLabel(tipo: string): string {
  return TIPOS_OBJETO[tipo] ?? `Tipo ${tipo}`;
}

/** Remove hash/salt de senha antes de exibir qualquer JSON bruto. */
export function mascararSensiveis(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(mascararSensiveis);
  if (valor && typeof valor === "object") {
    return Object.fromEntries(
      Object.entries(valor as Record<string, unknown>).map(([k, v]) => [k, CAMPOS_SENSIVEIS.has(k) ? "••••••" : mascararSensiveis(v)]),
    );
  }
  return valor;
}

// ---------------------------------------------------------------------------
// Entrada: arquivo → bytes (zip/gzip abertos recursivamente)

/** Cada arquivo encontrado dentro de um .zip, reconhecido ou não. */
export type WkEntradaZip = {
  caminho: string;
  tamanhoBytes: number;
  status: "weknow" | "outro" | "erro";
  detalhe: string;
  /** Conteúdo (já descomprimido) dos arquivos que não são export do weKnow, pra baixar. */
  bytes?: Uint8Array;
};

export type WkLeitura = { pacotes: WkPacote[]; entradas: WkEntradaZip[] };

const PROFUNDIDADE_MAX_ZIP = 4;

async function descomprimir(bytes: Uint8Array, formato: CompressionFormat): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream(formato));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function decodificar(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  // Exports antigos podem vir em Windows-1252; se o UTF-8 gerou caractere inválido, relê.
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/** "PK 03 04" (primeira entrada) ou "PK 05 06" (zip vazio: só o fim do diretório central). */
const ehZip = (b: Uint8Array) =>
  b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 0x03 && b[3] === 0x04) || (b[2] === 0x05 && b[3] === 0x06));
const ehGzip = (b: Uint8Array) => b[0] === 0x1f && b[1] === 0x8b;

/** Primeiro caractere não-branco é "{"? (evita decodificar binários grandes à toa). */
function pareceJson(b: Uint8Array): boolean {
  let i = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)) i++;
  return b[i] === 0x7b;
}

type EntradaBruta = { nome: string; bytes?: Uint8Array; erro?: string };

/** Leitor mínimo de ZIP (diretório central; métodos store e deflate). Erros por entrada não derrubam o resto. */
async function lerZip(bytes: Uint8Array): Promise<EntradaBruta[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("ZIP inválido ou incompleto: diretório central não encontrado.");

  const total = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  if (total === 0xffff || ptr === 0xffffffff) throw new Error("ZIP64 (arquivo acima de 4 GB) não suportado.");

  const saida: EntradaBruta[] = [];
  for (let n = 0; n < total; n++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) throw new Error("ZIP inválido: diretório central corrompido.");
    const flags = view.getUint16(ptr + 8, true);
    const metodo = view.getUint16(ptr + 10, true);
    const tamComprimido = view.getUint32(ptr + 20, true);
    const tamNome = view.getUint16(ptr + 28, true);
    const tamExtra = view.getUint16(ptr + 30, true);
    const tamComentario = view.getUint16(ptr + 32, true);
    const offsetLocal = view.getUint32(ptr + 42, true);
    const nome = new TextDecoder().decode(bytes.subarray(ptr + 46, ptr + 46 + tamNome));
    ptr += 46 + tamNome + tamExtra + tamComentario;
    if (nome.endsWith("/")) continue;

    if (flags & 0x1) {
      saida.push({ nome, erro: "protegido por senha" });
      continue;
    }
    if (tamComprimido === 0xffffffff || offsetLocal === 0xffffffff) {
      saida.push({ nome, erro: "entrada ZIP64 não suportada" });
      continue;
    }
    const inicioDados = offsetLocal + 30 + view.getUint16(offsetLocal + 26, true) + view.getUint16(offsetLocal + 28, true);
    const bruto = bytes.subarray(inicioDados, inicioDados + tamComprimido);
    try {
      if (metodo === 0) saida.push({ nome, bytes: bruto });
      else if (metodo === 8) saida.push({ nome, bytes: await descomprimir(bruto, "deflate-raw") });
      else saida.push({ nome, erro: `método de compressão ${metodo} não suportado (use ZIP padrão/deflate)` });
    } catch {
      saida.push({ nome, erro: "falha ao descomprimir (arquivo corrompido?)" });
    }
  }
  return saida;
}

function tentarPacote(caminho: string, bytes: Uint8Array): WkPacote {
  let json: unknown;
  try {
    json = JSON.parse(decodificar(bytes).replace(/^\uFEFF/, ""));
  } catch {
    throw new Error(`${caminho}: conteúdo não é JSON válido — não parece um export do weKnow.`);
  }
  return montarPacote(caminho, bytes.length, json);
}

/**
 * Processa um blob qualquer: zip → cada entrada (recursivo, inclusive zip dentro de zip);
 * gzip → descomprime; o resto é testado como export do weKnow pelo conteúdo, não pela extensão.
 */
async function processar(caminho: string, bytes: Uint8Array, profundidade: number, saida: WkLeitura): Promise<void> {
  const dentroDeZip = profundidade > 0;
  const registrar = (e: Omit<WkEntradaZip, "caminho" | "tamanhoBytes">) =>
    dentroDeZip && saida.entradas.push({ caminho, tamanhoBytes: bytes.length, ...e });

  if (ehZip(bytes)) {
    if (profundidade >= PROFUNDIDADE_MAX_ZIP) {
      registrar({ status: "erro", detalhe: "zip aninhado demais — ignorado" });
      return;
    }
    let entradas: EntradaBruta[];
    try {
      entradas = await lerZip(bytes);
    } catch (e) {
      // RangeError = offset do diretório central apontando pra fora do arquivo (zip truncado).
      const motivo = e instanceof RangeError ? "ZIP inválido ou incompleto: estrutura aponta para fora do arquivo." : (e as Error).message;
      if (!dentroDeZip) throw new Error(`${caminho}: ${motivo}`);
      registrar({ status: "erro", detalhe: motivo });
      return;
    }
    if (entradas.length === 0) {
      if (!dentroDeZip) throw new Error(`${caminho}: zip vazio (nenhum arquivo dentro).`);
      registrar({ status: "erro", detalhe: "zip vazio" });
      return;
    }
    for (const e of entradas) {
      const sub = `${caminho} › ${e.nome}`;
      if (e.erro || !e.bytes) saida.entradas.push({ caminho: sub, tamanhoBytes: 0, status: "erro", detalhe: e.erro ?? "vazio" });
      else await processar(sub, e.bytes, profundidade + 1, saida);
    }
    return;
  }
  if (ehGzip(bytes)) {
    let b: Uint8Array;
    try {
      b = await descomprimir(bytes, "gzip");
    } catch {
      if (!dentroDeZip) throw new Error(`${caminho}: .gz corrompido.`);
      registrar({ status: "erro", detalhe: ".gz corrompido" });
      return;
    }
    await processar(caminho.replace(/\.gz$/i, ""), b, profundidade, saida);
    return;
  }
  if (!dentroDeZip) {
    saida.pacotes.push(tentarPacote(caminho, bytes));
    return;
  }
  if (pareceJson(bytes)) {
    try {
      const pacote = tentarPacote(caminho, bytes);
      saida.pacotes.push(pacote);
      registrar({ status: "weknow", detalhe: `export weKnow ${pacote.versaoServidor} · ${pacote.registros.length} objetos` });
      return;
    } catch {
      // JSON que não é export do weKnow: cai em "outro".
    }
  }
  registrar({ status: "outro", detalhe: "não é export do weKnow", bytes });
}

// ---------------------------------------------------------------------------
// Interpretação

const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** Nome/título exibido: sem espaços nas pontas (há metadados salvos como " view V_…"). */
const nomeLimpo = (...candidatos: unknown[]) => candidatos.map((c) => texto(c).trim()).find(Boolean) ?? "";

/**
 * O weKnow (Delphi) guarda datas como TDateTime: dias desde 30/12/1899, o mesmo número de série
 * do Excel — 45922 = 23/09/2025. Só converte variáveis com nome de data (vc_dt_…, …_data…).
 */
function dataDeSerie(nome: string, valor: string): string | undefined {
  if (!/(^|_)(dt|data)(_|$)/i.test(nome) || !/^\d+(\.\d+)?$/.test(valor.trim())) return undefined;
  const dias = Number(valor);
  if (dias < 1 || dias > 2958465) return undefined;
  const data = new Date(Date.UTC(1899, 11, 30) + Math.floor(dias) * 86_400_000);
  return data.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

function nomearCampos(nomes: string[] | undefined, data: unknown[]): Record<string, unknown> {
  const campos: Record<string, unknown> = {};
  data.forEach((valor, i) => {
    campos[nomes?.[i] ?? `campo_${i + 1}`] = valor;
  });
  return campos;
}

function descreverFiltro(f: Record<string, unknown>): WkFiltro {
  const valor = (f.value as Record<string, unknown> | undefined)?.value;
  const formula = (valor as Record<string, unknown> | undefined)?.formula;
  return { nome: texto(f.name), valor: texto(formula ?? (valor !== undefined ? JSON.stringify(valor) : "")).trim() };
}

function montarPacote(nome: string, tamanhoBytes: number, json: unknown): WkPacote {
  if (!json || typeof json !== "object" || !Array.isArray((json as { data?: unknown }).data)) {
    throw new Error(`${nome}: não parece um export do weKnow (campo "data" ausente).`);
  }
  const bruto = json as { serverVersion?: string; meta?: Record<string, string[]>; data: WkRawRecord[] };
  const meta = bruto.meta ?? {};

  const registros: WkRecord[] = bruto.data.map((r) => {
    const [tipo, ...resto] = texto(r.oid).split("-");
    return {
      oid: r.oid,
      tipo,
      id: resto.join("-"),
      descricao: texto(r.description).trim(),
      dependencias: r.dependencies ?? [],
      dependentes: [...(r.dependents ?? [])],
      campos: nomearCampos(meta[tipo], Array.isArray(r.data) ? r.data : [r.data]),
    };
  });
  const porOid = new Map(registros.map((r) => [r.oid, r]));
  // O export só traz "dependents" em alguns objetos (ex.: o grupo 2-1 vem sem, mas o usuário
  // 3-3 declara depender dele). Monta o caminho inverso a partir de todas as "dependencies".
  registros.forEach((r) =>
    r.dependencias.forEach((d) => {
      const alvo = porOid.get(d);
      if (alvo && !alvo.dependentes.includes(r.oid)) alvo.dependentes.push(r.oid);
    }),
  );
  const doTipo = (t: string) => registros.filter((r) => r.tipo === t);

  const contagem = new Map<string, number>();
  registros.forEach((r) => contagem.set(r.tipo, (contagem.get(r.tipo) ?? 0) + 1));
  const contagemPorTipo = [...contagem.entries()]
    .map(([tipo, total]) => ({ tipo, label: tipoLabel(tipo), total }))
    .sort((a, b) => b.total - a.total);

  const areas = doTipo("5").map((r) => ({ oid: r.oid, nome: nomeLimpo(r.campos.nome, r.descricao) }));
  const nomeArea = new Map(areas.map((a) => [a.oid, a.nome]));

  const componentes: WkComponente[] = doTipo("13").map((r) => {
    const conteudo = (r.campos.conteudo ?? {}) as Record<string, unknown>;
    const dados = (conteudo.data ?? {}) as Record<string, unknown>;
    const tipo = typeof conteudo.type === "number" ? conteudo.type : null;
    const titulo = nomeLimpo((conteudo.title as Record<string, unknown> | undefined)?.text, r.descricao);
    const colunas = Array.isArray(dados.columns)
      ? (dados.columns as Record<string, unknown>[]).map((c) => texto(c.title || c.completeName)).filter(Boolean)
      : [];
    return {
      oid: r.oid,
      id: r.id,
      titulo,
      tipo,
      tipoLabel: tipo === null ? "—" : (TIPOS_COMPONENTE[tipo] ?? `Tipo ${tipo}`),
      metadadoOid: r.dependencias.find((d) => d.startsWith("6-")) ?? null,
      colunas,
    };
  });

  const componentesPorMetadado = new Map<string, string[]>();
  componentes.forEach((c) => {
    if (!c.metadadoOid) return;
    componentesPorMetadado.set(c.metadadoOid, [...(componentesPorMetadado.get(c.metadadoOid) ?? []), c.titulo]);
  });

  const metadados: WkMetadado[] = doTipo("6").map((r) => {
    const conteudo = (r.campos.conteudo ?? {}) as Record<string, unknown>;
    const lista = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
    const campos: WkCampo[] = [
      ...lista(conteudo.fields).map((f) => ({ f, calculado: false })),
      ...lista(conteudo.calculatedFields).map((f) => ({ f, calculado: true })),
    ].map(({ f, calculado }) => ({
      nome: texto(f.completeName || f.name),
      titulo: texto(f.title),
      categoria: texto(f.category),
      tipo: typeof f.fieldType === "number" ? f.fieldType : null,
      formula: f.formula ? texto(f.formula) : undefined,
      calculado,
    }));
    const areaOid = r.dependencias.find((d) => d.startsWith("5-")) ?? (r.campos.areanegocio != null ? `5-${r.campos.areanegocio}` : "");
    return {
      oid: r.oid,
      id: r.id,
      nome: nomeLimpo(r.campos.nome, r.descricao),
      area: nomeArea.get(areaOid) ?? "",
      documentacao: texto(r.campos.documentacao),
      sql: texto(conteudo.sql).replace(/\r\n/g, "\n"),
      campos,
      filtros: lista(conteudo.filters).map(descreverFiltro),
      componentes: componentesPorMetadado.get(r.oid) ?? [],
    };
  });

  const grupos = doTipo("2").map((r) => ({ oid: r.oid, nome: nomeLimpo(r.campos.nome, r.descricao) }));
  const nomeGrupo = new Map(grupos.map((g) => [g.oid.split("-")[1], g.nome]));
  const usuarios: WkUsuario[] = doTipo("3").map((r) => {
    const conteudo = (r.campos.conteudo ?? {}) as Record<string, unknown>;
    const acesso = (conteudo.access ?? {}) as Record<string, unknown>;
    const idsGrupos = Array.isArray(acesso.groups) ? (acesso.groups as unknown[]) : [];
    return {
      oid: r.oid,
      nome: nomeLimpo(conteudo.name, r.descricao),
      login: texto(acesso.userName),
      ativo: typeof acesso.active === "boolean" ? acesso.active : null,
      grupos: idsGrupos.map((g) => nomeGrupo.get(String(g)) ?? `#${g}`),
    };
  });

  const variaveis = doTipo("35").flatMap((r) => {
    const conj = Array.isArray(r.campos.conteudo) ? (r.campos.conteudo as Record<string, unknown>[]) : [];
    return conj.map((v) => ({ nome: texto(v.name), valor: texto(v.value), data: dataDeSerie(texto(v.name), texto(v.value)) }));
  });

  const funcoes = doTipo("7").map((r) => {
    const c = (r.campos.conteudo ?? {}) as Record<string, unknown>;
    return { oid: r.oid, nome: nomeLimpo(c.name, r.descricao), sintaxe: texto(c.extractSyntax || c.filterFieldSyntax) };
  });

  return {
    arquivo: nome,
    tamanhoBytes,
    versaoServidor: texto(bruto.serverVersion),
    meta,
    registros,
    porOid,
    contagemPorTipo,
    metadados,
    componentes,
    usuarios,
    grupos,
    areas,
    variaveis,
    funcoes,
  };
}

/** Lê um arquivo (.wkdata/.json/.zip/.gz) e devolve os exports encontrados + o inventário do zip. */
export async function lerArquivoWeknow(arquivo: File): Promise<WkLeitura> {
  const saida: WkLeitura = { pacotes: [], entradas: [] };
  await processar(arquivo.name, new Uint8Array(await arquivo.arrayBuffer()), 0, saida);
  return saida;
}
