/**
 * Tamanho de fonte que cabe numa caixa, medindo o texto de verdade (canvas) em vez de
 * estimar por caractere: "3.116,18" e "107,8 min" cabem sem corte em qualquer card.
 * A medida da caixa vem de ResizeObserver (KpiVisual/CartoesCategoria).
 */

let contexto: CanvasRenderingContext2D | null | undefined;
const cache = new Map<string, number>();

/** Largura do texto com fonte de 1 px (multiplicar pelo tamanho desejado). */
export function larguraPorPixel(texto: string, peso: number | string, familia: string): number {
  const chave = peso + "|" + familia + "|" + texto;
  const guardada = cache.get(chave);
  if (guardada !== undefined) return guardada;
  if (contexto === undefined) {
    contexto = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  }
  let largura: number;
  if (contexto) {
    // Mede em 100 px (mais preciso) e divide.
    contexto.font = peso + " 100px " + familia;
    largura = contexto.measureText(texto).width / 100;
  } else {
    largura = texto.length * 0.62;
  }
  // Folga de 4%: kerning/tabular-nums e arredondamento do navegador.
  largura = Math.max(0.3, largura * 1.04);
  if (cache.size > 500) cache.clear();
  cache.set(chave, largura);
  return largura;
}

/** Fonte (família) em uso num elemento, para medir com a mesma fonte da tela. */
export function familiaDoElemento(el: Element | null): string {
  if (!el || typeof getComputedStyle === "undefined") return "sans-serif";
  return getComputedStyle(el).fontFamily || "sans-serif";
}

/**
 * Maior tamanho (px) em que todos os "textos" cabem em "largura" × "altura"
 * (uma linha, altura de linha "alturaLinha"). "maximo" vem da fonte definida à mão em
 * "Formatar visual": vale como teto, mas o texto ainda encolhe se não couber.
 */
export function tamanhoQueCabe(opcoes: {
  textos: readonly string[];
  largura: number;
  altura: number;
  peso: number | string;
  familia: string;
  maximo?: number;
  minimo?: number;
  alturaLinha?: number;
}): number {
  const { textos, largura, altura, peso, familia } = opcoes;
  const minimo = opcoes.minimo ?? 9;
  const maximo = opcoes.maximo && opcoes.maximo > 0 ? opcoes.maximo : 160;
  if (largura <= 0 || altura <= 0) return minimo;
  const maiorPorPixel = Math.max(0.3, ...textos.map((texto) => larguraPorPixel(texto || "—", peso, familia)));
  const pelaLargura = largura / maiorPorPixel;
  const pelaAltura = altura / (opcoes.alturaLinha ?? 1.12);
  return Math.max(minimo, Math.floor(Math.min(maximo, pelaLargura, pelaAltura)));
}
