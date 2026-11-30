import { useMemo, useState, type DragEvent } from "react";
import { Check, Code2, Database, GripVertical, List, LoaderCircle, Network, Plus, Search, Sigma, TerminalSquare, X } from "lucide-react";

import { IconeTipoCampo } from "./IconeTipoCampo";

import { MODELO_VAZIO, ModeloMetadadosCanvas, limparModelo } from "./ModeloMetadados";
import type { CatalogDataset, CatalogField, ModeloMetadados } from "./types";

const TIPO_ARRASTE = "application/x-bp-metadado";

/** "Metadados do painel" (como no weKnow): escolhe quais fontes de dados pertencem
 * ao painel aberto. O painel "Fontes de dados" do Studio passa a listar só essas,
 * pra quem monta o painel não se perder no catálogo inteiro. Adiciona clicando ou
 * arrastando da lista da esquerda para a área da direita. A seleção fica em
 * `layout.metadados` do dashboard (mesma coluna JSON, sem migração). */
export function MetadadosModal({
  datasets,
  selecionados,
  dashboardName,
  saving,
  modelo,
  onConfirm,
  onClose,
  onOpenSqlLab,
  onViewSql,
}: {
  datasets: CatalogDataset[];
  selecionados: string[];
  dashboardName: string;
  modelo?: ModeloMetadados;
  saving?: boolean;
  onConfirm: (ids: string[], modelo: ModeloMetadados) => void;
  onClose: () => void;
  onOpenSqlLab?: () => void;
  onViewSql?: (datasetId: string) => void;
}) {
  const [arrastando, setArrastando] = useState(false);
  const [escolhidos, setEscolhidos] = useState<string[]>(selecionados);
  const [busca, setBusca] = useState("");
  const porId = useMemo(() => new Map(datasets.map((dataset) => [dataset.id, dataset])), [datasets]);
  // "lista" = escolher os metadados; "modelo" = posicionar as caixas e ligar os campos
  // (mesmo comportamento da etapa de metadados, agora também aqui dentro do painel).
  const [visao, setVisao] = useState<"lista" | "modelo">("lista");
  const [modeloLocal, setModeloLocal] = useState<ModeloMetadados>(modelo ?? MODELO_VAZIO);
  const termo = normalizar(busca);
  const lista = datasets.filter(
    (dataset) => !termo || normalizar(`${dataset.id} ${dataset.name} ${dataset.domain ?? ""}`).includes(termo),
  );

  function alternar(id: string) {
    setEscolhidos((atual) => (atual.includes(id) ? atual.filter((item) => item !== id) : [...atual, id]));
  }

  function adicionar(id: string) {
    setEscolhidos((atual) => (atual.includes(id) ? atual : [...atual, id]));
  }

  function soltar(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setArrastando(false);
    const id = event.dataTransfer.getData(TIPO_ARRASTE);
    if (id && porId.has(id)) adicionar(id);
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/40 p-4">
      <div className="flex h-[88vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white shadow-xl dark:bg-neutral-900">
        <div className="flex items-center justify-between border-b border-neutral-100 p-4 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            <Database className="size-4 text-bp-primary" />
            <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
              Metadados do painel <span className="text-bp-primary">{dashboardName || "sem nome"}</span>
            </h2>
            <span className="rounded-full bg-bp-primary-muted px-2 py-0.5 text-[11px] font-semibold text-bp-primary">
              {escolhidos.length} selecionado(s)
            </span>
            {escolhidos.length > 0 && (
              <button type="button" onClick={() => setEscolhidos([])} className="text-xs font-semibold text-neutral-500 underline hover:text-red-600 dark:text-neutral-400">
                Limpar seleção
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-neutral-100 p-0.5 text-xs dark:bg-neutral-800">
              <button
                type="button"
                onClick={() => setVisao("lista")}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold ${visao === "lista" ? "bg-white text-bp-primary shadow-sm dark:bg-neutral-900" : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
              >
                <List className="size-3.5" /> Lista
              </button>
              <button
                type="button"
                onClick={() => setVisao("modelo")}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold ${visao === "modelo" ? "bg-white text-bp-primary shadow-sm dark:bg-neutral-900" : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
              >
                <Network className="size-3.5" /> Modelo
              </button>
            </div>
            {onOpenSqlLab && (
              <button
                type="button"
                onClick={onOpenSqlLab}
                className="flex items-center gap-1.5 rounded-lg border border-dashed border-bp-primary/40 bg-bp-primary-muted px-3 py-1.5 text-xs font-semibold text-bp-primary hover:border-bp-primary"
              >
                <TerminalSquare className="size-3.5" /> Nova fonte via SQL (SQL Lab)
              </button>
            )}
          <button type="button" onClick={onClose} className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 dark:text-neutral-500 dark:hover:bg-neutral-800">
            <X className="size-4" />
          </button>
          </div>
        </div>

        {visao === "modelo" ? (
          // Mesma visão Modelo da etapa de metadados: caixas arrastáveis e ligações entre campos (filtro cruzado).
          <div className="min-h-0 flex-1 overflow-auto">
            <ModeloMetadadosCanvas datasets={datasets} escolhidos={escolhidos} modelo={modeloLocal} onChange={setModeloLocal} />
          </div>
        ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-80 shrink-0 flex-col border-r border-neutral-100 dark:border-neutral-800">
            <div className="border-b border-neutral-100 p-3 dark:border-neutral-800">
              <label className="relative block">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
                <input
                  value={busca}
                  onChange={(event) => setBusca(event.target.value)}
                  placeholder="Buscar por código ou nome…"
                  className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-8 pr-2 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
              </label>
              <p className="mt-2 text-[11px] text-neutral-400 dark:text-neutral-500">
                {datasets.length} metadado(s) no catálogo. Arraste para a direita ou clique para adicionar/tirar.
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="grid grid-cols-[56px_1fr_24px] border-b border-neutral-100 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400 dark:border-neutral-800 dark:text-neutral-500">
                <span>Código</span>
                <span>Nome</span>
                <span />
              </div>
              {lista.map((dataset) => {
                const ativo = escolhidos.includes(dataset.id);
                return (
                  <button
                    key={dataset.id}
                    type="button"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData(TIPO_ARRASTE, dataset.id);
                      event.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => alternar(dataset.id)}
                    title={`${dataset.name} — arraste para a direita ou clique`}
                    className={`grid w-full cursor-grab grid-cols-[56px_1fr_24px] items-center px-3 py-1.5 text-left text-xs active:cursor-grabbing ${
                      ativo
                        ? "bg-bp-primary-muted text-bp-primary"
                        : "text-neutral-700 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800"
                    }`}
                  >
                    <span className="font-mono text-[11px] opacity-70">{dataset.id}</span>
                    <span className="truncate">{dataset.name}</span>
                    {ativo ? <Check className="size-3.5" /> : <Plus className="size-3.5 opacity-40" />}
                  </button>
                );
              })}
              {lista.length === 0 && <p className="p-3 text-xs text-neutral-500 dark:text-neutral-400">Nenhum metadado encontrado.</p>}
            </div>
          </aside>

          <section
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(TIPO_ARRASTE)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setArrastando(true);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setArrastando(false);
            }}
            onDrop={soltar}
            className={`min-w-0 flex-1 overflow-auto p-4 transition-colors ${
              arrastando
                ? "bg-bp-primary-muted outline-2 -outline-offset-8 outline-dashed outline-bp-primary"
                : "bg-neutral-50 dark:bg-neutral-950"
            }`}
          >
            {escolhidos.length === 0 ? (
              <div className="grid h-full place-items-center text-center">
                <div>
                  <Database className="mx-auto mb-3 size-10 text-neutral-300 dark:text-neutral-600" />
                  <GripVertical className="mx-auto -mt-2 mb-2 size-5 text-neutral-300 dark:text-neutral-600" />
                  <p className="font-medium text-neutral-700 dark:text-neutral-300">Arraste os metadados para cá</p>
                  <p className="mt-1 max-w-sm text-sm text-neutral-500 dark:text-neutral-400">
                    Arraste (ou clique) na lista ao lado as fontes de dados que este painel usa. Sem nenhuma escolhida, o "Novo indicador" mostra o catálogo inteiro.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-start gap-4">
                {escolhidos.map((id) => {
                  const dataset = porId.get(id);
                  return dataset ? (
                    <CartaoMetadado key={id} dataset={dataset} onRemover={() => alternar(id)} onViewSql={onViewSql} />
                  ) : (
                    <div key={id} className="w-72 rounded-lg border border-dashed border-neutral-300 p-3 text-xs text-neutral-500 dark:border-neutral-700">
                      Fonte {id} não está mais no catálogo.
                      <button type="button" onClick={() => alternar(id)} className="ml-2 font-semibold text-red-600 hover:underline">
                        Remover
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-neutral-100 p-3 dark:border-neutral-800">
          {limparModelo(modeloLocal, escolhidos).relacoes.length > 0 && (
            <span className="mr-auto text-xs text-neutral-500 dark:text-neutral-400">
              {limparModelo(modeloLocal, escolhidos).relacoes.length} ligação(ões) entre os metadados
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => onConfirm(escolhidos, limparModelo(modeloLocal, escolhidos))}
            className="flex items-center gap-2 rounded-lg bg-bp-primary px-5 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
          >
            {saving && <LoaderCircle className="size-4 animate-spin" />}
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

function CartaoMetadado({
  dataset,
  onRemover,
  onViewSql,
}: {
  dataset: CatalogDataset;
  onRemover: () => void;
  onViewSql?: (datasetId: string) => void;
}) {
  const [filtro, setFiltro] = useState("");
  const campos = useMemo(() => {
    const vistos = new Set<string>();
    return [...dataset.fields, ...dataset.metrics].filter((campo) => {
      if (vistos.has(campo.key)) return false;
      vistos.add(campo.key);
      return true;
    });
  }, [dataset]);
  const termo = normalizar(filtro);
  const visiveis = campos.filter((campo) => !termo || normalizar(`${campo.label} ${campo.key}`).includes(termo));

  return (
    <div className="w-72 overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-center gap-2 border-b border-neutral-100 bg-neutral-50 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-800">
        <Database className="size-3.5 shrink-0 text-bp-primary" />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-neutral-800 dark:text-neutral-100" title={dataset.name}>
          {dataset.name}
        </span>
        {onViewSql && (
          <button type="button" onClick={() => onViewSql(dataset.id)} title="Ver SQL" className="rounded p-0.5 text-neutral-400 hover:text-bp-primary">
            <Code2 className="size-3.5" />
          </button>
        )}
        <button type="button" onClick={onRemover} title="Tirar do painel" className="rounded p-0.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40">
          <X className="size-3.5" />
        </button>
      </div>
      <div className="border-b border-neutral-100 px-3 py-1.5 dark:border-neutral-800">
        <input
          value={filtro}
          onChange={(event) => setFiltro(event.target.value)}
          placeholder="Digite para filtrar…"
          className="w-full bg-transparent text-[11px] text-neutral-700 outline-none placeholder:text-neutral-400 dark:text-neutral-300"
        />
      </div>
      <ul className="max-h-72 overflow-y-auto py-1">
        {visiveis.map((campo) => (
          <li key={campo.key} className="flex items-center gap-2 px-3 py-1 text-xs text-neutral-700 dark:text-neutral-300" title={campo.key}>
            <IconeCampo campo={campo} />
            <span className="truncate">{campo.label}</span>
            {campo.default_aggregation && (
              <span className="ml-auto shrink-0 rounded bg-bp-primary-muted px-1 text-[9px] font-semibold uppercase text-bp-primary">
                {campo.default_aggregation}
              </span>
            )}
          </li>
        ))}
        {visiveis.length === 0 && <li className="px-3 py-1 text-[11px] text-neutral-400">Nenhum campo.</li>}
      </ul>
    </div>
  );
}

function IconeCampo({ campo }: { campo: CatalogField }) {
  const classe = "size-3.5 shrink-0 text-neutral-400";
  if (campo.kind === "metric") return <Sigma className={classe} />;
  return <IconeTipoCampo campo={campo} className={classe} />;
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
