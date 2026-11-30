import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BarChart3, ChevronDown, CircleDollarSign, Clock3, Landmark, X } from "lucide-react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { useAuth } from "@/app/useAuth";
import { apiFetch } from "@/lib/api";
import { DashboardSkeleton, TableSkeleton } from "@/lib/DashboardSkeleton";
import { WipNotice } from "@/lib/WipNotice";
import { formatarMoeda } from "@/lib/format";
import { BUCKET_COR } from "@/lib/palette";
import { BucketChart } from "@/features/faturamento/BucketChart";
import { ConvenioChart } from "@/features/faturamento/ConvenioChart";
import { ContasTable } from "@/features/faturamento/ContasTable";
import { FiltroBar } from "@/features/faturamento/FiltroBar";
import { StatTile } from "@/features/faturamento/StatTile";
import { PublishedIndicators } from "@/features/faturamento/PublishedIndicators";
import type { ContaRetida, ConvenioResumo, FaturamentoResumo } from "@/features/faturamento/types";

const BUCKETS = ["0-30", "31-60", "61-90", "90+"] as const;

function paraQueryString(params: Record<string, string>): string {
  const entradas = Object.entries(params).filter(([, v]) => v !== "");
  if (entradas.length === 0) return "";
  return `?${new URLSearchParams(entradas).toString()}`;
}

