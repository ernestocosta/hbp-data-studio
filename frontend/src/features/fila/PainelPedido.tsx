import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hourglass, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import {
  CHAVE_FILA,
  dataHoraBelem,
  entradaDoPedido,
  FASES,
  filaApi,
  FONTES,
  indiceFase,
  PEDIDO_VAZIO,
  PRIORIDADES,
  rotuloFase,
} from "@/features/fila/tipos";
import type { PedidoDetalhe, PedidoEntrada } from "@/features/fila/tipos";

type Props = {
  /** id do pedido, ou "novo" para o painel vazio. */
  alvo: number | "novo";
  setores: string[];
  onFechar: () => void;
  onCriado: (id: number) => void;
};

const CAMPO =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 shadow-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100";

function Rotulo({ texto, children, className = "" }: { texto: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 ${className}`}>
      <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{texto}</span>
      {children}
    </label>
  );
}

/** Painel lateral: editar tudo, fase, "aguardando retorno", histórico e exclusão. */
export function PainelPedido({ alvo, setores, onFechar, onCriado }: Props) {
  const queryClient = useQueryClient();
  const novo = alvo === "novo";
  const [form, setForm] = useState<PedidoEntrada>(PEDIDO_VAZIO);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  const detalhe = useQuery({
    queryKey: [...CHAVE_FILA, alvo],
    queryFn: () => filaApi.obter(alvo as number),
    enabled: !novo,
  });

  useEffect(() => {
    setConfirmarExclusao(false);
    if (novo) setForm(PEDIDO_VAZIO);
  }, [alvo, novo]);

  useEffect(() => {
    if (detalhe.data) setForm(entradaDoPedido(detalhe.data));
  }, [detalhe.data]);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") onFechar();
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);

  const aposSalvar = (salvo: PedidoDetalhe) => {
    queryClient.setQueryData([...CHAVE_FILA, salvo.id], salvo);
    void queryClient.invalidateQueries({ queryKey: CHAVE_FILA, exact: true });
  };

  const salvar = useMutation({
    mutationFn: (dados: PedidoEntrada) => (novo ? filaApi.criar(dados) : filaApi.atualizar(alvo as number, dados)),
    onSuccess: (salvo) => {
      aposSalvar(salvo);
      toast.success(novo ? `Pedido ${salvo.codigo} criado.` : "Pedido salvo.");
      if (novo) onCriado(salvo.id);
    },
    onError: (erro: Error) => toast.error(erro.message || "Não foi possível salvar."),
  });

  const excluir = useMutation({
    mutationFn: () => filaApi.excluir(alvo as number),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: [...CHAVE_FILA, alvo] });
      void queryClient.invalidateQueries({ queryKey: CHAVE_FILA, exact: true });
      toast.success("Pedido excluído.");
      onFechar();
    },
    onError: (erro: Error) => toast.error(erro.message || "Não foi possível excluir."),
  });

  const set = <K extends keyof PedidoEntrada>(campo: K, valor: PedidoEntrada[K]) =>
    setForm((atual) => ({ ...atual, [campo]: valor }));

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!form.titulo.trim()) {
      toast.error("Informe o título do indicador.");
      return;
    }
    salvar.mutate(form);
  };

  const entregue = form.fase === "entregue";
  const pedido = detalhe.data;

  return (
    <>
      <button type="button" aria-label="Fechar painel" onClick={onFechar} className="fixed inset-0 z-40 bg-black/30" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={novo ? "Novo pedido" : "Editar pedido"}
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        <header className="flex items-start justify-between gap-3 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold text-bp-primary">{novo ? "Novo pedido" : pedido?.codigo ?? "…"}</p>
            <h2 className="truncate text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              {novo ? "Novo pedido de indicador" : pedido?.titulo ?? "Carregando…"}
            </h2>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">
            <X className="size-5" />
          </button>
        </header>

        {!novo && detalhe.isError ? (
          <div className="p-5 text-sm text-red-600 dark:text-red-400">{(detalhe.error as Error).message || "Pedido não encontrado."}</div>
        ) : (
          <form onSubmit={enviar} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {/* Fase */}
              <section>
                <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">Fase</span>
                <div className="mt-1 grid grid-cols-5 gap-1 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
                  {FASES.map((f, i) => {
                    const ativa = form.fase === f.id;
                    const passada = i < indiceFase(form.fase);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => set("fase", f.id)}
                        className={`truncate rounded-md px-1 py-1.5 text-[11px] font-semibold transition ${
                          ativa
                            ? "bg-bp-primary text-white shadow"
                            : passada
                              ? "text-bp-primary hover:bg-white dark:hover:bg-neutral-700"
                              : "text-neutral-500 hover:bg-white dark:text-neutral-400 dark:hover:bg-neutral-700"
                        }`}
                        title={f.label}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
                {entregue && <p className="mt-1 text-xs text-neutral-500">Ao salvar em Entregue, a data de entrega é registrada e o "aguardando retorno" é limpo.</p>}
              </section>

              {/* Aguardando retorno */}
              <section className={`rounded-lg border p-3 ${form.travado && !entregue ? "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40" : "border-neutral-200 dark:border-neutral-800"}`}>
                <label className={`flex items-center gap-2 text-sm font-medium ${entregue ? "opacity-50" : ""}`}>
                  <input
                    type="checkbox"
                    checked={form.travado && !entregue}
                    disabled={entregue}
                    onChange={(e) => set("travado", e.target.checked)}
                    className="size-4 accent-amber-600"
                  />
                  <Hourglass className="size-4 text-amber-600" />
                  Aguardando retorno de alguém
                </label>
                {form.travado && !entregue && (
                  <input
                    className={`${CAMPO} mt-2`}
                    placeholder="Motivo (ex.: aguardando DBA liberar a view)"
                    maxLength={500}
                    value={form.motivo}
                    onChange={(e) => set("motivo", e.target.value)}
                  />
                )}
              </section>

              <div className="grid grid-cols-2 gap-3">
                <Rotulo texto="Título do indicador *" className="col-span-2">
                  <input className={CAMPO} required maxLength={200} value={form.titulo} onChange={(e) => set("titulo", e.target.value)} autoFocus={novo} />
                </Rotulo>
                <Rotulo texto="Solicitante">
                  <input className={CAMPO} maxLength={120} value={form.solicitante} onChange={(e) => set("solicitante", e.target.value)} />
                </Rotulo>
                <Rotulo texto="Setor">
                  <input className={CAMPO} maxLength={120} list="fila-setores" value={form.setor} onChange={(e) => set("setor", e.target.value)} />
                  <datalist id="fila-setores">
                    {setores.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </Rotulo>
                <Rotulo texto="Prioridade">
                  <select className={CAMPO} value={form.prioridade} onChange={(e) => set("prioridade", e.target.value as PedidoEntrada["prioridade"])}>
                    {PRIORIDADES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Rotulo>
                <Rotulo texto="Prazo">
                  <input type="date" className={CAMPO} value={form.prazo} onChange={(e) => set("prazo", e.target.value)} />
                </Rotulo>
                <Rotulo texto="Fonte">
                  <select className={CAMPO} value={form.fonte} onChange={(e) => set("fonte", e.target.value as PedidoEntrada["fonte"])}>
                    {FONTES.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </Rotulo>
                <Rotulo texto="Nº do chamado">
                  <input className={CAMPO} maxLength={60} placeholder="opcional" value={form.numero_chamado} onChange={(e) => set("numero_chamado", e.target.value)} />
                </Rotulo>
                <Rotulo texto="Destino (onde o indicador vai ficar)" className="col-span-2">
                  <input className={CAMPO} maxLength={200} placeholder="ex.: Painéis por setor › Faturamento" value={form.destino} onChange={(e) => set("destino", e.target.value)} />
                </Rotulo>
                <Rotulo texto="Descrição" className="col-span-2">
                  <textarea className={`${CAMPO} min-h-20`} value={form.descricao} onChange={(e) => set("descricao", e.target.value)} />
                </Rotulo>
                <Rotulo texto="Notas técnicas" className="col-span-2">
                  <textarea className={`${CAMPO} min-h-24 font-mono text-xs`} value={form.notas} onChange={(e) => set("notas", e.target.value)} />
                </Rotulo>
              </div>

              {/* Histórico */}
              {pedido && (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Histórico de fases</h3>
                  <ol className="mt-2 space-y-0 border-l-2 border-neutral-200 pl-4 dark:border-neutral-700">
                    {pedido.historico.map((h, i) => (
                      <li key={`${h.fase}-${h.em}-${i}`} className="relative pb-3 last:pb-0">
                        <span
                          className={`absolute -left-[23px] top-1 size-3 rounded-full border-2 border-white dark:border-neutral-900 ${h.atual ? "bg-bp-primary" : "bg-neutral-300 dark:bg-neutral-600"}`}
                        />
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className={`font-medium ${h.atual ? "text-bp-primary" : "text-neutral-800 dark:text-neutral-200"}`}>{rotuloFase(h.fase)}</span>
                          <span className="text-xs text-neutral-500">{dataHoraBelem(h.em)}</span>
                        </div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          {h.atual && h.fase === "entregue"
                            ? "Fase atual"
                            : `${h.dias} ${h.dias === 1 ? "dia" : "dias"}${h.atual ? " (fase atual)" : ""}`}
                        </p>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-3 text-xs text-neutral-400">
                    Criado em {dataHoraBelem(pedido.criado)} · atualizado em {dataHoraBelem(pedido.atualizado)}
                    {pedido.entregue_em ? ` · entregue em ${dataHoraBelem(pedido.entregue_em)}` : ""}
                  </p>
                </section>
              )}
            </div>

            <footer className="flex items-center justify-between gap-2 border-t border-neutral-200 px-5 py-3 dark:border-neutral-800">
              <div>
                {!novo && pedido && !confirmarExclusao && (
                  <button
                    type="button"
                    onClick={() => setConfirmarExclusao(true)}
                    className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="size-4" />
                    Excluir
                  </button>
                )}
                {confirmarExclusao && (
                  <div className="flex items-center gap-2 rounded-md bg-red-50 px-2 py-1 text-sm dark:bg-red-950/40">
                    <span className="text-red-700 dark:text-red-300">Excluir {pedido?.codigo}?</span>
                    <button
                      type="button"
                      disabled={excluir.isPending}
                      onClick={() => excluir.mutate()}
                      className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {excluir.isPending ? "Excluindo…" : "Sim, excluir"}
                    </button>
                    <button type="button" onClick={() => setConfirmarExclusao(false)} className="rounded-md px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-white dark:text-neutral-300 dark:hover:bg-neutral-800">
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={onFechar} className="rounded-md px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800">
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={salvar.isPending || (!novo && !pedido)}
                  className="rounded-md bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  {salvar.isPending ? "Salvando…" : novo ? "Criar pedido" : "Salvar"}
                </button>
              </div>
            </footer>
          </form>
        )}
      </aside>
    </>
  );
}
