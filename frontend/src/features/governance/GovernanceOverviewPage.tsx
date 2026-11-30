import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  Code2,
  FileText,
  History,
  LayoutGrid,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { Link } from "react-router-dom";

import { useAuth } from "@/app/useAuth";
import { apiFetch, ApiError } from "@/lib/api";

type IndicatorAuditItem = {
  id: number;
  slug: string;
  name: string;
  status: string;
  domain_slug: string | null;
  dataset_id: number;
};

type RecentChangeItem = {
  entity_type: "indicator" | "dataset";
  indicator_id: number | null;
  indicator_name: string | null;
  dataset_id: number | null;
  dataset_name: string | null;
  changed_by: string;
  changed_at: string;
  change_type: string;
  previous_status: string | null;
  new_status: string | null;
  justification: string | null;
};

const CHANGE_TYPE_LABEL: Record<string, string> = {
  created: "Criação",
  sql_updated: "SQL atualizado",
  metadata_updated: "Metadados atualizados",
  sql_saved: "SQL salvo",
  sql_restored: "Versão restaurada",
};

type GovernanceOverview = {
  total_indicators: number;
  by_status: Record<string, number>;
  by_data_classification: Record<string, number>;
  published_missing_documentation: IndicatorAuditItem[];
  avg_days_to_publish: number | null;
  recent_changes: RecentChangeItem[];
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Rascunho",
  review: "Em revisão",
  approved: "Aprovado",
  published: "Publicado",
  archived: "Arquivado",
};

const CLASSIFICATION_LABEL: Record<string, string> = {
  publico: "Público",
  interno: "Interno",
  restrito: "Restrito",
  sensivel_lgpd: "Sensível (LGPD)",
};

