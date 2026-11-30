import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, BookOpen, ChevronRight, Database, Folder, Lock, UserRound } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { useAuth } from "@/app/useAuth";
import { apiFetch, ApiError } from "@/lib/api";

type CatalogIndicator = {
  id: number;
  name: string;
  description: string | null;
  status: string;
  objective: string | null;
  formula_description: string | null;
  business_owner: string | null;
  technical_owner: string | null;
  update_frequency: string | null;
  data_classification: string;
  known_limitations: string | null;
  domain_id: number | null;
  domain_slug?: string | null;
  domain_name?: string | null;
};

type PainelResumo = { id: number; name: string; status: string; layout?: { items?: { indicatorId?: number | string; indicator_id?: number | string }[] } | null };

type Pasta = { key: string; nome: string; itens: CatalogIndicator[]; publicados: number };

const SEM_PASTA = "sem-pasta";

/** Primeiro painel (publicados antes) em que cada indicador aparece — para o card
 * levar direto ao gráfico em vez de abrir o Studio vazio. */
function paineisPorIndicador(paineis: PainelResumo[] | undefined): Map<string, PainelResumo> {
  const mapa = new Map<string, PainelResumo>();
  const ordenados = [...(paineis ?? [])].sort((a, b) => Number(b.status === "published") - Number(a.status === "published"));
  for (const painel of ordenados) {
    for (const item of painel.layout?.items ?? []) {
      const id = item.indicatorId ?? item.indicator_id;
      if (id !== undefined && !mapa.has(String(id))) mapa.set(String(id), painel);
    }
  }
  return mapa;
}

/** Pasta = domínio do indicador (FATURAMENTO, ASSISTENCIAL…). Sem domínio cai em "Sem pasta". */
function agruparPorPasta(indicadores: CatalogIndicator[] | undefined): Pasta[] {
  const mapa = new Map<string, Pasta>();
  for (const item of indicadores ?? []) {
    const key = item.domain_slug || (item.domain_id != null ? `dominio-${item.domain_id}` : SEM_PASTA);
    const nome = item.domain_name || item.domain_slug || (item.domain_id != null ? `Domínio ${item.domain_id}` : "Sem pasta");
    const pasta = mapa.get(key) ?? { key, nome, itens: [], publicados: 0 };
    pasta.itens.push(item);
    if (item.status === "published") pasta.publicados += 1;
    mapa.set(key, pasta);
  }
  return [...mapa.values()].sort((a, b) => {
    if (a.key === SEM_PASTA) return 1;
    if (b.key === SEM_PASTA) return -1;
    return a.nome.localeCompare(b.nome, "pt-BR");
  });
}

const CLASSIFICATION: Record<string, string> = {
  publico: "Público",
  interno: "Interno",
  restrito: "Restrito",
  sensivel_lgpd: "Sensível (LGPD)",
};

