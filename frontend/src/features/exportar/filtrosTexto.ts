import { descreverData, ehTodos, OPERADORES, rotuloDoValor, type CruzadoAtivo, type FiltroDaBarra, type FiltroExtra, type ValorAvancado, type ValorData, type ValorFiltro, type ValorLista, type TipoFiltro } from "@/features/filtros/tipos";

/** Valor completo do filtro (sem o "+2" do chip): "SUS, IASEP", "Exceto Alta", "01/11/2026 – 27/11/2026". */
function valorCompleto(tipo: TipoFiltro, valor: ValorFiltro, tipoCampo?: string | null): string {
  if (tipo === "lista") {
    const lista = valor as ValorLista;
    const texto = (lista.valores ?? []).map((item) => rotuloDoValor(item, tipoCampo)).join(", ");
    return lista.excluir ? "Exceto " + texto : texto;
  }
  if (tipo === "data") return descreverData(valor as ValorData) ?? "";
  if (tipo === "avancado") {
    const avancado = valor as ValorAvancado;
    const op = OPERADORES.find((item) => item.value === avancado.operador);
    return op?.semValor ? op.label : (op?.label ?? avancado.operador) + " " + String(avancado.valor ?? "");
  }
  return "";
}

/** Filtros que estão restringindo os dados agora (barra, extras do "+" e filtro cruzado), em texto. */
export function textoDosFiltros(filtros: FiltroDaBarra[] | undefined, extras: FiltroExtra[] = [], cruzado: CruzadoAtivo | null = null): string[] {
  const saida: string[] = [];
  for (const filtro of filtros ?? []) {
    if (ehTodos(filtro.tipo, filtro.valor)) continue;
    const texto = valorCompleto(filtro.tipo, filtro.valor, filtro.tipo_campo);
    if (texto) saida.push(filtro.rotulo + ": " + texto);
  }
  for (const extra of extras) {
    if (ehTodos(extra.tipo, extra.valor)) continue;
    const texto = valorCompleto(extra.tipo, extra.valor, extra.tipo_campo);
    if (texto) saida.push(extra.rotulo + ": " + texto);
  }
  if (cruzado) saida.push(cruzado.campoRotulo + ": " + (cruzado.excluir?.length ? "fora das " + cruzado.excluir.length + " exibidas (" + cruzado.rotulo + ")" : cruzado.rotulo));
  return saida;
}
