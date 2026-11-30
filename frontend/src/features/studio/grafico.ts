import type { PreviewRow, VisualizationSettings, VisualizationType } from "./types";

/** Ajustes de exibição que a pessoa escolhe na prévia (e em cada card do painel).
 * Todos opcionais: indicador salvo antes deles existirem cai nos padrões abaixo. */
export type AjustesGrafico = Required<Pick<VisualizationSettings, "limite" | "agruparOutros" | "ordem" | "legenda" | "rotulos" | "posicaoRotulo" | "conteudoRotulo" | "rolagem" | "efeito3d" | "linhaMedia" | "simplificarNomes">>;

export const AJUSTES_PADRAO: AjustesGrafico = {
  limite: 0,
  agruparOutros: true,
  ordem: "auto",
  legenda: "auto",
  rotulos: "auto",
  posicaoRotulo: "fora",
  conteudoRotulo: "valor",
  rolagem: false,
  efeito3d: false,
  linhaMedia: false,
  simplificarNomes: true,
};

/** Limite de itens em vigor: -1, 0 ou vazio = sem limite (como o -1 do weKnow). */
export function limiteEfetivo(ajustes: Pick<AjustesGrafico, "limite">): number {
  return ajustes.limite > 0 ? ajustes.limite : 0;
}

export function ajustesDe(settings: Partial<VisualizationSettings>): AjustesGrafico {
  const ajustes = { ...AJUSTES_PADRAO };
  for (const chave of Object.keys(AJUSTES_PADRAO) as (keyof AjustesGrafico)[]) {
    const valor = settings[chave];
    if (valor !== undefined && valor !== null) (ajustes as Record<string, unknown>)[chave] = valor;
  }
  // Indicadores antigos só tinham o liga/desliga de rótulos.
  if (settings.rotulos === undefined && settings.showDataLabels === false) ajustes.rotulos = "nunca";
  return ajustes;
}

const OPCOES = {
  ordem: ["auto", "maior", "menor", "nome", "original", "manual"],
  legenda: ["auto", "topo", "base", "direita", "oculta"],
  rotulos: ["auto", "sempre", "nunca"],
  posicaoRotulo: ["fora", "dentro", "centro"],
  conteudoRotulo: ["valor", "percentual", "ambos"],
} as const;

/** Lê os ajustes gravados no JSON de visualização, descartando o que não reconhece. */
export function lerAjustes(bruto: Record<string, unknown>): Partial<VisualizationSettings> {
  const lidos: Partial<VisualizationSettings> = {};
  if (typeof bruto.limite === "number" && bruto.limite >= -1) lidos.limite = Math.floor(bruto.limite);
  for (const chave of ["agruparOutros", "rolagem", "efeito3d", "linhaMedia", "simplificarNomes", "mostrarItensSemDados"] as const) {
    if (typeof bruto[chave] === "boolean") lidos[chave] = bruto[chave] as boolean;
  }
  for (const [chave, validos] of Object.entries(OPCOES)) {
    if ((validos as readonly unknown[]).includes(bruto[chave])) (lidos as Record<string, unknown>)[chave] = bruto[chave];
  }
  // Ordem manual dos cartões (aba Formatar → Cartões por categoria).
  if (Array.isArray(bruto.ordemManual)) lidos.ordemManual = bruto.ordemManual.filter((item): item is string => typeof item === "string");
  // Cores: principal (editor do indicador) e uma por categoria ("uma cor para cada barra").
  const hex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
  if (hex(bruto.corPrincipal)) lidos.corPrincipal = bruto.corPrincipal;
  if (bruto.coresCategorias && typeof bruto.coresCategorias === "object" && !Array.isArray(bruto.coresCategorias)) {
    lidos.coresCategorias = Object.fromEntries(Object.entries(bruto.coresCategorias as Record<string, unknown>).filter((par): par is [string, string] => hex(par[1])));
  }
  return lidos;
}

/** Nomes de campo que indicam categoria de tempo (partes de data do weKnow, datas):
 * nesses a ordem natural é a cronológica, não a do maior valor. */
const CAMPO_DE_TEMPO = /(_month|_mes|_year|_ano|_yearmonth|_quarter|_trimestre|_week|_semana|_day|_dia|^dt_|^data)/i;
const VALOR_DE_TEMPO = /^\d{4}(-\d{2}){0,2}([T ].*)?$|^\d{2}\/\d{2}\/\d{4}$/;

export function categoriaDeTempo(chave: string, valores: unknown[]): boolean {
  if (CAMPO_DE_TEMPO.test(chave)) return true;
  const preenchidos = valores.filter((v) => v !== null && v !== undefined && v !== "");
  return preenchidos.length > 0 && preenchidos.every((v) => VALOR_DE_TEMPO.test(String(v)));
}

const PALAVRAS_MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e", "em", "na", "no", "nas", "nos", "a", "o", "p/", "com", "para", "por"]);

