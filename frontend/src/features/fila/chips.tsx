import { CalendarClock, Hourglass } from "lucide-react";

import { diaMes, FASES, indiceFase, PRIORIDADES } from "@/features/fila/tipos";
import type { Fase, Pedido, Prioridade } from "@/features/fila/tipos";

const BASE_CHIP = "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold";

const COR_PRIORIDADE: Record<Prioridade, string> = {
  baixa: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
  media: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  alta: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  urgente: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
};

export function ChipPrioridade({ prioridade }: { prioridade: Prioridade }) {
  const label = PRIORIDADES.find((p) => p.id === prioridade)?.label ?? prioridade;
  return <span className={`${BASE_CHIP} ${COR_PRIORIDADE[prioridade]}`}>{label}</span>;
}

/** "até dd/mm", "Hoje" ou "Atrasado Nd" (vermelho). Entregue não mostra atraso. */
export function ChipPrazo({ pedido }: { pedido: Pedido }) {
  if (!pedido.prazo) return null;
  if (pedido.atrasado) {
    return (
      <span className={`${BASE_CHIP} bg-red-600 text-white dark:bg-red-700`} title={`Prazo: ${diaMes(pedido.prazo)}`}>
        <CalendarClock className="size-3" />
        Atrasado {pedido.dias_atraso}d
      </span>
    );
  }
  if (pedido.prazo_hoje) {
    return (
      <span className={`${BASE_CHIP} bg-amber-500 text-white dark:bg-amber-600`}>
        <CalendarClock className="size-3" />
        Hoje
      </span>
    );
  }
  return (
    <span className={`${BASE_CHIP} bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300`}>
      <CalendarClock className="size-3" />
      até {diaMes(pedido.prazo)}
    </span>
  );
}

export function ChipAguardando({ motivo }: { motivo: string | null }) {
  return (
    <span
      className={`${BASE_CHIP} bg-amber-50 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800`}
      title={motivo ? `Aguardando: ${motivo}` : "Aguardando retorno"}
    >
      <Hourglass className="size-3" />
      Aguardando
    </span>
  );
}

/** Barrinha de progresso da fase (1 de 5 … 5 de 5). */
export function BarraFase({ fase }: { fase: Fase }) {
  const passo = indiceFase(fase) + 1;
  const entregue = fase === "entregue";
  return (
    <div className="flex items-center gap-2">
      <div className="flex gap-0.5" aria-hidden>
        {FASES.map((f, i) => (
          <span
            key={f.id}
            className={`h-1.5 w-4 rounded-full ${
              i < passo ? (entregue ? "bg-bp-green-dark" : "bg-bp-primary") : "bg-neutral-200 dark:bg-neutral-700"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
