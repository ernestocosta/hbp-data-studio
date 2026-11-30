import { ChevronLeft, ChevronRight } from "lucide-react";

import { ChipAguardando, ChipPrazo, ChipPrioridade } from "@/features/fila/chips";
import { compararPrioridadePrazo, FASES } from "@/features/fila/tipos";
import type { Fase, Pedido } from "@/features/fila/tipos";

type Props = {
  pedidos: Pedido[];
  onAbrir: (id: number) => void;
  onMover: (pedido: Pedido, fase: Fase) => void;
  movendoId: number | null;
};

/** Visão Quadro: uma coluna por fase; cards por prioridade e depois prazo. */
export function QuadroFila({ pedidos, onAbrir, onMover, movendoId }: Props) {
  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid min-w-[1100px] grid-cols-5 gap-3">
        {FASES.map((fase, indice) => {
          const daFase = pedidos.filter((p) => p.fase === fase.id).sort(compararPrioridadePrazo);
          return (
            <section
              key={fase.id}
              className="flex min-h-48 flex-col rounded-xl border border-neutral-200 bg-white/70 dark:border-neutral-800 dark:bg-neutral-900/60"
            >
              <header className="flex items-center justify-between border-b border-neutral-100 px-3 py-2 dark:border-neutral-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  {fase.label}
                </h3>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                  {daFase.length}
                </span>
              </header>
              <div className="flex flex-1 flex-col gap-2 p-2">
                {daFase.length === 0 && (
                  <p className="px-1 py-6 text-center text-xs text-neutral-400 dark:text-neutral-500">Nenhum pedido</p>
                )}
                {daFase.map((pedido) => (
                  <CardPedido
                    key={pedido.id}
                    pedido={pedido}
                    anterior={indice > 0 ? FASES[indice - 1].id : null}
                    proxima={indice < FASES.length - 1 ? FASES[indice + 1].id : null}
                    onAbrir={onAbrir}
                    onMover={onMover}
                    ocupado={movendoId === pedido.id}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function CardPedido({
  pedido,
  anterior,
  proxima,
  onAbrir,
  onMover,
  ocupado,
}: {
  pedido: Pedido;
  anterior: Fase | null;
  proxima: Fase | null;
  onAbrir: (id: number) => void;
  onMover: (pedido: Pedido, fase: Fase) => void;
  ocupado: boolean;
}) {
  const botao =
    "rounded-md p-1 text-neutral-400 hover:bg-bp-green-muted hover:text-bp-green-dark disabled:pointer-events-none disabled:opacity-30 dark:text-neutral-500";
  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onAbrir(pedido.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onAbrir(pedido.id);
        }
      }}
      className={`cursor-pointer rounded-lg border bg-white p-2.5 text-left shadow-sm transition hover:border-bp-primary/50 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-bp-primary dark:bg-neutral-900 ${
        pedido.atrasado ? "border-red-300 dark:border-red-900" : "border-neutral-200 dark:border-neutral-800"
      } ${ocupado ? "opacity-60" : ""}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="font-mono text-[11px] font-semibold text-bp-primary">{pedido.codigo}</span>
        <div className="flex items-center" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={botao}
            disabled={!anterior || ocupado}
            title="Voltar fase"
            aria-label="Voltar fase"
            onClick={() => anterior && onMover(pedido, anterior)}
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            className={botao}
            disabled={!proxima || ocupado}
            title="Avançar fase"
            aria-label="Avançar fase"
            onClick={() => proxima && onMover(pedido, proxima)}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
      <h4 className="mt-0.5 line-clamp-2 text-sm font-semibold leading-snug text-neutral-900 dark:text-neutral-100">
        {pedido.titulo}
      </h4>
      {(pedido.solicitante || pedido.setor) && (
        <p className="mt-0.5 truncate text-xs text-neutral-500 dark:text-neutral-400">
          {[pedido.solicitante, pedido.setor].filter(Boolean).join(" · ")}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-1">
        <ChipPrioridade prioridade={pedido.prioridade} />
        <ChipPrazo pedido={pedido} />
        {pedido.travado && pedido.fase !== "entregue" && <ChipAguardando motivo={pedido.motivo} />}
      </div>
    </article>
  );
}
