import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";

import { apiFetch } from "@/lib/api";
import { DashboardSkeleton, TableSkeleton } from "@/lib/DashboardSkeleton";
import { BUCKET_TRAMITE_COR } from "@/lib/palette";
import { StatTile } from "@/features/faturamento/StatTile";
import { BucketTramiteChart } from "@/features/prontuario/BucketTramiteChart";
import { SetorChart } from "@/features/prontuario/SetorChart";
import { TramitesTable } from "@/features/prontuario/TramitesTable";
import type { ProntuarioParado, TramitesResumo } from "@/features/prontuario/types";

const BUCKETS = ["0-30", "31-90", "90+"] as const;

function paraQueryString(params: Record<string, string>): string {
  const entradas = Object.entries(params).filter(([, v]) => v !== "");
  if (entradas.length === 0) return "";
  return `?${new URLSearchParams(entradas).toString()}`;
}

export function TramitesPage() {
  const [bucket, setBucket] = useState<string | null>(null);
  const [setor, setSetor] = useState<string | null>(null);

  // O resumo (KPIs + os dois gráficos) recalcula no servidor a partir do bucket/setor
  // selecionado — não é só a tabela que reage ao cross-filter (ver
  // prontuario_service.resumo_tramites pro detalhe de como cada eixo ignora o próprio
  // filtro pra continuar mostrando todas as categorias, recontadas).
  const resumoQuery = useQuery({
    queryKey: ["prontuario", "tramites-resumo", bucket, setor],
    queryFn: () =>
      apiFetch<TramitesResumo>(
        `/prontuario/tramites/resumo${paraQueryString({ bucket: bucket ?? "", setor: setor ?? "" })}`
      ),
    // Mantém os dados da seleção anterior visíveis enquanto o novo recorte carrega —
    // sem isso, mudar bucket/setor zera "data" por um instante, isLoading volta a true,
    // e a página inteira cai pro "Carregando…" (some KPI/gráfico e volta do zero,
    // reanimando as barras/rótulos como se fossem dado novo em vez de um recorte).
    placeholderData: keepPreviousData,
  });

  const listaQuery = useQuery({
    queryKey: ["prontuario", "tramites", bucket, setor],
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiFetch<ProntuarioParado[]>(
        `/prontuario/tramites${paraQueryString({ bucket: bucket ?? "", setor: setor ?? "" })}`
      ),
  });

  if (resumoQuery.isError) {
    return <p className="p-6 text-sm text-[#d03b3b] dark:text-red-400">Erro ao carregar o resumo de trâmites.</p>;
  }

  const resumo = resumoQuery.data;

  // Clique numa barra alterna a seleção: clicar de novo na mesma faixa/setor limpa o
  // filtro (brushing & linking — ver auditoria de dashboards, seção 3).
  function alternarBucket(valor: string) {
    setBucket((atual) => (atual === valor ? null : valor));
  }
  function alternarSetor(valor: string) {
    setSetor((atual) => (atual === valor ? null : valor));
  }
  const temCrossFilter = bucket !== null || setor !== null;

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <div className="flex items-center gap-1.5">
          <h1 className="text-lg font-semibold text-[#0b0b0b] dark:text-neutral-100">Trâmites de prontuário</h1>
          <span
            title="Nota técnica: ver docs/MAPEAMENTO-PRONTUARIO.md no repositório para o critério completo de setor intermediário vs. destino final."
            className="inline-flex"
          >
            <Info className="size-4 shrink-0 text-[#898781] dark:text-neutral-500" />
          </span>
        </div>
        <p className="text-sm text-[#52514e] dark:text-neutral-300">
          Prontuários parados em setores intermediários (ala, auditoria, farmácia, ...) — não
          conta Secretaria/Departamento de Faturamento nem Arquivoteca, que são destino final
          esperado.
        </p>
      </div>

      {!resumo ? (
        <DashboardSkeleton kpis={3} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            <StatTile label="Total parado" value={resumo.qtd_total.toLocaleString("pt-BR")} />
            <StatTile label="Atenção (31-90 dias)" value={resumo.qtd_atencao.toLocaleString("pt-BR")} />
            <StatTile
              label="Crítico (90+ dias)"
              value={resumo.qtd_critico.toLocaleString("pt-BR")}
              tone="critical"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <BucketTramiteChart dados={resumo.por_bucket} bucketSelecionado={bucket} onSelecionar={alternarBucket} />
            <SetorChart dados={resumo.por_setor} setorSelecionado={setor} onSelecionar={alternarSetor} />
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
                  className="rounded-full border px-3 py-1 text-xs font-medium"
                  style={{
                    backgroundColor: bucket === b ? BUCKET_TRAMITE_COR[b] : "transparent",
                    borderColor: BUCKET_TRAMITE_COR[b],
                    color: bucket === b ? "white" : BUCKET_TRAMITE_COR[b],
                  }}
                >
                  {b} dias
                </button>
              ))}
              {temCrossFilter && (
                <>
                  {setor && (
                    <span className="rounded-full bg-[#e6f3f4] px-3 py-1 text-xs font-medium text-bp-primary dark:bg-bp-primary-muted">
                      Setor: {setor}
                    </span>
                  )}
                  <button
                    onClick={() => {
                      setBucket(null);
                      setSetor(null);
                    }}
                    className="text-xs font-medium text-[#52514e] underline hover:text-[#0b0b0b] dark:text-neutral-300 dark:hover:text-neutral-100"
                  >
                    Limpar cross-filter
                  </button>
                </>
              )}
            </div>

            {listaQuery.isLoading && <TableSkeleton />}
            {listaQuery.data && <TramitesTable dados={listaQuery.data} />}
          </div>
        </>
      )}
    </div>
  );
}