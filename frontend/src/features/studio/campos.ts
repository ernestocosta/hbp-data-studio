import type { CatalogDataset, CatalogField, MedidaConfig, TipoCampo } from "./types";

/**
 * Tipo de campo e agregações dos poços do visual (fluxo Power BI). O tipo vem do
 * metadado ("tipo", detectado pelo Oracle ou escolhido pelo usuário); fonte antiga sem
 * "tipo" cai no "data_type" de sempre e nas mesmas regras de nome do backend
 * (CD_/NR_/ID_/ID = identificador; SN_/TP_ = texto).
 */

/** Medida rápida "Σ Contagem de registros" (COUNT(*)), sempre disponível em cada fonte. */
export const CONTAGEM_DE_REGISTROS = "*";
export const ROTULO_CONTAGEM_DE_REGISTROS = "Contagem de registros";

export const OPCOES_DE_TIPO: { value: TipoCampo; label: string }[] = [
  { value: "texto", label: "Texto" },
  { value: "inteiro", label: "Inteiro" },
  { value: "decimal", label: "Decimal" },
  { value: "moeda", label: "Moeda" },
  { value: "data", label: "Data" },
  { value: "data_hora", label: "Data/hora" },
  { value: "booleano", label: "Booleano (Sim/Não)" },
  { value: "identificador", label: "Identificador" },
];

const ROTULOS_DE_TIPO: Record<TipoCampo, string> = {
  texto: "Texto",
  texto_longo: "Texto longo",
  inteiro: "Inteiro",
  decimal: "Decimal",
  moeda: "Moeda",
  data: "Data",
  data_hora: "Data/hora",
  booleano: "Booleano",
  identificador: "Identificador",
};

export function rotuloDoTipo(tipo: TipoCampo): string {
  return ROTULOS_DE_TIPO[tipo] ?? tipo;
}

const LEGADO: Record<TipoCampo, string> = {
  texto: "string",
  texto_longo: "string",
  inteiro: "integer",
  decimal: "number",
  moeda: "number",
  data: "date",
  data_hora: "datetime",
  booleano: "boolean",
  identificador: "string",
};

/** Tipo novo -> data_type antigo (o que o backend usa nas consultas). */
export function tipoLegado(tipo: TipoCampo): string {
  return LEGADO[tipo] ?? "string";
}

const IDENTIFICADOR = /^(?:(?:CD|NR|ID)_|ID$)/i;
const DIMENSAO_TEXTO = /^(?:SN|TP)_/i;
const TIPOS_VALIDOS = new Set<string>(Object.keys(ROTULOS_DE_TIPO));

export function ehTipoCampo(valor: unknown): valor is TipoCampo {
  return typeof valor === "string" && TIPOS_VALIDOS.has(valor);
}

/** Tipo efetivo de um campo (ou da chave, quando o campo não está no catálogo) — a ÚNICA
 * regra de tipo do front: coluna Dados, poços (Valores/Eixo/Filtros), Formatar e ícones
 * (IconeTipoCampo). O backend usa a mesma regra em tipos_campo.tipo_efetivo. */
export function tipoDoCampo(campo: Pick<CatalogField, "key" | "data_type" | "kind" | "tipo"> | undefined, chave?: string): TipoCampo {
  if (chave === CONTAGEM_DE_REGISTROS || campo?.key === CONTAGEM_DE_REGISTROS) return "inteiro";
  if (campo?.tipo && ehTipoCampo(campo.tipo)) return campo.tipo;
  const nome = campo?.key ?? chave ?? "";
  const legado = campo?.data_type;
  if (legado === "date") return "data";
  if (legado === "datetime") return "data_hora";
  if (DIMENSAO_TEXTO.test(nome)) return "texto";
  if (IDENTIFICADOR.test(nome)) return "identificador";
  if (legado === "boolean") return "booleano";
  if (legado === "integer") return "inteiro";
  if (legado === "number") return "decimal";
  // Fonte antiga: medida declarada (Σ) sem data_type numérico continua indo para Valores.
  if (campo?.kind === "metric") return "decimal";
  return "texto";
}

export function ehNumerico(tipo: TipoCampo): boolean {
  return tipo === "inteiro" || tipo === "decimal" || tipo === "moeda";
}

export function ehData(tipo: TipoCampo): boolean {
  return tipo === "data" || tipo === "data_hora";
}

/** Clique no checkbox, como no Power BI: número vai para Valores; texto, data,
 * identificador e booleano vão para o Eixo. */
