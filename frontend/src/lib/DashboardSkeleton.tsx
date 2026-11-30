/** Placeholder de carregamento pros painéis de KPI + 2 gráficos + tabela (Trâmites e
 * Ciclo da conta) — a consulta ao Oracle ao vivo pode levar alguns segundos, e um
 * texto solto ("Carregando…") numa tela quase vazia dá sensação de tela branca/travada.
 * Um esqueleto com o contorno dos cards já deixa claro que o layout está vindo. */
export function DashboardSkeleton({ kpis }: { kpis: 3 | 4 }) {
  // Classes literais (não interpoladas) — o scanner do Tailwind só gera CSS pra
  // classes que aparecem escritas por extenso no código-fonte.
  const kpiGridClass =
    kpis === 4 ? "grid grid-cols-2 gap-4 md:grid-cols-4" : "grid grid-cols-2 gap-4 md:grid-cols-3";

  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      <div className={kpiGridClass}>
        {Array.from({ length: kpis }).map((_, index) => (
          <div key={index} className="chart-card animate-pulse rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="h-3 w-20 rounded bg-neutral-200 dark:bg-neutral-700" />
            <div className="mt-3 h-7 w-24 rounded bg-neutral-200 dark:bg-neutral-700" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, index) => (
          <div
            key={index}
            className="chart-card animate-pulse rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="h-4 w-40 rounded bg-neutral-200 dark:bg-neutral-700" />
            <div className="mt-4 h-64 rounded bg-neutral-100 dark:bg-neutral-800" />
          </div>
        ))}
      </div>
      <div className="chart-card h-40 animate-pulse rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] dark:border-neutral-800 dark:bg-neutral-900" />
    </div>
  );
}

/** Placeholder pra uma tabela isolada carregando — mesmo padrão visual do
 * DashboardSkeleton, pra quando só a tabela está pendente (o resto da tela, como
 * filtros e KPIs, já está pronto). */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="chart-card animate-pulse rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900" aria-hidden="true">
      <div className="h-3 w-32 rounded bg-neutral-200 dark:bg-neutral-700" />
      <div className="mt-4 space-y-2">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="h-8 rounded bg-neutral-100 dark:bg-neutral-800" />
        ))}
      </div>
    </div>
  );
}