function IndicatorCard({ item, canEdit, painel }: { item: CatalogIndicator; canEdit: boolean; painel?: PainelResumo }) {
  return (
    <article className="flex flex-col rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="font-semibold text-neutral-900 dark:text-neutral-100">{item.name}</h2><p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{item.objective || item.description || "Objetivo ainda não documentado."}</p></div>
        <span className="rounded-full bg-bp-primary-muted px-2 py-1 text-[10px] font-semibold uppercase text-bp-primary">{item.status}</span>
      </div>
      <dl className="mt-4 space-y-2 border-t border-neutral-100 pt-4 text-xs dark:border-neutral-800">
        <div className="flex items-center gap-2"><Lock className="size-3.5 text-neutral-400" /><dt className="text-neutral-500">Classificação:</dt><dd className="text-neutral-700 dark:text-neutral-300">{CLASSIFICATION[item.data_classification] ?? item.data_classification}</dd></div>
        <div className="flex items-center gap-2"><UserRound className="size-3.5 text-neutral-400" /><dt className="text-neutral-500">Responsável:</dt><dd className="text-neutral-700 dark:text-neutral-300">{item.business_owner || item.technical_owner || "Não informado"}</dd></div>
        <div className="flex items-center gap-2"><Database className="size-3.5 text-neutral-400" /><dt className="text-neutral-500">Atualização:</dt><dd className="text-neutral-700 dark:text-neutral-300">{item.update_frequency || "Não informada"}</dd></div>
      </dl>
      {item.known_limitations && <p className="mt-3 flex gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{item.known_limitations}</p>}
      {canEdit && (
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-4 text-sm">
          {painel && <Link to={`/studio?dashboard=${painel.id}&indicator=${item.id}`} title={`Painel: ${painel.name}`} className="font-semibold text-bp-primary hover:underline">Abrir painel →</Link>}
          <Link to={`/studio?indicator=${item.id}`} className={painel ? "text-neutral-500 hover:text-bp-primary hover:underline dark:text-neutral-400" : "font-semibold text-bp-primary hover:underline"}>Editar no Studio →</Link>
        </div>
      )}
    </article>
  );
}

export function CatalogPage() {
  const { usuario } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const pastaAtual = searchParams.get("pasta");
  const canEdit = Boolean(usuario?.role === "admin" || usuario?.roles?.some((role) => role === "creator" || role === "governance"));
  const query = useQuery({
    queryKey: ["catalogo", "indicadores"],
    queryFn: () => apiFetch<CatalogIndicator[]>("/studio/indicators"),
  });
  const paineisQuery = useQuery({
    queryKey: ["catalogo", "paineis"],
    queryFn: () => apiFetch<PainelResumo[]>("/studio/dashboards"),
    enabled: canEdit,
  });
  const painelDe = paineisPorIndicador(paineisQuery.data);
  const pastas = agruparPorPasta(query.data);
  const pasta = pastaAtual ? pastas.find((item) => item.key === pastaAtual) : undefined;

  function abrirPasta(key: string | null) {
    const next = new URLSearchParams(searchParams);
    if (key) next.set("pasta", key);
    else next.delete("pasta");
    setSearchParams(next);
  }

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      <header>
        <div className="mb-1 flex items-center gap-2 text-bp-primary"><BookOpen className="size-5" /><span className="text-xs font-semibold uppercase tracking-[0.14em]">Catálogo governado</span></div>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
          {pastaAtual ? (
            <>
              <button type="button" onClick={() => abrirPasta(null)} className="text-neutral-500 hover:text-bp-primary dark:text-neutral-400">Meus indicadores</button>
              <ChevronRight className="size-5 text-neutral-400" />
              <span>{pasta?.nome ?? "Pasta"}</span>
            </>
          ) : (
            "Meus indicadores"
          )}
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          {pastaAtual ? `${pasta?.itens.length ?? 0} indicador(es) nesta pasta.` : "Indicadores publicados e autorizados para seus domínios, organizados por pasta."}
        </p>
      </header>

      {query.isLoading && <p className="text-sm text-neutral-500">Carregando catálogo…</p>}
      {query.isError && <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{query.error instanceof ApiError ? query.error.message : "Não foi possível carregar o catálogo."}</p>}
      {query.data?.length === 0 && <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">Nenhum indicador publicado está disponível nos seus domínios.</div>}

      {!pastaAtual && query.data && query.data.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {pastas.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => abrirPasta(item.key)}
              className="group flex items-center gap-4 rounded-xl border border-neutral-200 bg-white p-5 text-left shadow-sm transition hover:border-bp-primary/50 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900"
            >
              <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-bp-primary-muted text-bp-primary">
                <Folder className="size-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-neutral-900 group-hover:text-bp-primary dark:text-neutral-100">{item.nome}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  {item.itens.length} indicador(es){item.publicados !== item.itens.length ? ` · ${item.publicados} publicado(s)` : ""}
                </span>
              </span>
              <ChevronRight className="size-4 text-neutral-400 group-hover:text-bp-primary" />
            </button>
          ))}
        </div>
      )}

      {pastaAtual && query.data && (
        <>
          <div>
            <button type="button" onClick={() => abrirPasta(null)} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm font-semibold text-neutral-600 hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-800 dark:text-neutral-300">
              <ArrowLeft className="size-4" /> Voltar às pastas
            </button>
          </div>
          {!pasta && <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">Pasta não encontrada ou sem indicadores disponíveis.</div>}
          {pasta && (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {pasta.itens.map((item) => (
                <IndicatorCard key={item.id} item={item} canEdit={canEdit} painel={painelDe.get(String(item.id))} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