export function GovernanceOverviewPage() {
  const { usuario } = useAuth();
  const canViewSql = usuario?.role === "admin" || usuario?.roles?.includes("developer");
  const overviewQuery = useQuery({
    queryKey: ["governance", "overview"],
    queryFn: () => apiFetch<GovernanceOverview>("/governance/overview"),
  });

  return (
    <div className="governance-page flex flex-col gap-6 p-4 sm:p-6">
      <div>
        <div className="mb-1 flex items-center gap-2 text-bp-primary">
          <ShieldCheck className="size-5" />
          <span className="text-xs font-semibold uppercase tracking-[0.14em]">Administração</span>
        </div>
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Governança de dados</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          Panorama da maturidade dos indicadores — documentação, tempo de publicação e trilha de mudanças.
        </p>
      </div>

      {overviewQuery.isLoading && (
        <p className="text-sm text-neutral-500 dark:text-neutral-400">Carregando…</p>
      )}

      {overviewQuery.isError && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {overviewQuery.error instanceof ApiError
            ? overviewQuery.error.message
            : "Não foi possível carregar o panorama de governança."}
        </p>
      )}

      {overviewQuery.data && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <SummaryCard icon={LayoutGrid} label="Indicadores cadastrados" value={overviewQuery.data.total_indicators} />
            <SummaryCard
              icon={AlertTriangle}
              label="Publicados sem documentação"
              value={overviewQuery.data.published_missing_documentation.length}
              tone={overviewQuery.data.published_missing_documentation.length > 0 ? "warning" : "ok"}
            />
            <SummaryCard
              icon={CalendarClock}
              label="Dias médios até publicar"
              value={overviewQuery.data.avg_days_to_publish ?? "—"}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <BreakdownCard title="Por status" data={overviewQuery.data.by_status} labels={STATUS_LABEL} />
            <BreakdownCard
              title="Por classificação de dado"
              data={overviewQuery.data.by_data_classification}
              labels={CLASSIFICATION_LABEL}
              icon={Lock}
            />
          </div>

          <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
            <div className="mb-3 flex items-center gap-2">
              <FileText className="size-4 text-bp-primary" />
              <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Publicados sem objetivo/memória de cálculo</h2>
            </div>
            {overviewQuery.data.published_missing_documentation.length === 0 ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhum — todo indicador publicado tem documentação.</p>
            ) : (
              <>
                <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">
                  Criados antes da exigência de documentação (2026-09-19) ou por algum caminho que não
                  passou pelo portão do Studio. Vale revisar e completar.
                </p>
                <div className="space-y-1.5">
                  {overviewQuery.data.published_missing_documentation.map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm dark:border-amber-900 dark:bg-amber-950/30">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-neutral-800 dark:text-neutral-200">{item.name}</span>
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">{item.slug}</span>
                        {canViewSql && (
                          <Link
                            to={`/admin/consultas?dataset=${item.dataset_id}`}
                            title="Ver consulta SQL desta fonte"
                            className="text-neutral-400 hover:text-bp-primary"
                          >
                            <Code2 className="size-3.5" />
                          </Link>
                        )}
                      </div>
                      {item.domain_slug && (
                        <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
                          {item.domain_slug}
                        </span>
                      )}
                      <Link to="/studio" className="text-xs font-semibold text-bp-primary hover:underline">Revisar no Studio →</Link>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
            <div className="mb-3 flex items-center gap-2">
              <History className="size-4 text-bp-primary" />
              <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Mudanças recentes</h2>
            </div>
            {overviewQuery.data.recent_changes.length === 0 ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhuma mudança registrada ainda.</p>
            ) : (
              <div className="space-y-1.5 text-sm">
                {overviewQuery.data.recent_changes.map((entry, index) => (
                  <div key={index} className="rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-800/60">
                    <span className="text-neutral-400 dark:text-neutral-500">{new Date(entry.changed_at).toLocaleString("pt-BR")}</span>
                    {" — "}
                    {entry.entity_type === "dataset" ? (
                      <>
                        <span className="font-medium text-neutral-800 dark:text-neutral-200">{entry.dataset_name}</span>
                        {canViewSql && entry.dataset_id !== null && (
                          <Link to={`/admin/consultas?dataset=${entry.dataset_id}`} className="ml-1.5 text-neutral-400 hover:text-bp-primary">
                            <Code2 className="inline size-3.5" />
                          </Link>
                        )}
                      </>
                    ) : (
                      <span className="font-medium text-neutral-800 dark:text-neutral-200">{entry.indicator_name}</span>
                    )}
                    {" · "}
                    <span className="text-neutral-600 dark:text-neutral-300">{entry.changed_by}</span>
                    {" — "}
                    {entry.previous_status && entry.new_status ? (
                      <span className="text-neutral-600 dark:text-neutral-300">
                        {STATUS_LABEL[entry.previous_status] ?? entry.previous_status} → {STATUS_LABEL[entry.new_status] ?? entry.new_status}
                      </span>
                    ) : (
                      <span className="text-neutral-600 dark:text-neutral-300">{CHANGE_TYPE_LABEL[entry.change_type] ?? entry.change_type}</span>
                    )}
                    {entry.justification && <span className="text-neutral-500 dark:text-neutral-400"> — {entry.justification}</span>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  tone = "neutral",
}: {
  icon: typeof LayoutGrid;
  label: string;
  value: number | string;
  tone?: "neutral" | "warning" | "ok";
}) {
  const toneClass =
    tone === "warning" ? "text-amber-600 dark:text-amber-400" : tone === "ok" ? "text-bp-green-dark" : "text-neutral-900 dark:text-neutral-100";
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-2 flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
        <Icon className="size-4 text-bp-primary" />
        {label}
      </div>
      <div className={`text-2xl font-semibold tabular-nums ${toneClass}`}>
        {typeof value === "number" ? value.toLocaleString("pt-BR") : value}
      </div>
    </div>
  );
}

function BreakdownCard({
  title,
  data,
  labels,
  icon: Icon = LayoutGrid,
}: {
  title: string;
  data: Record<string, number>;
  labels: Record<string, string>;
  icon?: typeof LayoutGrid;
}) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, count]) => sum + count, 0) || 1;
  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-3 flex items-center gap-2">
        <Icon className="size-4 text-bp-primary" />
        <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">{title}</h2>
      </div>
      {entries.length === 0 ? (
        <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhum indicador cadastrado ainda.</p>
      ) : (
        <div className="space-y-2">
          {entries.map(([key, count]) => (
            <div key={key} className="flex items-center gap-3 text-sm">
              <span className="w-32 shrink-0 text-neutral-600 dark:text-neutral-300">{labels[key] ?? key}</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div className="h-full rounded-full bg-bp-primary" style={{ width: `${(count / total) * 100}%` }} />
              </div>
              <span className="w-8 shrink-0 text-right font-semibold tabular-nums text-neutral-800 dark:text-neutral-200">{count}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
