import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";

import type { EstiloKpi } from "./types";
import { familiaDoElemento, tamanhoQueCabe } from "./ajusteTexto";

/**
 * Card de número (KPI) do Studio e dos painéis publicados. A aparência vem de
 * visualizationSettings.kpi (aba Formatar → "Número (KPI)"): texto e posição do rótulo,
 * tamanhos, cores, alinhamento e fundo. Sem nada configurado fica como antes — rótulo
 * "Resultado" e número centralizado —, mas agora o número cresce e encolhe com o card.
 */

export const ROTULO_KPI_PADRAO = "Resultado";

export type ItemKpi = { rotulo: string; valor: string };

const HORIZONTAL: Record<string, CSSProperties["alignItems"]> = { esquerda: "flex-start", centro: "center", direita: "flex-end" };
const TEXTO: Record<string, CSSProperties["textAlign"]> = { esquerda: "left", centro: "center", direita: "right" };
const VERTICAL: Record<string, CSSProperties["justifyContent"]> = { topo: "flex-start", centro: "center", base: "flex-end" };

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

// ---------------------------------------------------------------------------
// Contraste da cor salva do rótulo
// ---------------------------------------------------------------------------

/** Contraste mínimo do rótulo com o fundo; abaixo disso a cor salva é trocada pela do tema. */
export const CONTRASTE_MINIMO_ROTULO = 3;

/** Fundo do card no tema (neutral-900 no escuro, branco no claro) — o "nenhum" e o gradiente terminam nele. */
const FUNDO_ESCURO = "#171717";
const FUNDO_CLARO = "#ffffff";

