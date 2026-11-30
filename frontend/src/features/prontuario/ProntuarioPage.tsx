import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, MapPin, Search } from "lucide-react";

import { apiFetch, ApiError } from "@/lib/api";
import { formatarData, formatarDataHora } from "@/lib/format";
import { CORES } from "@/lib/palette";
import type { AtendimentoResumo, HistoricoProntuario, PacienteResumo } from "@/features/prontuario/types";

const TP_ATENDIMENTO_LABEL: Record<string, string> = {
  I: "Internação",
  A: "Ambulatorial",
  U: "Urgência",
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function ErrorNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex max-w-2xl items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-[#d03b3b] dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
      <span>{message}</span>
      <button type="button" onClick={onRetry} className="shrink-0 text-xs font-semibold underline">
        Tentar novamente
      </button>
    </div>
  );
}

export function ProntuarioPage() {
  const [busca, setBusca] = useState("");
  const [buscaAtiva, setBuscaAtiva] = useState("");
  const [pacienteSelecionado, setPacienteSelecionado] = useState<PacienteResumo | null>(null);
  const [atendimentoSelecionado, setAtendimentoSelecionado] = useState<number | null>(null);

  const pacientesQuery = useQuery({
    queryKey: ["prontuario", "pacientes", buscaAtiva],
    queryFn: () => apiFetch<PacienteResumo[]>(`/prontuario/pacientes?q=${encodeURIComponent(buscaAtiva)}`),
    enabled: buscaAtiva.length >= 3,
  });

  const atendimentosQuery = useQuery({
    queryKey: ["prontuario", "atendimentos", pacienteSelecionado?.cd_paciente],
    queryFn: () =>
      apiFetch<AtendimentoResumo[]>(`/prontuario/pacientes/${pacienteSelecionado!.cd_paciente}/atendimentos`),
    enabled: pacienteSelecionado !== null,
  });

  const movimentacaoQuery = useQuery({
    queryKey: ["prontuario", "movimentacao", atendimentoSelecionado],
    queryFn: () =>
      apiFetch<HistoricoProntuario>(`/prontuario/atendimentos/${atendimentoSelecionado}/movimentacao`),
    enabled: atendimentoSelecionado !== null,
  });

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-lg font-semibold text-[#0b0b0b] dark:text-neutral-100">Localização de prontuário</h1>
        <p className="text-sm text-[#52514e] dark:text-neutral-300">
          Busque pelo nome ou CPF do paciente para ver por onde o prontuário físico passou.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setBuscaAtiva(busca);
          setPacienteSelecionado(null);
          setAtendimentoSelecionado(null);
        }}
        className="flex max-w-xl gap-2"
      >
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Nome ou CPF do paciente"
          className="flex-1 rounded-md border border-[#e1e0d9] px-3 py-2 text-sm text-[#0b0b0b] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
        />
        <button
          type="submit"
          className="flex items-center gap-2 rounded-md bg-bp-primary px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-bp-primary-hover active:translate-y-px"
        >
          <Search className="size-4" />
          Buscar
        </button>
      </form>

      {buscaAtiva.length > 0 && buscaAtiva.length < 3 && (
        <p className="text-sm text-[#898781] dark:text-neutral-500">Digite ao menos 3 caracteres para buscar.</p>
      )}

      {buscaAtiva === "" && !pacienteSelecionado && (
        <div className="flex max-w-2xl flex-col items-center gap-2 rounded-lg border border-dashed border-[#e1e0d9] p-10 text-center dark:border-neutral-800">
          <MapPin className="size-6 text-[#c3c2b7] dark:text-neutral-600" />
          <p className="text-sm text-[#898781] dark:text-neutral-500">
            Os resultados da busca aparecem aqui — digite o nome ou CPF acima e clique em "Buscar".
          </p>
        </div>
      )}

      {pacientesQuery.isLoading && <p className="text-sm text-[#898781] dark:text-neutral-500">Buscando pacientes…</p>}
      {pacientesQuery.isError && (
        <ErrorNotice
          message={errorMessage(pacientesQuery.error, "Erro ao buscar pacientes.")}
          onRetry={() => pacientesQuery.refetch()}
        />
      )}
      {pacientesQuery.data && pacientesQuery.data.length === 0 && (
        <p className="text-sm text-[#898781] dark:text-neutral-500">Nenhum paciente encontrado.</p>
      )}

      {pacientesQuery.data && pacientesQuery.data.length > 0 && !pacienteSelecionado && (
        <div className="max-w-2xl overflow-hidden rounded-lg border border-[#e1e0d9] dark:border-neutral-800">
          {pacientesQuery.data.map((p) => (
            <button
              key={p.cd_paciente}
              onClick={() => setPacienteSelecionado(p)}
              className="flex w-full items-center justify-between border-b border-[#e1e0d9] bg-[#fcfcfb] px-4 py-2 text-left text-sm last:border-0 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:bg-neutral-800"
            >
              <span className="text-[#0b0b0b] dark:text-neutral-100">{p.nm_paciente}</span>
              <span className="text-xs text-[#898781] dark:text-neutral-500">
                {p.nr_cpf ?? "sem CPF"} {p.dt_nascimento && `· nasc. ${formatarData(p.dt_nascimento)}`}
              </span>
            </button>
          ))}
        </div>
      )}

      {pacienteSelecionado && (
        <div>
          <button
            onClick={() => {
              setPacienteSelecionado(null);
              setAtendimentoSelecionado(null);
            }}
            className="mb-2 text-xs font-medium text-bp-primary hover:underline"
          >
            ← voltar pra busca
          </button>
          <p className="mb-2 text-sm font-medium text-[#0b0b0b] dark:text-neutral-100">
            Atendimentos de {pacienteSelecionado.nm_paciente}
          </p>

          {atendimentosQuery.isLoading && <p className="text-sm text-[#898781] dark:text-neutral-500">Carregando atendimentos…</p>}
          {atendimentosQuery.isError && (
            <ErrorNotice
              message={errorMessage(atendimentosQuery.error, "Erro ao carregar atendimentos.")}
              onRetry={() => atendimentosQuery.refetch()}
            />
          )}
          {atendimentosQuery.data && atendimentosQuery.data.length === 0 && (
            <p className="text-sm text-[#898781] dark:text-neutral-500">Nenhum atendimento encontrado.</p>
          )}

          {atendimentosQuery.data && (
            <div className="max-w-2xl overflow-hidden rounded-lg border border-[#e1e0d9] dark:border-neutral-800">
              {atendimentosQuery.data.map((a) => (
                <button
                  key={a.cd_atendimento}
                  onClick={() => setAtendimentoSelecionado(a.cd_atendimento)}
                  className={`flex w-full items-center justify-between border-b border-[#e1e0d9] px-4 py-2 text-left text-sm last:border-0 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800 ${
                    atendimentoSelecionado === a.cd_atendimento ? "bg-bp-primary-muted" : "bg-[#fcfcfb] dark:bg-neutral-900"
                  }`}
                >
                  <span className="text-[#0b0b0b] dark:text-neutral-100">
                    {formatarData(a.dt_atendimento)} — {TP_ATENDIMENTO_LABEL[a.tp_atendimento] ?? a.tp_atendimento}
                  </span>
                  <span className="text-xs text-[#898781] dark:text-neutral-500">
                    {a.dt_alta ? `alta em ${formatarData(a.dt_alta)}` : "sem alta registrada"}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {atendimentoSelecionado && movimentacaoQuery.isLoading && (
        <p className="text-sm text-[#898781] dark:text-neutral-500">Carregando histórico de movimentação…</p>
      )}

      {atendimentoSelecionado && movimentacaoQuery.isError && (
        <ErrorNotice
          message={errorMessage(movimentacaoQuery.error, "Erro ao carregar a movimentação do prontuário.")}
          onRetry={() => movimentacaoQuery.refetch()}
        />
      )}

      {movimentacaoQuery.data && (
        <div className="max-w-2xl">
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <MapPin className="size-5 text-bp-primary" />
            <div>
              <div className="text-xs text-[#52514e] dark:text-neutral-300">Localização atual (estimada pelo último envio)</div>
              <div className="text-base font-semibold text-[#0b0b0b] dark:text-neutral-100">
                {movimentacaoQuery.data.localizacao_atual ?? "não identificada"}
              </div>
              {movimentacaoQuery.data.dt_localizacao_atual && (
                <div className="flex items-center gap-1 text-xs text-[#898781] dark:text-neutral-500">
                  {movimentacaoQuery.data.recebido_na_localizacao_atual ? (
                    <>
                      <CheckCircle2 className="size-3.5" style={{ color: CORES.status.good }} />
                      recebido em {formatarDataHora(movimentacaoQuery.data.dt_localizacao_atual)}
                    </>
                  ) : (
                    <>
                      <CircleAlert className="size-3.5" style={{ color: CORES.status.warning }} />
                      enviado em {formatarDataHora(movimentacaoQuery.data.dt_localizacao_atual)}, recebimento
                      não confirmado no MV
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {movimentacaoQuery.data.movimentacoes.length === 0 ? (
            <p className="text-sm text-[#898781] dark:text-neutral-500">Nenhuma movimentação registrada para este atendimento.</p>
          ) : (
            <ol className="border-l-2 border-[#e1e0d9] pl-4 dark:border-neutral-800">
              {movimentacaoQuery.data.movimentacoes.map((m, i) => (
                <li key={`${m.cd_protocolo_doc}-${i}`} className="relative mb-4 last:mb-0">
                  <span
                    className="absolute -left-[21px] top-1 size-2.5 rounded-full"
                    style={{ backgroundColor: m.dt_recebimento ? CORES.status.good : CORES.status.warning }}
                  />
                  <div className="text-sm text-[#0b0b0b] dark:text-neutral-100">
                    {m.setor_origem ?? "?"} → <span className="font-medium">{m.setor_destino ?? "?"}</span>
                  </div>
                  <div className="text-xs text-[#898781] dark:text-neutral-500">
                    enviado {formatarDataHora(m.dt_envio)}
                    {m.dt_recebimento ? `, recebido ${formatarDataHora(m.dt_recebimento)}` : ", recebimento não confirmado"}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}