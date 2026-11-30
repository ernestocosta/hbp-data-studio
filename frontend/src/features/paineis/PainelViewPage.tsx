import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowLeft, FileDown, LoaderCircle, Maximize2, RefreshCw, Trash2, X } from "lucide-react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { PainelVisualizador, usePainelVisualizador } from "@/features/public/PublicDashboardPage";
import { useAuth } from "@/app/useAuth";
import { apiFetch, ApiError } from "@/lib/api";
import { atualizarTodosOsVisuais } from "@/features/paineis/carregamento";
import { MedicaoPainel } from "@/features/paineis/MedicaoPainel";
import { RelatorioPdf } from "@/features/exportar/RelatorioPdf";

/** Painel publicado em modo só-leitura, autenticado — mesma renderização do link
 * público, mas respeitando os domínios do usuário (ver /api/v1/paineis/{id}). Quem vê
 * escolhe os filtros na barra do topo: vale só na tela, o painel salvo não muda. */
export function PainelViewPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const setor = (location.state as { setor?: string } | null)?.setor;
  const voltarPara = setor ? `/paineis?setor=${encodeURIComponent(setor)}` : "/paineis";
  const { usuario } = useAuth();
  const medicao = usuario?.role === 'admin' && new URLSearchParams(location.search).get('medir') === '1';
  const controle = usePainelVisualizador(id ? `${medicao ? '/system/medicao/paineis' : '/paineis'}/${encodeURIComponent(id)}` : null);
  const query = controle.query;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const podeExcluir = usuario?.role === "admin" || Boolean(usuario?.roles?.some((papel) => papel === "creator" || papel === "governance"));
  const excluir = useMutation({
    mutationFn: () => apiFetch<unknown>(`/studio/dashboards/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["paineis"] });
      navigate(voltarPara);
    },
    onError: (erro) => window.alert(erro instanceof ApiError ? erro.message : "Não foi possível excluir o painel."),
  });

  const dashboard = query.data;

  // Tela cheia = modo telão: o painel preenche o monitor e cresce junto (ver PainelVisualizador).
  const [telao, setTelao] = useState(false);
  const [pdf, setPdf] = useState(false);
  function entrarNoTelao() {
    setTelao(true);
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }
  function sairDoTelao() {
    setTelao(false);
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
  }
  useEffect(() => {
    // Esc do navegador sai da tela cheia: o modo telão acompanha.
    const aoMudar = () => { if (!document.fullscreenElement) setTelao(false); };
    const aoTecla = (evento: KeyboardEvent) => { if (evento.key === "Escape") setTelao(false); };
    document.addEventListener("fullscreenchange", aoMudar);
    window.addEventListener("keydown", aoTecla);
    return () => {
      document.removeEventListener("fullscreenchange", aoMudar);
      window.removeEventListener("keydown", aoTecla);
    };
  }, []);

  return (
    <div className={telao ? "fixed inset-0 z-[100] bg-bp-cream dark:bg-neutral-950" : "p-4 lg:p-6"}>
      {medicao && !telao && <MedicaoPainel controle={controle} />}
      {telao && (
        <button
          type="button"
          onClick={sairDoTelao}
          title="Sair da tela cheia (Esc)"
          className="absolute right-3 top-3 z-[110] flex items-center gap-1 rounded-full border border-neutral-200 bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-neutral-700 opacity-40 shadow-sm backdrop-blur transition-opacity hover:opacity-100 dark:border-neutral-700 dark:bg-neutral-900/90 dark:text-neutral-200"
        >
          <X className="size-3.5" /> Sair
        </button>
      )}
      <div className={"mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden" + (telao ? " hidden" : "")}>
        <Link to={voltarPara} className="flex items-center gap-2 text-sm font-medium text-neutral-600 hover:text-bp-primary dark:text-neutral-400">
          <ArrowLeft className="size-4" />
          Voltar aos painéis
        </Link>
        <div className="flex items-center gap-2">
          {podeExcluir && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Excluir o painel “" + (query.data?.name ?? "") + "”? Essa ação não pode ser desfeita.")) excluir.mutate();
              }}
              disabled={excluir.isPending}
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-600 hover:border-red-400 hover:bg-red-50 disabled:opacity-60 dark:border-red-900 dark:bg-neutral-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 className="size-3.5" />
              Excluir
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              // "Atualizar tudo": cada visual ignora o cache e consulta de novo.
              if (controle.base) atualizarTodosOsVisuais(controle.base);
              void query.refetch();
            }}
            title="Atualizar todos os visuais (ignora o cache)"
            disabled={query.isFetching}
            className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:border-bp-primary disabled:opacity-60 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
          >
            <RefreshCw className={`size-3.5 ${query.isFetching ? "animate-spin" : ""}`} />
            Atualizar tudo
          </button>
          <button
            type="button"
            onClick={() => setPdf(true)}
            disabled={!dashboard}
            title="Relatório do painel em PDF: todas as abas, com os gráficos e os filtros aplicados"
            className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:border-bp-primary disabled:opacity-60 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
          >
            <FileDown className="size-3.5" />
            Exportar PDF
          </button>
          <button
            type="button"
            onClick={entrarNoTelao}
            className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:border-bp-primary dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
          >
            <Maximize2 className="size-3.5" />
            Tela cheia
          </button>
        </div>
      </div>

      {query.isLoading && (
        <div className="grid min-h-96 place-items-center">
          <LoaderCircle className="size-8 animate-spin text-bp-primary" />
        </div>
      )}

      {query.isError && (
        <div className="grid min-h-80 place-items-center text-center">
          <div>
            <p className="text-lg font-semibold text-neutral-800 dark:text-neutral-200">Painel não disponível</p>
            <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
              {query.error instanceof ApiError ? query.error.message : "Não foi possível carregar o painel."}
            </p>
          </div>
        </div>
      )}

      {dashboard && (
        <PainelVisualizador
          controle={controle}
          telao={telao}
          cabecalho={
            telao ? (
              <h1 className="mb-3 text-3xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
                {dashboard.name}
                <span className="ml-3 align-middle font-mono text-base font-normal text-neutral-400">#{id}</span>
              </h1>
            ) : (
              <>
                <h1 className="mb-1 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                  {dashboard.name}
                  <span className="ml-3 align-middle font-mono text-sm font-normal text-neutral-400" title="Código do painel (use na busca)">#{id}</span>
                </h1>
                {dashboard.description && <p className="mb-4 text-sm text-neutral-500 dark:text-neutral-400">{dashboard.description}</p>}
              </>
            )
          }
        />
      )}
      {pdf && dashboard && <RelatorioPdf controle={controle} codigo={id} onFechar={() => setPdf(false)} />}
    </div>
  );
}
