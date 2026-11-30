import { useEffect, useState, type CSSProperties, type ReactElement } from "react";

import type { EstiloEixoCategorias, EstiloEixoValores, EstiloRotulosDados, TituloEixo } from "./types";
import { useApresentacao } from "./apresentacao/contexto";

/**
 * Eixos e rótulos dos gráficos de barras/colunas, no estilo do Formatar do Power BI:
 * - Eixo de categorias: a área dos nomes acompanha o nome mais longo (até 40% do visual,
 *   ou largura fixa), nunca corta pela borda; quando não cabe, quebra em 2–3 linhas,
 *   encurta no FIM com "…" ou mostra completo. Nome inteiro no tooltip (<title>).
 * - Eixo de valores: fonte, cor, mínimo/máximo e linhas de grade.
 * - Rótulos de dados: fonte, tamanho, cor, posição e fundo.
 * Usado pelo Studio (edição, Apresentação, PDF) e pelos painéis publicados — a mesma
 * conta nos dois, pra ficar igual em todo lugar.
 */

const FONTE_BASE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function fonteCss(familia?: string): string {
  return familia ? `"${familia}", ${FONTE_BASE}` : FONTE_BASE;
}

let tela: HTMLCanvasElement | null = null;

/** Largura real do texto (px) na fonte escolhida — canvas, sem tocar no DOM do gráfico. */
export function medirTexto(texto: string, tamanho: number, familia?: string, negrito = false, italico = false): number {
  const estimativa = texto.length * tamanho * 0.6;
  if (typeof document === "undefined") return estimativa;
  tela ??= document.createElement("canvas");
  const ctx = tela.getContext("2d");
  if (!ctx) return estimativa;
  ctx.font = `${italico ? "italic " : ""}${negrito ? 700 : 400} ${tamanho}px ${fonteCss(familia)}`;
  return ctx.measureText(texto).width;
}

type Medir = (texto: string) => number;

/**
 * Barras horizontais: o Recharts já afasta o nome 8 px da linha do eixo (tickSize 6 +
 * tickMargin 2) e o TickCategoria afasta mais 6. A área dos nomes reserva isso + 2 px de
 * folga — antes reservava 12 e o nome mais longo saía 2–3 px pela borda esquerda.
 */
const FOLGA_NOMES = 16;

/** Encurta no fim com "…" até caber (nunca corta o começo do nome). */
export function encurtarNoFim(texto: string, largura: number, medir: Medir): string {
  if (medir(texto) <= largura) return texto;
  let menor = 0;
  let maior = texto.length;
  while (menor < maior) {
    const meio = Math.ceil((menor + maior) / 2);
    if (medir(texto.slice(0, meio).trimEnd() + "…") <= largura) menor = meio;
    else maior = meio - 1;
  }
  return menor > 0 ? texto.slice(0, menor).trimEnd() + "…" : "…";
}

/** Quebra por palavras em até `maxLinhas`; se ainda sobrar texto, a última linha encurta no fim. */
export function quebrarEmLinhas(texto: string, largura: number, maxLinhas: number, medir: Medir): string[] {
  const palavras = texto.split(/\s+/).filter(Boolean);
  if (!palavras.length) return [""];
  const linhas: string[] = [];
  let atual = "";
  for (let i = 0; i < palavras.length; i += 1) {
    const tentativa = atual ? atual + " " + palavras[i] : palavras[i];
    if (!atual || medir(tentativa) <= largura) {
      atual = tentativa;
      continue;
    }
    linhas.push(atual);
    if (linhas.length === maxLinhas - 1) {
      atual = palavras.slice(i).join(" ");
      break;
    }
    atual = palavras[i];
  }
  if (atual) linhas.push(atual);
  return linhas.map((linha) => encurtarNoFim(linha, largura, medir));
}

