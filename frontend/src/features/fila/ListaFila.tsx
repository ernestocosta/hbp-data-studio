import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

import { BarraFase, ChipAguardando, ChipPrazo, ChipPrioridade } from "@/features/fila/chips";
import { compararPrioridadePrazo, dataHoraBelem, indiceFase, rotuloFase } from "@/features/fila/tipos";
import type { Pedido } from "@/features/fila/tipos";

type Coluna = "codigo" | "titulo" | "solicitante" | "fase" | "prioridade" | "atualizado";

const COLUNAS: { id: Coluna; label: string }[] = [
  { id: "codigo", label: "Código" },
  { id: "titulo", label: "Indicador" },
  { id: "solicitante", label: "Solicitante / setor" },
  { id: "fase", label: "Fase" },
  { id: "prioridade", label: "Prioridade / prazo" },
  { id: "atualizado", label: "Atualizado" },
];

function comparar(a: Pedido, b: Pedido, coluna: Coluna): number {
  switch (coluna) {
    case "codigo":
      return a.id - b.id;
    case "titulo":
      return a.titulo.localeCompare(b.titulo, "pt-BR");
    case "solicitante":
      return `${a.solicitante ?? ""} ${a.setor ?? ""}`.localeCompare(`${b.solicitante ?? ""} ${b.setor ?? ""}`, "pt-BR");
    case "fase":
      return indiceFase(a.fase) - indiceFase(b.fase);
    case "prioridade":
      // "asc" = mais urgente primeiro (mesma ordem do Quadro).
      return compararPrioridadePrazo(a, b);
    case "atualizado":
      return a.atualizado.localeCompare(b.atualizado);
  }
}

/** Visão Lista: tabela ordenável (clique no cabeçalho alterna crescente/decrescente). */
export function ListaFila({ pedidos, onAbrir }: { pedidos: Pedido[]; onAbrir: (id: number) => void }) {
  const [ordem, setOrdem] = useState<{ coluna: Coluna; asc: boolean }>({ coluna: "atualizado", asc: false });

  const ordenados = useMemo(() => {
    const lista = [...pedidos].sort((a, b) => comparar(a, b, ordem.coluna));
    return ordem.asc ? lista : lista.reverse();
  }, [pedidos, ordem]);

  const alternar = (coluna: Coluna) =>
    setOrdem((atual) => (atual.coluna === coluna ? { coluna, asc: !atual.asc } : { coluna, asc: coluna !== "atualizado" }));

  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-xs uppercase tracking-wider text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
          <tr>
            {COLUNAS.map((coluna) => {
              const ativa = ordem.coluna === coluna.id;
              const Icone = !ativa ? ArrowUpDown : ordem.asc ? ArrowUp : ArrowDown;
              return (
                <th key={coluna.id} className="px-3 py-2 font-semibold" aria-sort={ativa ? (ordem.asc ? "ascending" : "descending") : "none"}>
                  <button type="button" onClick={() => alternar(coluna.id)} className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-100">
                    {coluna.label}
                    <Icone className={`size-3 ${ativa ? "text-bp-primary" : "opacity-40"}`} />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
          {ordenados.length === 0 && (
            <tr>
              <td colSpan={COLUNAS.length} className="px-3 py-10 text-center text-sm text-neutral-400">
                Nenhum pedido encontrado.
              </td>
            </tr>
          )}
          {ordenados.map((p) => (
            <tr
              key={p.id}
              onClick={() => onAbrir(p.id)}
              className="cursor-pointer align-top hover:bg-bp-green-muted/40 dark:hover:bg-neutral-800/60"
            >
              <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs font-semibold text-bp-primary">{p.codigo}</td>
              <td className="px-3 py-2.5">
                <div className="font-medium text-neutral-900 dark:text-neutral-100">{p.titulo}</div>
                {p.travado && p.fase !== "entregue" && (
                  <div className="mt-1">
                    <ChipAguardando motivo={p.motivo} />
                  </div>
                )}
              </td>
              <td className="px-3 py-2.5 text-neutral-600 dark:text-neutral-300">
                <div>{p.solicitante ?? "—"}</div>
                <div className="text-xs text-neutral-400">{p.setor ?? ""}</div>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5">
                <div className="text-xs font-medium text-neutral-700 dark:text-neutral-200">{rotuloFase(p.fase)}</div>
                <div className="mt-1">
                  <BarraFase fase={p.fase} />
                </div>
              </td>
              <td className="px-3 py-2.5">
                <div className="flex flex-wrap gap-1">
                  <ChipPrioridade prioridade={p.prioridade} />
                  <ChipPrazo pedido={p} />
                </div>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-xs text-neutral-500 dark:text-neutral-400">{dataHoraBelem(p.atualizado)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
