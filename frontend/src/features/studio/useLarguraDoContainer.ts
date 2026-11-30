import { useCallback, useEffect, useState } from "react";

/**
 * Largura de um contêiner, medida pelo próprio elemento (ref de callback) e acompanhada por
 * ResizeObserver. Diferente de useContainerWidth do react-grid-layout, sobrevive à remontagem do
 * elemento: o canvas do Studio é desmontado ao entrar no modo Apresentação e remontado ao sair, e
 * com o hook da biblioteca a largura ficava presa (cartões estreitos e empilhados no canto).
 * `element` é o nó atual (para getBoundingClientRect/contains); `mounted` fica true após a 1ª medida.
 */
export function useLarguraDoContainer(larguraInicial = 1280) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(larguraInicial);
  const [mounted, setMounted] = useState(false);
  const containerRef = useCallback((no: HTMLDivElement | null) => setElement(no), []);

  useEffect(() => {
    if (!element) return;
    const medir = () => {
      const largura = element.offsetWidth;
      if (largura > 0) {
        setWidth((atual) => (atual === largura ? atual : largura));
        setMounted(true);
      }
    };
    medir();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", medir);
      return () => window.removeEventListener("resize", medir);
    }
    const observador = new ResizeObserver(medir);
    observador.observe(element);
    return () => observador.disconnect();
  }, [element]);

  return { width, containerRef, element, mounted };
}