/** Largura (px) do elemento, acompanhando redimensionamento (card, tela cheia, impressão). */
export function useLarguraElemento<T extends HTMLElement = HTMLDivElement>() {
  // Modo apresentação: o painel é escalado com transform — a medida na tela é dividida
  // pela escala para planejar os eixos no tamanho de desenho (fora dela a escala é 1).
  const { escala } = useApresentacao();
  const [elemento, setElemento] = useState<T | null>(null);
  const [largura, setLargura] = useState(0);
  useEffect(() => {
    if (!elemento) return;
    const medir = () => setLargura(elemento.getBoundingClientRect().width / (escala || 1));
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [elemento, escala]);
  return [setElemento, largura] as const;
}

export type PlanoTitulo = { texto: string; tamanho: number; estilo: CSSProperties } | null;

function planejarTitulo(titulo: TituloEixo | undefined, padrao: string, corPadrao: string): PlanoTitulo {
  if (!titulo?.mostrar) return null;
  const texto = (titulo.texto ?? "").trim() || padrao;
  if (!texto) return null;
  const tamanho = titulo.tamanho ?? 11;
  return {
    texto,
    tamanho,
    estilo: { fill: titulo.cor ?? corPadrao, fontSize: tamanho, fontFamily: fonteCss(titulo.fonte), fontWeight: 600, textAnchor: "middle" },
  };
}

export type PlanoCategorias = {
  mostrar: boolean;
  /** Largura do eixo Y (barras horizontais) ou altura do eixo X (colunas), com o título. */
  espaco: number;
  /** Largura útil do texto de cada nome. */
  larguraTexto: number;
  linhas: (texto: string) => string[];
  tamanho: number;
  familia?: string;
  cor: string;
  negrito: boolean;
  italico: boolean;
  alinhamento: "esquerda" | "direita";
  alturaLinha: number;
  /** Colunas com "Mostrar completo" que não cabem: nome girado. */
  angulo: number;
  /** Colunas: quanto o 1º nome avança à esquerda do centro da 1ª categoria (margem para não cortar). */
  folgaInicio: number;
  titulo: PlanoTitulo;
};

/** Datas "dd/mm/aaaa" (ou "dd/mm/aa") todas do mesmo ano: devolve quem tira o ano. */
function encurtadorDeDatas(rotulos: string[]): ((texto: string) => string) | null {
  const padrao = /^(\d{2}\/\d{2})\/(\d{2}|\d{4})$/;
  if (rotulos.length === 0) return null;
  const anos = new Set<string>();
  for (const rotulo of rotulos) {
    const achado = padrao.exec(rotulo.trim());
    if (!achado) return null;
    anos.add(achado[2]);
  }
  if (anos.size !== 1) return null;
  return (texto) => padrao.exec(texto.trim())?.[1] ?? texto;
}

export function planejarEixoCategorias({
  rotulos,
  estilo,
  larguraVisual,
  horizontal,
  corPadrao,
  tituloPadrao = "",
  larguraColuna,
  encurtarDatas = false,
}: {
  rotulos: string[];
  estilo?: EstiloEixoCategorias;
  larguraVisual: number;
  horizontal: boolean;
  corPadrao: string;
  tituloPadrao?: string;
  /** Colunas com barra de rolagem: largura fixa de cada categoria. */
  larguraColuna?: number;
  /** Modo apresentação: datas do mesmo ano sem o ano, antes de inclinar o rótulo. */
  encurtarDatas?: boolean;
}): PlanoCategorias {
  const e = estilo ?? {};
  const tamanho = e.tamanho ?? 13;
  const negrito = Boolean(e.negrito);
  const italico = Boolean(e.italico);
  const medir: Medir = (texto) => medirTexto(texto, tamanho, e.fonte, negrito, italico);
  const modo = e.quandoNaoCouber ?? "quebrar";
  const maxLinhas = modo === "quebrar" ? Math.min(3, Math.max(2, e.maxLinhas ?? 2)) : 1;
  const alturaLinha = Math.round(tamanho * 1.25);
  const mostrar = e.mostrar !== false;
  const titulo = planejarTitulo(e.titulo, tituloPadrao, corPadrao);
  const espacoTitulo = titulo ? titulo.tamanho + 10 : 0;
  const base = larguraVisual > 0 ? larguraVisual : 600;
  const maior = rotulos.reduce((maximo, rotulo) => Math.max(maximo, medir(rotulo)), 0);
  const comum = {
    mostrar,
    tamanho,
    familia: e.fonte,
    cor: e.cor ?? corPadrao,
    negrito,
    italico,
    alinhamento: e.alinhamento ?? ("direita" as const),
    alturaLinha,
    titulo,
  };

  if (horizontal) {
    let largura: number;
    if (typeof e.largura === "number" && e.largura > 0) {
      largura = e.larguraUnidade === "%" ? (base * Math.min(e.largura, 90)) / 100 : e.largura;
    } else {
      // Automática: o nome mais longo, até 40% do visual (60% em "Mostrar completo").
      largura = Math.min(maior + FOLGA_NOMES, base * (modo === "completo" ? 0.6 : 0.4));
    }
    largura = Math.max(30, Math.round(largura));
    const util = Math.max(16, largura - FOLGA_NOMES);
    const linhas = (texto: string) => (modo === "quebrar" ? quebrarEmLinhas(texto, util, maxLinhas, medir) : [encurtarNoFim(texto, util, medir)]);
    return { ...comum, angulo: 0, folgaInicio: 0, larguraTexto: util, linhas, espaco: (mostrar ? largura : 0) + espacoTitulo };
  }

  const coluna = Math.max(24, larguraColuna ?? (base - 70) / Math.max(1, rotulos.length));
  const util = Math.max(16, coluna - 6);
  if (modo === "completo" && maior > util) {
    // Apresentação: tenta o rótulo na horizontal com a data curta; só inclina se não couber.
    const curto = encurtarDatas ? encurtadorDeDatas(rotulos) : null;
    if (curto) {
      const maiorCurto = rotulos.reduce((maximo, rotulo) => Math.max(maximo, medir(curto(rotulo))), 0);
      if (maiorCurto <= util) {
        return { ...comum, angulo: 0, folgaInicio: rotulos.length ? medir(curto(rotulos[0])) / 2 : 0, larguraTexto: util, linhas: (texto: string) => [curto(texto)], espaco: (mostrar ? alturaLinha + 12 : 0) + espacoTitulo };
      }
    }
    const angulo = typeof e.angulo === "number" && e.angulo < 0 && e.angulo >= -90 ? e.angulo : -35;
    const altura = Math.min(180, Math.round(maior * Math.sin((-angulo * Math.PI) / 180) + tamanho + 12));
    // Nome girado e ancorado no fim: avança à esquerda ~largura × cos(ângulo) (+ meia altura da letra).
    const folgaInicio = rotulos.length ? medir(rotulos[0]) * Math.cos((-angulo * Math.PI) / 180) + tamanho / 2 : 0;
    return { ...comum, angulo, folgaInicio, larguraTexto: maior, linhas: (texto: string) => [texto], espaco: (mostrar ? altura : 0) + espacoTitulo };
  }
  const linhas = (texto: string) => (modo === "quebrar" ? quebrarEmLinhas(texto, util, maxLinhas, medir) : [encurtarNoFim(texto, util, medir)]);
  const usadas = modo === "quebrar" ? rotulos.reduce((maximo, rotulo) => Math.max(maximo, linhas(rotulo).length), 1) : 1;
  const folgaInicio = rotulos.length ? Math.max(0, ...linhas(rotulos[0]).map(medir)) / 2 : 0;
  return { ...comum, angulo: 0, folgaInicio, larguraTexto: util, linhas, espaco: (mostrar ? usadas * alturaLinha + 12 : 0) + espacoTitulo };
}

/** Nome da categoria no eixo (tick do Recharts): linhas, alinhamento e nome inteiro no tooltip. */
export function TickCategoria({
  x = 0,
  y = 0,
  payload,
  plano,
  horizontal,
  nomeCompleto,
}: {
  x?: number | string;
  y?: number | string;
  payload?: { value?: unknown };
  plano: PlanoCategorias;
  horizontal: boolean;
  nomeCompleto?: (texto: string) => string;
}): ReactElement {
  const px = Number(x) || 0;
  const py = Number(y) || 0;
  const texto = String(payload?.value ?? "");
  const completo = nomeCompleto ? nomeCompleto(texto) : texto;
  const linhas = plano.linhas(texto);
  const estilo: CSSProperties = {
    fontFamily: fonteCss(plano.familia),
    fontWeight: plano.negrito ? 700 : 400,
    fontStyle: plano.italico ? "italic" : "normal",
  };
  if (horizontal) {
    const esquerda = plano.alinhamento === "esquerda";
    const tx = esquerda ? px - plano.larguraTexto - 6 : px - 6;
    const ty = py - ((linhas.length - 1) * plano.alturaLinha) / 2 + plano.tamanho * 0.35;
    return (
      <text x={tx} y={ty} textAnchor={esquerda ? "start" : "end"} fontSize={plano.tamanho} fill={plano.cor} style={estilo}>
        <title>{completo}</title>
        {linhas.map((linha, indice) => (
          <tspan key={indice} x={tx} dy={indice === 0 ? 0 : plano.alturaLinha}>
            {linha}
          </tspan>
        ))}
      </text>
    );
  }
  if (plano.angulo) {
    return (
      <text x={px} y={py + 10} textAnchor="end" fontSize={plano.tamanho} fill={plano.cor} style={estilo} transform={`rotate(${plano.angulo}, ${px}, ${py + 10})`}>
        <title>{completo}</title>
        {linhas[0]}
      </text>
    );
  }
  const ty = py + 4 + plano.tamanho;
  return (
    <text x={px} y={ty} textAnchor="middle" fontSize={plano.tamanho} fill={plano.cor} style={estilo}>
      <title>{completo}</title>
      {linhas.map((linha, indice) => (
        <tspan key={indice} x={px} dy={indice === 0 ? 0 : plano.alturaLinha}>
          {linha}
        </tspan>
      ))}
    </text>
  );
}

export type PlanoValores = {
  mostrar: boolean;
  tick: { fontSize: number; fill: string; fontFamily: string };
  dominio: [number | ((valor: number) => number), number | "auto"];
  /** Mínimo/máximo fixos: corta o que passar (allowDataOverflow). */
  corta: boolean;
  grade: boolean;
  corGrade: string;
  tracejado?: string;
  titulo: PlanoTitulo;
};

export function planejarEixoValores(estilo: EstiloEixoValores | undefined, corPadrao: string, corGrade: string, tituloPadrao = ""): PlanoValores {
  const e = estilo ?? {};
  return {
    mostrar: e.mostrar !== false,
    tick: { fontSize: e.tamanho ?? 13, fill: e.cor ?? corPadrao, fontFamily: fonteCss(e.fonte) },
    dominio: [typeof e.minimo === "number" ? e.minimo : (minimo: number) => Math.min(0, minimo), typeof e.maximo === "number" ? e.maximo : "auto"],
    corta: typeof e.minimo === "number" || typeof e.maximo === "number",
    grade: e.grade !== false,
    corGrade: e.corGrade ?? corGrade,
    tracejado: e.estiloGrade === "tracejado" ? "4 4" : e.estiloGrade === "pontilhado" ? "1 3" : undefined,
    titulo: planejarTitulo(e.titulo, tituloPadrao, corPadrao),
  };
}

/** Conteúdo do LabelList das barras: posição (fora / dentro no fim / centro), fonte, cor e fundo. */
export function criarRotuloDeDado({
  formatar,
  horizontal,
  posicao,
  estilo,
  corFora,
  corBarra,
  deslocamento = 0,
}: {
  formatar: (valor: unknown) => string;
  horizontal: boolean;
  posicao: "fora" | "dentro" | "centro";
  estilo?: EstiloRotulosDados;
  corFora: string;
  corBarra: string;
  deslocamento?: number;
}) {
  const tamanho = estilo?.tamanho ?? 12;
  const dentro = posicao !== "fora";
  const cor = estilo?.cor ?? (dentro ? "#ffffff" : corFora);
  const peso = estilo?.negrito ? 700 : dentro ? 600 : 400;
  const contorno = dentro && !estilo?.fundo && !estilo?.cor;
  return function RotuloDeDado(props: unknown): ReactElement {
    const p = (props ?? {}) as { x?: number | string; y?: number | string; width?: number | string; height?: number | string; value?: unknown };
    if (p.value === null || p.value === undefined || p.value === "") return <g />;
    const texto = formatar(p.value);
    if (!texto) return <g />;
    const x = Number(p.x) || 0;
    const y = Number(p.y) || 0;
    const w = Number(p.width) || 0;
    const h = Number(p.height) || 0;
    let tx: number;
    let ty: number;
    let ancora: "start" | "middle" | "end";
    if (horizontal) {
      ty = y + h / 2;
      if (posicao === "fora") {
        tx = x + w + 6 + deslocamento;
        ancora = "start";
      } else if (posicao === "centro") {
        tx = x + w / 2;
        ancora = "middle";
      } else {
        tx = x + w - 6;
        ancora = "end";
      }
    } else {
      tx = x + w / 2;
      ancora = "middle";
      ty = posicao === "fora" ? y - 6 - tamanho / 2 - deslocamento : posicao === "centro" ? y + h / 2 : y + 6 + tamanho / 2;
    }
    const largura = medirTexto(texto, tamanho, estilo?.fonte, peso >= 600, Boolean(estilo?.italico));
    const rx = ancora === "start" ? tx : ancora === "end" ? tx - largura : tx - largura / 2;
    return (
      <g pointerEvents="none">
        {estilo?.fundo && <rect x={rx - 3} y={ty - tamanho / 2 - 3} width={largura + 6} height={tamanho + 6} rx={3} fill={estilo.fundo} />}
        <text
          x={tx}
          y={ty}
          dy="0.35em"
          textAnchor={ancora}
          fontSize={tamanho}
          fontWeight={peso}
          fontStyle={estilo?.italico ? "italic" : undefined}
          fontFamily={fonteCss(estilo?.fonte)}
          fill={cor}
          {...(contorno ? { stroke: corBarra, strokeWidth: 3, paintOrder: "stroke" } : {})}
        >
          {texto}
        </text>
      </g>
    );
  };
}
