/**
 * Hierarquia de data do Eixo, como no Power BI: campo de data agrupado por Ano,
 * Trimestre, Mês, Semana, Dia ou Hora. O agrupamento é feito no Oracle (TRUNC no SELECT
 * e no GROUP BY — ver sql_agregado.py); aqui ficam os nomes dos níveis, os rótulos em
 * pt-BR, o drill (subir/descer nível) e o preenchimento dos períodos sem dados.
 */
export type Granularidade = "year" | "quarter" | "month" | "week" | "day" | "hour";

export const GRANULARIDADES: { value: Granularidade; label: string }[] = [
  { value: "year", label: "Ano" },
  { value: "quarter", label: "Trimestre" },
  { value: "month", label: "Mês" },
  { value: "week", label: "Semana" },
  { value: "day", label: "Dia" },
  { value: "hour", label: "Hora" },
];

/** Nível com que um campo de data entra no Eixo. */
export const GRANULARIDADE_PADRAO: Granularidade = "month";

const ORDEM: Granularidade[] = GRANULARIDADES.map((item) => item.value);

export function ehGranularidade(valor: unknown): valor is Granularidade {
  return typeof valor === "string" && (ORDEM as string[]).includes(valor);
}

export function nomeDaGranularidade(granularidade: Granularidade): string {
  return GRANULARIDADES.find((item) => item.value === granularidade)?.label ?? granularidade;
}

/** Nível acima (Mês -> Trimestre); undefined no topo (Ano). */
export function nivelAcima(granularidade: Granularidade): Granularidade | undefined {
  const indice = ORDEM.indexOf(granularidade);
  return indice > 0 ? ORDEM[indice - 1] : undefined;
}

/** Nível abaixo (Mês -> Semana); undefined no fim (Hora). */
export function nivelAbaixo(granularidade: Granularidade): Granularidade | undefined {
  const indice = ORDEM.indexOf(granularidade);
  return indice >= 0 && indice < ORDEM.length - 1 ? ORDEM[indice + 1] : undefined;
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

type Partes = { ano: number; mes: number; dia: number; hora: number };

/** "2026-04-01T00:00:00" / "2026-04-01" -> partes, sem fuso (é o valor do banco). */
function partesDe(valor: unknown): Partes | null {
  if (typeof valor !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}))?/.exec(valor.trim());
  if (!m) return null;
  return { ano: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]), hora: m[4] ? Number(m[4]) : 0 };
}

const dois = (numero: number) => String(numero).padStart(2, "0");
const chaveDe = (p: Partes) => p.ano + "-" + dois(p.mes) + "-" + dois(p.dia) + "T" + dois(p.hora) + ":00:00";
const diaDe = (p: Partes) => p.ano + "-" + dois(p.mes) + "-" + dois(p.dia);

function partesUtc(data: Date): Partes {
  return { ano: data.getUTCFullYear(), mes: data.getUTCMonth() + 1, dia: data.getUTCDate(), hora: data.getUTCHours() };
}

/** Início do período seguinte. */
function proximo(p: Partes, granularidade: Granularidade): Partes {
  const data = new Date(Date.UTC(p.ano, p.mes - 1, p.dia, p.hora));
  if (granularidade === "year") data.setUTCFullYear(data.getUTCFullYear() + 1);
  else if (granularidade === "quarter") data.setUTCMonth(data.getUTCMonth() + 3);
  else if (granularidade === "month") data.setUTCMonth(data.getUTCMonth() + 1);
  else if (granularidade === "week") data.setUTCDate(data.getUTCDate() + 7);
  else if (granularidade === "day") data.setUTCDate(data.getUTCDate() + 1);
  else data.setUTCHours(data.getUTCHours() + 1);
  return partesUtc(data);
}

/** Semana ISO — a mesma do TRUNC(…, 'IW') do Oracle (semana começa na segunda). */
function semanaIso(p: Partes): { semana: number; ano: number } {
  const data = new Date(Date.UTC(p.ano, p.mes - 1, p.dia));
  const diaDaSemana = data.getUTCDay() || 7;
  data.setUTCDate(data.getUTCDate() + 4 - diaDaSemana);
  const inicioDoAno = Date.UTC(data.getUTCFullYear(), 0, 1);
  return { semana: Math.ceil(((data.getTime() - inicioDoAno) / 86400000 + 1) / 7), ano: data.getUTCFullYear() };
}

/** Rótulo pt-BR do período: 2026 · 1º tri/2026 · jan/2026 · sem. 15/2026 · 06/04/2026 · 06/04/2026 14h. */
export function rotuloDoPeriodo(valor: unknown, granularidade: Granularidade): string {
  if (valor === null || valor === undefined || valor === "") return "—";
  const p = partesDe(valor);
  if (!p) return String(valor);
  if (granularidade === "year") return String(p.ano);
  if (granularidade === "quarter") return Math.floor((p.mes - 1) / 3) + 1 + "º tri/" + p.ano;
  if (granularidade === "month") return MESES[p.mes - 1] + "/" + p.ano;
  if (granularidade === "week") {
    const iso = semanaIso(p);
    return "sem. " + dois(iso.semana) + "/" + iso.ano;
  }
  if (granularidade === "day") return dois(p.dia) + "/" + dois(p.mes) + "/" + p.ano;
  return dois(p.dia) + "/" + dois(p.mes) + "/" + p.ano + " " + dois(p.hora) + "h";
}

