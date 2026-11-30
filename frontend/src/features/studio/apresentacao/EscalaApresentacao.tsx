import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeftRight, Maximize2, Minus, Plus } from "lucide-react";

import { ApresentacaoContext } from "./contexto";

/**
 * Escala o painel inteiro para caber na tela no modo apresentação. Reaproveitável: quem
 * usa informa o tamanho de desenho do conteúdo e recebe a largura em que deve desenhar.
 *
 * - "tela" (padrão): cabe inteiro, sem rolagem.
 * - "largura": ocupa a largura; rola na vertical se precisar.
 * - "zoom": escala escolhida nos botões − / +.
 *
 * Página fixa (`largura` informada): desenha nessa largura e escala; pode ampliar até
 * `ampliarAte`. Painel livre (sem `largura`): desenha na largura disponível dividida pela
 * escala — enche a largura e só encolhe para caber a altura (`ampliarAte` 1 = não amplia).
 * O resultado é só visual (transform: scale): posições e tamanhos salvos não mudam.
 */
export type ModoEscala = "tela" | "largura" | "zoom";

const ZOOM_MINIMO = 0.25;
const ZOOM_MAXIMO = 3;
const PASSO_ZOOM = 0.1;
const OCULTAR_CONTROLES_MS = 2500;

type Preferencia = { modo: ModoEscala; zoom: number };

function lerPreferencia(chave?: string): Preferencia {
  const padrao: Preferencia = { modo: "tela", zoom: 1 };
  if (!chave) return padrao;
  try {
    const bruto = JSON.parse(window.localStorage.getItem(chave) ?? "null") as Partial<Preferencia> | null;
    if (!bruto) return padrao;
    const modo = bruto.modo === "largura" || bruto.modo === "zoom" ? bruto.modo : "tela";
    const zoom = typeof bruto.zoom === "number" && bruto.zoom >= ZOOM_MINIMO && bruto.zoom <= ZOOM_MAXIMO ? bruto.zoom : 1;
    return { modo, zoom };
  } catch {
    return padrao;
  }
}

function guardarPreferencia(chave: string | undefined, preferencia: Preferencia): void {
  if (!chave) return;
  try {
    window.localStorage.setItem(chave, JSON.stringify(preferencia));
  } catch {
    /* sem armazenamento: só não lembra a escolha */
  }
}

export function calcularEscala({
  modo,
  zoom,
  area,
  largura,
  altura,
  ampliarAte,
}: {
  modo: ModoEscala;
  zoom: number;
  area: { largura: number; altura: number };
  largura?: number;
  altura: number;
  ampliarAte: number;
}): number {
  if (area.largura <= 0) return 1;
  if (modo === "zoom") return zoom;
  const alturaConteudo = Math.max(1, altura);
  let escala: number;
  if (typeof largura === "number" && largura > 0) {
    const pelaLargura = area.largura / largura;
    escala = modo === "largura" || area.altura <= 0 ? pelaLargura : Math.min(pelaLargura, area.altura / alturaConteudo);
  } else {
    escala = modo === "largura" || area.altura <= 0 ? 1 : Math.min(1, area.altura / alturaConteudo);
  }
  return Math.max(0.1, Math.min(escala, Math.max(1, ampliarAte)));
}