export function destinoDoCampo(tipo: TipoCampo): "metrics" | "dimensions" {
  return ehNumerico(tipo) ? "metrics" : "dimensions";
}

export type OpcaoAgregacao = { value: string; label: string; curto: string };

const NUMERICAS: OpcaoAgregacao[] = [
  { value: "sum", label: "Soma", curto: "Soma" },
  { value: "avg", label: "Média", curto: "Média" },
  { value: "min", label: "Mínimo", curto: "Mínimo" },
  { value: "max", label: "Máximo", curto: "Máximo" },
  { value: "count", label: "Contagem", curto: "Contagem" },
  { value: "count_distinct", label: "Contagem distinta", curto: "Contagem distinta" },
  { value: "median", label: "Mediana", curto: "Mediana" },
];
const DE_TEXTO: OpcaoAgregacao[] = [
  { value: "count", label: "Contagem", curto: "Contagem" },
  { value: "count_distinct", label: "Contagem distinta", curto: "Contagem distinta" },
  { value: "min", label: "Mínimo (A–Z)", curto: "Mínimo" },
  { value: "max", label: "Máximo (A–Z)", curto: "Máximo" },
];
const DE_DATA: OpcaoAgregacao[] = [
  { value: "count", label: "Contagem", curto: "Contagem" },
  { value: "count_distinct", label: "Contagem distinta", curto: "Contagem distinta" },
  { value: "min", label: "Mais antiga", curto: "Mais antiga" },
  { value: "max", label: "Mais recente", curto: "Mais recente" },
];
const DE_BOOLEANO: OpcaoAgregacao[] = DE_TEXTO.slice(0, 2);

export function agregacoesDoTipo(tipo: TipoCampo): OpcaoAgregacao[] {
  if (ehNumerico(tipo)) return NUMERICAS;
  if (ehData(tipo)) return DE_DATA;
  if (tipo === "booleano") return DE_BOOLEANO;
  return DE_TEXTO;
}

/** Agregação padrão: Soma para número, Contagem para o resto. A agregação padrão do
 * metadado vale se for compatível com o tipo. */
export function agregacaoPadrao(tipo: TipoCampo, padraoDoMetadado?: string | null): string {
  const opcoes = agregacoesDoTipo(tipo);
  if (padraoDoMetadado && opcoes.some((opcao) => opcao.value === padraoDoMetadado)) return padraoDoMetadado;
  return ehNumerico(tipo) ? "sum" : "count";
}

/** Agregação válida para o tipo (troca do tipo do campo pode invalidar a escolhida). */
export function agregacaoValida(tipo: TipoCampo, agregacao: string | undefined, padraoDoMetadado?: string | null): string {
  if (agregacao && agregacoesDoTipo(tipo).some((opcao) => opcao.value === agregacao)) return agregacao;
  return agregacaoPadrao(tipo, padraoDoMetadado);
}

/** Nome das agregações antigas (só aparecem em indicadores salvos antes dos tipos). */
const AGREGACOES_ANTIGAS: Record<string, string> = {
  sum_distinct: "Soma distinta",
  avg_distinct: "Média distinta",
  list: "Lista",
  list_distinct: "Lista distinta",
};

/** "Contagem de CD_AVISO_CIRURGIA", "Soma de Valor faturado". */
export function rotuloAutomaticoDaMedida(rotuloDoCampo: string, tipo: TipoCampo, agregacao: string, chave?: string): string {
  if (chave === CONTAGEM_DE_REGISTROS) return ROTULO_CONTAGEM_DE_REGISTROS;
  const opcao = agregacoesDoTipo(tipo).find((item) => item.value === agregacao);
  const nome = opcao?.curto ?? AGREGACOES_ANTIGAS[agregacao] ?? NUMERICAS.find((item) => item.value === agregacao)?.curto ?? agregacao;
  return nome + " de " + rotuloDoCampo;
}

/** Nome de agregação que só existe em indicador antigo (Soma distinta, Lista…). */
export function nomeDaAgregacao(agregacao: string): string {
  return AGREGACOES_ANTIGAS[agregacao] ?? NUMERICAS.find((item) => item.value === agregacao)?.label ?? agregacao;
}

/** Agregação efetiva de um item de Valores: a escolhida no menu (se servir para o tipo)
 * ou a padrão do tipo. Indicador antigo com agregação de número continua igual. */