const MAX_PERIODOS_PREENCHIDOS = 2000;

/** "Mostrar itens sem dados": os períodos sem registro entre o primeiro e o último
 * entram com 0 em cada medida. Linhas sem data ficam no fim. Períodos demais (acima de
 * 2.000): devolve as linhas como vieram. */
export function preencherPeriodos<T extends Record<string, unknown>>(linhas: T[], chave: string, granularidade: Granularidade, medidas: string[]): T[] {
  const itens = linhas.map((linha) => ({ linha, partes: partesDe(linha[chave]) }));
  const porChave = new Map<string, T>();
  for (const item of itens) if (item.partes) porChave.set(chaveDe(item.partes), item.linha);
  if (porChave.size < 2) return linhas;
  const ordenadas = [...porChave.keys()].sort();
  const fim = ordenadas[ordenadas.length - 1];
  let atual = partesDe(ordenadas[0]);
  const resultado: T[] = [];
  while (atual && chaveDe(atual) <= fim) {
    if (resultado.length >= MAX_PERIODOS_PREENCHIDOS) return linhas;
    const chaveAtual = chaveDe(atual);
    const vazio: Record<string, unknown> = { [chave]: chaveAtual };
    for (const medida of medidas) vazio[medida] = 0;
    resultado.push(porChave.get(chaveAtual) ?? (vazio as T));
    atual = proximo(atual, granularidade);
  }
  return [...resultado, ...itens.filter((item) => !item.partes).map((item) => item.linha)];
}

/** Primeiro e último dia (AAAA-MM-DD) do período — filtro cruzado ao clicar numa barra
 * de período. Hora filtra o dia inteiro. */
export function intervaloDoPeriodo(valor: unknown, granularidade: Granularidade): { inicio: string; fim: string } | null {
  const p = partesDe(valor);
  if (!p) return null;
  const inicio: Partes = { ...p, hora: 0 };
  const seguinte = granularidade === "hour" ? proximo(inicio, "day") : proximo(inicio, granularidade);
  const ultimoDia = partesUtc(new Date(Date.UTC(seguinte.ano, seguinte.mes - 1, seguinte.dia) - 86400000));
  return { inicio: diaDe(inicio), fim: diaDe(ultimoDia) };
}

const PLURAIS: Record<Granularidade, [string, string]> = {
  year: ["ano", "anos"],
  quarter: ["trimestre", "trimestres"],
  month: ["mês", "meses"],
  week: ["semana", "semanas"],
  day: ["dia", "dias"],
  hour: ["hora", "horas"],
};

/** "5 meses", "1 mês" — aviso de corte ("Mostrando os 5 meses mais recentes de 10"). */
export function nomeDosPeriodos(granularidade: Granularidade, quantidade: number): string {
  const [singular, plural] = PLURAIS[granularidade];
  return quantidade === 1 ? singular : plural;
}

/** Rótulo curto para o eixo X (cabe mais): 2026 · 1T/26 · jan/26 · S15/26 · 06/04 · 06/04 14h. */
export function rotuloCurtoDoPeriodo(valor: unknown, granularidade: Granularidade): string {
  if (valor === null || valor === undefined || valor === "") return "—";
  const p = partesDe(valor);
  if (!p) return String(valor);
  const ano = String(p.ano).slice(2);
  if (granularidade === "year") return String(p.ano);
  if (granularidade === "quarter") return Math.floor((p.mes - 1) / 3) + 1 + "T/" + ano;
  if (granularidade === "month") return MESES[p.mes - 1] + "/" + ano;
  if (granularidade === "week") {
    const iso = semanaIso(p);
    return "S" + dois(iso.semana) + "/" + String(iso.ano).slice(2);
  }
  if (granularidade === "day") return dois(p.dia) + "/" + dois(p.mes);
  return dois(p.dia) + "/" + dois(p.mes) + " " + dois(p.hora) + "h";
}

// ---------------------------------------------------------------------------
// Filtro de período do painel: datas (de/até) ou período relativo ("Data relativa" do
// Power BI), calculado no Oracle a partir de SYSDATE — anda sozinho com o tempo.

export type UnidadeRelativa = "day" | "week" | "month" | "quarter" | "year";
export type PeriodoRelativo = { n: number; unidade: UnidadeRelativa; incluir_atual: boolean };

export const UNIDADES_RELATIVAS: { value: UnidadeRelativa; singular: string; plural: string; feminino?: boolean }[] = [
  { value: "day", singular: "dia", plural: "dias" },
  { value: "week", singular: "semana", plural: "semanas", feminino: true },
  { value: "month", singular: "mês", plural: "meses" },
  { value: "quarter", singular: "trimestre", plural: "trimestres" },
  { value: "year", singular: "ano", plural: "anos" },
];

