import type { CaixaPx } from "./paginaFixa";

/**
 * Desfazer/refazer da página fixa (Ctrl+Z / Ctrl+Y ou Ctrl+Shift+Z), como no Power BI.
 * Cobre só o que o canvas fixo muda: posição/tamanho (mover, redimensionar, setas) e
 * camada ("Trazer para frente" / "Enviar para trás"). Cada passo guarda uma foto da
 * posição de todos os cards; desfazer devolve a foto, sem tocar em título, filtros,
 * formatação ou dados. Fica só na tela: nada vai para o servidor até "Salvar painel".
 */

type CardComPosicao = { id: string; x: number; y: number; w: number; h: number; pagina?: CaixaPx; z?: number };
type Posicao = Pick<CardComPosicao, "x" | "y" | "w" | "h" | "pagina" | "z">;
export type FotoPagina = Map<string, Posicao>;
export type HistoricoPagina = { desfazer: FotoPagina[]; refazer: FotoPagina[] };

export const LIMITE_HISTORICO = 100;

export function historicoVazio(): HistoricoPagina {
  return { desfazer: [], refazer: [] };
}

export function fotografar(tiles: readonly CardComPosicao[]): FotoPagina {
  return new Map(tiles.map((tile) => [tile.id, { x: tile.x, y: tile.y, w: tile.w, h: tile.h, pagina: tile.pagina, z: tile.z }]));
}

/** Devolve cada card à posição da foto. Card que não existia na foto fica como está. */
export function aplicarFoto<T extends CardComPosicao>(tiles: readonly T[], foto: FotoPagina): T[] {
  return tiles.map((tile) => {
    const posicao = foto.get(tile.id);
    return posicao ? { ...tile, ...posicao } : tile;
  });
}

/** Guarda o estado de antes de uma mudança; uma mudança nova apaga o "refazer". */
export function registrar(historico: HistoricoPagina, antes: FotoPagina): HistoricoPagina {
  return { desfazer: [...historico.desfazer, antes].slice(-LIMITE_HISTORICO), refazer: [] };
}

/** Um passo para trás (ou para frente): devolve a foto a aplicar, ou null se não há. */
export function passo(historico: HistoricoPagina, direcao: "desfazer" | "refazer", agora: FotoPagina): { historico: HistoricoPagina; foto: FotoPagina } | null {
  const origem = direcao === "desfazer" ? historico.desfazer : historico.refazer;
  const foto = origem[origem.length - 1];
  if (!foto) return null;
  const restante = origem.slice(0, -1);
  const destino = [...(direcao === "desfazer" ? historico.refazer : historico.desfazer), agora].slice(-LIMITE_HISTORICO);
  return { foto, historico: direcao === "desfazer" ? { desfazer: restante, refazer: destino } : { desfazer: destino, refazer: restante } };
}

/** Ctrl+Z desfaz; Ctrl+Y ou Ctrl+Shift+Z refaz (Cmd no Mac). Em campo de texto o
 * navegador cuida do desfazer do próprio campo. */
export function atalhoDoHistorico(evento: KeyboardEvent): "desfazer" | "refazer" | null {
  if (!(evento.ctrlKey || evento.metaKey) || evento.altKey) return null;
  const alvo = evento.target as HTMLElement | null;
  if (alvo && typeof alvo.closest === "function" && alvo.closest("input, textarea, select, [contenteditable='true'], .cm-editor, .monaco-editor")) return null;
  const tecla = evento.key.toLowerCase();
  if (tecla === "z") return evento.shiftKey ? "refazer" : "desfazer";
  if (tecla === "y" && !evento.shiftKey) return "refazer";
  return null;
}
