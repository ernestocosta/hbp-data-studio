import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Database, Eraser, List, LoaderCircle, Network, Search, Sigma, TerminalSquare, Type } from "lucide-react";

import { ModeloMetadadosCanvas, limparModelo } from "./ModeloMetadados";
import type { CatalogDataset, ModeloMetadados, StudioDashboard } from "./types";

/** Passo 1 do Studio (antes do canvas): escolher os metadados (fontes de dados) do
 * painel — ou criar um novo pelo SQL Lab — e só então abrir o painel. Os metadados
 * escolhidos definem o que aparece na lateral ("Metadados") e no "Novo indicador". */
export function MetadadosEtapa({
  datasets,
  dashboardId,
  dashboardName,
  selecionados,
  modelo,
  novoMetadadoId,
  saving,
  erro,
  onOpenSqlLab,
  onConfirm,
}: {
  datasets: CatalogDataset[];
  // Seletor de painel saiu desta etapa; props mantidas pra não mudar quem chama.
  dashboards?: StudioDashboard[];
  dashboardId: number | string | null;
  dashboardName: string;
  selecionados: string[];
  modelo: ModeloMetadados;
  novoMetadadoId?: string | null;
  saving?: boolean;
  erro?: string;
  onOpenDashboard?: (dashboard: StudioDashboard) => void;
  onNewDashboard?: () => void;
  onOpenSqlLab: () => void;
  onConfirm: (ids: string[], modelo: ModeloMetadados) => void;
}) {
  const [escolhidos, setEscolhidos] = useState<string[]>(selecionados);
  const [busca, setBusca] = useState("");
  const [soEscolhidos, setSoEscolhidos] = useState(false);
  // "lista" = escolher os metadados; "modelo" = posicionar as caixas e ligar os campos.
  const [visao, setVisao] = useState<"lista" | "modelo">("lista");
  const [modeloLocal, setModeloLocal] = useState<ModeloMetadados>(modelo);

  // Trocar de painel no seletor: começa da seleção salva daquele painel.
  useEffect(() => {
    setEscolhidos(selecionados);
    setModeloLocal(modelo);
  }, [dashboardId, selecionados.join("|")]);

  // Metadado recém-criado no SQL Lab já entra selecionado.
  useEffect(() => {
    if (novoMetadadoId) setEscolhidos((atual) => (atual.includes(novoMetadadoId) ? atual : [...atual, novoMetadadoId]));
  }, [novoMetadadoId]);

  const termo = normalizar(busca);
  const lista = useMemo(
    () =>
      datasets.filter(
        (dataset) =>
          (!soEscolhidos || escolhidos.includes(dataset.id)) &&
          (!termo || normalizar(`${dataset.id} ${dataset.name} ${dataset.domain ?? ""} ${dataset.description ?? ""}`).includes(termo)),
      ),
    [datasets, termo, soEscolhidos, escolhidos],
  );

  function alternar(id: string) {
    setEscolhidos((atual) => (atual.includes(id) ? atual.filter((item) => item !== id) : [...atual, id]));
  }

  return (
    <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center gap-3 border-b border-neutral-100 bg-neutral-50/60 px-5 py-3 dark:border-neutral-800 dark:bg-neutral-900/40">
        <label className="relative min-w-64 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
          <input
            value={busca}
            onChange={(event) => setBusca(event.target.value)}
            placeholder="Buscar metadado por código, nome ou categoria…"
            className="w-full rounded-lg border border-neutral-200 bg-white py-2 pl-8 pr-2 text-sm outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
          <input type="checkbox" checked={soEscolhidos} onChange={() => setSoEscolhidos((atual) => !atual)} />
          Só os escolhidos
        </label>
        <button
          type="button"
          onClick={() => setEscolhidos([])}
          disabled={escolhidos.length === 0}
          className="flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-neutral-600 hover:border-red-300 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
          title="Desmarcar todos os metadados escolhidos"
        >
          <Eraser className="size-3.5" /> Limpar seleção
        </button>
        <span className="text-xs text-neutral-400 dark:text-neutral-500">{datasets.length} metadado(s) no catálogo</span>
        <div className="ml-auto flex items-center gap-1 rounded-lg bg-neutral-100 p-0.5 text-xs dark:bg-neutral-900">
          <button
            type="button"
            onClick={() => setVisao("lista")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold ${visao === "lista" ? "bg-white text-bp-primary shadow-sm dark:bg-neutral-800" : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
          >
            <List className="size-3.5" /> Lista
          </button>
          <button
            type="button"
            onClick={() => setVisao("modelo")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold ${visao === "modelo" ? "bg-white text-bp-primary shadow-sm dark:bg-neutral-800" : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
          >
            <Network className="size-3.5" /> Modelo
          </button>
        </div>
      </div>

      {visao === "modelo" ? (
        <ModeloMetadadosCanvas datasets={datasets} escolhidos={escolhidos} modelo={modeloLocal} onChange={setModeloLocal} />
      ) : (
      <div className="grid max-h-[calc(100vh-22rem)] min-h-[320px] grid-cols-1 content-start gap-3 overflow-y-auto bg-neutral-50/70 p-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 dark:bg-neutral-950/40">
        <button
          type="button"
          onClick={onOpenSqlLab}
          className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-bp-primary/40 bg-white p-4 text-center text-bp-primary hover:border-bp-primary hover:bg-bp-primary-muted dark:bg-neutral-900"
        >
          <TerminalSquare className="size-6" />
          <span className="text-sm font-semibold">Criar novo metadado</span>
          <span className="text-[11px] text-neutral-500 dark:text-neutral-400">Escreva um SELECT no SQL Lab — ele já entra selecionado aqui.</span>
        </button>
        {lista.map((dataset) => {
          const ativo = escolhidos.includes(dataset.id);
          return (
            <button
              key={dataset.id}
              type="button"
              onClick={() => alternar(dataset.id)}
              aria-pressed={ativo}
              className={`relative flex min-h-36 flex-col rounded-xl border bg-white p-4 text-left shadow-sm transition-colors dark:bg-neutral-900 ${
                ativo
                  ? "border-bp-primary ring-2 ring-bp-primary/30"
                  : "border-neutral-200 hover:border-bp-primary/50 dark:border-neutral-800"
              }`}
            >
              <span
                className={`absolute right-3 top-3 grid size-5 place-items-center rounded-full border ${
                  ativo ? "border-bp-primary bg-bp-primary text-white" : "border-neutral-300 text-transparent dark:border-neutral-600"
                }`}
              >
                <Check className="size-3" />
              </span>
              <span className="flex items-center gap-1.5 pr-7">
                <Database className="size-4 shrink-0 text-bp-primary" />
                <span className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100" title={dataset.name}>
                  {dataset.name}
                </span>
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-neutral-400 dark:text-neutral-500">
                <span className="font-mono">#{dataset.id}</span>
                {dataset.domain && (
                  <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-semibold uppercase dark:bg-neutral-800">{dataset.domain}</span>
                )}
              </span>
              {dataset.description && (
                <span className="mt-2 line-clamp-2 text-xs text-neutral-500 dark:text-neutral-400">{dataset.description}</span>
              )}
              <span className="mt-auto flex items-center gap-3 pt-3 text-[11px] text-neutral-500 dark:text-neutral-400">
                <span className="flex items-center gap-1">
                  <Type className="size-3" /> {dataset.fields.length} campo(s)
                </span>
                <span className="flex items-center gap-1">
                  <Sigma className="size-3" /> {dataset.metrics.length} métrica(s)
                </span>
              </span>
            </button>
          );
        })}
        {lista.length === 0 && (
          <p className="col-span-full p-6 text-center text-sm text-neutral-500 dark:text-neutral-400">Nenhum metadado encontrado.</p>
        )}
      </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 p-4 dark:border-neutral-800">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          <strong className="text-bp-primary">{escolhidos.length}</strong> metadado(s) escolhido(s) para{" "}
          <strong>{dashboardName || "o painel"}</strong>
          {limparModelo(modeloLocal, escolhidos).relacoes.length > 0 && (
            <span className="ml-2 text-xs text-neutral-500 dark:text-neutral-400">· {limparModelo(modeloLocal, escolhidos).relacoes.length} ligação(ões)</span>
          )}
          {erro && <span className="ml-2 text-xs text-red-600 dark:text-red-400">Não foi possível salvar: {erro}</span>}
        </p>
        <button
          type="button"
          disabled={saving || escolhidos.length === 0}
          onClick={() => onConfirm(escolhidos, limparModelo(modeloLocal, escolhidos))}
          title={escolhidos.length === 0 ? "Escolha ao menos um metadado" : undefined}
          className="flex items-center gap-2 rounded-lg bg-bp-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-bp-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? <LoaderCircle className="size-4 animate-spin" /> : null}
          Abrir painel <ArrowRight className="size-4" />
        </button>
      </div>
    </section>
  );
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
