import { useEffect, useState, type RefObject } from "react";

/**
 * Card de número baixo: mede a altura do card (não do conteúdo, para não realimentar) e
 * marca o card com data-kpi-altura, que o index.css usa para tirar espaço do resto antes
 * do número: "baixo" esconde selo de período e "Atualizado há"; "minimo" ainda reduz o
 * título e o respiro do card. clientHeight não muda com a escala (transform) da página.
 */
export const ALTURA_CARD_BAIXO = 150;
export const ALTURA_CARD_MINIMO = 110;
const SELETOR_CARD = "[data-tile-id], [data-card-painel]";

export function useCardBaixo(ref: RefObject<HTMLElement | null>, ativo: boolean): boolean {
  const [baixo, setBaixo] = useState(false);
  useEffect(() => {
    const card = ref.current?.closest(SELETOR_CARD) as HTMLElement | null | undefined;
    if (!card || !ativo) {
      setBaixo(false);
      return;
    }
    const medir = () => {
      const altura = card.clientHeight;
      if (!altura) return;
      const nivel = altura < ALTURA_CARD_MINIMO ? "minimo" : altura < ALTURA_CARD_BAIXO ? "baixo" : null;
      if (nivel) card.setAttribute("data-kpi-altura", nivel);
      else card.removeAttribute("data-kpi-altura");
      setBaixo(nivel !== null);
    };
    medir();
    if (typeof ResizeObserver === "undefined") return () => card.removeAttribute("data-kpi-altura");
    const observador = new ResizeObserver(medir);
    observador.observe(card);
    return () => {
      observador.disconnect();
      card.removeAttribute("data-kpi-altura");
    };
  }, [ref, ativo]);
  return baixo;
}