/** "ALA LAURO MAGALHAES" -> "Ala Lauro Magalhaes". Siglas curtas (SUS, UTI, RG1, II)
 * e palavras com número ficam como estão; texto que já tem minúscula não é mexido. */
export function capitalizar(texto: string): string {
  if (!/[A-ZÀ-Ý]/.test(texto) || texto !== texto.toUpperCase()) return texto;
  return texto
    .split(/(\s+|-|\/|\()/)
    .map((parte, indice) => {
      if (!/[A-ZÀ-Ý]/.test(parte)) return parte;
      const minuscula = parte.toLowerCase();
      if (indice > 0 && PALAVRAS_MINUSCULAS.has(minuscula)) return minuscula;
      if (parte.length <= 3 || /\d/.test(parte)) return parte;
      return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
    })
    .join("");
}

/** Palavras iniciais repetidas em todos os rótulos ("INTERNACAO …", "ALA …") —
 * removidas porque não ajudam a distinguir as categorias. */
export function prefixoComum(rotulos: string[]): string {
  const validos = rotulos.filter((r) => r && r !== "—");
  if (validos.length < 3) return "";
  const palavras = validos.map((r) => r.split(/\s+/));
  let comum = 0;
  while (palavras.every((p) => p.length > comum + 1 && p[comum].toUpperCase() === palavras[0][comum].toUpperCase())) comum += 1;
  return comum ? palavras[0].slice(0, comum).join(" ") + " " : "";
}

export type LinhaGrafico = { [chave: string]: string | number | boolean | null | undefined; __rotulo: string; __original: string; __outros?: boolean };

export type DadosPreparados = {
  linhas: LinhaGrafico[];
  /** Soma da primeira medida (base do percentual) — o total do banco, quando veio. */
  total: number;
  /** Categorias do resultado (contadas no banco, quando veio a contagem). */
  totalCategorias: number;
  /** Quantas ficaram de fora (dentro de "Outros" ou simplesmente não exibidas). */
  omitidas: number;
  prefixoRemovido: string;
  /** Havia mais categorias, mas o "Outros" não dá para calcular certo (medida não
   * aditiva, ou sem o total do banco): o gráfico só avisa. */
  outrosIndisponivel?: boolean;
};

/** O que o banco disse sobre o resultado inteiro (não só as linhas que vieram). */
export type ContextoDoResultado = {
  /** Total geral de cada medida (GROUPING SETS), quando pedido. */
  totalGeral?: Record<string, unknown> | null;
  /** Medidas aditivas (Soma, Contagem): o "Outros" sai de total − exibidas. */
  aditivas?: string[];
  /** Total de categorias no banco (antes do corte da prévia). */
  totalCategorias?: number;
  /** Categoria é período (data no Eixo): datas são contínuas, nunca vira "Outros". */
  periodo?: boolean;
};

/** Ordena, corta na quantidade pedida e junta o resto em "Outros" — o mesmo para
 * barra, linha, rosca e cartões, para a prévia e o card do painel mostrarem a mesma
 * coisa. "manual" segue "ordemManual" (rótulos originais); o que não está na lista vai
 * para o fim, na ordem da consulta. O "Outros" é o total do banco menos as categorias
 * exibidas — nunca a soma só das linhas que vieram na prévia. */
export function prepararDados(
  rows: PreviewRow[],
  categoria: string,
  medidas: string[],
  tipo: VisualizationType,
  ajustes: AjustesGrafico,
  rotular: (chave: string, valor: unknown) => string,
  ordemManual?: string[],
  contexto?: ContextoDoResultado,
): DadosPreparados {
  const medida = medidas[0];
  const periodo = Boolean(contexto?.periodo);
  const numero = (valor: unknown) => (typeof valor === "number" && Number.isFinite(valor) ? valor : 0);
  const originais = rows.map((row) => rotular(categoria, row[categoria]));
  const prefixo = ajustes.simplificarNomes && tipo !== "line" && !periodo ? prefixoComum(originais) : "";
  let linhas: LinhaGrafico[] = rows.map((row, i) => {
    let rotulo = originais[i];
    if (prefixo && rotulo.toUpperCase().startsWith(prefixo.toUpperCase())) rotulo = rotulo.slice(prefixo.length);
    if (ajustes.simplificarNomes && !periodo) rotulo = capitalizar(rotulo);
    return { ...row, __rotulo: rotulo, __original: originais[i] };
  });
  if (tipo === "donut") linhas = linhas.filter((l) => numero(l[medida]) > 0);
  const aditiva = (m: string) => Boolean(contexto?.aditivas?.includes(m));
  const totalDoBanco = (m: string) => {
    const valor = contexto?.totalGeral?.[m];
    return aditiva(m) && typeof valor === "number" && Number.isFinite(valor) ? valor : null;
  };
  const total = totalDoBanco(medida) ?? linhas.reduce((soma, l) => soma + numero(l[medida]), 0);

  const tempo = periodo || tipo === "line" || categoriaDeTempo(categoria, rows.map((r) => r[categoria]));
  const ordem = tipo === "donut" ? "maior" : tipo === "line" ? "original" : ajustes.ordem === "auto" ? (tempo ? "original" : "maior") : ajustes.ordem;
  if (ordem === "maior") linhas.sort((a, b) => numero(b[medida]) - numero(a[medida]));
  else if (ordem === "menor") linhas.sort((a, b) => numero(a[medida]) - numero(b[medida]));
  else if (ordem === "nome") linhas.sort((a, b) => a.__rotulo.localeCompare(b.__rotulo, "pt-BR", { numeric: true }));
  else if (ordem === "manual" && ordemManual?.length) {
    const posicao = new Map(ordemManual.map((nome, indice) => [nome, indice]));
    const fim = ordemManual.length;
    linhas = linhas
      .map((linha, indice) => ({ linha, indice }))
      .sort((a, b) => (posicao.get(a.linha.__original) ?? fim + a.indice) - (posicao.get(b.linha.__original) ?? fim + b.indice))
      .map((item) => item.linha);
  }

  // Categorias no banco (pode ser mais do que as linhas que vieram na prévia).
  const totalCategorias = Math.max(linhas.length, contexto?.totalCategorias ?? 0);
  const foraDaPrevia = totalCategorias - linhas.length;
  // Data no Eixo: nunca vira "Outros" (datas são contínuas). O corte do limite vem do
  // banco (os N mais recentes ou os N de maior valor); aqui só garante que os períodos
  // vazios preenchidos ("Mostrar itens sem dados") não passem do limite.
  if (periodo) {
    const limitePeriodos = limiteEfetivo(ajustes);
    if (limitePeriodos && linhas.length > limitePeriodos) linhas = ordem === "maior" || ordem === "menor" ? linhas.slice(0, limitePeriodos) : linhas.slice(-limitePeriodos);
    return { linhas, total, totalCategorias, omitidas: Math.max(0, totalCategorias - linhas.length), prefixoRemovido: prefixo };
  }
  // Rosca sem quantidade escolhida: acima de 6 fatias, as 5 maiores + "Outros".
  const limite = limiteEfetivo(ajustes) || (tipo === "donut" && totalCategorias > 6 ? 5 : 0);
  if (!limite || totalCategorias <= limite) return { linhas, total, totalCategorias, omitidas: foraDaPrevia, prefixoRemovido: prefixo };

  if (tipo === "line") {
    // Linha do tempo: os últimos N pontos (juntar períodos em "Outros" não faz sentido).
    return { linhas: linhas.slice(-limite), total, totalCategorias, omitidas: totalCategorias - Math.min(limite, linhas.length), prefixoRemovido: prefixo };
  }
  const agrupar = ajustes.agruparOutros || tipo === "donut";
  const mantidas = linhas.slice(0, limite);
  const resto = linhas.slice(mantidas.length);
  const restantes = totalCategorias - mantidas.length;
  if (!agrupar || restantes <= 0) return { linhas: mantidas, total, totalCategorias, omitidas: restantes, prefixoRemovido: prefixo };
  // "Outros" certo: total do banco − exibidas (medida aditiva). Sem contexto (chamada
  // antiga) e com todas as categorias em mãos, a soma do resto ainda é o valor certo.
  const completo = foraDaPrevia <= 0;
  const valores: Record<string, number> = {};
  for (const m of medidas) {
    const doBanco = totalDoBanco(m);
    const exibidas = mantidas.reduce((soma, l) => soma + numero(l[m]), 0);
    if (doBanco !== null) valores[m] = doBanco - exibidas;
    else if (completo && (!contexto || aditiva(m))) valores[m] = resto.reduce((soma, l) => soma + numero(l[m]), 0);
    else return { linhas: mantidas, total, totalCategorias, omitidas: restantes, prefixoRemovido: prefixo, outrosIndisponivel: true };
  }
  const outros: LinhaGrafico = { __rotulo: "Outros (" + restantes.toLocaleString("pt-BR") + ")", __original: "Outros (" + restantes.toLocaleString("pt-BR") + " categorias)", __outros: true, [categoria]: null, ...valores };
  return { linhas: [...mantidas, outros], total, totalCategorias, omitidas: restantes, prefixoRemovido: prefixo };
}

/** Texto do rótulo de dado conforme o conteúdo escolhido (valor, % ou ambos). */
export function textoRotulo(valor: unknown, total: number, conteudo: AjustesGrafico["conteudoRotulo"], formatar: (v: unknown) => string): string {
  const pct = typeof valor === "number" && total ? (valor / total).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 }) : "";
  if (conteudo === "percentual") return pct || formatar(valor);
  if (conteudo === "ambos" && pct) return formatar(valor) + " · " + pct;
  return formatar(valor);
}
