const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brlCompacto = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatarMoeda(valor: number): string {
  return brl.format(valor);
}

/** "R$ 1,5 mi" em vez de "R$ 1.500.000,00" — pra rótulo de eixo, onde o valor
 * completo (com centavos) só atrapalha e faz os ticks se sobreporem. */
export function formatarMoedaCurta(valor: number): string {
  return brlCompacto.format(valor);
}

export function formatarData(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR");
}

export function formatarDataHora(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Chave de busca sem acento e sem caixa: "Ocupação" e "ocupacao" viram o mesmo texto. */
export function normalizarBusca(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
