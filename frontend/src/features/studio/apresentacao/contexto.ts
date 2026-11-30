import { createContext, useContext } from "react";

/**
 * Modo apresentação (Studio › Apresentação): se está ativo e a escala CSS aplicada ao
 * painel (transform: scale). Quem mede o próprio tamanho com getBoundingClientRect
 * (eixos dos gráficos, KPI) divide pela escala para trabalhar no tamanho de desenho.
 * Fora da apresentação o valor é sempre { ativo: false, escala: 1 } — nada muda.
 */
export type ContextoApresentacao = { ativo: boolean; escala: number };

export const ApresentacaoContext = createContext<ContextoApresentacao>({ ativo: false, escala: 1 });

export function useApresentacao(): ContextoApresentacao {
  return useContext(ApresentacaoContext);
}