export const ATALHOS_PERIODO: { id: string; rotulo: string; relativo: PeriodoRelativo }[] = [
  { id: "hoje", rotulo: "Hoje", relativo: { n: 1, unidade: "day", incluir_atual: true } },
  { id: "ultimos-7-dias", rotulo: "Últimos 7 dias", relativo: { n: 7, unidade: "day", incluir_atual: true } },
  { id: "este-mes", rotulo: "Este mês", relativo: { n: 1, unidade: "month", incluir_atual: true } },
  { id: "mes-passado", rotulo: "Mês passado", relativo: { n: 1, unidade: "month", incluir_atual: false } },
  { id: "ultimos-3-meses", rotulo: "Últimos 3 meses", relativo: { n: 3, unidade: "month", incluir_atual: true } },
  { id: "ultimos-6-meses", rotulo: "Últimos 6 meses", relativo: { n: 6, unidade: "month", incluir_atual: true } },
  { id: "ultimos-12-meses", rotulo: "Últimos 12 meses", relativo: { n: 12, unidade: "month", incluir_atual: true } },
  { id: "este-ano", rotulo: "Este ano", relativo: { n: 1, unidade: "year", incluir_atual: true } },
  { id: "ano-passado", rotulo: "Ano passado", relativo: { n: 1, unidade: "year", incluir_atual: false } },
];

export function ehPeriodoRelativo(valor: unknown): valor is PeriodoRelativo {
  if (!valor || typeof valor !== "object") return false;
  const { n, unidade, incluir_atual } = valor as Record<string, unknown>;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 1000 && UNIDADES_RELATIVAS.some((item) => item.value === unidade) && typeof incluir_atual === "boolean";
}

export function mesmoRelativo(a: PeriodoRelativo, b: PeriodoRelativo): boolean {
  return a.n === b.n && a.unidade === b.unidade && a.incluir_atual === b.incluir_atual;
}

/** "Últimos 6 meses (com o atual)", "Este mês", "Mês passado" — o mesmo texto do backend. */
export function descreverRelativo(relativo: PeriodoRelativo): string {
  const unidade = UNIDADES_RELATIVAS.find((item) => item.value === relativo.unidade) ?? UNIDADES_RELATIVAS[2];
  if (relativo.n === 1 && relativo.incluir_atual) return relativo.unidade === "day" ? "Hoje" : (unidade.feminino ? "Esta " : "Este ") + unidade.singular;
  if (relativo.n === 1) return relativo.unidade === "day" ? "Ontem" : unidade.singular.charAt(0).toUpperCase() + unidade.singular.slice(1) + (unidade.feminino ? " passada" : " passado");
  return "Últimos " + relativo.n + " " + unidade.plural + (relativo.incluir_atual ? " (com o atual)" : "");
}

const dataBr = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : iso;
};

export function descreverPeriodo(periodo: { relativo?: PeriodoRelativo | null; de?: string | null; ate?: string | null }): string | null {
  if (periodo.relativo) return descreverRelativo(periodo.relativo);
  if (periodo.de && periodo.ate) return dataBr(periodo.de) + " a " + dataBr(periodo.ate);
  if (periodo.de) return "Desde " + dataBr(periodo.de);
  if (periodo.ate) return "Até " + dataBr(periodo.ate);
  return null;
}

/** Primeiro e último dia (AAAA-MM-DD) do período relativo, em relação a hoje — só para os
 * parâmetros dt_inicio/dt_fim das fontes que usam esses binds. O filtro do campo de data
 * é calculado no Oracle (SYSDATE). */
export function intervaloRelativo(relativo: PeriodoRelativo, hoje = new Date()): { inicio: string; fim: string } {
  const passo = { day: 1, week: 7, month: 1, quarter: 3, year: 12 }[relativo.unidade];
  const emMeses = relativo.unidade === "month" || relativo.unidade === "quarter" || relativo.unidade === "year";
  let ancora = new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()));
  if (relativo.unidade === "week") ancora = new Date(ancora.getTime() - ((ancora.getUTCDay() + 6) % 7) * 86400000);
  else if (relativo.unidade === "month") ancora = new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth(), 1));
  else if (relativo.unidade === "quarter") ancora = new Date(Date.UTC(hoje.getFullYear(), Math.floor(hoje.getMonth() / 3) * 3, 1));
  else if (relativo.unidade === "year") ancora = new Date(Date.UTC(hoje.getFullYear(), 0, 1));
  const deslocar = (quanto: number) => {
    const data = new Date(ancora.getTime());
    if (emMeses) data.setUTCMonth(data.getUTCMonth() + quanto);
    else data.setUTCDate(data.getUTCDate() + quanto);
    return data;
  };
  const inicio = deslocar(-(relativo.incluir_atual ? relativo.n - 1 : relativo.n) * passo);
  const fim = new Date(deslocar(relativo.incluir_atual ? passo : 0).getTime() - 86400000);
  return { inicio: diaDe(partesUtc(inicio)), fim: diaDe(partesUtc(fim)) };
}
