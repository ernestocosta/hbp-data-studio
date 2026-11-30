import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useAuth } from "@/app/useAuth";
import { apiFetch } from "@/lib/api";
import { formatarMoeda } from "@/lib/format";
import { CORES, corPorIdentidade } from "@/lib/palette";
import { useCoresGrafico } from "@/lib/useChartColors";
import { SourceMenu } from "@/features/faturamento/SourceMenu";
import type { ConvenioResumo } from "@/features/faturamento/types";

// Indicador de evolução mensal — o único que vira multi-linha (uma por convênio)
// quando há 2+ convênios marcados, pra comparar a tendência mês a mês.
const SLUG_MENSAL = "faturamento-realizado-mensal-provisorio";

type Indicator = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  dataset_id: number;
  visualization: { type?: "kpi" | "bar" | "line"; format?: string };
};

type Preview = {
  columns: { key: string; label: string; data_type: string }[];
  rows: Record<string, string | number | null>[];
};

const CONVENIO_SLUGS = [
  "faturamento-realizado-total-provisorio",
  "faturamento-realizado-mensal-provisorio",
  "faturamento-realizado-convenio-provisorio",
  "contas-faturadas-mensal-provisorio",
];

function formatCompact(value: unknown): string {
  return typeof value === "number"
    ? new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(value)
    : String(value ?? "");
}

function formatValue(value: unknown, currency: boolean): string {
  if (typeof value !== "number") return String(value ?? "—");
  return currency ? formatarMoeda(value) : value.toLocaleString("pt-BR");
}

function formatCategory(value: unknown): string {
  if (typeof value !== "string") return String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month] = value.split("-");
    return `${month}/${year}`;
  }
  return value.length > 24 ? `${value.slice(0, 24)}…` : value;
}

// Mês corrente (ainda em andamento): a competência que bate com isso tem dado
// parcial — o mês não fechou — e não pode ser lida como se fosse uma queda real.
const MES_CORRENTE = (() => {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
})();

