import { useCallback, useState } from "react";

import type { FiltroExtra, ValorFiltro } from "./tipos";

/** O que quem visualiza escolheu na barra: vale só na tela, nunca é gravado no painel. */
export type EscolhasDoVisualizador = { escolhas: Record<string, ValorFiltro>; extras: FiltroExtra[] };

const VAZIO: EscolhasDoVisualizador = { escolhas: {}, extras: [] };
const MAX_HISTORICO = 50;

/** Escolhas do visualizador com desfazer / refazer / limpar (voltar ao padrão salvo). */
export function useEscolhas() {
  const [estado, setEstado] = useState<{ passado: EscolhasDoVisualizador[]; atual: EscolhasDoVisualizador; futuro: EscolhasDoVisualizador[] }>({
    passado: [],
    atual: VAZIO,
    futuro: [],
  });
  const aplicar = useCallback((proximo: EscolhasDoVisualizador) => {
    setEstado((atual) => ({ passado: [...atual.passado, atual.atual].slice(-MAX_HISTORICO), atual: proximo, futuro: [] }));
  }, []);
  const escolher = useCallback(
    (id: string, valor: ValorFiltro) =>
      setEstado((atual) => ({
        passado: [...atual.passado, atual.atual].slice(-MAX_HISTORICO),
        atual: { ...atual.atual, escolhas: { ...atual.atual.escolhas, [id]: valor } },
        futuro: [],
      })),
    [],
  );
  const mudarExtras = useCallback(
    (extras: FiltroExtra[]) =>
      setEstado((atual) => ({ passado: [...atual.passado, atual.atual].slice(-MAX_HISTORICO), atual: { ...atual.atual, extras }, futuro: [] })),
    [],
  );
  const desfazer = useCallback(
    () =>
      setEstado((atual) =>
        atual.passado.length ? { passado: atual.passado.slice(0, -1), atual: atual.passado[atual.passado.length - 1], futuro: [atual.atual, ...atual.futuro] } : atual,
      ),
    [],
  );
  const refazer = useCallback(
    () => setEstado((atual) => (atual.futuro.length ? { passado: [...atual.passado, atual.atual], atual: atual.futuro[0], futuro: atual.futuro.slice(1) } : atual)),
    [],
  );
  const limpar = useCallback(
    () =>
      setEstado((atual) =>
        Object.keys(atual.atual.escolhas).length || atual.atual.extras.length
          ? { passado: [...atual.passado, atual.atual].slice(-MAX_HISTORICO), atual: VAZIO, futuro: [] }
          : atual,
      ),
    [],
  );
  const zerar = useCallback(() => setEstado({ passado: [], atual: VAZIO, futuro: [] }), []);
  return {
    escolhas: estado.atual.escolhas,
    extras: estado.atual.extras,
    aplicar,
    escolher,
    mudarExtras,
    desfazer,
    refazer,
    limpar,
    zerar,
    podeDesfazer: estado.passado.length > 0,
    podeRefazer: estado.futuro.length > 0,
    alterado: Object.keys(estado.atual.escolhas).length > 0 || estado.atual.extras.length > 0,
  };
}

export type ControleEscolhas = ReturnType<typeof useEscolhas>;
