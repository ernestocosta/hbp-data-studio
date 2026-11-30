import { useCallback, useMemo, useState } from "react";
import type { ComponentType } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CircleCheck, Hourglass, LayoutGrid, List, ListChecks, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import { ListaFila } from "@/features/fila/ListaFila";
import { PainelPedido } from "@/features/fila/PainelPedido";
import { QuadroFila } from "@/features/fila/QuadroFila";
import { CHAVE_FILA, filaApi, PRIORIDADES, rotuloFase } from "@/features/fila/tipos";
import type { Fase, FilaResposta, Pedido, Prioridade } from "@/features/fila/tipos";
import { normalizarBusca } from "@/lib/format";

type FiltroResumo = "pendentes" | "atrasados" | "aguardando" | "entregues_mes" | null;
type Visao = "quadro" | "lista";

const CHAVE_VISAO = "fila-indicadores:visao";

function lerVisao(): Visao {
  try {
    return localStorage.getItem(CHAVE_VISAO) === "lista" ? "lista" : "quadro";
  } catch {
    return "quadro";
  }
}

const FILTROS_RESUMO: Record<Exclude<FiltroResumo, null>, (p: Pedido) => boolean> = {
  pendentes: (p) => p.fase !== "entregue",
  atrasados: (p) => p.atrasado,
  aguardando: (p) => p.travado && p.fase !== "entregue",
  entregues_mes: (p) => p.entregue_no_mes,
};

/**
 * Administração › Fila de indicadores — controle pessoal dos pedidos de indicadores
 * (Recebido → Levantamento → Desenvolvimento → Validação → Entregue). Cada usuário
 * vê só os próprios pedidos (filtro por dono no backend).
 */
