/**
 * Página fixa (Disposição "Fixo") no estilo Power BI: cada card tem posição livre em
 * pixels da página (x, y, largura, altura) e camada (z). Sem compactação: nenhum card
 * sobe, desce ou é empurrado sozinho, e a sobreposição é permitida.
 *
 * Compatibilidade: painéis salvos antes disso só têm x/y/w/h em unidades do grid
 * antigo (12 colunas, linha de 36 px, margem de 16 px — o mesmo cálculo do
 * react-grid-layout no editor). "caixaDoTile" converte com a MESMA conta do grid, então
 * todo painel existente abre exatamente onde estava. Ao mexer num card, ele ganha
 * "pagina" (pixels) e o x/y/w/h do grid é recalculado (aproximado) para o modo livre e
 * para versões antigas do visualizador continuarem funcionando.
 */

export type CaixaPx = { x: number; y: number; w: number; h: number };
export type CaixaGrid = { x: number; y: number; w: number; h: number };
export type Bordas = { n?: boolean; s?: boolean; l?: boolean; o?: boolean };
export type Guia = { orientacao: "v" | "h"; pos: number; de: number; ate: number };

/** Grid do editor no modo responsivo / painéis antigos (gridConfig do GridLayout). */
export const GRADE_LEGADA = { colunas: 12, alturaLinha: 36, margem: 16 } as const;
/** Menor card possível na página (px). */
export const MINIMO_CARD = { w: 60, h: 40 } as const;
/** Distância (px da página) em que uma borda/centro "gruda" numa guia. */
export const LIMIAR_GUIA = 6;

function larguraColuna(larguraPagina: number): number {
  const { colunas, margem } = GRADE_LEGADA;
  return (larguraPagina - margem * (colunas - 1) - margem * 2) / colunas;
}

function limitar(valor: number, minimo: number, maximo: number): number {
  return Math.min(Math.max(valor, minimo), Math.max(minimo, maximo));
}

/** Grid antigo → pixels da página (mesma conta do react-grid-layout: containerPadding = margem). */
export function pxDoGrid(c: CaixaGrid, larguraPagina: number): CaixaPx {
  const col = larguraColuna(larguraPagina);
  const { alturaLinha, margem } = GRADE_LEGADA;
  return {
    x: Math.round((col + margem) * c.x + margem),
    y: Math.round((alturaLinha + margem) * c.y + margem),
    w: Math.round(col * c.w + Math.max(0, c.w - 1) * margem),
    h: Math.round(alturaLinha * c.h + Math.max(0, c.h - 1) * margem),
  };
}

/** Pixels da página → grid antigo (aproximado), para o modo livre e visualizadores antigos. */
export function gridDoPx(p: CaixaPx, larguraPagina: number): CaixaGrid {
  const col = larguraColuna(larguraPagina);
  const { colunas, alturaLinha, margem } = GRADE_LEGADA;
  const passoX = col + margem;
  const passoY = alturaLinha + margem;
  const w = limitar(Math.round((p.w + margem) / passoX), 1, colunas);
  const x = limitar(Math.round((p.x - margem) / passoX), 0, colunas - w);
  const h = Math.max(1, Math.round((p.h + margem) / passoY));
  const y = Math.max(0, Math.round((p.y - margem) / passoY));
  return { x, y, w, h };
}

/** "pagina" salvo no tile → caixa válida (ou undefined se faltar algo). */
export function lerCaixaPx(bruto: unknown): CaixaPx | undefined {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return undefined;
  const c = bruto as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : NaN);
  const caixa = { x: n(c.x), y: n(c.y), w: n(c.w), h: n(c.h) };
  if ([caixa.x, caixa.y, caixa.w, caixa.h].some((v) => Number.isNaN(v)) || caixa.w <= 0 || caixa.h <= 0) return undefined;
  return caixa;
}

/** Camada salva (inteiro) ou undefined. */
export function lerCamada(bruto: unknown): number | undefined {
  return typeof bruto === "number" && Number.isFinite(bruto) ? Math.round(bruto) : undefined;
}

type TileComPosicao = { x?: number | null; y?: number | null; w?: number | null; h?: number | null; pagina?: unknown };

/** Onde o card fica na página fixa: "pagina" se houver, senão a conversão exata do grid. */
export function caixaDoTile(tile: TileComPosicao, larguraPagina: number): CaixaPx {
  const salva = lerCaixaPx(tile.pagina);
  if (salva) return salva;
  const num = (v: number | null | undefined, padrao: number) => (typeof v === "number" && Number.isFinite(v) ? v : padrao);
  return pxDoGrid({ x: num(tile.x, 0), y: num(tile.y, 0), w: num(tile.w, 4), h: num(tile.h, 3) }, larguraPagina);
}

