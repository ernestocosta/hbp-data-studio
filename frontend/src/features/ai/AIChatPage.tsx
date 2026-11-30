import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bot, CheckCircle2, Database, LoaderCircle, Send, ShieldCheck } from "lucide-react";

import { ApiError, apiFetch } from "@/lib/api";

type AIStatus = { enabled: boolean; configured: boolean; provider: string; model: string };
type Indicator = { id: number; name: string; description: string | null; status: string };
type AIAnswer = { answer: string; provider: string; model: string; indicator_ids: number[] };

export function AIChatPage() {
  const [question, setQuestion] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const statusQuery = useQuery({
    queryKey: ["ai", "status"],
    queryFn: () => apiFetch<AIStatus>("/ai/status"),
  });
  const indicatorsQuery = useQuery({
    queryKey: ["studio", "indicators", "ai"],
    queryFn: () => apiFetch<Indicator[]>("/studio/indicators"),
    // /studio/indicators também alimenta o Studio (onde quem edita precisa ver seus
    // próprios rascunhos) — aqui filtramos para "published" no cliente porque este
    // catálogo é o contexto do assistente de IA, não uma tela de edição. Sem isso,
    // indicadores de teste/rascunho de um admin (ex.: "Teste - ...", "Reproducao
    // crash ...") apareciam misturados aos indicadores reais no seletor.
    select: (data) => data.filter((indicator) => indicator.status === "published"),
  });
  const askMutation = useMutation({
    mutationFn: () =>
      apiFetch<AIAnswer>("/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          question: question.trim(),
          indicator_ids: selectedIds.length ? selectedIds : null,
        }),
      }),
  });

  const status = statusQuery.data;
  const unavailableMessage = !status?.enabled
    ? "A IA está desativada neste ambiente. Ative AI_ENABLED quando quiser iniciar o teste."
    : !status.configured
      ? "Adicione GROQ_API_KEY ao ambiente para começar a conversar."
      : null;
  const errorMessage =
    askMutation.error instanceof ApiError ? askMutation.error.message : "Não foi possível consultar a IA.";

  function toggleIndicator(id: number) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  }

  return (
    <div className="grid min-h-full bg-bp-cream lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="border-r border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mb-5 flex items-center gap-2 text-bp-primary">
          <Database className="size-4" />
          <h2 className="text-sm font-semibold">Contexto governado</h2>
        </div>
        <p className="mb-4 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
          Selecione os indicadores que a IA pode usar. Sem seleção, ela considera apenas o catálogo autorizado.
        </p>
        <div className="space-y-2">
          {indicatorsQuery.data?.map((indicator) => (
            <button
              key={indicator.id}
              type="button"
              onClick={() => toggleIndicator(indicator.id)}
              className={`w-full rounded-lg border p-3 text-left text-xs ${
                selectedIds.includes(indicator.id)
                  ? "border-bp-primary bg-bp-primary-muted text-bp-primary"
                  : "border-neutral-200 bg-white text-neutral-600 hover:border-bp-primary/40 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400"
              }`}
            >
              <span className="flex items-center justify-between gap-2 font-semibold">
                {indicator.name}
                {selectedIds.includes(indicator.id) && <CheckCircle2 className="size-3.5" />}
              </span>
              {indicator.description && <span className="mt-1 block line-clamp-2 opacity-70">{indicator.description}</span>}
            </button>
          ))}
        </div>
      </aside>

      <main className="flex min-w-0 flex-col p-6">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="mb-1 flex items-center gap-2 text-bp-primary">
              <Bot className="size-5" />
              <span className="text-xs font-semibold uppercase tracking-[0.14em]">Copiloto</span>
            </div>
            <h1 className="text-2xl font-semibold">Assistente de dados</h1>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Pergunte sobre definições, uso e leitura dos indicadores.</p>
          </div>
          <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${status?.configured && status.enabled ? "bg-bp-green-muted text-bp-green-dark" : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"}`}>
            {status?.configured && status.enabled ? `${status.provider} · ${status.model}` : "Aguardando configuração"}
          </span>
        </header>

        <section className="flex flex-1 flex-col rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center gap-2 border-b border-neutral-100 px-5 py-3 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            <ShieldCheck className="size-4 text-bp-green" />
            A IA não acessa o Oracle diretamente nem recebe registros identificáveis.
          </div>
          <div className="flex flex-1 items-center justify-center p-6">
            {askMutation.data ? (
              <div className="w-full max-w-3xl rounded-xl border border-bp-primary/15 bg-bp-primary-muted/50 p-5">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-bp-primary"><Bot className="size-4" />Resposta do copiloto</div>
                <p className="whitespace-pre-wrap text-sm leading-6 text-neutral-700 dark:text-neutral-300">{askMutation.data.answer}</p>
              </div>
            ) : (
              <div className="max-w-lg text-center">
                <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-bp-primary-muted text-bp-primary"><Bot className="size-7" /></div>
                <h2 className="font-semibold text-neutral-800 dark:text-neutral-200">Converse com seu catálogo de indicadores</h2>
                <p className="mt-2 text-sm leading-6 text-neutral-500 dark:text-neutral-400">
                  Exemplo: “O que significa fila crítica de prontuários e qual visualização é mais adequada?”
                </p>
                {unavailableMessage && <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">{unavailableMessage}</p>}
              </div>
            )}
          </div>
          <form
            onSubmit={(event) => { event.preventDefault(); if (question.trim()) askMutation.mutate(); }}
            className="border-t border-neutral-100 p-4 dark:border-neutral-800"
          >
            {askMutation.isError && <p className="mb-2 text-xs text-red-600 dark:text-red-400">{errorMessage}</p>}
            <div className="flex gap-2">
              <textarea
                rows={2}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Pergunte sobre os indicadores…"
                className="min-h-12 flex-1 resize-none rounded-xl border border-neutral-200 px-4 py-3 text-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/10 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
              />
              <button
                type="submit"
                disabled={!question.trim() || !status?.enabled || !status.configured || askMutation.isPending}
                className="flex items-center gap-2 self-stretch rounded-xl bg-bp-primary px-5 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-40"
              >
                {askMutation.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
                Enviar
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