function IndicatorCard({
  indicator,
  preview,
  onToggleConvenio,
  comparison,
  canViewSql,
}: {
  indicator: Indicator;
  preview?: Preview;
  /** Disparado ao clicar numa barra do gráfico "por convênio" — alterna a seleção
   * (o próprio gráfico já vem filtrado do servidor pro conjunto marcado). */
  onToggleConvenio?: (nomeConvenio: string) => void;
  /** Presente só no indicador de evolução mensal quando há 2+ convênios marcados
   * no filtro do painel — substitui a série única por uma linha por convênio (ver
   * PublishedIndicators, que já busca e mescla os dados por convênio). */
  comparison?: {
    rows: (Record<string, string | number | null> & { category: string })[];
    series: { key: string; label: string; color: string }[];
  };
  /** Papel developer/admin — controla o menu "⋯ Ver consulta" que leva pra
   * /admin/consultas. */
  canViewSql?: boolean;
}) {
  const cores = useCoresGrafico();
  const type = indicator.visualization.type ?? "kpi";
  const currency = indicator.visualization.format === "currency";
  const dimension = preview?.columns.find((column) => column.data_type !== "number" && column.data_type !== "integer");
  const measure = preview?.columns.find((column) => column.data_type === "number" || column.data_type === "integer");
  // Anotado explicitamente: sem isso o TS esquece a assinatura de índice do spread e
  // trata cada linha como só { category: string }, quebrando o acesso por measureKey
  // mais abaixo (usado pro agrupamento de "Outros").
  const rows: (Record<string, string | number | null> & { category: string })[] = (
    preview?.rows ?? []
  ).map((row) => ({
    ...row,
    category: dimension ? formatCategory(row[dimension.key]) : "Total",
  }));
  // Índice da competência corrente (mês em andamento, dado parcial) dentro de `rows`
  // — usado pelo dot/label customizados da linha (closure por índice, não por payload,
  // já que `rows` já carrega o campo de dimensão bruto usado aqui).
  const partialIndex = dimension
    ? rows.findIndex((row) => typeof row[dimension.key] === "string" && (row[dimension.key] as string).startsWith(MES_CORRENTE))
    : -1;

  if (type === "kpi") {
    const key = measure?.key ?? preview?.columns[0]?.key;
    return (
      // h-full + flex/justify-center: sem isso, esse card fica com a altura do
      // próprio conteúdo (bem baixo) enquanto divide a linha do grid com o
      // gráfico de linha ao lado (bem alto) — a CÉLULA do grid se estica pra
      // acompanhar o vizinho, mas o card (border/fundo) não, sobrando fundo da
      // página em branco embaixo dele até a próxima linha de cards começar.
      <article className="chart-card flex h-full flex-col justify-center rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-400 dark:text-neutral-500">Indicador publicado</p>
          {canViewSql && <SourceMenu href={`/admin/consultas?dataset=${indicator.dataset_id}`} />}
        </div>
        <h2 className="mt-2 text-sm font-medium text-neutral-600 dark:text-neutral-400">{indicator.name}</h2>
        <p className="mt-3 text-3xl font-semibold text-bp-primary">
          {formatValue(key ? preview?.rows[0]?.[key] : null, currency)}
        </p>
      </article>
    );
  }

  if (type === "line" && comparison) {
    return (
      <article className="chart-card h-full rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-neutral-800 dark:text-neutral-200">{indicator.name}</h2>
          <span className="rounded-full bg-bp-primary-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-bp-primary">
            Comparando {comparison.series.length} convênios
          </span>
          {canViewSql && <SourceMenu href={`/admin/consultas?dataset=${indicator.dataset_id}`} />}
        </div>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={comparison.rows} margin={{ top: 8 }}>
            <CartesianGrid vertical={false} stroke={cores.gridline} />
            <XAxis dataKey="category" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} tickFormatter={(value) => (currency ? `${Math.round(value / 1_000_000)} mi` : String(value))} />
            <Tooltip
              formatter={(value, name) => [formatValue(value, currency), name]}
              cursor={{ stroke: cores.gridline }}
              contentStyle={{ fontSize: 12, borderColor: cores.gridline, borderRadius: 8, backgroundColor: cores.surface, color: cores.ink.primary, boxShadow: "0 4px 16px rgba(16, 24, 24, 0.12)" }}
            />
            <Legend wrapperStyle={{ fontSize: 11, color: cores.ink.secondary }} />
            {comparison.series.map((serie) => (
              <Line key={serie.key} type="monotone" dataKey={serie.key} name={serie.label} stroke={serie.color} strokeWidth={2.5} dot={{ r: 2.5, fill: serie.color }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </article>
    );
  }

  const porConvenio = dimension?.key === "nm_convenio";
  const gradientId = `indicator-grad-${indicator.id}`;
  const measureKey = measure?.key ?? "";

  // Paleta categórica é boa até ~6-7 séries carregando significado ao mesmo tempo
  // (auditoria de dashboards, set/2026) — corCategorica cicla de 8 em 8, então com mais
  // convênios que isso duas barras diferentes acabam com a mesma cor. Mantém os 6
  // maiores com cor própria e agrupa o resto num "Outros" cinza neutro.
  const TOP_CATEGORICO = 6;
  const ordenadas = porConvenio
    ? [...rows].sort((a, b) => (Number(b[measureKey]) || 0) - (Number(a[measureKey]) || 0))
    : rows;
  const agrupouOutros = porConvenio && ordenadas.length > TOP_CATEGORICO;
  const chartRows = agrupouOutros
    ? [
        ...ordenadas.slice(0, TOP_CATEGORICO),
        {
          ...ordenadas[0],
          category: "Outros",
          // Zera o campo de dimensão original (ex.: nm_convenio) que veio do spread de
          // ordenadas[0] — sem isso essa linha sintética ficava com o nome do convênio
          // #1 "por baixo", e clicar em "Outros" acabava filtrando por ele por engano.
          ...(dimension ? { [dimension.key]: null } : {}),
          [measureKey]: ordenadas
            .slice(TOP_CATEGORICO)
            .reduce((soma, row) => soma + (Number(row[measureKey]) || 0), 0),
        },
      ]
    : porConvenio
      ? ordenadas
      : rows.slice(0, 12);

  // Folga de 18% acima da barra mais alta, pro rótulo (LabelList "top") não
  // cortar na borda do card — calculada aqui, em vez de um domain como função
  // `(dataMax) => dataMax * 1.18` direto no eixo, porque o Recharts vinha
  // renderizando um tick absurdo (ex.: "39999999") no topo do eixo Y quando a
  // função de domínio era usada nesse eixo específico; com o número já
  // calculado, o eixo mostra os ticks "nice" normais (0/60/120/180/240 etc.).
  const maiorValor = !porConvenio ? Math.max(0, ...chartRows.map((row) => Number(row[measureKey]) || 0)) : 0;
  const yDomainMax = maiorValor > 0 ? maiorValor * 1.18 : undefined;

  // Sobrepõe um trecho tracejado ligando o penúltimo ponto ao mês corrente — o
  // resto dos dados nesse traço fica null pra não duplicar a linha sólida (Recharts
  // aceita `data` próprio por <Line>, então essa série não afeta a principal).
  const dashedData =
    measure && partialIndex > 0
      ? rows.map((row, i) => (i === partialIndex - 1 || i === partialIndex ? row : { ...row, [measure.key]: null }))
      : null;

  return (
    <article className="chart-card h-full rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="font-semibold text-neutral-800 dark:text-neutral-200">{indicator.name}</h2>
        {type === "line" && partialIndex >= 0 && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
            Mês corrente · dado parcial
          </span>
        )}
        {canViewSql && <SourceMenu href={`/admin/consultas?dataset=${indicator.dataset_id}`} />}
      </div>
      <ResponsiveContainer width="100%" height={280}>
        {type === "line" ? (
          <LineChart data={rows}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CORES.sequencial1} stopOpacity={0.25} />
                <stop offset="100%" stopColor={CORES.sequencial1} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={cores.gridline} />
            <XAxis dataKey="category" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} tickFormatter={(value) => currency ? `${Math.round(value / 1_000_000)} mi` : String(value)} />
            <Tooltip
              formatter={(value, _name, item) => {
                const rawValue = dimension ? item?.payload?.[dimension.key] : null;
                const isPartial = typeof rawValue === "string" && rawValue.startsWith(MES_CORRENTE);
                return `${formatValue(value, currency)}${isPartial ? " (parcial)" : ""}`;
              }}
              cursor={{ stroke: cores.gridline }}
              contentStyle={{ fontSize: 12, borderColor: cores.gridline, borderRadius: 8, backgroundColor: cores.surface, color: cores.ink.primary, boxShadow: "0 4px 16px rgba(16, 24, 24, 0.12)" }}
            />
            <Line
              type="monotone"
              dataKey={measure?.key}
              stroke={CORES.sequencial1}
              strokeWidth={3}
              fill={`url(#${gradientId})`}
              dot={({ cx, cy, index, key }) =>
                index === partialIndex ? (
                  <circle key={key} cx={cx} cy={cy} r={4} fill="#fff" stroke="#b45309" strokeWidth={2} />
                ) : (
                  <circle key={key} cx={cx} cy={cy} r={3} fill="#33b24a" />
                )
              }
            >
              <LabelList
                dataKey={measure?.key}
                position="top"
                content={({ x, y, value, index }) => {
                  const formatted = typeof value === "number" ? new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(value) : String(value ?? "");
                  const isPartial = index === partialIndex;
                  return (
                    <text x={x} y={(y as number) - 8} textAnchor="middle" fontSize={10} fill={isPartial ? "#b45309" : cores.ink.secondary}>
                      {formatted}
                      {isPartial ? " (parcial)" : ""}
                    </text>
                  );
                }}
              />
            </Line>
            {dashedData && (
              <Line
                type="monotone"
                dataKey={measure?.key}
                data={dashedData}
                stroke="#b45309"
                strokeWidth={2}
                strokeDasharray="6 5"
                dot={false}
                activeDot={false}
                isAnimationActive={false}
                legendType="none"
              />
            )}
          </LineChart>
        ) : (
          <BarChart data={chartRows} layout={porConvenio ? "vertical" : "horizontal"} margin={{ top: porConvenio ? 8 : 24, left: porConvenio ? 55 : 0, right: porConvenio ? 48 : 8 }}>
            <defs>
              {porConvenio ? (
                <>
                  {chartRows.map((row, i) =>
                    agrupouOutros && i === chartRows.length - 1 ? null : (
                      <linearGradient key={i} id={`${gradientId}-${i}`} x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor={corPorIdentidade(row.category)} stopOpacity={0.55} />
                        <stop offset="100%" stopColor={corPorIdentidade(row.category)} />
                      </linearGradient>
                    )
                  )}
                  {agrupouOutros && (
                    <linearGradient id={`${gradientId}-outros`} x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor={cores.baseline} stopOpacity={0.7} />
                      <stop offset="100%" stopColor={cores.ink.muted} />
                    </linearGradient>
                  )}
                </>
              ) : (
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CORES.sequencial1} stopOpacity={0.75} />
                  <stop offset="100%" stopColor={CORES.sequencial1} />
                </linearGradient>
              )}
            </defs>
            <CartesianGrid vertical={false} stroke={cores.gridline} />
            <XAxis
              type={porConvenio ? "number" : "category"}
              dataKey={porConvenio ? undefined : "category"}
              tick={{ fontSize: 11 }}
              domain={porConvenio ? [0, (dataMax: number) => dataMax * 1.14] : undefined}
              tickFormatter={porConvenio ? formatCompact : undefined}
            />
            <YAxis
              type={porConvenio ? "category" : "number"}
              dataKey={porConvenio ? "category" : undefined}
              tick={{ fontSize: 10 }}
              width={porConvenio ? 110 : 50}
              domain={yDomainMax !== undefined ? [0, yDomainMax] : undefined}
            />
            <Tooltip
              formatter={(value) => formatValue(value, currency)}
              // stroke explícito: sem isso o Recharts usa o próprio default (#ccc) no
              // retângulo do cursor, que cobre a banda inteira da categoria — não só a
              // barra — e aparece como um contorno em volta do gráfico todo ao clicar.
              cursor={{ fill: cores.cursorTint, stroke: "transparent" }}
              contentStyle={{ fontSize: 12, borderColor: cores.gridline, borderRadius: 8, backgroundColor: cores.surface, color: cores.ink.primary, boxShadow: "0 4px 16px rgba(16, 24, 24, 0.12)" }}
            />
            <Bar
              dataKey={measure?.key}
              radius={[4, 4, 0, 0]}
              onClick={
                porConvenio && onToggleConvenio && dimension
                  ? (data) => onToggleConvenio(String(data.payload?.[dimension.key] ?? ""))
                  : undefined
              }
              cursor={porConvenio && onToggleConvenio ? "pointer" : undefined}
            >
              {porConvenio
                ? chartRows.map((_, i) => (
                    <Cell
                      key={i}
                      fill={
                        agrupouOutros && i === chartRows.length - 1
                          ? `url(#${gradientId}-outros)`
                          : `url(#${gradientId}-${i})`
                      }
                    />
                  ))
                : chartRows.map((_, i) => <Cell key={i} fill={`url(#${gradientId})`} />)}
              <LabelList dataKey={measure?.key} position={porConvenio ? "right" : "top"} formatter={(value: unknown) => typeof value === "number" ? new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(value) : String(value ?? "")} fill={cores.ink.secondary} fontSize={10} />
            </Bar>
          </BarChart>
        )}
      </ResponsiveContainer>
    </article>
  );
}