function CicloContaTab() {
  const { usuario } = useAuth();
  const canViewSql = usuario?.role === "admin" || usuario?.roles?.includes("developer");
  const contasSourceHref = canViewSql ? "/admin/consultas?native=faturamento.contas_retidas" : undefined;
  const [bucket, setBucket] = useState<string | null>(null);
  const [dtInicio, setDtInicio] = useState("");
  const [dtFim, setDtFim] = useState("");
  const [cdConvenio, setCdConvenio] = useState("");

  const filtrosBase = { dt_inicio: dtInicio, dt_fim: dtFim, cd_convenio: cdConvenio };

  // Lista de convênios pro seletor vem de uma consulta sem filtro nenhum, sempre
  // completa — se usasse o resumo já filtrado, o próprio filtro reduziria as opções.
  const convenioOptionsQuery = useQuery({
    queryKey: ["faturamento", "convenios-opcoes"],
    queryFn: () => apiFetch<FaturamentoResumo>("/faturamento/contas-retidas/resumo"),
    staleTime: Infinity,
  });

  // O resumo (KPIs + os dois gráficos) recalcula no servidor a partir do bucket/convênio
  // selecionado — não é só a tabela que reage ao cross-filter (ver
  // faturamento_service.resumo_contas_retidas pro detalhe de como cada eixo ignora o
  // próprio filtro pra continuar mostrando todas as categorias, recontadas).
  const resumoQuery = useQuery({
    queryKey: ["faturamento", "resumo", filtrosBase, bucket],
    queryFn: () =>
      apiFetch<FaturamentoResumo>(
        `/faturamento/contas-retidas/resumo${paraQueryString({ ...filtrosBase, bucket: bucket ?? "" })}`
      ),
    // Mantém os dados da seleção anterior visíveis enquanto o novo recorte carrega —
    // sem isso, mudar bucket/convênio zera "data" por um instante, isLoading volta a
    // true, e a página inteira cai pro "Carregando…" (some KPI/gráfico e volta do zero,
    // reanimando as barras/rótulos como se fossem dado novo em vez de um recorte).
    placeholderData: keepPreviousData,
  });

  const contasQuery = useQuery({
    queryKey: ["faturamento", "contas", bucket, filtrosBase],
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiFetch<ContaRetida[]>(
        `/faturamento/contas-retidas${paraQueryString({ ...filtrosBase, bucket: bucket ?? "" })}`
      ),
  });

  if (resumoQuery.isError) {
    return <p className="p-6 text-sm text-[#d03b3b] dark:text-red-400">Erro ao carregar o resumo de faturamento.</p>;
  }

  const resumo = resumoQuery.data;

  // Clique numa barra alterna a seleção: clicar de novo na mesma faixa/convênio limpa o
  // filtro (é o mesmo padrão de brushing & linking descrito na auditoria de dashboards).
  function alternarBucket(valor: string) {
    setBucket((atual) => (atual === valor ? null : valor));
  }
  function alternarConvenio(valor: string) {
    setCdConvenio((atual) => (atual === valor ? "" : valor));
  }

  const nomeConvenioSelecionado = resumo?.por_convenio.find(
    (c) => String(c.cd_convenio) === cdConvenio
  )?.nm_convenio;
  const temCrossFilter = bucket !== null || cdConvenio !== "";

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-lg font-semibold text-[#0b0b0b] dark:text-neutral-100">Contas retidas por prazo de faturamento</h1>
        <p className="text-sm text-[#52514e] dark:text-neutral-300">
          Contas já fechadas que ainda não saíram do hospital rumo ao convênio, prazo de{" "}
          {resumo ? resumo.dias_prazo : "…"} dias.
        </p>
      </div>

      <FiltroBar
        dtInicio={dtInicio}
        dtFim={dtFim}
        cdConvenio={cdConvenio}
        convenios={convenioOptionsQuery.data?.por_convenio ?? []}
        onChange={(patch) => {
          if (patch.dtInicio !== undefined) setDtInicio(patch.dtInicio);
          if (patch.dtFim !== undefined) setDtFim(patch.dtFim);
          if (patch.cdConvenio !== undefined) setCdConvenio(patch.cdConvenio);
        }}
        onLimpar={() => {
          setDtInicio("");
          setDtFim("");
          setCdConvenio("");
        }}
      />

      {!resumo ? (
        <DashboardSkeleton kpis={4} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <StatTile label="Total retido" value={formatarMoeda(resumo.valor_total)} />
            <StatTile label="Contas retidas" value={resumo.qtd_contas.toLocaleString("pt-BR")} />
            <StatTile
              label={`Fora do prazo (>${resumo.dias_prazo}d)`}
              value={formatarMoeda(resumo.valor_fora_prazo)}
              tone="critical"
            />
            <StatTile label="Contas fora do prazo" value={resumo.qtd_fora_prazo.toLocaleString("pt-BR")} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <BucketChart dados={resumo.por_bucket} bucketSelecionado={bucket} onSelecionar={alternarBucket} sourceHref={contasSourceHref} />
            <ConvenioChart
              dados={resumo.por_convenio}
              convenioSelecionado={cdConvenio || null}
              onSelecionar={alternarConvenio}
              sourceHref={contasSourceHref}
            />
          </div>

          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-sm text-[#52514e] dark:text-neutral-300">Filtrar por faixa:</span>
              <button
                onClick={() => setBucket(null)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  bucket === null
                    ? "border-[#0b0b0b] text-[#0b0b0b] dark:border-neutral-100 dark:text-neutral-100"
                    : "border-[#e1e0d9] text-[#898781] dark:border-neutral-800 dark:text-neutral-500"
                }`}
              >
                Todas
              </button>
              {BUCKETS.map((b) => (
                <button
                  key={b}
                  onClick={() => alternarBucket(b)}
                  className="rounded-full border px-3 py-1 text-xs font-medium text-white"
                  style={{
                    backgroundColor: bucket === b ? BUCKET_COR[b] : "transparent",
                    borderColor: BUCKET_COR[b],
                    color: bucket === b ? "white" : BUCKET_COR[b],
                  }}
                >
                  {b} dias
                </button>
              ))}
              {temCrossFilter && (
                <>
                  {nomeConvenioSelecionado && (
                    <span className="rounded-full bg-[#e6f3f4] px-3 py-1 text-xs font-medium text-bp-primary dark:bg-bp-primary-muted">
                      Convênio: {nomeConvenioSelecionado}
                    </span>
                  )}
                  <button
                    onClick={() => {
                      setBucket(null);
                      setCdConvenio("");
                    }}
                    className="text-xs font-medium text-[#52514e] underline hover:text-[#0b0b0b] dark:text-neutral-300 dark:hover:text-neutral-100"
                  >
                    Limpar cross-filter
                  </button>
                </>
              )}
            </div>

            {contasQuery.isLoading && <TableSkeleton />}
            {contasQuery.data && <ContasTable contas={contasQuery.data} />}
          </div>
        </>
      )}
    </div>
  );
}

const TABS = [
  { id: "convenios", label: "Convênios e particulares", icon: CircleDollarSign },
  { id: "sus", label: "SUS / AIH", icon: Landmark },
  { id: "ciclo", label: "Ciclo da conta", icon: Clock3 },
] as const;

export function FaturamentoPage() {
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]["id"]>("convenios");
  const [competenciaInicio, setCompetenciaInicio] = useState("");
  const [competenciaFim, setCompetenciaFim] = useState("");
  // Vários convênios marcados = modo comparação: o gráfico de evolução mensal
  // ganha uma linha por convênio em vez de uma só (ver PublishedIndicators).
  const [convenios, setConvenios] = useState<string[]>([]);
  const filterOptionsQuery = useQuery({
    queryKey: ["faturamento", "filter-options"],
    queryFn: () => apiFetch<FaturamentoResumo>("/faturamento/contas-retidas/resumo"),
    staleTime: 5 * 60 * 1000,
  });

  return (
    <div className="flex flex-col gap-6 p-6">
      <Link
        to="/paineis?setor=faturamento"
        className="flex w-fit items-center gap-2 text-sm font-medium text-neutral-600 hover:text-bp-primary dark:text-neutral-400"
      >
        <ArrowLeft className="size-4" />
        Voltar aos painéis de Faturamento
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-bp-primary">
            <BarChart3 className="size-4" /> Faturamento
          </div>
          <h1 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">Painel de indicadores</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Visões separadas por regra de negócio, alimentadas diretamente pelo MV em modo leitura.
          </p>
        </div>
        <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
          Piloto em homologação
        </span>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-neutral-200 dark:border-neutral-800">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium transition ${
              activeTab === id
                ? "border-bp-primary text-bp-primary"
                : "border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
            }`}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>

      {activeTab === "convenios" && (
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold dark:text-neutral-100">Convênios e particulares</h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Faturamento realizado, evolução mensal, participação por convênio e quantidade de contas.
            </p>
          </div>
          <ExecutiveFilterBar
            dtInicio={competenciaInicio}
            dtFim={competenciaFim}
            cdConvenios={convenios}
            convenios={filterOptionsQuery.data?.por_convenio ?? []}
            onChange={(patch) => {
              if (patch.dtInicio !== undefined) setCompetenciaInicio(patch.dtInicio);
              if (patch.dtFim !== undefined) setCompetenciaFim(patch.dtFim);
              if (patch.cdConvenios !== undefined) setConvenios(patch.cdConvenios);
            }}
            onClear={() => {
              setCompetenciaInicio("");
              setCompetenciaFim("");
              setConvenios([]);
            }}
          />
          <PublishedIndicators
            dtInicio={competenciaInicio}
            dtFim={competenciaFim}
            cdConvenios={convenios}
            convenioOptions={filterOptionsQuery.data?.por_convenio ?? []}
            onToggleConvenio={(id) =>
              setConvenios((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
            }
            onLimparConvenios={() => setConvenios([])}
          />
        </section>
      )}

      {activeTab === "sus" && (
        <WipNotice
          icon={Landmark}
          title="Produção SUS / AIH"
          description="A aba está pronta para receber faturamento por competência, grupo e procedimento, com detalhamento VL SH e VL SP. A consulta item a item ainda está em validação para não publicar valores divergentes do relatório oficial do MV."
          tags={["Faturamento SUS mensal", "Produção por grupo", "Procedimentos", "VL SH / VL SP"]}
        />
      )}

      {activeTab === "ciclo" && <CicloContaTab />}
    </div>
  );
}

function ExecutiveFilterBar({ dtInicio, dtFim, cdConvenios, convenios, onChange, onClear }: {
  dtInicio: string;
  dtFim: string;
  cdConvenios: string[];
  convenios: ConvenioResumo[];
  onChange: (patch: Partial<{ dtInicio: string; dtFim: string; cdConvenios: string[] }>) => void;
  onClear: () => void;
}) {
  const hasFilters = Boolean(dtInicio || dtFim || cdConvenios.length > 0);
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">Competência inicial
        <input type="date" value={dtInicio} onChange={(event) => onChange({ dtInicio: event.target.value })} className="mt-1 block rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-800 outline-none focus:border-bp-primary dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-200" />
      </label>
      <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">Competência final
        <input type="date" value={dtFim} onChange={(event) => onChange({ dtFim: event.target.value })} className="mt-1 block rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-800 outline-none focus:border-bp-primary dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-200" />
      </label>
      <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
        Convênio
        <ConvenioMultiSelect
          selecionados={cdConvenios}
          opcoes={convenios}
          onChange={(next) => onChange({ cdConvenios: next })}
        />
      </div>
      {hasFilters && <button type="button" onClick={onClear} className="rounded-lg px-3 py-2 text-sm font-medium text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200">Limpar filtros</button>}
    </div>
  );
}

/** Multi-seleção de convênios — dropdown com checkbox (não dá pra fazer isso com
 * `<select multiple>` nativo sem exigir ctrl/cmd+clique, que ninguém descobre
 * sozinho). Selecionar 2+ liga o modo comparação: o gráfico de evolução mensal
 * ganha uma linha por convênio (ver PublishedIndicators/IndicatorCard) e os
 * demais gráficos passam a mostrar só os convênios marcados. */
function ConvenioMultiSelect({ selecionados, opcoes, onChange }: {
  selecionados: string[];
  opcoes: ConvenioResumo[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const ordenadas = opcoes.slice().sort((a, b) => a.nm_convenio.localeCompare(b.nm_convenio));
  const selecionadosSet = new Set(selecionados);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  function toggle(id: string) {
    onChange(selecionadosSet.has(id) ? selecionados.filter((item) => item !== id) : [...selecionados, id]);
  }

  const label =
    selecionados.length === 0
      ? "Todos os convênios"
      : selecionados.length === 1
        ? ordenadas.find((item) => String(item.cd_convenio) === selecionados[0])?.nm_convenio ?? "1 convênio"
        : `${selecionados.length} convênios (comparando)`;

  return (
    <div ref={ref} className="relative mt-1">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex min-w-64 items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-left text-sm text-neutral-800 outline-none focus:border-bp-primary dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-200"
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3.5 shrink-0 text-neutral-400 dark:text-neutral-500" />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 max-h-72 w-72 overflow-y-auto rounded-lg border border-neutral-200 bg-white p-1.5 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
          {selecionados.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="mb-1 flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-semibold text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
            >
              <X className="size-3.5" /> Limpar seleção
            </button>
          )}
          {ordenadas.map((item) => {
            const id = String(item.cd_convenio);
            return (
              <label key={id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800">
                <input type="checkbox" checked={selecionadosSet.has(id)} onChange={() => toggle(id)} className="size-3.5 accent-bp-primary" />
                <span className="truncate">{item.nm_convenio}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}