export function EscalaApresentacao({
  largura,
  altura,
  ampliarAte = 1,
  chavePreferencia,
  children,
}: {
  /** Largura de desenho fixa (página fixa). Sem ela, o conteúdo acompanha a largura da tela. */
  largura?: number;
  /** Altura do conteúdo no tamanho de desenho (px). */
  altura: number;
  /** Até quanto "Ajustar à tela" e "Ajustar à largura" podem ampliar (1 = nunca amplia). */
  ampliarAte?: number;
  /** Chave para lembrar modo e zoom neste navegador (não vai para o painel salvo). */
  chavePreferencia?: string;
  children: (larguraDesenho: number) => ReactNode;
}) {
  const caixaRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ largura: 0, altura: 0 });
  const [preferencia, setPreferencia] = useState<Preferencia>(() => lerPreferencia(chavePreferencia));
  const [controlesVisiveis, setControlesVisiveis] = useState(true);
  const temporizador = useRef<number | undefined>(undefined);
  const sobreControles = useRef(false);

  useLayoutEffect(() => {
    const caixa = caixaRef.current;
    if (!caixa) return;
    const medir = () => {
      const largura = caixa.clientWidth;
      const altura = caixa.clientHeight;
      setArea((atual) => (atual.largura === largura && atual.altura === altura ? atual : { largura, altura }));
    };
    medir();
    window.addEventListener("resize", medir);
    if (typeof ResizeObserver === "undefined") return () => window.removeEventListener("resize", medir);
    const observador = new ResizeObserver(medir);
    observador.observe(caixa);
    return () => {
      window.removeEventListener("resize", medir);
      observador.disconnect();
    };
  }, []);

  function mostrarControles() {
    setControlesVisiveis(true);
    window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => {
      if (!sobreControles.current) setControlesVisiveis(false);
    }, OCULTAR_CONTROLES_MS);
  }
  useEffect(() => {
    mostrarControles();
    return () => window.clearTimeout(temporizador.current);
  }, []);

  function mudar(proxima: Preferencia) {
    setPreferencia(proxima);
    guardarPreferencia(chavePreferencia, proxima);
  }

  const escala = calcularEscala({ modo: preferencia.modo, zoom: preferencia.zoom, area, largura, altura, ampliarAte });
  const fixa = typeof largura === "number" && largura > 0;
  const larguraDesenho = fixa ? (largura as number) : Math.max(1, Math.floor(area.largura / escala));
  const cabeInteiro = preferencia.modo === "tela";

  function aplicarZoom(valor: number) {
    const zoom = Math.round(Math.min(ZOOM_MAXIMO, Math.max(ZOOM_MINIMO, valor)) * 100) / 100;
    mudar({ modo: "zoom", zoom });
  }

  const botao =
    "flex items-center gap-1 rounded-full px-2 py-1 font-semibold text-neutral-600 hover:bg-neutral-100 hover:text-bp-primary dark:text-neutral-300 dark:hover:bg-neutral-800";
  const ativo = "bg-bp-primary-muted text-bp-primary";

  return (
    <ApresentacaoContext.Provider value={{ ativo: true, escala }}>
      <div className="relative h-full w-full" onMouseMove={mostrarControles}>
        <div ref={caixaRef} className={"flex h-full w-full " + (cabeInteiro ? "overflow-hidden" : "overflow-auto")}>
          {area.largura > 0 && (
            <div className="shrink-0" style={{ width: larguraDesenho * escala, height: altura * escala, margin: cabeInteiro ? "auto" : "0 auto" }}>
              <div style={{ width: larguraDesenho, height: altura, transform: escala === 1 ? undefined : "scale(" + escala + ")", transformOrigin: "0 0" }}>
                {children(larguraDesenho)}
              </div>
            </div>
          )}
        </div>
        <div
          role="toolbar"
          aria-label="Tamanho do painel"
          onMouseEnter={() => {
            sobreControles.current = true;
            setControlesVisiveis(true);
          }}
          onMouseLeave={() => {
            sobreControles.current = false;
            mostrarControles();
          }}
          className={
            "absolute bottom-3 right-3 z-30 flex items-center gap-0.5 rounded-full border border-neutral-200 bg-white/95 p-0.5 text-[11px] shadow-sm backdrop-blur transition-opacity duration-200 print:hidden dark:border-neutral-700 dark:bg-neutral-900/95 " +
            (controlesVisiveis ? "opacity-100" : "pointer-events-none opacity-0")
          }
        >
          <button type="button" title="Ajustar à tela (sem rolagem)" aria-pressed={preferencia.modo === "tela"} onClick={() => mudar({ ...preferencia, modo: "tela" })} className={botao + (preferencia.modo === "tela" ? " " + ativo : "")}>
            <Maximize2 className="size-3.5" /> Ajustar à tela
          </button>
          <button type="button" title="Ajustar à largura (rola na vertical se precisar)" aria-pressed={preferencia.modo === "largura"} onClick={() => mudar({ ...preferencia, modo: "largura" })} className={botao + (preferencia.modo === "largura" ? " " + ativo : "")}>
            <ArrowLeftRight className="size-3.5" /> Ajustar à largura
          </button>
          <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-neutral-200 dark:bg-neutral-700" />
          <button type="button" title="Diminuir zoom" aria-label="Diminuir zoom" onClick={() => aplicarZoom(escala - PASSO_ZOOM)} className={botao}>
            <Minus className="size-3.5" />
          </button>
          <button type="button" title="Voltar para 100%" onClick={() => aplicarZoom(1)} className={botao + " min-w-[3.25rem] justify-center tabular-nums" + (preferencia.modo === "zoom" ? " " + ativo : "")}>
            {Math.round(escala * 100)}%
          </button>
          <button type="button" title="Aumentar zoom" aria-label="Aumentar zoom" onClick={() => aplicarZoom(escala + PASSO_ZOOM)} className={botao}>
            <Plus className="size-3.5" />
          </button>
        </div>
      </div>
    </ApresentacaoContext.Provider>
  );
}