export function agregacaoDaMedida(fonte: CatalogDataset | undefined, chave: string, config?: MedidaConfig): string {
  if (chave === CONTAGEM_DE_REGISTROS) return "count";
  const campo = campoDaFonte(fonte, chave);
  const escolhida = config?.aggregation;
  if (!campo) return escolhida || "count";
  const tipo = tipoDoCampo(campo, chave);
  if (escolhida && (ehNumerico(tipo) || escolhida.startsWith("count") || escolhida.startsWith("list"))) return escolhida;
  return agregacaoValida(tipo, escolhida, campo.default_aggregation);
}

/** O rótulo salvo é um dos automáticos (ou o próprio nome do campo, de indicador antigo)? */
function ehRotuloAutomatico(rotulo: string, campo: CatalogField | undefined, chave: string): boolean {
  if (rotulo === chave || rotulo === ROTULO_CONTAGEM_DE_REGISTROS || rotulo === "Quantidade") return true;
  if (!campo) return false;
  if (rotulo === campo.label) return true;
  const tipo = tipoDoCampo(campo, chave);
  const todas = [...agregacoesDoTipo(tipo), ...NUMERICAS].map((item) => item.value).concat(Object.keys(AGREGACOES_ANTIGAS));
  return todas.some((agregacao) => rotuloAutomaticoDaMedida(campo.label, tipo, agregacao, chave) === rotulo);
}

/** Nome do item em Valores: o que a pessoa deu (Renomear) ou "Contagem de X". */
export function rotuloDaMedida(fonte: CatalogDataset | undefined, chave: string, config?: MedidaConfig): string {
  const campo = campoDaFonte(fonte, chave);
  const proprio = config?.label?.trim();
  if (proprio && !ehRotuloAutomatico(proprio, campo, chave)) return proprio;
  if (chave === CONTAGEM_DE_REGISTROS) return ROTULO_CONTAGEM_DE_REGISTROS;
  return rotuloAutomaticoDaMedida(campo?.label ?? chave, tipoDoCampo(campo, chave), agregacaoDaMedida(fonte, chave, config), chave);
}

/** Tira um campo dos dois poços (e a configuração dele em Valores). */
export function semOCampo<T extends { metrics: string[]; dimensions: string[]; medidas?: Record<string, MedidaConfig> }>(draft: T, chave: string): T {
  const medidas = { ...(draft.medidas ?? {}) };
  delete medidas[chave];
  return {
    ...draft,
    metrics: draft.metrics.filter((item) => item !== chave),
    dimensions: draft.dimensions.filter((item) => item !== chave),
    medidas,
  };
}

export function campoDaFonte(fonte: CatalogDataset | undefined, chave: string): CatalogField | undefined {
  if (!fonte) return undefined;
  return fonte.fields.find((campo) => campo.key === chave) ?? fonte.metrics.find((campo) => campo.key === chave);
}

/** Campo fixo "Σ Contagem de registros" de cada fonte. */
export function campoContagemDeRegistros(): CatalogField {
  return { key: CONTAGEM_DE_REGISTROS, label: ROTULO_CONTAGEM_DE_REGISTROS, kind: "metric", tipo: "inteiro", data_type: "integer" };
}

/** S/N, 1/0, true/false -> "Sim"/"Não" (campo Booleano). Outros valores ficam como estão. */
export function simNao(valor: unknown): string | null {
  if (valor === null || valor === undefined || valor === "") return null;
  if (valor === true || valor === 1) return "Sim";
  if (valor === false || valor === 0) return "Não";
  const texto = String(valor).trim().toUpperCase();
  if (["S", "SIM", "Y", "YES", "TRUE", "1", "V"].includes(texto)) return "Sim";
  if (["N", "NAO", "NÃO", "NO", "FALSE", "0", "F"].includes(texto)) return "Não";
  return null;
}

const SO_NUMERO = /^-?\d+(?:[.,]\d+)?$/;

/** Comparação de identificadores: numérica quando os dois valores são números (1, 2, 10
 * e não 1, 10, 2), senão texto com números "naturais" (A2 antes de A10). */
export function compararIdentificadores(a: unknown, b: unknown): number {
  const ta = a === null || a === undefined ? "" : String(a);
  const tb = b === null || b === undefined ? "" : String(b);
  if (SO_NUMERO.test(ta) && SO_NUMERO.test(tb)) return Number(ta.replace(",", ".")) - Number(tb.replace(",", "."));
  return ta.localeCompare(tb, "pt-BR", { numeric: true, sensitivity: "base" });
}
