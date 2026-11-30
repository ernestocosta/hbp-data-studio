import { useSyncExternalStore } from "react";

/**
 * Situação de cada visual na apresentação: quando os dados foram lidos, se deu erro e o
 * intervalo de recarga. O cabeçalho mostra um único "Atualizado há X min" (o mais antigo)
 * e cada card só ganha um ícone pequeno quando está desatualizado ou com erro.
 */
export type SituacaoVisual = { em: Date | null; erro: string | null; intervalo: number | null };

const situacoes = new Map<string, SituacaoVisual>();
const ouvintes = new Set<() => void>();
let versao = 0;

function avisar(): void {
  versao += 1;
  ouvintes.forEach((ouvinte) => ouvinte());
}

function mesmaSituacao(a: SituacaoVisual, b: SituacaoVisual): boolean {
  return a.erro === b.erro && a.intervalo === b.intervalo && (a.em?.getTime() ?? null) === (b.em?.getTime() ?? null);
}

/** Publica (ou remove, com null) a situação do visual `id`. */
export function publicarSituacao(id: string, situacao: SituacaoVisual | null): void {
  const atual = situacoes.get(id);
  if (situacao === null) {
    if (!atual) return;
    situacoes.delete(id);
    avisar();
    return;
  }
  if (atual && mesmaSituacao(atual, situacao)) return;
  situacoes.set(id, situacao);
  avisar();
}

function assinar(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

function lerVersao(): number {
  return versao;
}

export function useSituacaoVisual(id: string): SituacaoVisual | undefined {
  useSyncExternalStore(assinar, lerVersao, lerVersao);
  return situacoes.get(id);
}

/** Leitura mais antiga entre os visuais informados (o "Atualizado há X min" do cabeçalho). */
export function useLeituraMaisAntiga(ids: string[]): Date | null {
  useSyncExternalStore(assinar, lerVersao, lerVersao);
  let maisAntiga: Date | null = null;
  for (const id of ids) {
    const em = situacoes.get(id)?.em;
    if (em && (!maisAntiga || em.getTime() < maisAntiga.getTime())) maisAntiga = em;
  }
  return maisAntiga;
}

/** Desatualizado: o visual recarrega sozinho e os dados têm mais que o dobro do intervalo. */
export function estaDesatualizado(situacao: SituacaoVisual | undefined, agora: number): boolean {
  if (!situacao?.em || !situacao.intervalo) return false;
  return agora - situacao.em.getTime() > situacao.intervalo * 2000;
}