/** Mantém o card inteiro dentro da página e com o tamanho mínimo. */
export function limitarNaPagina(c: CaixaPx, largura: number, altura: number): CaixaPx {
  const w = limitar(Math.round(c.w), Math.min(MINIMO_CARD.w, largura), largura);
  const h = limitar(Math.round(c.h), Math.min(MINIMO_CARD.h, altura), altura);
  return { x: limitar(Math.round(c.x), 0, largura - w), y: limitar(Math.round(c.y), 0, altura - h), w, h };
}

/** Altura total desenhada: a página, ou mais se algum card antigo passar do fim. */
export function alturaDoConteudo(caixas: readonly CaixaPx[], alturaPagina: number): number {
  return caixas.reduce((maior, c) => Math.max(maior, c.y + c.h), alturaPagina);
}

// ---------------------------------------------------------------------------
// Guias inteligentes e grade
// ---------------------------------------------------------------------------

type Linha = { pos: number; de: number; ate: number };

function linhasVerticais(outras: readonly CaixaPx[], largura: number, altura: number): Linha[] {
  const linhas: Linha[] = [
    { pos: 0, de: 0, ate: altura },
    { pos: Math.round(largura / 2), de: 0, ate: altura },
    { pos: largura, de: 0, ate: altura },
  ];
  for (const o of outras) {
    for (const pos of [o.x, Math.round(o.x + o.w / 2), o.x + o.w]) linhas.push({ pos, de: o.y, ate: o.y + o.h });
  }
  return linhas;
}

function linhasHorizontais(outras: readonly CaixaPx[], largura: number, altura: number): Linha[] {
  const linhas: Linha[] = [
    { pos: 0, de: 0, ate: largura },
    { pos: Math.round(altura / 2), de: 0, ate: largura },
    { pos: altura, de: 0, ate: largura },
  ];
  for (const o of outras) {
    for (const pos of [o.y, Math.round(o.y + o.h / 2), o.y + o.h]) linhas.push({ pos, de: o.x, ate: o.x + o.w });
  }
  return linhas;
}

/** Menor ajuste que encosta algum dos "pontos" numa linha (dentro do limiar). */
function melhorAjuste(pontos: readonly number[], linhas: readonly Linha[], limiar: number): number | null {
  let melhor: number | null = null;
  for (const ponto of pontos) {
    for (const linha of linhas) {
      const delta = linha.pos - ponto;
      if (Math.abs(delta) <= limiar && (melhor === null || Math.abs(delta) < Math.abs(melhor))) melhor = delta;
    }
  }
  return melhor;
}

/** Guias a desenhar: linhas que coincidem com algum ponto da caixa já ajustada. */
function guiasQueBatem(orientacao: "v" | "h", pontos: readonly number[], linhas: readonly Linha[], deCaixa: number, ateCaixa: number): Guia[] {
  const guias = new Map<number, Guia>();
  for (const linha of linhas) {
    if (!pontos.some((p) => Math.abs(p - linha.pos) < 0.5)) continue;
    const atual = guias.get(linha.pos);
    const de = Math.min(linha.de, deCaixa, atual?.de ?? Infinity);
    const ate = Math.max(linha.ate, ateCaixa, atual?.ate ?? -Infinity);
    guias.set(linha.pos, { orientacao, pos: linha.pos, de, ate });
  }
  return [...guias.values()];
}

export type OpcoesEncaixe = {
  largura: number;
  altura: number;
  /** Grade de encaixe em px (0/undefined = desligada). */
  grade?: number;
  /** Guias inteligentes ligadas (padrão: sim). */
  guias?: boolean;
  limiar?: number;
};

function naGrade(valor: number, grade?: number): number {
  return grade && grade > 1 ? Math.round(valor / grade) * grade : Math.round(valor);
}

/** Arraste: encaixa bordas/centro do card nas guias (outros cards e página) ou na grade. */
export function encaixarMovimento(caixa: CaixaPx, outras: readonly CaixaPx[], op: OpcoesEncaixe): { caixa: CaixaPx; guias: Guia[] } {
  const limiar = op.limiar ?? LIMIAR_GUIA;
  let c = limitarNaPagina(caixa, op.largura, op.altura);
  const verticais = op.guias === false ? [] : linhasVerticais(outras, op.largura, op.altura);
  const horizontais = op.guias === false ? [] : linhasHorizontais(outras, op.largura, op.altura);
  const dx = melhorAjuste([c.x, c.x + c.w / 2, c.x + c.w], verticais, limiar);
  const dy = melhorAjuste([c.y, c.y + c.h / 2, c.y + c.h], horizontais, limiar);
  c = {
    ...c,
    x: dx !== null ? Math.round(c.x + dx) : naGrade(c.x, op.grade),
    y: dy !== null ? Math.round(c.y + dy) : naGrade(c.y, op.grade),
  };
  c = limitarNaPagina(c, op.largura, op.altura);
  const guias = [
    ...(dx !== null ? guiasQueBatem("v", [c.x, c.x + c.w / 2, c.x + c.w], verticais, c.y, c.y + c.h) : []),
    ...(dy !== null ? guiasQueBatem("h", [c.y, c.y + c.h / 2, c.y + c.h], horizontais, c.x, c.x + c.w) : []),
  ];
  return { caixa: c, guias };
}