export function FilaIndicadoresPage() {
  const queryClient = useQueryClient();
  const [visao, setVisao] = useState<Visao>(lerVisao);
  const [filtroResumo, setFiltroResumo] = useState<FiltroResumo>(null);
  const [busca, setBusca] = useState("");
  const [prioridade, setPrioridade] = useState<Prioridade | "">("");
  const [setor, setSetor] = useState("");
  const [aberto, setAberto] = useState<number | "novo" | null>(null);

  const fila = useQuery({ queryKey: CHAVE_FILA, queryFn: filaApi.listar });
  const itens = useMemo(() => fila.data?.itens ?? [], [fila.data]);

  const setores = useMemo(
    () => [...new Set(itens.map((p) => p.setor).filter((s): s is string => Boolean(s)))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [itens],
  );

  const filtrados = useMemo(() => {
    const termo = normalizarBusca(busca);
    return itens.filter((p) => {
      if (filtroResumo && !FILTROS_RESUMO[filtroResumo](p)) return false;
      if (prioridade && p.prioridade !== prioridade) return false;
      if (setor && p.setor !== setor) return false;
      if (!termo) return true;
      const alvo = normalizarBusca([p.titulo, p.solicitante, p.setor, p.codigo, p.numero_chamado].filter(Boolean).join(" "));
      return alvo.includes(termo);
    });
  }, [itens, busca, filtroResumo, prioridade, setor]);

  const mover = useMutation({
    mutationFn: ({ pedido, fase }: { pedido: Pedido; fase: Fase }) => filaApi.mudarFase(pedido.id, fase),
    onSuccess: (salvo) => {
      queryClient.setQueryData([...CHAVE_FILA, salvo.id], salvo);
      void queryClient.invalidateQueries({ queryKey: CHAVE_FILA, exact: true });
      toast.success(`${salvo.codigo} → ${rotuloFase(salvo.fase)}`);
    },
    onError: (erro: Error) => toast.error(erro.message || "Não foi possível mudar a fase."),
  });

  const trocarVisao = (nova: Visao) => {
    setVisao(nova);
    try {
      localStorage.setItem(CHAVE_VISAO, nova);
    } catch {
      // sem armazenamento local: só não lembra a visão
    }
  };

  const fechar = useCallback(() => setAberto(null), []);
  const temFiltro = Boolean(filtroResumo || busca || prioridade || setor);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
            <ListChecks className="size-6 text-bp-primary" />
            Fila de indicadores
          </h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Pedidos de indicadores que você recebeu e a fase de cada um. Só você vê esta fila.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAberto("novo")}
          className="inline-flex items-center gap-1.5 rounded-md bg-bp-primary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90"
        >
          <Plus className="size-4" />
          Novo pedido
        </button>
      </header>

      <Resumo dados={fila.data} ativo={filtroResumo} onFiltrar={(f) => setFiltroResumo((atual) => (atual === f ? null : f))} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por título, solicitante, setor, código ou nº do chamado"
            className="w-full rounded-md border border-neutral-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/20 dark:border-neutral-700 dark:bg-neutral-900"
          />
        </div>
        <select
          aria-label="Filtrar por prioridade"
          value={prioridade}
          onChange={(e) => setPrioridade(e.target.value as Prioridade | "")}
          className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
        >
          <option value="">Todas as prioridades</option>
          {PRIORIDADES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por setor"
          value={setor}
          onChange={(e) => setSetor(e.target.value)}
          className="max-w-56 rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
        >
          <option value="">Todos os setores</option>
          {setores.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {temFiltro && (
          <button
            type="button"
            onClick={() => {
              setFiltroResumo(null);
              setBusca("");
              setPrioridade("");
              setSetor("");
            }}
            className="rounded-md px-3 py-2 text-sm font-medium text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Limpar filtros
          </button>
        )}
        <div className="ml-auto flex rounded-lg border border-neutral-200 bg-white p-0.5 dark:border-neutral-800 dark:bg-neutral-900" role="tablist" aria-label="Visão">
          {(
            [
              { id: "quadro", label: "Quadro", icon: LayoutGrid },
              { id: "lista", label: "Lista", icon: List },
            ] as const
          ).map(({ id, label, icon: Icone }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={visao === id}
              onClick={() => trocarVisao(id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
                visao === id ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
              }`}
            >
              <Icone className="size-4" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {fila.isLoading && <p className="py-10 text-center text-sm text-neutral-500">Carregando fila…</p>}
      {fila.isError && (
        <p className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          Não foi possível carregar a fila: {(fila.error as Error).message}
        </p>
      )}
      {fila.data && itens.length === 0 && (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-white/60 p-10 text-center dark:border-neutral-700 dark:bg-neutral-900/40">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">Nenhum pedido na fila ainda.</p>
          <button type="button" onClick={() => setAberto("novo")} className="mt-3 text-sm font-semibold text-bp-primary hover:underline">
            + Cadastrar o primeiro pedido
          </button>
        </div>
      )}
      {fila.data && itens.length > 0 &&
        (visao === "quadro" ? (
          <QuadroFila
            pedidos={filtrados}
            onAbrir={setAberto}
            onMover={(pedido, fase) => mover.mutate({ pedido, fase })}
            movendoId={mover.isPending ? (mover.variables?.pedido.id ?? null) : null}
          />
        ) : (
          <ListaFila pedidos={filtrados} onAbrir={setAberto} />
        ))}

      {aberto !== null && <PainelPedido alvo={aberto} setores={setores} onFechar={fechar} onCriado={(id) => setAberto(id)} />}
    </div>
  );
}

type Icone = ComponentType<{ className?: string }>;

function Resumo({
  dados,
  ativo,
  onFiltrar,
}: {
  dados: FilaResposta | undefined;
  ativo: FiltroResumo;
  onFiltrar: (f: Exclude<FiltroResumo, null>) => void;
}) {
  const cards: { id: Exclude<FiltroResumo, null>; label: string; valor: number; icon: Icone; cor: string }[] = [
    { id: "pendentes", label: "Pendentes", valor: dados?.resumo.pendentes ?? 0, icon: ListChecks, cor: "text-bp-primary" },
    { id: "atrasados", label: "Atrasados", valor: dados?.resumo.atrasados ?? 0, icon: CalendarClock, cor: "text-red-600 dark:text-red-400" },
    { id: "aguardando", label: "Aguardando retorno", valor: dados?.resumo.aguardando ?? 0, icon: Hourglass, cor: "text-amber-600 dark:text-amber-400" },
    { id: "entregues_mes", label: "Entregues no mês", valor: dados?.resumo.entregues_mes ?? 0, icon: CircleCheck, cor: "text-bp-green-dark dark:text-emerald-400" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map(({ id, label, valor, icon: Icon, cor }) => {
        const selecionado = ativo === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={selecionado}
            onClick={() => onFiltrar(id)}
            className={`flex items-center justify-between rounded-xl border bg-white p-4 text-left shadow-sm transition hover:shadow dark:bg-neutral-900 ${
              selecionado ? "border-bp-primary ring-2 ring-bp-primary/30" : "border-neutral-200 dark:border-neutral-800"
            }`}
          >
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">{label}</div>
              <div className={`mt-1 text-3xl font-semibold tabular-nums ${cor}`}>{dados ? valor : "–"}</div>
            </div>
            <Icon className={`size-7 opacity-70 ${cor}`} />
          </button>
        );
      })}
    </div>
  );
}