/** Placeholder pro grid de indicadores publicados (mesmo padrão visual do
 * DashboardSkeleton — bordas e blocos cinza com animate-pulse) — antes disso a aba
 * ficava em branco puro até os dados chegarem, diferente das demais abas do
 * Faturamento, que já usam skeleton. */
function IndicatorsGridSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-hidden="true">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="chart-card h-80 animate-pulse rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="h-4 w-40 rounded bg-neutral-200 dark:bg-neutral-700" />
          <div className="mt-4 h-64 rounded bg-neutral-100 dark:bg-neutral-800" />
        </div>
      ))}
    </div>
  );
}

/** Filtro `cd_convenio` pro corpo do preview — `eq` pra um só, `in` pra vários
 * (comparação); vazio sem seleção nenhuma (mostra tudo, como sempre foi). */
function filtroConvenios(ids: string[]): { field: string; operator: string; value: unknown }[] {
  if (ids.length === 0) return [];
  if (ids.length === 1) return [{ field: "cd_convenio", operator: "eq", value: Number(ids[0]) }];
  return [{ field: "cd_convenio", operator: "in", value: ids.map(Number) }];
}

export function PublishedIndicators({
  dtInicio,
  dtFim,
  cdConvenios,
  convenioOptions,
  onToggleConvenio,
  onLimparConvenios,
}: {
  dtInicio: string;
  dtFim: string;
  cdConvenios: string[];
  /** Lista completa de convênios (pra resolver nome↔id do cross-filter — a linha do
   * indicador "por convênio" só tem o nome, não o cd_convenio). */
  convenioOptions: ConvenioResumo[];
  /** Alterna um convênio no filtro global (o mesmo multi-select do topo) — clicar
   * numa barra do gráfico "por convênio" equivale a marcar/desmarcar esse convênio. */
  onToggleConvenio: (cdConvenio: string) => void;
  /** Limpa só a seleção de convênios, sem mexer no range de competência. */
  onLimparConvenios: () => void;
}) {
  const { usuario } = useAuth();
  const canViewSql = usuario?.role === "admin" || usuario?.roles?.includes("developer");
  const indicatorsQuery = useQuery({
    queryKey: ["faturamento", "published-indicators"],
    queryFn: () => apiFetch<Indicator[]>("/studio/indicators"),
  });
  const indicators = (indicatorsQuery.data ?? [])
    .filter((item) => CONVENIO_SLUGS.includes(item.slug))
    .sort((a, b) => CONVENIO_SLUGS.indexOf(a.slug) - CONVENIO_SLUGS.indexOf(b.slug));
  const mensalIndicator = indicators.find((item) => item.slug === SLUG_MENSAL);
  // 2+ convênios marcados liga o modo comparação: o indicador mensal vira
  // multi-linha (ver comparisonData abaixo) e os demais filtram pro conjunto.
  const isComparing = cdConvenios.length >= 2;

  const nomeParaId = useMemo(
    () => new Map(convenioOptions.map((c) => [c.nm_convenio, String(c.cd_convenio)])),
    [convenioOptions]
  );
  const idParaNome = useMemo(
    () => new Map(convenioOptions.map((c) => [String(c.cd_convenio), c.nm_convenio])),
    [convenioOptions]
  );
  const nomesSelecionados = cdConvenios.map((id) => idParaNome.get(id)).filter((nome): nome is string => Boolean(nome));

  // Nome sem correspondência (ex.: "Outros", agrupamento sintético) não filtra por
  // engano — ver chartRows em IndicatorCard.
  function selecionarConvenioPorNome(nomeConvenio: string) {
    const id = nomeParaId.get(nomeConvenio);
    if (!id) return;
    onToggleConvenio(id);
  }

  const previews = useQueries({
    queries: indicators.map((indicator) => {
      // O indicador mensal em modo comparação não usa este preview único — ver
      // comparisonQueries, que busca um preview por convênio e mescla em séries.
      const pulaConsultaNormal = indicator.slug === SLUG_MENSAL && isComparing;
      return {
        queryKey: ["faturamento", "preview", indicator.id, dtInicio, dtFim, cdConvenios],
        enabled: !pulaConsultaNormal,
        queryFn: () => apiFetch<Preview>(`/studio/indicators/${indicator.id}/preview`, {
          method: "POST",
          body: JSON.stringify({
            parameters: {
              ...(dtInicio ? { dt_inicio: dtInicio } : {}),
              ...(dtFim ? { dt_fim: dtFim } : {}),
            },
            filters: filtroConvenios(cdConvenios),
            limit: 100,
          }),
        }),
      };
    }),
  });

  const comparisonQueries = useQueries({
    queries:
      isComparing && mensalIndicator
        ? cdConvenios.map((id) => ({
            queryKey: ["faturamento", "preview-comparacao", mensalIndicator.id, id, dtInicio, dtFim],
            queryFn: () => apiFetch<Preview>(`/studio/indicators/${mensalIndicator.id}/preview`, {
              method: "POST",
              body: JSON.stringify({
                parameters: {
                  ...(dtInicio ? { dt_inicio: dtInicio } : {}),
                  ...(dtFim ? { dt_fim: dtFim } : {}),
                },
                filters: [{ field: "cd_convenio", operator: "eq", value: Number(id) }],
                limit: 100,
              }),
            }),
          }))
        : [],
  });
  const comparisonLoading = isComparing && comparisonQueries.some((query) => query.isLoading);
  // Cada consulta em comparisonQueries é filtrada por UM convênio só — mescla as N
  // séries por competência (união das datas, `null` onde um convênio não tem dado
  // naquele mês) pra virar um dataset só, uma coluna de valor por convênio.
  const comparisonData = useMemo(() => {
    if (!isComparing || !mensalIndicator) return null;
    const primeiroPreview = comparisonQueries.find((query) => query.data)?.data;
    const dimensionKey = primeiroPreview?.columns.find((c) => c.data_type !== "number" && c.data_type !== "integer")?.key;
    const measureKey = primeiroPreview?.columns.find((c) => c.data_type === "number" || c.data_type === "integer")?.key;
    if (!dimensionKey || !measureKey) return { rows: [], series: [] };
    const categorias = new Set<string>();
    comparisonQueries.forEach((query) => query.data?.rows.forEach((row) => categorias.add(String(row[dimensionKey]))));
    const rows = Array.from(categorias)
      .sort()
      .map((raw) => {
        const row: Record<string, string | number | null> & { category: string } = { category: formatCategory(raw) };
        cdConvenios.forEach((id, index) => {
          const match = comparisonQueries[index]?.data?.rows.find((item) => String(item[dimensionKey]) === raw);
          row[id] = match && typeof match[measureKey] === "number" ? (match[measureKey] as number) : null;
        });
        return row;
      });
    const series = cdConvenios.map((id) => {
      const nome = idParaNome.get(id) ?? id;
      return { key: id, label: nome, color: corPorIdentidade(nome) };
    });
    return { rows, series };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- comparisonQueries é recriado a cada render (useQueries); dataUpdatedAt cobre "dado mudou de verdade".
  }, [isComparing, mensalIndicator, cdConvenios, idParaNome, comparisonQueries.map((query) => query.dataUpdatedAt ?? 0).join("-")]);

  if (indicatorsQuery.isLoading) return <IndicatorsGridSkeleton />;
  if (indicatorsQuery.isError) return <p className="text-sm text-red-600 dark:text-red-400">Não foi possível carregar os indicadores publicados.</p>;

  const algumEmReconciliacao = indicators.some((item) => (item.visualization.type ?? "kpi") !== "kpi");

  return (
    <div className="space-y-3">
      {algumEmReconciliacao && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
          Piloto em reconciliação com o relatório R_FAT_CONV — os indicadores abaixo ainda estão em validação.
        </div>
      )}
      {nomesSelecionados.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {nomesSelecionados.map((nome) => (
            <span key={nome} className="rounded-full bg-bp-primary-muted px-3 py-1 text-xs font-medium text-bp-primary">
              {nome}
            </span>
          ))}
          <button
            type="button"
            onClick={onLimparConvenios}
            className="text-xs font-medium text-neutral-500 underline hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100"
          >
            Limpar cross-filter
          </button>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {indicators.map((indicator, index) => {
          const mensalComparando = indicator.slug === SLUG_MENSAL && isComparing;
          return (
            <div key={indicator.id} className="lg:col-span-1">
              {mensalComparando ? (
                comparisonLoading || !comparisonData ? (
                  <div className="chart-card h-80 animate-pulse rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
                    <div className="h-4 w-40 rounded bg-neutral-200 dark:bg-neutral-700" />
                    <div className="mt-4 h-64 rounded bg-neutral-100 dark:bg-neutral-800" />
                  </div>
                ) : (
                  <IndicatorCard indicator={indicator} comparison={comparisonData} canViewSql={canViewSql} />
                )
              ) : previews[index]?.isLoading ? (
                <div className="chart-card h-80 animate-pulse rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
                  <div className="h-4 w-40 rounded bg-neutral-200 dark:bg-neutral-700" />
                  <div className="mt-4 h-64 rounded bg-neutral-100 dark:bg-neutral-800" />
                </div>
              ) : previews[index]?.isError ? (
                <div className="rounded-xl border border-red-200 bg-white p-5 text-sm text-red-600 dark:border-red-900 dark:bg-neutral-900 dark:text-red-400">Erro ao consultar {indicator.name}.</div>
              ) : (
                <IndicatorCard
                  indicator={indicator}
                  preview={previews[index]?.data}
                  onToggleConvenio={selecionarConvenioPorNome}
                  canViewSql={canViewSql}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}