/**
 * Redimensionar pela alça: "inicial" + deslocamento (px da página) nas bordas da alça
 * (n = topo, s = base, l = esquerda… "leste" é a direita: o = oeste, l = leste).
 * Só as bordas que se mexem encaixam; a oposta fica parada.
 */
export function redimensionar(inicial: CaixaPx, bordas: Bordas, dx: number, dy: number, outras: readonly CaixaPx[], op: OpcoesEncaixe): { caixa: CaixaPx; guias: Guia[] } {
  const limiar = op.limiar ?? LIMIAR_GUIA;
  const minW = Math.min(MINIMO_CARD.w, op.largura);
  const minH = Math.min(MINIMO_CARD.h, op.altura);
  let esquerda = inicial.x;
  let direita = inicial.x + inicial.w;
  let topo = inicial.y;
  let base = inicial.y + inicial.h;
  if (bordas.o) esquerda = limitar(esquerda + dx, 0, direita - minW);
  if (bordas.l) direita = limitar(direita + dx, esquerda + minW, op.largura);
  if (bordas.n) topo = limitar(topo + dy, 0, base - minH);
  if (bordas.s) base = limitar(base + dy, topo + minH, op.altura);

  const verticais = op.guias === false ? [] : linhasVerticais(outras, op.largura, op.altura);
  const horizontais = op.guias === false ? [] : linhasHorizontais(outras, op.largura, op.altura);
  const guias: Guia[] = [];
  const encaixar = (valor: number, linhas: Linha[]): { valor: number; guiou: boolean } => {
    const ajuste = melhorAjuste([valor], linhas, limiar);
    return ajuste !== null ? { valor: Math.round(valor + ajuste), guiou: true } : { valor: naGrade(valor, op.grade), guiou: false };
  };
  if (bordas.o) {
    const r = encaixar(esquerda, verticais);
    esquerda = limitar(r.valor, 0, direita - minW);
    if (r.guiou) guias.push(...guiasQueBatem("v", [esquerda], verticais, topo, base));
  }
  if (bordas.l) {
    const r = encaixar(direita, verticais);
    direita = limitar(r.valor, esquerda + minW, op.largura);
    if (r.guiou) guias.push(...guiasQueBatem("v", [direita], verticais, topo, base));
  }
  if (bordas.n) {
    const r = encaixar(topo, horizontais);
    topo = limitar(r.valor, 0, base - minH);
    if (r.guiou) guias.push(...guiasQueBatem("h", [topo], horizontais, esquerda, direita));
  }
  if (bordas.s) {
    const r = encaixar(base, horizontais);
    base = limitar(r.valor, topo + minH, op.altura);
    if (r.guiou) guias.push(...guiasQueBatem("h", [base], horizontais, esquerda, direita));
  }
  return { caixa: { x: Math.round(esquerda), y: Math.round(topo), w: Math.round(direita - esquerda), h: Math.round(base - topo) }, guias };
}

/** Setas do teclado: move e mantém dentro da página. */
export function moverPorTeclado(caixa: CaixaPx, dx: number, dy: number, largura: number, altura: number): CaixaPx {
  return limitarNaPagina({ ...caixa, x: caixa.x + dx, y: caixa.y + dy }, largura, altura);
}

// ---------------------------------------------------------------------------
// Camadas
// ---------------------------------------------------------------------------

type ComCamada = { id: string; z?: number };

/** Camada efetiva: a salva; card sem camada (antigo ou novo) fica por cima dos que têm,
 * na ordem do painel (quem vem depois fica por cima), como um visual novo no Power BI. */
export function camadasEfetivas<T extends ComCamada>(tiles: readonly T[]): Map<string, number> {
  const ordem = tiles.map((tile, indice) => ({ id: tile.id, z: typeof tile.z === "number" ? tile.z : 1000000 + indice, indice }));
  ordem.sort((a, b) => a.z - b.z || a.indice - b.indice);
  return new Map(ordem.map((item, posicao) => [item.id, posicao + 1]));
}

/** "Trazer para frente" / "Enviar para trás": devolve o z de cada tile (1..n, sem buracos). */
export function reordenarCamada<T extends ComCamada>(tiles: readonly T[], id: string, para: "frente" | "tras"): Map<string, number> {
  const atuais = camadasEfetivas(tiles);
  const ids = [...atuais.entries()].sort((a, b) => a[1] - b[1]).map(([chave]) => chave).filter((chave) => chave !== id);
  if (atuais.has(id)) {
    if (para === "frente") ids.push(id);
    else ids.unshift(id);
  }
  return new Map(ids.map((chave, posicao) => [chave, posicao + 1]));
}