/** "#rgb", "#rrggbb", "#rrggbbaa" ou "rgb(a)(…)" → [r, g, b] (0–255). Outro formato → null. */
function lerCor(cor: string | undefined): [number, number, number] | null {
  if (!cor) return null;
  const texto = cor.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(texto);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(texto);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function luminancia([r, g, b]: [number, number, number]): number {
  const canal = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}

/** Razão de contraste WCAG entre duas cores; null se alguma não puder ser lida. */
export function contraste(cor: string | undefined, fundo: string | undefined): number | null {
  const a = lerCor(cor);
  const b = lerCor(fundo);
  if (!a || !b) return null;
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}

/** Tema escuro ligado (classe "dark" no <html>), acompanhando a troca Claro/Escuro/Sistema. */
function assinarTema(avisar: () => void) {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined") return () => undefined;
  const observador = new MutationObserver(avisar);
  observador.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observador.disconnect();
}
export function useTemaEscuro(): boolean {
  return useSyncExternalStore(
    assinarTema,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
}

/** Fundo efetivo do KPI: a cor escolhida em "Fundo", senão o fundo do card no tema. */
function fundoDoKpi(fundo: EstiloKpi["fundo"], escuro: boolean): string {
  if (fundo && fundo !== "gradiente" && fundo !== "nenhum") return fundo;
  return escuro ? FUNDO_ESCURO : FUNDO_CLARO;
}

/**
 * A cor salva do rótulo fica ilegível no tema atual? (contraste < 3:1 com o fundo).
 * Nesse caso o card usa a cor padrão do tema; o valor salvo não muda.
 */
export function corRotuloSubstituida(estilo: EstiloKpi | undefined, escuro: boolean): boolean {
  const cor = estilo?.corRotulo;
  if (!cor) return false;
  const razao = contraste(cor, fundoDoKpi(estilo?.fundo, escuro));
  return razao !== null && razao < CONTRASTE_MINIMO_ROTULO;
}

/** Nota discreta no Formatar quando a cor salva do rótulo está sendo trocada no tema atual. */
export function AvisoCorRotuloAjustada({ estilo }: { estilo: EstiloKpi | undefined }) {
  const escuro = useTemaEscuro();
  if (!corRotuloSubstituida(estilo, escuro)) return null;
  return (
    <p className="text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">
      Cor ajustada no tema {escuro ? "escuro" : "claro"} para manter a leitura.
    </p>
  );
}

// ---------------------------------------------------------------------------

/** Área útil do card de número. clientWidth/clientHeight são medidas de layout: não
 * mudam com a escala (transform) da página fixa ou da apresentação. ResizeObserver mede
 * em px o espaço real (largura e altura) para o cálculo com measureText. */
function useAreaKpi() {
  const ref = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState({ largura: 0, altura: 0, familia: "sans-serif" });
  useLayoutEffect(() => {
    const caixa = ref.current;
    if (!caixa) return;
    const medir = () => {
      const largura = caixa.clientWidth;
      const altura = caixa.clientHeight;
      if (!largura || !altura) return;
      const familia = familiaDoElemento(caixa);
      setMedida((atual) => (atual.largura === largura && atual.altura === altura && atual.familia === familia ? atual : { largura, altura, familia }));
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(medir);
    observador.observe(caixa);
    return () => observador.disconnect();
  }, []);
  return { ref, ...medida };
}

export function KpiVisual({ itens, estilo, detalhe }: { itens: ItemKpi[]; estilo?: EstiloKpi; detalhe?: string }) {
  const e = estilo ?? {};
  const escuro = useTemaEscuro();
  const varios = itens.length > 1;
  const { ref, largura, altura, familia } = useAreaKpi();
  // O número ocupa o espaço que sobrar e nunca é cortado: mede o texto de verdade e
  // encolhe pela largura ou pela altura. A fonte definida à mão em "Formatar visual" vale
  // como teto. Quando falta altura, o rótulo some antes de o número perder tamanho.
  const quantidade = Math.max(1, itens.length);
  const colunas = varios ? Math.min(quantidade, largura >= 520 ? 3 : 2) : 1;
  const linhasGrade = Math.ceil(quantidade / colunas);
  const larguraItem = Math.max(0, (largura - 8 * (colunas - 1)) / colunas - 24);
  const alturaItem = Math.max(0, (altura - 8 * (linhasGrade - 1)) / linhasGrade - 16);
  const alturaDetalhe = detalhe && !varios ? 20 : 0;
  const pesoValor = e.negritoValor === false ? 400 : 600;
  const valores = itens.length ? itens.map((item) => item.valor) : ["—"];
  const caber = (alturaLivre: number) =>
    tamanhoQueCabe({ textos: valores, largura: larguraItem, altura: alturaLivre - alturaDetalhe, peso: pesoValor, familia, maximo: e.tamanhoValor, minimo: 10, alturaLinha: 1.12 });
  const tamanhoSemRotulo = caber(alturaItem);
  const rotuloPedido = e.mostrarRotulo !== false && itens.some((item) => item.rotulo);
  const rotuloManual = e.tamanhoRotulo && e.tamanhoRotulo > 0 ? e.tamanhoRotulo : 0;
  const rotuloBase = rotuloManual || Math.max(9, Math.min(15, Math.round(tamanhoSemRotulo * 0.3)));
  const tamanhoComRotulo = caber(alturaItem - Math.ceil(rotuloBase * 1.2) - 4);
  const mostrarRotulo = rotuloPedido && tamanhoComRotulo >= Math.min(tamanhoSemRotulo, 24);
  const tamanhoValor = mostrarRotulo ? tamanhoComRotulo : tamanhoSemRotulo;
  const tamanhoRotulo = rotuloManual ? Math.min(rotuloManual, rotuloBase) : Math.max(9, Math.min(15, Math.round(tamanhoValor * 0.3)));
  const alinhamento = e.alinhamento ?? "centro";
  const maiusculas = e.maiusculas !== false;
  const rotuloAbaixo = e.posicaoRotulo === "abaixo";
  const fundo = e.fundo ?? "gradiente";
  // Cor salva respeitada, a menos que fique ilegível no tema atual: aí vale a cor do tema (classe).
  const corRotulo = corRotuloSubstituida(e, escuro) ? undefined : e.corRotulo;

  const caixaItem: CSSProperties = {
    alignItems: HORIZONTAL[alinhamento],
    justifyContent: VERTICAL[e.vertical ?? "centro"],
    textAlign: TEXTO[alinhamento],
    ...(fundo !== "gradiente" && fundo !== "nenhum" ? { backgroundColor: fundo } : {}),
  };
  const classeFundo = fundo === "gradiente" ? "bg-gradient-to-br from-bp-primary-muted to-white dark:to-neutral-900" : "";
  const cssRotulo: CSSProperties = {
    fontSize: tamanhoRotulo,
    color: corRotulo,
    textTransform: maiusculas ? "uppercase" : "none",
    letterSpacing: maiusculas ? "0.14em" : "0.01em",
    lineHeight: 1.2,
  };
  const cssValor: CSSProperties = { fontSize: tamanhoValor, color: e.corValor, fontWeight: pesoValor, lineHeight: 1.1 };

  const cartao = (kpi: ItemKpi, chave: number) => {
    const rotulo =
      mostrarRotulo && kpi.rotulo ? (
        <p className="max-w-full truncate font-bold text-bp-primary" style={cssRotulo} title={kpi.rotulo}>
          {kpi.rotulo}
        </p>
      ) : null;
    return (
      <div key={chave} className={cx("flex h-full min-h-0 min-w-0 flex-col gap-1 overflow-hidden rounded-xl px-3 py-2", classeFundo)} style={caixaItem}>
        {!rotuloAbaixo && rotulo}
        <p className="max-w-full overflow-hidden whitespace-nowrap tracking-tight tabular-nums text-neutral-900 dark:text-neutral-100" style={cssValor} title={kpi.valor}>
          {kpi.valor}
        </p>
        {rotuloAbaixo && rotulo}
        {detalhe && !varios && <p className="shrink-0 truncate text-xs text-neutral-500 dark:text-neutral-400">{detalhe}</p>}
      </div>
    );
  };

  return (
    <div
      ref={ref}
      className={cx("h-full w-full", varios && "grid gap-2")}
      style={varios ? { gridTemplateColumns: "repeat(" + colunas + ", minmax(0, 1fr))", gridAutoRows: "minmax(0, 1fr)" } : undefined}
    >
      {varios ? itens.map((item, indice) => cartao(item, indice)) : cartao(itens[0] ?? { rotulo: "", valor: "—" }, 0)}
    </div>
  );
}
