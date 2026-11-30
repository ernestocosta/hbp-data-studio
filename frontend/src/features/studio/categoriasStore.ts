import { useSyncExternalStore } from "react";

/**
 * Categorias (rótulo original de cada barra/fatia) que cada gráfico está mostrando,
 * publicadas pelo PreviewVisual quando a prévia carrega. A aba Formatar e os ajustes
 * do editor leem daqui pra listar "uma cor para cada barra" sem refazer a consulta.
 * Chave = id do card do painel, ou "__editor" pra prévia do Novo indicador.
 */
const mapa = new Map<string, string[]>();
const ouvintes = new Set<() => void>();
const VAZIO: string[] = [];

export function publicarCategorias(chave: string, categorias: string[]): void {
  const atual = mapa.get(chave);
  if (atual && atual.length === categorias.length && atual.every((c, i) => c === categorias[i])) return;
  mapa.set(chave, categorias);
  ouvintes.forEach((avisar) => avisar());
}

function assinar(avisar: () => void): () => void {
  ouvintes.add(avisar);
  return () => {
    ouvintes.delete(avisar);
  };
}

export function useCategorias(chave?: string): string[] {
  return useSyncExternalStore(assinar, () => (chave ? (mapa.get(chave) ?? VAZIO) : VAZIO));
}

/** Se o Eixo do visual é data (período): a aba Formatar desabilita o "Outros" e explica
 * que o limite mantém os períodos mais recentes. Publicado pelo PreviewVisual. */
const eixoDeData = new Map<string, boolean>();

export function publicarEixoData(chave: string, ehData: boolean): void {
  if (eixoDeData.get(chave) === ehData) return;
  eixoDeData.set(chave, ehData);
  ouvintes.forEach((avisar) => avisar());
}

export function useEixoData(chave?: string): boolean {
  return useSyncExternalStore(assinar, () => (chave ? (eixoDeData.get(chave) ?? false) : false));
}

/** Colunas numéricas de uma Tabela/Planilha (chave + rótulo), publicadas pelo PreviewVisual
 * pra aba Formatar listar "Casas decimais por coluna" sem refazer a consulta. */
export type ColunaNumerica = { key: string; label: string };
const colunasNumericas = new Map<string, ColunaNumerica[]>();
const SEM_COLUNAS: ColunaNumerica[] = [];

export function publicarColunas(chave: string, colunas: ColunaNumerica[]): void {
  const atual = colunasNumericas.get(chave);
  if (atual && atual.length === colunas.length && atual.every((c, i) => c.key === colunas[i].key && c.label === colunas[i].label)) return;
  colunasNumericas.set(chave, colunas);
  ouvintes.forEach((avisar) => avisar());
}

export function useColunas(chave?: string): ColunaNumerica[] {
  return useSyncExternalStore(assinar, () => (chave ? (colunasNumericas.get(chave) ?? SEM_COLUNAS) : SEM_COLUNAS));
}
