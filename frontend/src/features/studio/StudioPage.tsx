import { cloneElement, isValidElement, useEffect, useMemo, useRef, useState, type Dispatch, type DragEvent, type ReactElement, type ReactNode, type SetStateAction } from "react";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
// Renomeado pra "sqlLang": o componente SqlLabModal já usa "sql" como nome do
// estado com o texto da consulta — colidiria com essa função de extensão do CM6.
import { sql as sqlLang, type SQLNamespace } from "@codemirror/lang-sql";
import { oneDark } from "@codemirror/theme-one-dark";
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { GridLayout, type Compactor, type EventCallback, type Layout, type LayoutItem } from "react-grid-layout";
import { transformStrategy } from "react-grid-layout/core";
import "react-grid-layout/css/styles.css";
import { useNavigate, useSearchParams } from "react-router-dom";
import { HexColorPicker, HexColorInput } from "react-colorful";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  ChevronRight,
  Copy,
  Database,
  FileDown,
  FileText,
  FileSpreadsheet,
  Filter,
  Gauge as GaugeIcon,
  GripVertical,
  History,
  LayoutDashboard,
  LineChart as LineChartIcon,
  LoaderCircle,
  MessageSquare,
  Minimize2,
  Palette,
  PieChart as DonutIcon,
  Play,
  Plus,
  Presentation,
  RefreshCw,
  Save,
  Send,
  Share2,
  SlidersHorizontal,
  Sigma,
  Sparkles,
  Table2,
  TerminalSquare,
  X,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useAuth } from "@/app/useAuth";
import { apiFetch, ApiError } from "@/lib/api";
import { copiarTexto } from "@/lib/clipboard";
import { generateId } from "@/lib/id";
import { corCategorica } from "@/lib/palette";
import { useCoresGrafico } from "@/lib/useChartColors";

import { AjustesGraficoPanel } from "./AjustesGraficoPanel";
import { publicarCategorias, publicarColunas, publicarEixoData, type ColunaNumerica } from "./categoriasStore";
import { formatarDataCurta, formatarNumero, formatoDaColuna, type FormatoColuna, type OpcoesNumero } from "@/lib/formatoNumero";
import { BarraFiltros } from "@/features/filtros/BarraFiltros";
import type { BuscarValores } from "@/features/filtros/EditorValorFiltro";
import { PainelFiltros } from "@/features/filtros/PainelFiltros";
import {
  CONFIG_VAZIA,
  comBarraCoerente,
  configDoLayout,
  aplicaAoVisual,
  comInteracao,
  comVisualNoFiltro,
  cruzadoParaEnvio,
  extrasParaEnvio,
  filtraNoCruzado,
  filtrosIgnorados,
  ordemDaBarra,
  textoAplicaA,
  resumoDoValor,
  valeNaSecao,
  type ConfigFiltros,
  type FiltroDaBarra,
  type ItemFiltro,
  type ValorEscalar,
  type ValorFiltro,
} from "@/features/filtros/tipos";
import { useEscolhas } from "@/features/filtros/useEscolhas";
import { Ban as IconeNenhum, Filter as IconeFiltrar, Network as IconeInteracoes } from "lucide-react";
import { SecoesAjustes, SeletorFormato } from "./FormatarVisual";
import {
  AtualizadoHa,
  CarregarVisual,
  ErroVisual,
  RECARGA_MINIMA_S,
  SkeletonVisual,
  atualizarTodosOsVisuais,
  metaDaResposta,
  naFila,
  normalizarDados,
  prioridadeDoVisual,
  useAoAtualizarTudo,
  useCarregamentoVisual,
  useForcar,
} from "@/features/paineis/carregamento";
import { PrateleiraCampos } from "./CamposIndicador";
import { MetadadosModal } from "./MetadadosModal";
import { MODELO_VAZIO, normalizeModelo } from "./ModeloMetadados";
import { DISPOSICAO_PADRAO, GRADE_PADRAO, DisposicaoBotao, PaginaDisposicao, empilharLayout, escalaDaDisposicao, normalizeDisposicao, type Disposicao } from "./Disposicao";
import { MetadadosEtapa } from "./MetadadosEtapa";
import { BadgeBanco, ORACLE_PADRAO, SchemaConexaoPanel, SeletorBanco, dialetoDoBanco, type BancoEscolhido } from "@/features/conexoes/SeletorBanco";
import { BarraPasta, PastasEtapa } from "./PastasEtapa";
import type { PastaPainel } from "@/features/paineis/pastas";
import { PainelDados, PainelVisualizacoes, type ConstrucaoVisual, type ValorDoVisual } from "./PainelLateral";
import { CartaoConstrucao, PocosConstrucao, nomeAutomatico, type CampoArrastado } from "./ConstrucaoVisual";
import {
  CONTAGEM_DE_REGISTROS,
  ROTULO_CONTAGEM_DE_REGISTROS,
  agregacaoDaMedida,
  campoDaFonte,
  compararIdentificadores,
  destinoDoCampo,
  ehData,
  ehNumerico,
  ehTipoCampo,
  rotuloDaMedida,
  semOCampo,
  simNao,
  tipoDoCampo,
} from "./campos";
import type { MedidaConfig, TipoCampo } from "./types";
import { CabecalhoCard, espacoConteudo, estiloDoCartao } from "./EstiloCard";
import { KpiVisual, ROTULO_KPI_PADRAO } from "./KpiVisual";
import { useCardBaixo } from "./alturaDoCard";
import { CanvasPaginaFixa, PaginaFixaEstatica, type ItemPagina } from "./CanvasPaginaFixa";
import { alturaDoConteudo, caixaDoTile, camadasEfetivas, gridDoPx, lerCaixaPx, lerCamada, pxDoGrid, reordenarCamada, type CaixaPx } from "./paginaFixa";
import { aplicarFoto, atalhoDoHistorico, fotografar, historicoVazio, passo, registrar, type HistoricoPagina } from "./historicoPagina";
import { BarraProgresso } from "./BarraProgresso";
import { RelatorioPdfDoPainel } from "@/features/exportar/RelatorioPdfDoPainel";
import { AlertTriangle, BringToFront, Clock3, SendToBack } from "lucide-react";
import { CabecalhoApresentacao } from "./apresentacao/CabecalhoApresentacao";
import { EscalaApresentacao } from "./apresentacao/EscalaApresentacao";
import { useApresentacao } from "./apresentacao/contexto";
import { estaDesatualizado, publicarSituacao, useLeituraMaisAntiga, useSituacaoVisual } from "./apresentacao/situacoes";
import { BarraSecoes } from "./BarraSecoes";
import { contarCards, criarSecao, duplicarSecao, excluirSecao, moverSecao, renomearSecao, secoesCoerentes, secoesDoLayout, SECAO_PADRAO, vizinhaDe, type EstadoSecoes } from "./secoes";
import { CartoesPorCategoria, MedidoresPorCategoria, SEPARADOR_CATEGORIAS, cartoesDaPrevia, type ColunaPrevia } from "./CartoesCategoria";
import type { EstiloCard, EstiloPlanilha } from "./types";
import { PlanilhaVisual } from "./PlanilhaVisual";
import { useLarguraDoContainer } from "./useLarguraDoContainer";
import { TickCategoria, criarRotuloDeDado, planejarEixoCategorias, planejarEixoValores, useLarguraElemento } from "./eixos";
import { ajustesDe, lerAjustes, limiteEfetivo, prepararDados, textoRotulo, type ContextoDoResultado, type DadosPreparados, type LinhaGrafico } from "./grafico";
import { GRANULARIDADE_PADRAO, ehGranularidade, nivelAbaixo, nivelAcima, nomeDaGranularidade, nomeDosPeriodos, preencherPeriodos, rotuloCurtoDoPeriodo, rotuloDoPeriodo, type Granularidade } from "./periodos";

import type {
  CatalogDataset,
  CatalogField,
  DashboardCollaborator,
  DashboardSchedule,
  DashboardTile,
  DataClassification,
  DomainOption,
  FiltroCruzado,
  IndicatorChangeLogEntry,
  IndicatorDraft,
  IndicatorPreview,
  IndicatorSummary,
  ModeloMetadados,
  OracleSchemaResponse,
  PreviewRow,
  SavedIndicator,
  SqlLabFieldDraft,
  SqlLabPreview,
  StudioDashboard,
  StudioFilter,
  TileComment,
  UpdateFrequency,
  VisualizationType,
} from "./types";

// Histórico das últimas consultas testadas no SQL Lab — só no navegador de quem
// testou, não é compartilhado nem chega ao backend. Serve pra reaproveitar um SELECT
// sem ter que redigitar depois de fechar o modal.
const SQL_HISTORY_KEY = "sql-lab-history";
const SQL_HISTORY_MAX = 8;

function lerHistoricoSql(): string[] {
  try {
    const raw = window.localStorage.getItem(SQL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return []; // aba anônima, storage bloqueado etc. — segue sem histórico
  }
}

function limparHistoricoSql(): void {
  try {
    window.localStorage.removeItem(SQL_HISTORY_KEY);
  } catch {
    // aba anônima, storage bloqueado etc. — não há o que limpar
  }
}

/** Colapsa quebras de linha/indentação num SELECT multi-linha pra caber numa linha
 * só no item da lista — o texto completo continua no title (tooltip) ao passar o
 * mouse. */
function resumirSql(sqlText: string): string {
  return sqlText.replace(/\s+/g, " ").trim();
}

function salvarHistoricoSql(sqlText: string, historicoAtual: string[]): string[] {
  const texto = sqlText.trim();
  if (!texto) return historicoAtual;
  const proximo = [texto, ...historicoAtual.filter((item) => item !== texto)].slice(0, SQL_HISTORY_MAX);
  try {
    window.localStorage.setItem(SQL_HISTORY_KEY, JSON.stringify(proximo));
  } catch {
    // idem — histórico só fica em memória pro resto da sessão
  }
  return proximo;
}

const EMPTY_DRAFT: IndicatorDraft = {
  name: "",
  description: "",
  dataset_id: "",
  visualization: "kpi",
  dimensions: [],
  metrics: [],
  filters: [],
  visualizationSettings: {
    showDataLabels: true,
    numberFormat: "number",
    orientation: "vertical",
  },
  objective: "",
  formula_description: "",
  business_owner: "",
  technical_owner: "",
  update_frequency: "",
  data_classification: "interno",
  known_limitations: "",
};

/** Monta a definição (dimensões, métricas agregadas, filtros) a partir do draft do
 * builder — usada tanto pra salvar o indicador quanto pra testar uma amostra antes
 * de salvar, então as duas trilhas nunca divergem no que é enviado ao backend. */
function buildIndicatorDefinition(draft: IndicatorDraft, dataset?: CatalogDataset) {
  // Campo de data no Eixo agrupa por período (hierarquia; padrão Mês) — TRUNC no Oracle.
  const dateGrain: Record<string, Granularidade> = {};
  for (const key of draft.dimensions) {
    if (ehData(tipoDoCampo(campoDaFonte(dataset, key), key))) dateGrain[key] = draft.granularidades?.[key] ?? GRANULARIDADE_PADRAO;
  }
  return {
    dimensions: draft.dimensions,
    ...(Object.keys(dateGrain).length ? { date_grain: dateGrain } : {}),
    measures: draft.metrics.map((key) => {
      // Valores aceita qualquer campo: a agregação vem do menu ▾ do item (ou a padrão do
      // tipo: Soma para número, Contagem para o resto). "*" = Σ Contagem de registros.
      const config = draft.medidas?.[key];
      const aggregation = agregacaoDaMedida(dataset, key, config);
      return {
        field: key,
        aggregation,
        alias: key === CONTAGEM_DE_REGISTROS ? "count_rows" : aggregation + "_" + key,
        label: rotuloDaMedida(dataset, key, config),
      };
    }),
    filters: draft.filters
      .filter((item) => item.value !== "")
      .map((item) => ({
        ...item,
        value: coerceFilterValue(item.value, dataset?.fields.find((field) => field.key === item.field)),
      })),
  };
}

/** Prévia de barra/rosca: pede ao banco as categorias de maior (ou menor) medida — a
 * base certa do corte em N categorias e do "Outros". Com data no Eixo o backend ignora
 * (período é contínuo e a ordem é a cronológica). */
function ordemDaMedida(tipo: VisualizationType, settings: Partial<IndicatorDraft["visualizationSettings"]>): "desc" | "asc" | "auto" | undefined {
  if (tipo === "donut") return "desc";
  if (tipo !== "bar" && tipo !== "line") return undefined;
  // "auto": Eixo de texto = maior→menor; Eixo de data = cronológica (os mais recentes).
  const ordem = ajustesDe(settings).ordem;
  return ordem === "maior" ? "desc" : ordem === "menor" ? "asc" : "auto";
}

/** Limite de itens do visual (-1 = sem limite), cortado no Oracle. Cartões por categoria
 * cortam na tela (com o "Outros" deles); tabela não tem limite. */
function limiteDoVisual(tipo: VisualizationType, settings: Partial<IndicatorDraft["visualizationSettings"]>): number | undefined {
  if (tipo !== "bar" && tipo !== "line" && tipo !== "donut") return undefined;
  return limiteEfetivo(ajustesDe(settings)) || undefined;
}

/** Total geral na mesma consulta: cartão "Total" do Cartão com Eixo e base do "Outros"
 * de barra/rosca (total do banco − categorias exibidas). */
function pedeTotal(tipo: VisualizationType, settings: Partial<IndicatorDraft["visualizationSettings"]>): boolean {
  return (tipo === "kpi" && Boolean(settings.kpi?.mostrarTotal)) || tipo === "bar" || tipo === "donut";
}

/** Atrasa a propagação de `value` em `delayMs` — usado pra não disparar uma
 * consulta de teste a cada tecla digitada no builder. */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timeout);
  }, [value, delayMs]);
  return debounced;
}

const UPDATE_FREQUENCIES: { value: UpdateFrequency; label: string }[] = [
  { value: "", label: "Não definida" },
  { value: "tempo_real", label: "Tempo real" },
  { value: "diaria", label: "Diária" },
  { value: "semanal", label: "Semanal" },
  { value: "mensal", label: "Mensal" },
  { value: "trimestral", label: "Trimestral" },
  { value: "anual", label: "Anual" },
  { value: "sob_demanda", label: "Sob demanda" },
];

const DATA_CLASSIFICATIONS: { value: DataClassification; label: string }[] = [
  { value: "publico", label: "Público" },
  { value: "interno", label: "Interno" },
  { value: "restrito", label: "Restrito" },
  { value: "sensivel_lgpd", label: "Sensível (LGPD)" },
];

const VISUALIZATIONS: { type: VisualizationType; label: string; icon: typeof Sigma }[] = [
  { type: "kpi", label: "Indicador", icon: Sigma },
  { type: "bar", label: "Barras", icon: BarChart3 },
  { type: "line", label: "Linha", icon: LineChartIcon },
  { type: "table", label: "Tabela", icon: Table2 },
  { type: "planilha", label: "Planilha", icon: FileSpreadsheet },
  { type: "donut", label: "Rosca", icon: DonutIcon },
  { type: "gauge", label: "Meta (gauge)", icon: GaugeIcon },
  { type: "progress", label: "Barra de progresso", icon: SlidersHorizontal },
];

const MSG_DESCARTAR = "Há alterações não salvas neste painel. Sair sem salvar?";

/** Atalhos de um clique dentro do color picker do card — não é mais a lista
 * fechada de cores possíveis (ver TileColorPicker), só sugestões rápidas. */
const TILE_COLOR_PRESETS = ["#1a707e", "#2a78d6", "#4a3aa7", "#eda100", "#e34948", "#e87ba4"];

export function StudioPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const canViewSql = usuario?.role === "admin" || usuario?.roles?.includes("developer");
  const [draft, setDraft] = useState<IndicatorDraft>(EMPTY_DRAFT);
  const [dashboardName, setDashboardName] = useState("Painel piloto");
  // Descrição do painel: vem do painel aberto e volta no "Salvar painel" (não é editada aqui).
  const [dashboardDescription, setDashboardDescription] = useState("");
  const [dashboardId, setDashboardId] = useState<number | string | null>(null);
  const [dashboardStatus, setDashboardStatus] = useState("draft");
  const [dashboardShareToken, setDashboardShareToken] = useState<string | null>(null);
  const [dashboardCollaborators, setDashboardCollaborators] = useState<DashboardCollaborator[]>([]);
  const [dashboardSchedule, setDashboardSchedule] = useState<DashboardSchedule | null>(null);
  const [tiles, setTiles] = useState<DashboardTile[]>([]);
  // Filtros do painel em níveis (painel lateral "Filtros", estilo Power BI): todas as
  // páginas, esta página e este visual — salvos em layout.filtros.
  const [configFiltros, setConfigFiltros] = useState<ConfigFiltros>(CONFIG_VAZIA);
  // Seções (abas) do painel, na ordem — layout.secoes, ver secoes.ts. A seção ativa fica
  // aqui (e não no canvas) porque o visual salvo pelo editor nasce nela.
  const [secoes, setSecoes] = useState<string[]>([SECAO_PADRAO]);
  const [secaoAtiva, setSecaoAtiva] = useState(SECAO_PADRAO);
  const secoesDoPainel = secoesCoerentes(secoes, tiles);
  const secaoEfetiva = secoesDoPainel.includes(secaoAtiva) ? secaoAtiva : secoesDoPainel[0];
  // "indicator" = gaveta "Novo indicador" aberta por cima do painel; "dashboard" = só o painel.
  const [activeTab, setActiveTab] = useState<"indicator" | "dashboard">("dashboard");
  const [sqlLabOpen, setSqlLabOpen] = useState(false);
  // Metadados do painel aberto (ids das fontes de dados): filtram "Fontes de dados"
  // pra quem monta o painel não se perder no catálogo inteiro — ver MetadadosModal.
  const [metadados, setMetadados] = useState<string[]>([]);
  const [metadadosOpen, setMetadadosOpen] = useState(false);
  // Posições e ligações dos metadados (visão Modelo) — alimentam o filtro cruzado.
  const [modelo, setModelo] = useState<ModeloMetadados>(MODELO_VAZIO);
  // Dimensão do painel (layout.disposicao): livre ou página fixa (ex.: 1920 × 1080).
  const [disposicao, setDisposicao] = useState<Disposicao>(DISPOSICAO_PADRAO);
  const [todasAsFontes, setTodasAsFontes] = useState(false);
  // Indicador já salvo aberto para edição (vindo do catálogo, ?indicator=<id>): salvar
  // grava nele mesmo (PATCH) em vez de criar outro.
  const [editando, setEditando] = useState<IndicatorSummary | null>(null);
  // Indicador cujo card o painel deve mostrar ao abrir (?dashboard=<id>&indicator=<id>).
  const [focoIndicador, setFocoIndicador] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  // Passo 1 (escolher os metadados do painel ou criar um novo) antes do canvas.
  // Links diretos do catálogo (?dashboard= / ?indicator=) vão direto pro painel.
  const [etapa, setEtapa] = useState<"pasta" | "metadados" | "painel">(() =>
    searchParams.get("dashboard") || searchParams.get("indicator") ? "painel" : "pasta",
  );
  const [novoMetadadoId, setNovoMetadadoId] = useState<string | null>(null);
  // "Detalhes" do visual em construção: nome, campos, filtros, aparência e documentação.
  const [detalhesAbertos, setDetalhesAbertos] = useState(false);
  // Pasta livre do painel aberto (layout.pasta) — passo "Pastas", antes dos metadados.
  const [pastaId, setPastaId] = useState<number | null>(null);
  // Vindo de Painéis por setor ("Novo painel nesta pasta"): /studio?pasta=<id>.
  const linkPasta = searchParams.get("pasta");
  useEffect(() => {
    if (!linkPasta || !/^\d+$/.test(linkPasta)) return;
    novoPainel();
    setPastaId(Number(linkPasta));
    setSearchParams({}, { replace: true });
  }, [linkPasta]);
  useEffect(() => {
    if (activeTab !== "indicator") setDetalhesAbertos(false);
  }, [activeTab]);

  const catalogQuery = useQuery({
    queryKey: ["studio", "catalog"],
    queryFn: () => apiFetch<unknown>("/studio/catalog"),
    staleTime: 5 * 60 * 1000,
  });
  const dashboardsQuery = useQuery({
    queryKey: ["studio", "dashboards"],
    queryFn: () => apiFetch<unknown>("/studio/dashboards"),
  });
  // Lista real de indicadores (não só os criados nesta sessão do navegador) — usada
  // pra "Meus indicadores" no Dashboard, com ação de duplicar e publicar. Antes disso
  // a lista zerava a cada reload porque vivia só em estado local.
  const myIndicatorsQuery = useQuery({
    queryKey: ["studio", "indicators"],
    queryFn: () => apiFetch<unknown>("/studio/indicators"),
  });

  // Pastas de Painéis por setor (categoria › pasta › painéis) — passo "Pastas".
  const pastasQuery = useQuery({
    queryKey: ["paineis", "pastas"],
    queryFn: () => apiFetch<PastaPainel[]>("/paineis/pastas"),
  });
  const pastas = pastasQuery.data ?? [];
  const pastaSelecionada = pastas.find((item) => item.id === pastaId);
  const datasets = useMemo(() => normalizeCatalog(catalogQuery.data), [catalogQuery.data]);
  const dashboards = useMemo(() => normalizeDashboards(dashboardsQuery.data), [dashboardsQuery.data]);
  const myIndicators = useMemo(() => normalizeIndicatorSummaries(myIndicatorsQuery.data), [myIndicatorsQuery.data]);
  const selectedDataset = datasets.find((item) => item.id === draft.dataset_id);
  // Nome do visual em construção: o digitado ou um automático ("Valor faturado por Convênio").
  const nomeDoRascunho = draft.name.trim() || nomeAutomatico(draft.metrics, draft.dimensions, selectedDataset, draft.medidas);
  // Fontes do "Novo indicador": só os metadados do painel (se houver), mais a fonte já
  // escolhida no rascunho — editar um indicador antigo não pode sumir com a fonte dele.
  const fontesDoPainel = useMemo(() => {
    const base =
      metadados.length > 0 && !todasAsFontes
        ? metadados
            .map((id) => datasets.find((dataset) => dataset.id === id))
            .filter((dataset): dataset is CatalogDataset => Boolean(dataset))
        : datasets;
    return selectedDataset && !base.includes(selectedDataset) ? [selectedDataset, ...base] : base;
  }, [metadados, todasAsFontes, datasets, selectedDataset]);

  // Prévia de teste: roda contra a definição atual do draft, sem persistir nada.
  // Só monta o payload quando já dá pra consultar (fonte + ao menos uma métrica);
  // o debounce evita disparar uma consulta a cada tecla/clique no builder.
  const testDefinition = useMemo(() => {
    if (!draft.dataset_id || !draft.metrics.length) return null;
    return {
      dataset_id: /^\d+$/.test(draft.dataset_id) ? Number(draft.dataset_id) : draft.dataset_id,
      definition: buildIndicatorDefinition(draft, selectedDataset),
      // Cartão com Eixo e cartão "Total": o total geral vem na mesma consulta.
      incluir_total: pedeTotal(draft.visualization, draft.visualizationSettings),
      ordem_medida: ordemDaMedida(draft.visualization, draft.visualizationSettings),
      limite_itens: limiteDoVisual(draft.visualization, draft.visualizationSettings),
      };
      }, [draft, selectedDataset]);
  const debouncedTestDefinition = useDebouncedValue(testDefinition, 500);
  const testPreview = useQuery({
    queryKey: ["studio", "indicator-preview", debouncedTestDefinition],
    queryFn: () =>
      apiFetch<unknown>("/studio/indicators/preview", {
        method: "POST",
        body: JSON.stringify({ ...debouncedTestDefinition, parameters: {}, filters: [], limit: 100 }),
      }).then(normalizePreview),
    enabled: debouncedTestDefinition != null,
  });

  const saveIndicator = useMutation({
    mutationFn: async (justificativa?: string) => {
      if (editando) {
        await apiFetch<unknown>(`/studio/indicators/${editando.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: nomeDoRascunho,
            description: draft.description || null,
            dataset_id: /^\d+$/.test(draft.dataset_id) ? Number(draft.dataset_id) : draft.dataset_id,
            definition: buildIndicatorDefinition(draft, selectedDataset),
            visualization: { type: draft.visualization, ...draft.visualizationSettings },
            objective: draft.objective || null,
            formula_description: draft.formula_description || null,
            business_owner: draft.business_owner || null,
            technical_owner: draft.technical_owner || null,
            update_frequency: draft.update_frequency || null,
            data_classification: draft.data_classification,
            known_limitations: draft.known_limitations || null,
            change_justification: justificativa || "Editado no Studio.",
          }),
        });
        return { editado: true as const };
      }
      const response = await apiFetch<unknown>("/studio/indicators", {
        method: "POST",
        body: JSON.stringify({
          slug: slugify(nomeDoRascunho),
          name: nomeDoRascunho,
          description: draft.description || null,
          dataset_id: /^\d+$/.test(draft.dataset_id) ? Number(draft.dataset_id) : draft.dataset_id,
          definition: buildIndicatorDefinition(draft, selectedDataset),
          visualization: { type: draft.visualization, ...draft.visualizationSettings },
          status: "draft",
          objective: draft.objective || null,
          formula_description: draft.formula_description || null,
          business_owner: draft.business_owner || null,
          technical_owner: draft.technical_owner || null,
          update_frequency: draft.update_frequency || null,
          data_classification: draft.data_classification,
          known_limitations: draft.known_limitations || null,
        }),
      });
      const saved = normalizeIndicator(response, draft);
      let nextPreview: IndicatorPreview | undefined;
      try {
        nextPreview = normalizePreview(await apiFetch<unknown>(`/studio/indicators/${saved.id}/preview`, {
          method: "POST",
          body: JSON.stringify({ parameters: {}, filters: [], limit: 100 }),
        }));
      } catch {
        // O indicador continua salvo mesmo se a fonte estiver temporariamente indisponível.
      }
      return { editado: false as const, saved, preview: nextPreview };
    },
    onSuccess: (resultado) => {
      queryClient.invalidateQueries({ queryKey: ["studio", "indicators"] });
      if (resultado.editado) {
        // Os cards do painel que usam este indicador buscam a prévia de novo.
        queryClient.invalidateQueries({ queryKey: ["studio", "tile-preview"] });
        return;
      }
      setTiles((current) => current.concat({ ...tileFromIndicator(resultado.saved, resultado.preview), section: secaoEfetiva }));
      setActiveTab("dashboard");
    },
  });

  // Clique duplo / Enter repetido nunca cria dois indicadores: ignora enquanto salva.
  const salvandoIndicadorRef = useRef(false);
  function salvarIndicador() {
    if (salvandoIndicadorRef.current || saveIndicator.isPending) return;
    let justificativaFinal: string | undefined;
    if (editando && editando.status !== "draft") {
      const justificativa = window.prompt(`“${editando.name}” já está ${editando.status === "published" ? "publicado" : "fora do rascunho"}. Justificativa da alteração (fica no histórico):`, "");
      if (justificativa === null) return;
      justificativaFinal = justificativa;
    }
    salvandoIndicadorRef.current = true;
    saveIndicator.mutate(justificativaFinal, {
      onSettled: () => {
        salvandoIndicadorRef.current = false;
      },
    });
  }

  // Menu ▾ de um campo na coluna Dados: troca o tipo ou o nome amigável. Grava só no
  // metadado (PostgreSQL), marcado como manual — a redetecção de tipos não desfaz.
  const alterarCampo = useMutation({
    mutationFn: ({ datasetId, key, patch }: { datasetId: string; key: string; patch: { tipo?: TipoCampo; label?: string } }) =>
      apiFetch<unknown>("/studio/catalog/" + datasetId + "/campos/" + encodeURIComponent(key), {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["studio", "catalog"] }),
    onError: (error) => window.alert("Não foi possível alterar o campo: " + errorMessage(error)),
  });

  const publishIndicator = useMutation({
    mutationFn: ({ indicator, justification }: { indicator: IndicatorSummary; justification: string }) =>
      apiFetch<unknown>(`/studio/indicators/${indicator.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "published", change_justification: justification || null }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["studio", "indicators"] }),
  });

  // Duplicar carrega a definição de um indicador já salvo direto no builder, como
  // ponto de partida pra uma variação (mesma fonte, outra dimensão etc.) — sem isso
  // toda variação tinha que ser montada campo a campo do zero.
  function duplicateIndicator(indicator: IndicatorSummary) {
    setEditando(null);
    saveIndicator.reset();
    setDraft(draftDoIndicador(indicator, `${indicator.name} (cópia)`));
    setActiveTab("indicator");
  }

  function editarIndicador(indicator: IndicatorSummary) {
    setEditando(indicator);
    saveIndicator.reset();
    setDraft(draftDoIndicador(indicator, indicator.name));
    setActiveTab("indicator");
  }

  function pararDeEditar() {
    setEditando(null);
    saveIndicator.reset();
    setDraft(EMPTY_DRAFT);
  }

  function draftDoIndicador(indicator: IndicatorSummary, name: string): IndicatorDraft {
    return {
      name,
      description: indicator.description,
      dataset_id: indicator.dataset_id,
      visualization: indicator.visualization,
      dimensions: [...indicator.dimensions],
      metrics: [...indicator.metrics],
      medidas: { ...(indicator.medidas ?? {}) },
      granularidades: { ...(indicator.granularidades ?? {}) },
      filters: indicator.filters.map((item) => ({ ...item })),
      visualizationSettings: { ...indicator.visualizationSettings },
      objective: indicator.objective,
      formula_description: indicator.formula_description,
      business_owner: indicator.business_owner,
      technical_owner: indicator.technical_owner,
      update_frequency: indicator.update_frequency,
      data_classification: indicator.data_classification,
      known_limitations: indicator.known_limitations,
    };
  }

  // O que o "Salvar painel" manda (também serve para saber se há alterações não salvas).
  function montarPayloadDoPainel() {
    return {
        name: dashboardName,
      // Painel numa pasta com categoria: o setor do painel passa a ser o da pasta.
      domain_id: pastaSelecionada?.domain_id ?? undefined,
        description: dashboardDescription,
        layout: {
          pasta_id: pastaId ?? undefined,
          // Ordem das abas — "Geral" é seção comum quando a lista existe (secoes.ts).
          secoes: secoesDoPainel,
        items: tiles.map((tile, index) => ({
            id: tile.id,
            indicatorId: tile.indicator_id,
            title: tile.title,
            visualization: tile.visualization,
            visualizationSettings: tile.visualizationSettings,
            x: tile.x,
            y: tile.y,
            w: tile.w,
            h: tile.h,
            color: tile.color,
            section: tile.section,
              comments: tile.comments,
            estilo: tile.estilo,
            // Aba "Dados" do visual (carregamento, recarga, cache) — PostgreSQL da ferramenta.
            dados: tile.dados,
            // Página fixa: posição livre em px e camada (paginaFixa.ts).
            pagina: tile.pagina,
            z: tile.z,
            // LGPD: indicador sensível sai no link público com o nome do paciente abreviado (public.py).
            lgpd_publico: tile.lgpd_publico,
            order: index,
          })),
          metadados,
          modelo,
          disposicao,
          // Filtros em níveis (painel lateral "Filtros") — ver features/filtros/tipos.ts.
            filtros: comBarraCoerente(configFiltros),
          },
          // O "Filtro do painel" antigo foi migrado para layout.filtros.
          filters: [],
    };
  }
  type PayloadDoPainel = ReturnType<typeof montarPayloadDoPainel>;
  // Só o que vai exclusivamente pelo "Salvar painel": metadados, modelo e pasta têm
  // gravação própria (saveMetadados, mover para pasta) e não contam como pendência.
  const assinaturaDe = (payload: PayloadDoPainel) =>
    JSON.stringify([payload.name, payload.layout.secoes, payload.layout.items, payload.layout.disposicao, payload.layout.filtros]);
  const payloadAtual = montarPayloadDoPainel();
  const assinatura = assinaturaDe(payloadAtual);
  // Referência do "Alterações não salvas": tirada um instante depois de abrir/criar o
  // painel (o canvas ainda posiciona cards sem x/y ao montar) e trocada a cada salvar.
  const [referencia, setReferencia] = useState<string | null>(null);
  const assinaturaRef = useRef(assinatura);
  assinaturaRef.current = assinatura;
  const cardsPosicionados = tiles.every((tile) => Number.isFinite(tile.x) && Number.isFinite(tile.y));
  useEffect(() => {
    if (referencia !== null || !cardsPosicionados) return;
    const espera = window.setTimeout(() => setReferencia(assinaturaRef.current), 500);
    return () => window.clearTimeout(espera);
  }, [referencia, cardsPosicionados, assinatura]);
  const alteracoesPendentes = referencia !== null && assinatura !== referencia;
  // Sair com alteração pendente: aviso do navegador (recarregar/fechar a aba) e
  // confirmação nos links internos (menu lateral etc. — o app usa BrowserRouter, sem
  // bloqueio de navegação do React Router).
  useEffect(() => {
    if (!alteracoesPendentes) return;
    const antesDeSair = (evento: BeforeUnloadEvent) => {
      evento.preventDefault();
      evento.returnValue = "";
    };
    const cliqueEmLink = (evento: MouseEvent) => {
      if (evento.defaultPrevented || evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
      const link = (evento.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const destino = new URL(link.href, window.location.href);
      if (destino.origin !== window.location.origin || (destino.pathname === window.location.pathname && destino.search === window.location.search)) return;
      if (!window.confirm(MSG_DESCARTAR)) {
        evento.preventDefault();
        evento.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", antesDeSair);
    document.addEventListener("click", cliqueEmLink, true);
    return () => {
      window.removeEventListener("beforeunload", antesDeSair);
      document.removeEventListener("click", cliqueEmLink, true);
    };
  }, [alteracoesPendentes]);
  const podeDescartar = () => !alteracoesPendentes || window.confirm(MSG_DESCARTAR);

  const saveDashboard = useMutation({
    mutationFn: (dashboardPayload: PayloadDoPainel) => {
      // status só entra na criação (default "draft" no backend) — numa atualização,
      // omitir o campo evita que "Salvar painel" reverta um painel já publicado de
      // volta pra rascunho (o PATCH só toca os campos que vierem no corpo).
      return dashboardId
        ? apiFetch<unknown>(`/studio/dashboards/${dashboardId}`, { method: "PATCH", body: JSON.stringify(dashboardPayload) })
        : apiFetch<unknown>("/studio/dashboards", { method: "POST", body: JSON.stringify({ ...dashboardPayload, status: "draft", slug: slugUnico(dashboardName) }) });
    },
    onSuccess: async (response, enviado) => {
      setReferencia(assinaturaDe(enviado));
      const saved = response as { id?: number | string; status?: string; share_token?: string | null } | null;
      if (saved?.id != null) setDashboardId(saved.id);
      if (saved?.status) setDashboardStatus(saved.status);
      if ("share_token" in (saved ?? {})) setDashboardShareToken(saved?.share_token ?? null);
      await queryClient.invalidateQueries({ queryKey: ["studio", "dashboards"] });
    },
  });

  // Grava só os metadados, por cima do layout que já está no servidor (não mexe nos
  // cards nem em convidados/agendamento). Painel ainda não salvo: fica no estado e vai
  // junto no próximo "Salvar painel".
  const saveMetadados = useMutation({
    // Sem `modelo` (janela "Metadados" do topo), o modelo salvo continua como está.
    mutationFn: async ({ ids, modelo: novoModelo }: { ids: string[]; modelo?: ModeloMetadados }) => {
      if (dashboardId == null) return null;
      const atual = await apiFetch<{ layout?: Record<string, unknown> | null }>(`/studio/dashboards/${dashboardId}`);
      return apiFetch<unknown>(`/studio/dashboards/${dashboardId}`, {
        method: "PATCH",
        body: JSON.stringify({ layout: { ...(atual.layout ?? {}), metadados: ids, ...(novoModelo ? { modelo: novoModelo } : {}) } }),
      });
    },
    onSuccess: async (_response, { ids, modelo: novoModelo }) => {
      setMetadados(ids);
      if (novoModelo) setModelo(novoModelo);
      setTodasAsFontes(false);
      setMetadadosOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["studio", "dashboards"] });
    },
  });

  // Mover um painel (e os metadados dele) pra outra pasta: só grava layout.pasta.
  const moverPainel = useMutation({
    mutationFn: async ({ id, pastaId: destino }: { id: number | string; pastaId: number | null }) => {
      const atual = await apiFetch<{ layout?: Record<string, unknown> | null }>("/studio/dashboards/" + id);
      const dominio = pastas.find((item) => item.id === destino)?.domain_id;
      return apiFetch<unknown>("/studio/dashboards/" + id, {
        method: "PATCH",
        body: JSON.stringify({ layout: { ...(atual.layout ?? {}), pasta_id: destino ?? undefined }, ...(dominio != null ? { domain_id: dominio } : {}) }),
      });
    },
    onSuccess: async (_response, { id, pastaId: destino }) => {
      if (String(id) === String(dashboardId)) setPastaId(destino);
      await queryClient.invalidateQueries({ queryKey: ["studio", "dashboards"] });
      await queryClient.invalidateQueries({ queryKey: ["paineis"] });
    },
  });

  const publishDashboard = useMutation({
    mutationFn: () =>
      apiFetch<{ status: string }>(`/studio/dashboards/${dashboardId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "published" }),
      }),
    onSuccess: (response) => {
      setDashboardStatus(response.status);
      queryClient.invalidateQueries({ queryKey: ["studio", "dashboards"] });
    },
  });

  const shareDashboard = useMutation({
    mutationFn: () => apiFetch<{ share_token: string | null }>(`/studio/dashboards/${dashboardId}/share`, { method: "POST" }),
    onSuccess: (response) => setDashboardShareToken(response.share_token),
  });

  const revokeDashboardShare = useMutation({
    mutationFn: () => apiFetch<{ share_token: string | null }>(`/studio/dashboards/${dashboardId}/share`, { method: "DELETE" }),
    onSuccess: () => setDashboardShareToken(null),
  });

  const inviteCollaborator = useMutation({
    mutationFn: (cdUsuario: string) =>
      apiFetch<unknown>(`/studio/dashboards/${dashboardId}/collaborators`, { method: "POST", body: JSON.stringify({ cd_usuario: cdUsuario }) }),
    onSuccess: (response) => setDashboardCollaborators(normalizeCollaborators((response as { layout?: unknown } | null)?.layout)),
  });

  const removeCollaborator = useMutation({
    mutationFn: (cdUsuario: string) =>
      apiFetch<unknown>(`/studio/dashboards/${dashboardId}/collaborators/${encodeURIComponent(cdUsuario)}`, { method: "DELETE" }),
    onSuccess: (response) => setDashboardCollaborators(normalizeCollaborators((response as { layout?: unknown } | null)?.layout)),
  });

  const saveSchedule = useMutation({
    mutationFn: (schedule: { enabled: boolean; frequency: "weekly" | "monthly"; recipients: string[] }) =>
      apiFetch<unknown>(`/studio/dashboards/${dashboardId}/schedule`, { method: "PATCH", body: JSON.stringify(schedule) }),
    onSuccess: (response) => setDashboardSchedule(normalizeSchedule((response as { layout?: unknown } | null)?.layout)),
  });

  function chooseDataset(dataset: CatalogDataset) {
    setDraft((current) => ({
      ...current,
      dataset_id: dataset.id,
      dimensions: [],
      metrics: [],
      filters: [],
    }));
  }

  function toggleField(field: CatalogField, kind: "dimensions" | "metrics") {
    setDraft((current) => {
      const exists = current[kind].includes(field.key);
      return { ...current, [kind]: exists ? current[kind].filter((key) => key !== field.key) : [...current[kind], field.key] };
    });
  }

  function dropField(event: DragEvent, kind: "dimensions" | "metrics") {
    event.preventDefault();
    const key = event.dataTransfer.getData("application/x-studio-field");
    if (!key || draft[kind].includes(key)) return;
    setDraft((current) => ({ ...current, [kind]: [...current[kind], key] }));
  }

  // Fluxo Power BI: marcar um campo na coluna Dados põe ele no visual em construção
  // pelo tipo (número -> Valores; texto, data, código e Sim/Não -> Eixo). Desmarcar tira
  // de onde estiver. Sem visual aberto, começa um novo.
  function marcarCampo(datasetId: string, field: CatalogField) {
    const kind = field.key === CONTAGEM_DE_REGISTROS ? "metrics" : destinoDoCampo(tipoDoCampo(field));
    colocarCampo(datasetId, field.key, kind, true);
  }

  // Arrastar um campo de Dados (ou de um poço para o outro) para Valores ou Eixo.
  function soltarCampo(kind: "dimensions" | "metrics", campo: CampoArrastado) {
    if (campo.key === CONTAGEM_DE_REGISTROS && kind === "dimensions") return;
    colocarCampo(campo.dataset || draft.dataset_id, campo.key, kind, false);
  }

  function colocarCampo(datasetId: string, key: string, kind: "dimensions" | "metrics", alternar: boolean) {
    const fonte = datasets.find((item) => item.id === datasetId);
    if (!fonte) return;
    if (activeTab !== "indicator") {
      pararDeEditar();
      setDraft({ ...EMPTY_DRAFT, dataset_id: datasetId, visualization: kind === "metrics" ? "kpi" : "bar", medidas: {}, [kind]: [key] });
      setActiveTab("indicator");
      return;
    }
    if (draft.dataset_id && draft.dataset_id !== datasetId && (draft.metrics.length || draft.dimensions.length)) {
      if (!window.confirm("Este visual usa outro metadado. Trocar para " + fonte.name + "? Os campos já marcados saem do visual.")) return;
      setDraft((current) => ({ ...current, dataset_id: datasetId, dimensions: [], metrics: [], filters: [], medidas: {}, [kind]: [key] }));
      return;
    }
    setDraft((current) => {
      const base: IndicatorDraft = current.dataset_id === datasetId ? current : { ...current, dataset_id: datasetId, dimensions: [], metrics: [], filters: [], medidas: {} };
      const jaEsta = base.metrics.includes(key) || base.dimensions.includes(key);
      // Checkbox marcado: desmarcar tira o campo de qualquer poço.
      if (alternar && jaEsta) return semOCampo(base, key);
      if (base[kind].includes(key)) return base;
      // Arrastar para o outro poço move o campo (sai de onde estava).
      const semEle = semOCampo(base, key);
      const anterior = base.medidas?.[key];
      const medidas = kind === "metrics" && anterior ? { ...semEle.medidas, [key]: anterior } : semEle.medidas;
      // O tipo de visual escolhido em Visualizações é respeitado: mexer nos campos só
      // muda Valores/Eixo, nunca troca o gráfico sozinho.
      return { ...semEle, medidas, [kind]: [...semEle[kind], key] };
    });
  }

  function novoPainel() {
    setDashboardId(null);
    setDashboardName("Novo painel");
    setDashboardDescription("");
    setDashboardStatus("draft");
    setDashboardShareToken(null);
    setDashboardCollaborators([]);
    setDashboardSchedule(null);
    setTiles([]);
    setSecoes([SECAO_PADRAO]);
    setSecaoAtiva(SECAO_PADRAO);
    setReferencia(null);
    setConfigFiltros(CONFIG_VAZIA);
    setMetadados([]);
    setModelo(MODELO_VAZIO);
    setDisposicao(DISPOSICAO_PADRAO);
    setTodasAsFontes(false);
    setActiveTab("dashboard");
    // Painel novo começa pelos metadados: são eles que definem o que aparece aqui.
    autoAbriuDashboardRef.current = true;
    setEtapa("metadados");
  }

  async function openDashboard(item: StudioDashboard, options: { switchTab?: boolean } = {}) {
    let selected = item;
    try {
      const detail = await apiFetch<unknown>(`/studio/dashboards/${item.id}`);
      selected = normalizeDashboards([detail])[0] ?? item;
    } catch {
      // A listagem ainda permite abrir o painel se o detalhe falhar.
    }
    setDashboardId(selected.id);
    setDashboardName(selected.name);
    setDashboardDescription(selected.description ?? "");
    setPastaId(selected.pastaId ?? null);
    setDashboardStatus(selected.status ?? "draft");
    setDashboardShareToken(selected.share_token ?? null);
    setDashboardCollaborators(selected.collaborators ?? []);
    setDashboardSchedule(selected.schedule ?? null);
    setMetadados(selected.metadados ?? []);
    setModelo(selected.modelo ?? MODELO_VAZIO);
    setDisposicao(selected.disposicao ?? DISPOSICAO_PADRAO);
    setTodasAsFontes(false);
    const tilesDoPainel = selected.tiles ?? selected.layout ?? [];
    const secoesSalvas = selected.secoes ?? secoesCoerentes([SECAO_PADRAO], tilesDoPainel);
    setTiles(tilesDoPainel);
    setSecoes(secoesSalvas);
    setSecaoAtiva(secoesSalvas[0]);
    setReferencia(null);
    setConfigFiltros(selected.filtros ?? CONFIG_VAZIA);
    if (options.switchTab ?? true) setActiveTab("dashboard");
  }

  // Sem isso, entrar direto na aba Dashboard depois de um reload mostrava "Painel
  // piloto" pré-preenchido no nome (só o valor padrão do estado local) mas com o
  // canvas vazio — os tiles de verdade só chegavam se a pessoa clicasse de novo no
  // item da lista. Roda só uma vez, e nunca por cima de tiles já montados na sessão
  // (ex.: indicador recém-salvo esperando "Salvar painel").
  const autoAbriuDashboardRef = useRef(false);
  // Links do catálogo: ?indicator=<id> abre o indicador para editar; com
  // &dashboard=<id>, abre o painel e mostra o card dele. Aplicado uma vez e tirado
  // da URL, para um reload não desfazer o que a pessoa mexeu depois.
  const linkAplicadoRef = useRef(false);
  const linkIndicador = searchParams.get("indicator");
  const linkPainel = searchParams.get("dashboard");
  useEffect(() => {
    if (linkAplicadoRef.current || (!linkIndicador && !linkPainel)) return;
    if (linkPainel) {
      const painel = dashboards.find((item) => String(item.id) === linkPainel);
      if (!painel) return;
      linkAplicadoRef.current = true;
      autoAbriuDashboardRef.current = true;
      setFocoIndicador(linkIndicador);
      openDashboard(painel);
    } else {
      const indicador = myIndicators.find((item) => String(item.id) === linkIndicador);
      if (!indicador) return;
      linkAplicadoRef.current = true;
      editarIndicador(indicador);
    }
    setSearchParams({}, { replace: true });
  }, [linkIndicador, linkPainel, dashboards, myIndicators, setSearchParams]);

  useEffect(() => {
    if (autoAbriuDashboardRef.current || linkPainel) return;
    if (dashboardId !== null || tiles.length > 0) return;
    const [primeiro] = dashboards;
    if (!primeiro) return;
    autoAbriuDashboardRef.current = true;
    openDashboard(primeiro, { switchTab: false });
  }, [dashboards, dashboardId, tiles.length, linkPainel]);

  // Editor do indicador ("Novo indicador", clique num visual, editar/duplicar): abre
  // dentro do próprio painel, no lugar do canvas — não mais numa gaveta por cima da tela.
  const editorIndicador = (
    <div className="overflow-hidden rounded-xl border border-neutral-200 bg-bp-cream shadow-sm dark:border-neutral-800">
      <div className="flex flex-wrap items-center gap-3 border-b border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
        <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
          {editando ? `Editando: ${editando.name}` : "Novo indicador"}
        </h2>
        <select
          value={draft.dataset_id}
          onChange={(event) => {
            const escolhido = datasets.find((item) => item.id === event.target.value);
            if (escolhido) chooseDataset(escolhido);
          }}
          className="min-w-64 flex-1 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
        >
          <option value="">Escolha a fonte de dados…</option>
          {fontesDoPainel.map((dataset) => (
            <option key={dataset.id} value={dataset.id}>
              {dataset.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setSqlLabOpen(true)}
          className="flex items-center gap-1.5 rounded-lg border border-dashed border-bp-primary/40 bg-bp-primary-muted px-3 py-2 text-xs font-semibold text-bp-primary hover:border-bp-primary"
        >
          <TerminalSquare className="size-3.5" /> SQL Lab
        </button>
        <button
          type="button"
          title="Fechar os detalhes"
          onClick={() => setDetalhesAbertos(false)}
          className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-2 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
        >
          <X className="size-3.5" /> Fechar
        </button>
      </div>
      <div className="p-4">
        <BuilderPanel
          draft={draft}
          dataset={selectedDataset}
          onChange={setDraft}
          onToggle={toggleField}
          onDrop={dropField}
          onSave={salvarIndicador}
          saving={saveIndicator.isPending}
          saveError={saveIndicator.isError}
          editando={editando}
          salvo={saveIndicator.isSuccess && editando !== null}
          onPararDeEditar={pararDeEditar}
        />
      </div>
    </div>
  );

  // Visual em construção (fluxo Power BI): card no canvas + poços e formatação na
  // coluna Visualizações + checkboxes na coluna Dados. "Detalhes" abre o editor completo.
  const marcadosNoRascunho = activeTab === "indicator" && draft.dataset_id ? [...draft.metrics, ...draft.dimensions].map((key) => draft.dataset_id + ":" + key) : [];
  const rotuloDoCampo = (key: string) => (key === CONTAGEM_DE_REGISTROS ? ROTULO_CONTAGEM_DE_REGISTROS : campoDaFonte(selectedDataset, key)?.label ?? key);
  const cartaoConstrucao = (
    <CartaoConstrucao
      titulo={draft.name}
      tituloAuto={nomeDoRascunho}
      onTitulo={(name) => setDraft((current) => ({ ...current, name }))}
      editandoNome={editando?.name}
      fonte={selectedDataset?.name}
      temMetrica={draft.metrics.length > 0}
      carregando={testPreview.isFetching && !testPreview.data}
      erro={testPreview.isError}
      grafico={testPreview.data ? <PreviewVisual preview={testPreview.data} type={draft.visualization} settings={draft.visualizationSettings} compact chartHeight="100%" onCategorias={(categorias) => publicarCategorias("__editor", categorias)} onEixoData={(ehData) => publicarEixoData("__editor", ehData)} onGranularidade={(chave, granularidade) => setDraft((current) => ({ ...current, granularidades: { ...current.granularidades, [chave]: granularidade } }))} /> : null}
      salvando={saveIndicator.isPending}
      erroSalvar={saveIndicator.isError ? errorMessage(saveIndicator.error) : undefined}
      salvo={saveIndicator.isSuccess && editando !== null}
      onSalvar={salvarIndicador}
      onDetalhes={() => setDetalhesAbertos(true)}
      onFechar={() => {
        pararDeEditar();
        setActiveTab("dashboard");
      }}
      onSqlLab={() => setSqlLabOpen(true)}
    />
  );
  const construcaoVisual: ConstrucaoVisual = {
    tipo: draft.visualization,
    orientation: draft.visualizationSettings.orientation,
    onTipo: (visualization, orientation) =>
      setDraft((current) => ({
        ...current,
        visualization,
        visualizationSettings: orientation ? { ...current.visualizationSettings, orientation } : current.visualizationSettings,
      })),
    pocos: (
      <PocosConstrucao
        fonte={selectedDataset?.name}
        valores={draft.metrics.map((key) => ({
          key,
          label: rotuloDaMedida(selectedDataset, key, draft.medidas?.[key]),
          tipo: tipoDoCampo(campoDaFonte(selectedDataset, key), key),
          agregacao: agregacaoDaMedida(selectedDataset, key, draft.medidas?.[key]),
        }))}
        eixo={draft.dimensions.map((key) => ({ key, label: rotuloDoCampo(key), tipo: tipoDoCampo(campoDaFonte(selectedDataset, key), key), granularidade: draft.granularidades?.[key] }))}
        onGranularidade={(key, granularidade) => setDraft((current) => ({ ...current, granularidades: { ...current.granularidades, [key]: granularidade } }))}
        mostrarItensSemDados={draft.visualizationSettings.mostrarItensSemDados !== false}
        onMostrarItensSemDados={(mostrar) => setDraft((current) => ({ ...current, visualizationSettings: { ...current.visualizationSettings, mostrarItensSemDados: mostrar } }))}
        filtros={draft.filters.length}
        onRemover={(_kind, key) => setDraft((current) => semOCampo(current, key))}
        onDetalhes={() => setDetalhesAbertos(true)}
        onSoltar={soltarCampo}
        onAgregacao={(key, aggregation) =>
          setDraft((current) => ({ ...current, medidas: { ...current.medidas, [key]: { ...current.medidas?.[key], aggregation } } }))
        }
        onRenomear={(key, label) =>
          setDraft((current) => ({ ...current, medidas: { ...current.medidas, [key]: { ...current.medidas?.[key], aggregation: agregacaoDaMedida(selectedDataset, key, current.medidas?.[key]), label: label.trim() || undefined } } }))
        }
      />
    ),
    formatar: (
      <div className="-mx-3 -my-3">
        <SecoesAjustes
          tipo={draft.visualization}
          settings={draft.visualizationSettings}
          onChange={(visualizationSettings) => setDraft((current) => ({ ...current, visualizationSettings }))}
          modo="coluna"
          chaveCategorias="__editor"
        />
      </div>
    ),
  };


  return (
    <main className="studio-page min-h-full bg-bp-cream p-4 lg:p-6">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="mb-1 flex items-center gap-2 text-bp-primary">
            <Sparkles className="size-4" />
            <span className="text-xs font-bold uppercase tracking-[0.16em]">BP Analytics Studio</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">Crie indicadores sem escrever SQL</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Combine dados governados do MV, visualize e publique no seu painel.</p>
        </div>
        {/* Na etapa de metadados a própria tela já escolhe as fontes: os botões só aparecem no painel. */}
        {etapa === "painel" && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMetadadosOpen(true)}
            title="Escolher as fontes de dados deste painel"
            className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-4 py-2 text-sm font-semibold text-neutral-700 shadow-sm hover:border-bp-primary hover:text-bp-primary dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
          >
            <Database className="size-4" />
            Metadados{metadados.length > 0 ? ` (${metadados.length})` : ""}
          </button>
          <button
            type="button"
            onClick={() => {
              pararDeEditar();
              setActiveTab("indicator");
            }}
            className="flex items-center gap-2 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-bp-primary-hover"
          >
            <Plus className="size-4" />
            Novo indicador
          </button>
        </div>
        )}
      </header>

      {sqlLabOpen && (
        <SqlLabModal
          onClose={() => setSqlLabOpen(false)}
          onCreated={(rawDataset) => {
            setSqlLabOpen(false);
            queryClient.invalidateQueries({ queryKey: ["studio", "catalog"] });
            const normalized = normalizeCatalog([rawDataset])[0];
            if (normalized) {
            chooseDataset(normalized);
            setNovoMetadadoId(normalized.id);
          }
          }}
        />
      )}

      {metadadosOpen && (
        <MetadadosModal
          datasets={datasets}
          selecionados={metadados}
          dashboardName={dashboardName}
          saving={saveMetadados.isPending}
          modelo={modelo}
          onConfirm={(ids, novoModelo) => saveMetadados.mutate({ ids, modelo: novoModelo })}
          onClose={() => setMetadadosOpen(false)}
          onOpenSqlLab={() => setSqlLabOpen(true)}
          onViewSql={canViewSql ? (datasetId) => navigate(`/admin/consultas?dataset=${datasetId}`) : undefined}
        />
      )}


      {catalogQuery.isLoading ? <StudioLoading /> : catalogQuery.isError ? (
        <ErrorState message="Não foi possível abrir o catálogo de dados." onRetry={() => catalogQuery.refetch()} />
      ) : etapa === "pasta" ? (
        <PastasEtapa
          pastas={pastas}
          carregando={pastasQuery.isLoading}
          dashboards={dashboards}
          pastaAtualId={pastaId}
          onAbrirPainel={(painel) => {
            autoAbriuDashboardRef.current = true;
            openDashboard(painel);
            setEtapa("painel");
          }}
          onNovoPainel={(destino) => {
            novoPainel();
            setPastaId(destino);
          }}
          onMoverPainel={(painel, destino) => moverPainel.mutate({ id: painel.id, pastaId: destino })}
          movendoId={moverPainel.isPending ? moverPainel.variables?.id : undefined}
        />
      ) : etapa === "metadados" ? (<>
        <BarraPasta pasta={pastaSelecionada?.nome ?? ""} painel={dashboardId == null ? "Novo painel" : `#${dashboardId} · ${dashboardName}`} onPastas={() => setEtapa("pasta")} />
        <MetadadosEtapa
          datasets={datasets}
          dashboards={dashboards}
          dashboardId={dashboardId}
          dashboardName={dashboardName}
          selecionados={metadados}
          modelo={modelo}
          novoMetadadoId={novoMetadadoId}
          saving={saveMetadados.isPending}
          erro={saveMetadados.isError ? errorMessage(saveMetadados.error) : undefined}
          onOpenDashboard={(painel) => {
            if (podeDescartar()) openDashboard(painel);
          }}
          onNewDashboard={() => {
            if (podeDescartar()) novoPainel();
          }}
          onOpenSqlLab={() => setSqlLabOpen(true)}
          onConfirm={(ids, novoModelo) => saveMetadados.mutate({ ids, modelo: novoModelo }, { onSuccess: () => setEtapa("painel") })}
        />
        </>
      ) : (<>
        <BarraPasta pasta={pastaSelecionada?.nome ?? ""} painel={dashboardId == null ? dashboardName : `#${dashboardId} · ${dashboardName}`} onPastas={() => setEtapa("pasta")} />
        <DashboardComposer
          dashboards={dashboards}
          dashboardName={dashboardName}
          setDashboardName={setDashboardName}
          myIndicators={myIndicators}
          onDuplicate={duplicateIndicator}
          onPublish={(indicator, justification) => publishIndicator.mutate({ indicator, justification })}
          publishingId={publishIndicator.isPending ? publishIndicator.variables?.indicator.id : undefined}
          publishErrorMessage={publishIndicator.isError ? errorMessage(publishIndicator.error) : undefined}
          tiles={tiles}
          setTiles={setTiles}
          secoes={secoesDoPainel}
          setSecoes={setSecoes}
          activeSection={secaoEfetiva}
          setActiveSection={setSecaoAtiva}
          alteracoesPendentes={alteracoesPendentes}
          configFiltros={configFiltros}
          setConfigFiltros={setConfigFiltros}
          onOpen={(painel) => {
            if (podeDescartar()) openDashboard(painel);
          }}
          onSave={() => saveDashboard.mutate(payloadAtual)}
          saving={saveDashboard.isPending}
          saved={saveDashboard.isSuccess}
          error={saveDashboard.isError}
          dashboardId={dashboardId}
          dashboardStatus={dashboardStatus}
          onPublishDashboard={() => publishDashboard.mutate()}
          publishingDashboard={publishDashboard.isPending}
          publishDashboardError={publishDashboard.isError}
          shareToken={dashboardShareToken}
          onShare={() => shareDashboard.mutate()}
          sharing={shareDashboard.isPending}
          onRevokeShare={() => revokeDashboardShare.mutate()}
          collaborators={dashboardCollaborators}
          onInviteCollaborator={(cdUsuario) => inviteCollaborator.mutate(cdUsuario)}
          inviting={inviteCollaborator.isPending}
          inviteError={inviteCollaborator.isError ? errorMessage(inviteCollaborator.error) : undefined}
          onRemoveCollaborator={(cdUsuario) => removeCollaborator.mutate(cdUsuario)}
          schedule={dashboardSchedule}
          onSaveSchedule={(schedule) => saveSchedule.mutate(schedule)}
          savingSchedule={saveSchedule.isPending}
          focoIndicador={focoIndicador}
          onFocoMostrado={() => setFocoIndicador(null)}
          metadados={metadados}
          modelo={modelo}
          disposicao={disposicao}
          onDisposicaoChange={setDisposicao}
          onOpenMetadados={() => setMetadadosOpen(true)}
          onNewDashboard={() => {
            if (podeDescartar()) novoPainel();
          }}
          datasets={datasets}
          onNovoIndicadorDaFonte={(datasetId, visualization, orientation) => {
            const fonte = datasets.find((item) => item.id === datasetId);
            pararDeEditar();
            if (fonte) chooseDataset(fonte);
            if (visualization) {
              setDraft((current) => ({
                ...current,
                visualization,
                visualizationSettings: orientation ? { ...current.visualizationSettings, orientation } : current.visualizationSettings,
              }));
            }
            setActiveTab("indicator");
          }}
          onEditarIndicador={editarIndicador}
          editorIndicador={activeTab === "indicator" ? cartaoConstrucao : null}
          construcao={activeTab === "indicator" ? construcaoVisual : undefined}
          marcados={marcadosNoRascunho}
          onMarcarCampo={marcarCampo}
          onAlterarCampo={(datasetId, campo, patch) => alterarCampo.mutate({ datasetId, key: campo.key, patch })}
          painelDetalhes={activeTab === "indicator" && detalhesAbertos ? editorIndicador : undefined}
        />
        </>
      )}

    </main>
  );
}

/** Painel lateral do SQL Lab com as tabelas/colunas liberadas do MV — quem for
 * escrever o SELECT não precisa mais saber os nomes de cor. Clicar numa tabela insere
 * "OWNER.TABELA" no editor (pronto pra virar FROM); clicar numa coluna insere só o
 * nome dela. Degrada bem se o catálogo não carregar: o editor continua usável. */
function SchemaCatalogPanel({
  schemaQuery,
  onInsert,
}: {
  schemaQuery: UseQueryResult<OracleSchemaResponse, Error>;
  onInsert: (texto: string) => void;
}) {
  const [abertas, setAbertas] = useState<Set<string>>(new Set());

  function alternar(tabela: string) {
    setAbertas((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(tabela)) proximo.delete(tabela);
      else proximo.add(tabela);
      return proximo;
    });
  }

  return (
    <aside className="hidden w-52 shrink-0 overflow-y-auto rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-900/40 md:block">
      <div className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800 px-3 py-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Tabelas do MV</p>
        <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Clique numa coluna pra inserir no editor.</p>
      </div>
      {schemaQuery.isLoading && <p className="p-3 text-xs text-neutral-400 dark:text-neutral-500">Carregando catálogo…</p>}
      {schemaQuery.isError && (
        <p className="p-3 text-xs text-amber-700">
          Catálogo indisponível agora — você ainda pode escrever o SQL manualmente.
        </p>
      )}
      <div className="divide-y divide-neutral-100">
        {(schemaQuery.data?.tables ?? []).map((tabela) => {
          const aberta = abertas.has(tabela.name);
          return (
            <div key={tabela.name}>
              <div className="flex items-center gap-1 px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => alternar(tabela.name)}
                  className="flex min-w-0 flex-1 items-center gap-1 text-left text-xs font-semibold text-neutral-700 dark:text-neutral-300 hover:text-bp-primary"
                >
                  <ChevronRight className={`size-3 shrink-0 transition-transform ${aberta ? "rotate-90" : ""}`} />
                  <span className="truncate">{tabela.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onInsert(`${schemaQuery.data?.owner}.${tabela.name}`)}
                  title={`Inserir ${schemaQuery.data?.owner}.${tabela.name} no editor`}
                  className="shrink-0 rounded px-1 text-[10px] font-bold text-bp-primary hover:bg-bp-primary-muted"
                >
                  usar
                </button>
              </div>
              {aberta && (
                <div className="space-y-0.5 pb-2 pl-6">
                  {tabela.columns.map((coluna) => (
                    <button
                      key={coluna.name}
                      type="button"
                      onClick={() => onInsert(coluna.name)}
                      title={`${coluna.data_type}${coluna.nullable ? "" : " · obrigatório"}`}
                      className="block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] text-neutral-600 dark:text-neutral-400 hover:bg-bp-primary-muted hover:text-bp-primary"
                    >
                      {coluna.name.toLowerCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

export function SqlLabModal({ onClose, onCreated }: { onClose: () => void; onCreated: (dataset: unknown) => void }) {
  const [sql, setSql] = useState("");
  // Passo 1: em qual banco o SQL roda (Oracle MV padrão ou uma das Conexões de dados).
  const [step, setStep] = useState<"banco" | "write" | "configure">("banco");
  const [banco, setBanco] = useState<BancoEscolhido>(ORACLE_PADRAO);
  const ehOraclePadrao = banco.id === ORACLE_PADRAO.id;
  const [preview, setPreview] = useState<SqlLabPreview>();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [domainId, setDomainId] = useState("");
  const [fields, setFields] = useState<SqlLabFieldDraft[]>([]);
  const [sqlHistory, setSqlHistory] = useState<string[]>(() => lerHistoricoSql());
  const editorRef = useRef<ReactCodeMirrorRef>(null);

  // Catálogo de tabelas/colunas liberadas — painel lateral (quem escreve o SELECT já
  // vê os nomes) e schema pro autocomplete do editor. Se o Oracle estiver fora do ar,
  // degrada bem: sem retry insistindo, editor continua usável sem autocomplete.
  const schemaQuery = useQuery({
    queryKey: ["studio", "oracle-schema"],
    queryFn: () => apiFetch<OracleSchemaResponse>("/studio/oracle-schema"),
    staleTime: 10 * 60 * 1000,
    retry: false,
    enabled: ehOraclePadrao,
  });
  const sqlNamespace = useMemo<SQLNamespace>(() => {
    const tabelas = schemaQuery.data?.tables ?? [];
    return Object.fromEntries(tabelas.map((tabela) => [tabela.name, tabela.columns.map((coluna) => coluna.name)]));
  }, [schemaQuery.data]);

  // Categorias (domínios de acesso) que essa pessoa pode atribuir à fonte nova — a
  // mesma tag que as fontes prontas já têm (FATURAMENTO, ASSISTENCIAL...).
  const domainsQuery = useQuery({
    queryKey: ["studio", "domains"],
    queryFn: () => apiFetch<DomainOption[]>("/studio/domains"),
    staleTime: 5 * 60 * 1000,
  });

  function inserirNoEditor(texto: string) {
    const view = editorRef.current?.view;
    if (!view) {
      setSql((atual) => (atual ? `${atual} ${texto}` : texto));
      return;
    }
    const { from, to } = view.state.selection.main;
    view.dispatch({ changes: { from, to, insert: texto }, selection: { anchor: from + texto.length } });
    view.focus();
  }

  const testSql = useMutation({
    mutationFn: () =>
      apiFetch<SqlLabPreview>("/studio/catalog/sql-preview", {
        method: "POST",
        body: JSON.stringify({ sql_text: sql, parameters: {}, limit: 20, connection_id: banco.id || null }),
      }),
    onSuccess: (data) => {
      setPreview(data);
      setSqlHistory((atual) => salvarHistoricoSql(sql, atual));
      setFields(
        data.columns.map((column) => ({
          key: column.key,
          label: column.label,
          data_type: (
            ["string", "integer", "number", "date", "datetime", "boolean"].includes(column.data_type)
              ? column.data_type
              : "string"
          ) as SqlLabFieldDraft["data_type"],
          semantic_type: "dimension",
          default_aggregation: "",
        })),
      );
    },
  });

  const createDataset = useMutation({
    mutationFn: () =>
      apiFetch<unknown>("/studio/catalog", {
        method: "POST",
        body: JSON.stringify({
          slug: slugify(name),
          name,
          description: description || null,
          domain_id: domainId ? Number(domainId) : null,
          sql_text: sql,
          connection_id: banco.id || null,
          fields: fields.map((field) => ({
            key: field.key,
            label: field.label,
            data_type: field.data_type,
            semantic_type: field.semantic_type,
            default_aggregation: field.default_aggregation || null,
            is_filterable: true,
            is_visible: true,
          })),
        }),
      }),
    onSuccess: (data) => onCreated(data),
  });

  function updateField(key: string, patch: Partial<SqlLabFieldDraft>) {
    setFields((current) => current.map((field) => (field.key === key ? { ...field, ...patch } : field)));
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/40 p-4">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white dark:bg-neutral-900 shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 p-4">
          <div className="flex items-center gap-2">
            <TerminalSquare className="size-4 text-bp-primary" />
            <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">SQL Lab — nova fonte de dados</h2>
            {step !== "banco" && <BadgeBanco nome={banco.nome} tipo={banco.db_type} />}
          </div>
          <button type="button" onClick={onClose} className="rounded p-1.5 text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {step === "banco" ? (
            <SeletorBanco
              selecionado={banco.id}
              onEscolher={(escolhido) => {
                if (escolhido.id !== banco.id) {
                  setPreview(undefined);
                  setFields([]);
                }
                setBanco(escolhido);
                setStep("write");
              }}
            />
          ) : step === "write" ? (
            <div className="flex gap-4">
              {ehOraclePadrao ? (
                <SchemaCatalogPanel schemaQuery={schemaQuery} onInsert={inserirNoEditor} />
              ) : (
                <SchemaConexaoPanel key={banco.id} banco={banco} onInsert={inserirNoEditor} />
              )}
              <div className="min-w-0 flex-1 space-y-3">
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Escreva um SELECT para <strong className="text-neutral-700 dark:text-neutral-200">{banco.nome}</strong>{" "}
                  (
                  <button type="button" onClick={() => setStep("banco")} className="font-semibold text-bp-primary hover:underline">
                    trocar banco
                  </button>
                  ). Somente leitura: qualquer INSERT/UPDATE/DELETE/DDL é
                  rejeitado. Teste antes de salvar — a prévia roda com limite de 20 linhas.
                </p>
                <CodeMirror
                  ref={editorRef}
                  value={sql}
                  onChange={(value) => setSql(value)}
                  height="180px"
                  theme={oneDark}
                  extensions={[sqlLang({ dialect: dialetoDoBanco(banco.db_type), schema: ehOraclePadrao ? sqlNamespace : undefined, upperCaseKeywords: true })]}
                  basicSetup={{ foldGutter: false }}
                  placeholder="SELECT ... FROM ..."
                  className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800 text-xs"
                />
                {sqlHistory.length > 0 && (
                  <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800 px-3 py-1.5">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                        <History className="size-3.5" /> Consultas recentes
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          limparHistoricoSql();
                          setSqlHistory([]);
                        }}
                        className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500 hover:text-red-600 dark:hover:text-red-400"
                      >
                        Limpar
                      </button>
                    </div>
                    {/* Lista vertical, uma consulta por linha: cabe muito mais texto que os
                        chips lado a lado de antes (que truncavam em 220px e ficavam quase
                        todos idênticos — "SELECT ..."). Rolagem própria depois de ~4 itens
                        visíveis pra não esticar o modal quando o histórico enche (até
                        SQL_HISTORY_MAX). */}
                    <div className="max-h-34 divide-y divide-neutral-100 overflow-y-auto">
                      {sqlHistory.map((item, index) => (
                        <button
                          key={index}
                          type="button"
                          onClick={() => setSql(item)}
                          title={item}
                          className="block w-full truncate px-3 py-1.5 text-left font-mono text-[11px] text-neutral-600 dark:text-neutral-400 hover:bg-bp-primary-muted hover:text-bp-primary"
                        >
                          {resumirSql(item)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {testSql.isError && (
                  <p className="rounded-md bg-red-50 dark:bg-red-950/40 p-2 text-xs text-red-700 dark:text-red-400">
                    {(testSql.error as Error)?.message || "Não foi possível executar este SQL."}
                  </p>
                )}
                <button
                  type="button"
                  disabled={sql.trim().length < 10 || testSql.isPending}
                  onClick={() => testSql.mutate()}
                  className="flex items-center gap-2 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {testSql.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Play className="size-4" />}
                  Testar consulta
                </button>

                {preview && (
                  <div className="mt-2">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                    Prévia ({preview.total_rows} linha{preview.total_rows === 1 ? "" : "s"})
                  </p>
                  <div className="max-h-56 overflow-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <table className="w-full text-xs">
                      <thead className="bg-neutral-50 dark:bg-neutral-800">
                        <tr>
                          {preview.columns.map((column) => (
                            <th key={column.key} className="whitespace-nowrap px-2 py-1.5 text-left font-semibold text-neutral-500 dark:text-neutral-400">
                              {column.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {preview.rows.slice(0, 10).map((row, index) => (
                          <tr key={index} className="border-t border-neutral-100 dark:border-neutral-800">
                            {preview.columns.map((column) => (
                              <td key={column.key} className="whitespace-nowrap px-2 py-1.5 text-neutral-700 dark:text-neutral-300">
                                {formatValue(row[column.key] as never)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep("configure")}
                    className="mt-3 text-xs font-semibold text-bp-primary hover:underline"
                  >
                    Continuar para configurar os campos →
                  </button>
                </div>
              )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="flex flex-wrap items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                Banco desta fonte: <BadgeBanco nome={banco.nome} tipo={banco.db_type} />
                <span className="text-neutral-400 dark:text-neutral-500">— aparece no card do metadado para não misturar com outros bancos.</span>
              </p>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Nome da fonte de dados
                </label>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ex.: Convênios ativos"
                  className="mt-1 w-full rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-sm outline-none focus:border-bp-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Descrição (opcional)
                </label>
                <input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-sm outline-none focus:border-bp-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Categoria (opcional)
                </label>
                <select
                  value={domainId}
                  onChange={(event) => setDomainId(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-bp-primary"
                >
                  <option value="">Sem categoria</option>
                  {(domainsQuery.data ?? []).map((domain) => (
                    <option key={domain.id} value={domain.id}>
                      {domain.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">
                  Mesma tag que as fontes prontas já têm (FATURAMENTO, ASSISTENCIAL…) — evita deixar essa fonte
                  solta na lista.
                </p>
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Campos detectados</p>
                <div className="space-y-2">
                  {fields.map((field) => (
                    <div
                      key={field.key}
                      className="grid grid-cols-[1fr_1fr_100px_120px] items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 p-2"
                    >
                      <div>
                        <p className="text-[10px] uppercase text-neutral-400 dark:text-neutral-500">{field.key}</p>
                        <input
                          value={field.label}
                          onChange={(event) => updateField(field.key, { label: event.target.value })}
                          className="w-full rounded-md border border-neutral-200 dark:border-neutral-800 px-2 py-1 text-xs"
                        />
                      </div>
                      <select
                        value={field.data_type}
                        onChange={(event) => updateField(field.key, { data_type: event.target.value as SqlLabFieldDraft["data_type"] })}
                        className="rounded-md border border-neutral-200 dark:border-neutral-800 px-2 py-1 text-xs bg-white text-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
                      >
                        <option value="string">Texto</option>
                        <option value="integer">Inteiro</option>
                        <option value="number">Número</option>
                        <option value="date">Data</option>
                        <option value="datetime">Data/hora</option>
                        <option value="boolean">Booleano</option>
                      </select>
                      <select
                        value={field.semantic_type}
                        onChange={(event) =>
                          updateField(field.key, {
                            semantic_type: event.target.value as SqlLabFieldDraft["semantic_type"],
                            default_aggregation: event.target.value === "measure" ? field.default_aggregation || "sum" : field.default_aggregation,
                          })
                        }
                        className="rounded-md border border-neutral-200 dark:border-neutral-800 px-2 py-1 text-xs bg-white text-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
                      >
                        <option value="dimension">Dimensão</option>
                        <option value="measure">Métrica</option>
                      </select>
                      <select
                        value={field.default_aggregation}
                        onChange={(event) =>
                          updateField(field.key, { default_aggregation: event.target.value as SqlLabFieldDraft["default_aggregation"] })
                        }
                        className="rounded-md border border-neutral-200 dark:border-neutral-800 px-2 py-1 text-xs disabled:bg-neutral-100 dark:disabled:bg-neutral-800 bg-white text-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
                      >
                        <option value="">Nenhuma</option>
                        <option value="count">Contar</option>
                        <option value="count_distinct">Contar distinto</option>
                        <option value="sum">Somar</option>
                        <option value="max">Máximo</option>
                        <option value="min">Mínimo</option>
                        <option value="avg">Média</option>
                        <option value="list">Listar</option>
                        <option value="list_distinct">Listar distinto</option>
                        <option value="sum_distinct">Somar distinto</option>
                        <option value="avg_distinct">Média distinto</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
              {createDataset.isError && (
                <p className="rounded-md bg-red-50 dark:bg-red-950/40 p-2 text-xs text-red-700 dark:text-red-400">
                  {(createDataset.error as Error)?.message || "Não foi possível salvar esta fonte de dados."}
                </p>
              )}
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setStep("write")} className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 hover:underline">
                  ← Voltar ao SQL
                </button>
                <button
                  type="button"
                  disabled={!name.trim() || !fields.length || createDataset.isPending}
                  onClick={() => createDataset.mutate()}
                  className="flex items-center gap-2 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {createDataset.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
                  Salvar fonte de dados
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function BuilderPanel({ draft, dataset, onChange, onToggle, onDrop, onSave, saving, saveError, editando, salvo, onPararDeEditar }: {
  draft: IndicatorDraft;
  dataset?: CatalogDataset;
  onChange: (draft: IndicatorDraft) => void;
  onToggle: (field: CatalogField, kind: "dimensions" | "metrics") => void;
  onDrop: (event: DragEvent, kind: "dimensions" | "metrics") => void;
  onSave: () => void;
  saving: boolean;
  saveError: boolean;
  editando: IndicatorSummary | null;
  salvo: boolean;
  onPararDeEditar: () => void;
}) {
  return (
    <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
      {editando && (
        <div className="flex items-start gap-2 rounded-t-xl border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <FileText className="mt-0.5 size-3.5 shrink-0" />
          <p className="flex-1">Editando <strong>{editando.name}</strong> ({editando.status === "published" ? "publicado" : editando.status === "draft" ? "rascunho" : editando.status}). Salvar grava neste indicador{editando.status !== "draft" ? " e pede uma justificativa" : ""}.</p>
          <button type="button" onClick={onPararDeEditar} className="shrink-0 font-semibold underline-offset-2 hover:underline">Parar de editar</button>
        </div>
      )}
      <div className="border-b border-neutral-100 dark:border-neutral-800 p-4">
        <label className="block text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Nome do indicador</label>
        <input value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} placeholder="Ex.: Contas pendentes por setor" className="mt-2 w-full rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-sm font-medium outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/10" />
      </div>
      {!dataset ? (
        <div className="grid min-h-96 place-items-center p-8 text-center"><div><Database className="mx-auto mb-3 size-8 text-neutral-300 dark:text-neutral-600" /><p className="font-medium text-neutral-700 dark:text-neutral-300">Escolha uma fonte de dados</p><p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">Os campos disponíveis aparecerão aqui.</p></div></div>
      ) : (
        <div className="space-y-5 p-4">
          <PrateleiraCampos numero={1} titulo="O que você quer medir?" pergunta="O número que o gráfico mostra — um valor somado, contado ou a média." exemplo="ex.: Valor faturado." tipo="metrics" escolhidos={draft.metrics} campos={dataset.metrics.length ? dataset.metrics : dataset.fields.filter((field) => field.kind === "metric")} onToggle={onToggle} onDrop={onDrop} />
          <PrateleiraCampos numero={2} titulo="Separar por" opcional pergunta="Como dividir o número: uma barra por convênio, por competência… Sem nada aqui, sai um total só." exemplo="ex.: Convênio." tipo="dimensions" escolhidos={draft.dimensions} campos={dataset.fields.filter((field) => field.kind !== "metric" && !dataset.metrics.some((metric) => metric.key === field.key))} onToggle={onToggle} onDrop={onDrop} />
          <FilterBuilder draft={draft} dataset={dataset} onChange={onChange} />
          <VisualizationSettingsPanel draft={draft} onChange={onChange} />
          <DocumentationPanel draft={draft} onChange={onChange} />
          <button type="button" disabled={!draft.name.trim() || !draft.metrics.length || saving} onClick={onSave} className="flex w-full items-center justify-center gap-2 rounded-lg bg-bp-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />} {editando ? "Salvar alterações" : "Salvar e adicionar ao painel"}
          </button>
          {salvo && <p className="text-center text-xs text-bp-green-dark dark:text-green-400">Alterações salvas. Os painéis que usam este indicador já mostram a versão nova.</p>}
          {saveError && <p className="text-center text-xs text-red-600 dark:text-red-400">Não foi possível salvar o indicador.</p>}
        </div>
      )}
    </section>
  );
}

function FilterBuilder({ draft, dataset, onChange }: {
  draft: IndicatorDraft;
  dataset: CatalogDataset;
  onChange: (draft: IndicatorDraft) => void;
}) {
  const fields = [...dataset.fields, ...dataset.metrics].filter(
    (field, index, all) => field.is_filterable !== false && all.findIndex((item) => item.key === field.key) === index,
  );

  function addFilter() {
    const preferred = fields.find((field) => field.key === "competencia") ?? fields[0];
    if (!preferred) return;
    onChange({
      ...draft,
      filters: [...draft.filters, { field: preferred.key, operator: "eq", value: "" }],
    });
  }

  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/50 p-3">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            <Filter className="size-3.5 text-bp-primary" /> Filtros do indicador
          </p>
          <p className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">Competência, convênio e demais campos permitidos.</p>
        </div>
        <button type="button" onClick={addFilter} className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2.5 py-1.5 text-xs font-semibold text-bp-primary hover:border-bp-primary/40">
          + Adicionar
        </button>
      </div>
      <div className="space-y-2">
        {draft.filters.length === 0 && <p className="rounded-md border border-dashed border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 text-center text-xs text-neutral-400 dark:text-neutral-500">Sem filtro fixo. O painel poderá aplicar filtros compartilhados depois.</p>}
        {draft.filters.map((filter, index) => {
          const selected = fields.find((field) => field.key === filter.field);
          return (
            <div key={`${index}-${filter.field}`} className="grid grid-cols-[1fr_92px_1fr_28px] gap-1.5">
              <select value={filter.field} onChange={(event) => onChange({ ...draft, filters: draft.filters.map((item, itemIndex) => itemIndex === index ? { ...item, field: event.target.value, value: "" } : item) })} className="min-w-0 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs">
                {fields.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
              </select>
              <select value={filter.operator} onChange={(event) => onChange({ ...draft, filters: draft.filters.map((item, itemIndex) => itemIndex === index ? { ...item, operator: event.target.value as typeof item.operator } : item) })} className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs">
                <option value="eq">igual</option><option value="ne">diferente</option><option value="gte">a partir</option><option value="lte">até</option><option value="contains">contém</option>
              </select>
              <input type={selected && ehData(tipoDoCampo(selected)) ? "date" : selected && ehNumerico(tipoDoCampo(selected)) ? "number" : "text"} value={filter.value} onChange={(event) => onChange({ ...draft, filters: draft.filters.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item) })} placeholder="Valor" className="min-w-0 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs" />
              <button type="button" aria-label="Remover filtro" onClick={() => onChange({ ...draft, filters: draft.filters.filter((_, itemIndex) => itemIndex !== index) })} className="grid place-items-center rounded-md text-neutral-400 dark:text-neutral-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400"><X className="size-3.5" /></button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VisualizationSettingsPanel({ draft, onChange }: {
  draft: IndicatorDraft;
  onChange: (draft: IndicatorDraft) => void;
}) {
  const settings = draft.visualizationSettings;
  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
      <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
        <SlidersHorizontal className="size-3.5 text-bp-primary" /> Aparência
      </p>
      <div className="grid grid-cols-2 gap-2">
        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">Formato
          <div className="mt-1">
            <SeletorFormato valor={settings.numberFormat} onChange={(numberFormat) => onChange({ ...draft, visualizationSettings: { ...settings, numberFormat } })} />
          </div>
        </div>
        <label className="text-[11px] text-neutral-500 dark:text-neutral-400">Meta (opcional — usada pelo gauge e pela barra de progresso)
          <input
            type="number"
            value={settings.goal ?? ""}
            disabled={draft.visualization !== "gauge" && draft.visualization !== "progress"}
            onChange={(event) => onChange({ ...draft, visualizationSettings: { ...settings, goal: event.target.value === "" ? undefined : Number(event.target.value) } })}
            placeholder="Ex.: 2350000"
            className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs text-neutral-700 dark:text-neutral-300 disabled:bg-neutral-100 dark:disabled:bg-neutral-800"
          />
        </label>
      </div>
      <p className="mt-2 text-[11px] text-neutral-400 dark:text-neutral-500">Quantidade, ordem, legenda, números e rolagem ficam em “Ajustes do gráfico”, na prévia.</p>
    </div>
  );
}

/** Documentação de governança — objetivo e memória de cálculo ficam junto do
 * indicador desde a criação, não só na definição técnica (JSON de
 * dimensões/medidas). Opcional aqui; o backend exige objective +
 * formula_description preenchidos antes de aprovar/publicar. */
function DocumentationPanel({ draft, onChange }: {
  draft: IndicatorDraft;
  onChange: (draft: IndicatorDraft) => void;
}) {
  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/50 p-3">
      <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
        <FileText className="size-3.5 text-bp-primary" /> Documentação do indicador
      </p>
      <p className="mb-3 text-[11px] text-neutral-400 dark:text-neutral-500">
        Necessário preencher objetivo e memória de cálculo antes de aprovar/publicar.
      </p>
      <div className="space-y-2.5">
        <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
          Objetivo — qual pergunta de negócio este indicador responde?
          <textarea
            value={draft.objective}
            onChange={(event) => onChange({ ...draft, objective: event.target.value })}
            rows={2}
            placeholder="Ex.: Acompanhar a evolução do faturamento realizado por convênio."
            className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs outline-none focus:border-bp-primary"
          />
        </label>
        <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
          Memória de cálculo — o que está sendo somado/contado e por quê
          <textarea
            value={draft.formula_description}
            onChange={(event) => onChange({ ...draft, formula_description: event.target.value })}
            rows={2}
            placeholder="Ex.: Soma de valor_faturado por convênio, excluindo SUS (TP_CONVENIO NOT IN ('H','A'))."
            className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs outline-none focus:border-bp-primary"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
            Responsável de negócio
            <input value={draft.business_owner} onChange={(event) => onChange({ ...draft, business_owner: event.target.value })} placeholder="Ex.: Coordenação de Faturamento" className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs outline-none focus:border-bp-primary" />
          </label>
          <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
            Responsável técnico
            <input value={draft.technical_owner} onChange={(event) => onChange({ ...draft, technical_owner: event.target.value })} placeholder="cd_usuario" className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs outline-none focus:border-bp-primary" />
          </label>
          <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
            Periodicidade de atualização
            <select value={draft.update_frequency} onChange={(event) => onChange({ ...draft, update_frequency: event.target.value as UpdateFrequency })} className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs">
              {UPDATE_FREQUENCIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
            Classificação do dado
            <select value={draft.data_classification} onChange={(event) => onChange({ ...draft, data_classification: event.target.value as DataClassification })} className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs">
              {DATA_CLASSIFICATIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>
        <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
          Limitações conhecidas (opcional)
          <textarea
            value={draft.known_limitations}
            onChange={(event) => onChange({ ...draft, known_limitations: event.target.value })}
            rows={2}
            placeholder="Ex.: Não reconcilia com o relatório R_FAT_CONV; dados provisórios até fechamento."
            className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1.5 text-xs outline-none focus:border-bp-primary"
          />
        </label>
      </div>
    </div>
  );
}

type PropsPreviewVisual = Parameters<typeof PreviewVisualBase>[0];

/** "Dividir por": a 2ª dimensão vira uma série por valor (ex.: momento do faturamento), somando as linhas repetidas. */
function dividirEmSeries(preview: IndicatorPreview, dividirPor: string | undefined): IndicatorPreview {
  if (!dividirPor || !preview.columns.includes(dividirPor)) return preview;
  const numericas = preview.columns.filter((c) => c !== dividirPor && preview.rows.some((r) => typeof r[c] === "number") && !TIPOS_SO_CATEGORIA.has(preview.columnTipos?.[c] ?? ""));
  const categoria = preview.columns.find((c) => c !== dividirPor && !numericas.includes(c));
  const medida = numericas[0];
  if (!categoria || !medida) return preview;
  const nomes: string[] = [];
  const porCategoria = new Map<string, PreviewRow>();
  for (const linha of preview.rows) {
    const serie = String(linha[dividirPor] ?? "(vazio)");
    if (!nomes.includes(serie)) nomes.push(serie);
    const chave = String(linha[categoria]);
    const destino = porCategoria.get(chave) ?? { [categoria]: linha[categoria] };
    destino[serie] = Number(destino[serie] ?? 0) + Number(linha[medida] ?? 0);
    porCategoria.set(chave, destino);
  }
  const agregacoes = Object.fromEntries(nomes.map((n) => [n, preview.columnAgregacoes?.[medida] ?? "sum"]));
  return {
    ...preview,
    columns: [categoria, ...nomes],
    rows: [...porCategoria.values()],
    columnTipos: { ...(preview.columnTipos?.[categoria] ? { [categoria]: preview.columnTipos[categoria] } : {}) },
    columnPapeis: { [categoria]: "dimensao", ...Object.fromEntries(nomes.map((n) => [n, "medida" as const])) },
    columnGranularidades: preview.columnGranularidades?.[categoria] ? { [categoria]: preview.columnGranularidades[categoria] } : undefined,
    columnAgregacoes: agregacoes,
    columnLabels: { ...(preview.columnLabels?.[categoria] ? { [categoria]: preview.columnLabels[categoria] } : {}) },
  };
}

export function PreviewVisual(props: PropsPreviewVisual) {
  const dividir = props.type === "bar" || props.type === "line" ? props.settings.dividirPor : undefined;
  const preview = useMemo(() => dividirEmSeries(props.preview, dividir), [props.preview, dividir]);
  return <PreviewVisualBase {...props} preview={preview} />;
}

function PreviewVisualBase({ preview, type, settings, compact = false, chartHeight = 360, accentColor, onSelecionarCategoria, onCategorias, categoriaSelecionada, onGranularidade, onEixoData, onColunas }: { preview: IndicatorPreview; type: VisualizationType; settings: IndicatorDraft["visualizationSettings"]; compact?: boolean; chartHeight?: number | "100%"; accentColor?: string; onSelecionarCategoria?: (campo: string, valor: string | number | null, rotulo: string, granularidade?: Granularidade, excluir?: (string | number)[]) => void; onCategorias?: (categorias: string[]) => void; categoriaSelecionada?: string | number | null; onGranularidade?: (chave: string, granularidade: Granularidade) => void; onEixoData?: (ehData: boolean) => void; onColunas?: (colunas: ColunaNumerica[]) => void }) {
  // SVG (stroke/fill) não responde à classe `dark:` do Tailwind, só a valor JS —
  // ver useChartColors.ts, usado pelos outros gráficos do app pelo mesmo motivo.
  const cores = useCoresGrafico();
  // Modo apresentação: rótulos em uma linha, eixo X sempre visível, rosca com legenda ao lado.
  const { ativo: emApresentacao } = useApresentacao();
  // Largura do visual: a área dos nomes no eixo acompanha (até 40% dela) — ver eixos.tsx.
  const [refArea, larguraArea] = useLarguraElemento();
  // Cor escolhida no color picker do tile (ver TileHeaderBar) — só faz sentido
  // pra série única (uma cor cobrindo várias fatias/barras categóricas perderia
  // a distinção entre elas), então só substitui `cores.sequencial1`.
  const primary = accentColor ?? settings.corPrincipal ?? cores.sequencial1;
  // Mais de uma métrica no indicador (ex.: "total faturado" + "quantidade de
  // contas") — antes só a primeira coluna numérica era exibida, o resto era
  // descartado silenciosamente. Uma métrica só continua no layout de sempre.
  // Coluna marcada no metadado como código, texto, data ou Sim/Não nunca é série de
  // valores, mesmo vindo como número do Oracle (CD_CONVENIO, NR_ATENDIMENTO…).
  const colunasNumericas = preview.columns.filter((key) => !TIPOS_SO_CATEGORIA.has(preview.columnTipos?.[key] ?? "") && preview.rows.some((row) => typeof row[key] === "number"));
  // Barra, linha e rosca precisam de uma categoria. A prévia traz as dimensões antes das
  // medidas; se todas as colunas forem número (mês 1–12, ano, código — comum no weKnow),
  // a primeira é a categoria. Antes ela virava mais uma série no gráfico.
  const temCategoria = type !== "kpi" && type !== "gauge" && type !== "progress";
  const categoryKey = preview.columns.find((key) => !colunasNumericas.includes(key)) ?? preview.columns[0];
  // Sim/Não no eixo (campo Booleano) e identificador em ordem numérica (1, 2, 10 — não
  // 1, 10, 2) quando a ordem é a da consulta; a ordem escolhida em Ajustes continua valendo.
  const tipoCategoria = preview.columnTipos?.[categoryKey];
  // Data no Eixo agrupada por período (Ano, Trimestre, Mês…): rótulo pt-BR (jan/2026),
  // todos os períodos (nunca "Outros") e, com "Mostrar itens sem dados", os vazios com 0.
  const granularidade = temCategoria ? preview.columnGranularidades?.[categoryKey] : undefined;
  const rotular = (chave: string, valor: unknown) =>
    granularidade && chave === categoryKey ? rotuloDoPeriodo(valor, granularidade) : tipoCategoria === "booleano" ? simNao(valor) ?? rotuloCategoria(chave, valor) : rotuloCategoria(chave, valor);
  const linhasOrdenadas = temCategoria && tipoCategoria === "identificador" ? [...preview.rows].sort((a, b) => compararIdentificadores(a[categoryKey], b[categoryKey])) : preview.rows;
  const numericKeys = colunasNumericas.filter((key) => !temCategoria || key !== categoryKey);
  const numericKey = numericKeys[0] ?? preview.columns[1];
  const linhasDoGrafico =
    granularidade && (type === "bar" || type === "line") && settings.mostrarItensSemDados !== false
      ? preencherPeriodos(linhasOrdenadas, categoryKey, granularidade, numericKeys)
      : linhasOrdenadas;
  // O que o banco disse do resultado inteiro: total geral, quantas categorias existem e
  // quais medidas são aditivas — o "Outros" sai de total − exibidas, nunca da soma só
  // das linhas que vieram na prévia.
  const contexto: ContextoDoResultado = {
    totalGeral: preview.total,
    aditivas: numericKeys.filter((key) => ["count", "sum"].includes(preview.columnAgregacoes?.[key] ?? "")),
    totalCategorias: preview.total_rows,
    periodo: Boolean(granularidade),
  };
  const drill = granularidade && onGranularidade ? <BotoesDrill granularidade={granularidade} onTrocar={(nivel) => onGranularidade(categoryKey, nivel)} /> : null;
  // A aba Formatar desabilita o "Outros" e explica o limite quando o Eixo é data.
  const eixoData = Boolean(granularidade);
  useEffect(() => {
    onEixoData?.(eixoData);
  }, [eixoData, onEixoData]);
  // Eixo X de período: rótulo curto (jan/26); a dica e o filtro cruzado usam o completo.
  const comRotuloCurto = (dados: DadosPreparados): DadosPreparados =>
    granularidade ? { ...dados, linhas: dados.linhas.map((linha) => ({ ...linha, __rotulo: rotuloCurtoDoPeriodo(linha[categoryKey], granularidade) })) } : dados;
  const labelFor = (key: string) => preview.columnLabels?.[key] ?? key;
  // Cartão / Medidor com campo em Eixo: um cartão (ou medidor) por categoria — todas as
  // linhas do GROUP BY, nunca só a primeira. Sem Eixo, segue o número único de sempre.
  const cartoesInfo =
    type === "kpi" || type === "gauge"
      ? cartoesDaPrevia({
          colunas: preview.columns.map((key): ColunaPrevia => ({ key, label: labelFor(key), tipo: preview.columnTipos?.[key] ?? null, papel: preview.columnPapeis?.[key] ?? null })),
          linhas: preview.rows,
          total: preview.total,
          totalLinhas: preview.total_rows,
          settings,
          formatar: (valor) => formatValue(valor, settings),
          onClicar: onSelecionarCategoria,
          selecionada: categoriaSelecionada,
          medidor: type === "gauge",
        })
      : null;
  // Categorias da prévia (rótulo original), publicadas pra "uma cor para cada barra" na
  // aba Formatar / ajustes do gráfico. A assinatura em texto evita republicar a cada render.
  const assinaturaCategorias = cartoesInfo ? cartoesInfo.categorias.join(SEPARADOR_CATEGORIAS) : temCategoria ? linhasOrdenadas.map((row) => rotular(categoryKey, row[categoryKey])).join("\u0001") : "";
  useEffect(() => {
    if (onCategorias) onCategorias(assinaturaCategorias ? [...new Set(assinaturaCategorias.split("\u0001"))] : []);
  }, [assinaturaCategorias, onCategorias]);
  // Colunas numéricas da Tabela/Planilha, publicadas pra "Casas decimais por coluna" na aba
  // Formatar. Mesma ideia da assinatura acima: só republica quando as colunas mudam.
  const assinaturaColunas = type === "planilha" || type === "table" ? colunasNumericasDe(preview).map((c) => c.key + "\u0002" + c.label).join("\u0001") : "";
  useEffect(() => {
    if (onColunas) onColunas(assinaturaColunas ? assinaturaColunas.split("\u0001").map((par) => { const [key, label] = par.split("\u0002"); return { key, label }; }) : []);
  }, [assinaturaColunas, onColunas]);
  // Cor escolhida pra uma barra/fatia específica (aba Formatar), quando houver.
  const corDaCategoria = (linha: LinhaGrafico, padrao: string) => settings.coresCategorias?.[linha.__original] ?? padrao;
  // Clique numa barra/fatia/ponto: devolve a categoria pro painel aplicar o filtro cruzado.
  let linhasVisiveis: LinhaGrafico[] = []; // linhas desenhadas (preenchida adiante), base do "Outros"
  const aoClicarCategoria = onSelecionarCategoria
    ? (entrada: unknown) => {
        const linha = ((entrada as { payload?: unknown } | null)?.payload ?? entrada) as Record<string, unknown> | null;
        if (!linha) return;
        if (linha.__outros) {
          // "Outros": filtra tudo o que NÃO está entre as categorias exibidas.
          const exibidas = linhasVisiveis
            .filter((l) => !l.__outros)
            .map((l) => l[categoryKey])
            .filter((v): v is string | number => typeof v === "string" || typeof v === "number");
          if (!exibidas.length || exibidas.length > 200) return;
          onSelecionarCategoria(categoryKey, VALOR_OUTROS, "Outros", undefined, exibidas);
          return;
        }
        const bruto = linha[categoryKey];
        const valor = typeof bruto === "number" || typeof bruto === "string" ? bruto : bruto == null ? null : String(bruto);
        onSelecionarCategoria(categoryKey, valor, String(linha.__original ?? linha.__rotulo ?? valor ?? ""), granularidade);
      }
    : undefined;
  // Filtro cruzado saindo deste visual: a categoria clicada fica em destaque e as
  // outras esmaecem, como no Power BI.
  const temSelecao = categoriaSelecionada !== undefined && categoriaSelecionada !== null;
  const opacidadeDa = (linha: Record<string, unknown>) =>
    !temSelecao || (linha.__outros ? categoriaSelecionada === VALOR_OUTROS : String(linha[categoryKey] ?? "") === String(categoriaSelecionada)) ? 1 : 0.3;
  const tooltipContentStyle = { fontSize: 12, borderColor: cores.gridline, borderRadius: 8, backgroundColor: cores.surface, color: cores.ink.primary, boxShadow: "0 4px 16px rgba(16, 24, 24, 0.12)" };
  if (type === "kpi") {
    if (cartoesInfo) {
      return (
        <div className={compact ? "h-full" : "h-80"}>
          <CartoesPorCategoria cartoes={cartoesInfo.cartoes} estilo={settings.kpi} compacto={compact} rodape={cartoesInfo.rodape} />
        </div>
      );
    }
    // Card de número: rótulo, tamanhos, cores, alinhamento e fundo vêm da aba Formatar →
    // "Número (KPI)" (settings.kpi) — ver KpiVisual.tsx. Mais de uma métrica vira um
    // número por métrica, cada um com o nome dela.
    const itensKpi =
      numericKeys.length > 1
        ? numericKeys.map((key) => ({ rotulo: labelFor(key), valor: formatValue(preview.rows[0]?.[key] ?? 0, settings) }))
        : [
            {
              rotulo: settings.kpi?.rotulo?.trim() || ROTULO_KPI_PADRAO,
              valor: formatValue(preview.value ?? preview.rows[0]?.[numericKey] ?? 0, settings),
            },
          ];
    return (
      <div className={compact ? "h-full" : "h-80"}>
        <KpiVisual
          itens={itensKpi}
          estilo={settings.kpi}
          detalhe={compact ? undefined : preview.rows.length.toLocaleString("pt-BR") + " registros na prévia"}
        />
      </div>
    );
  }
  if (type === "planilha") {
    return (
      <div className={compact ? "h-full" : "h-80"}>
        <PreviewPlanilha preview={preview} estilo={settings.planilha} formatoColunas={settings.formatoColunas} />
      </div>
    );
  }
  if (type === "table") return <PreviewTable preview={preview} formatoColunas={settings.formatoColunas} />;
  const ajustes = ajustesDe(settings);
  const notaCorte = (dados: DadosPreparados) => {
    const partes: string[] = [];
    const vieram = preview.rows.length;
    const noBanco = preview.total_rows ?? 0;
    const limite = limiteEfetivo(ajustes);
    const porValor = ajustes.ordem === "maior" || ajustes.ordem === "menor";
    if (granularidade) {
      // Períodos nunca viram "Outros". O limite corta no banco: os N mais recentes dentro
      // do filtro (ou os N de maior valor, com a ordem por valor).
      if (noBanco > vieram) {
        const nome = nomeDosPeriodos(granularidade, noBanco);
        partes.push(
          limite
            ? `Mostrando os ${vieram.toLocaleString("pt-BR")} ${nomeDosPeriodos(granularidade, vieram)} ${porValor ? (ajustes.ordem === "menor" ? "de menor valor" : "de maior valor") : "mais recentes"} de ${noBanco.toLocaleString("pt-BR")}`
            : `Mostrando ${vieram.toLocaleString("pt-BR")} de ${noBanco.toLocaleString("pt-BR")} ${nome}.`,
        );
      }
    } else if (dados.outrosIndisponivel) {
      partes.push(`Há mais ${dados.omitidas.toLocaleString("pt-BR")} categorias além das exibidas (o “Outros” não pode ser calculado para esta medida).`);
    } else if (limite && noBanco > vieram) {
      const exibidas = dados.linhas.filter((l) => !l.__outros).length;
      partes.push(`Mostrando ${exibidas.toLocaleString("pt-BR")} de ${noBanco.toLocaleString("pt-BR")} categorias${dados.linhas.some((l) => l.__outros) ? " (o resto está em “Outros”)" : ""}.`);
    } else if (dados.linhas.some((l) => l.__outros)) {
      // O "Outros" já representa o restante (calculado no banco).
    } else if (noBanco > vieram && !dados.omitidas) partes.push(`A consulta trouxe ${vieram.toLocaleString("pt-BR")} de ${noBanco.toLocaleString("pt-BR")} categorias.`);
    else if (dados.omitidas && type !== "line") partes.push(`Exibindo ${dados.linhas.length.toLocaleString("pt-BR")} de ${dados.totalCategorias.toLocaleString("pt-BR")} categorias.`);
    else if (dados.omitidas && type === "line") partes.push(`Últimos ${dados.linhas.length} de ${dados.totalCategorias.toLocaleString("pt-BR")} pontos.`);
    return partes.join(" ") || null;
  };
  if (type === "donut") {
    // Sem quantidade escolhida, acima de 6 categorias: as 5 maiores + "Outros".
    const dados = comRotuloCurto(prepararDados(linhasOrdenadas, categoryKey, [numericKey], "donut", ajustes, rotular, undefined, contexto));
    const fatias = dados.linhas;
    linhasVisiveis = fatias;
    const total = dados.total;
    const pct = (valor: number) => (total ? (valor / total).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 }) : "—");
    const corFatia = (fatia: LinhaGrafico, index: number) => (fatia.__outros ? cores.ink.muted : corDaCategoria(fatia, corCategorica(index)));
    const legenda = emApresentacao && compact && ajustes.legenda !== "oculta" ? "direita" : ajustes.legenda === "auto" ? "direita" : ajustes.legenda;
    const numerosNaRosca = ajustes.rotulos === "sempre" || (ajustes.rotulos === "auto" && !compact && legenda === "oculta");
    const nota = notaCorte(dados);
    const layout = legenda === "direita" ? (compact ? "flex-row items-center gap-3" : "flex-col items-center justify-center gap-4 sm:flex-row") : legenda === "topo" ? "flex-col-reverse items-center gap-2" : "flex-col items-center gap-2";
    const larguraRosca = legenda === "direita" ? (compact ? "h-full w-[55%]" : "h-[260px] w-full sm:w-1/2") : legenda === "oculta" ? (compact ? "h-full w-full" : "h-[300px] w-full") : compact ? "min-h-0 w-full flex-1" : "h-[240px] w-full";
    // Número dentro da fatia, só quando ela tem espaço (>= 6% do total).
    const rotuloFatia = (props: { cx?: number; cy?: number; midAngle?: number; innerRadius?: number; outerRadius?: number; value?: number }) => {
      const { cx = 0, cy = 0, midAngle = 0, innerRadius = 0, outerRadius = 0, value = 0 } = props;
      if (!total || value / total < 0.06) return null;
      const raio = (innerRadius + outerRadius) / 2;
      const angulo = (-midAngle * Math.PI) / 180;
      const texto = textoRotulo(value, total, ajustes.conteudoRotulo === "valor" ? "valor" : "percentual", (v) => formatCompactValue(v, settings));
      return <text x={cx + raio * Math.cos(angulo)} y={cy + raio * Math.sin(angulo)} textAnchor="middle" dominantBaseline="central" fontSize={compact ? 9 : 11} fontWeight={600} fill="#fff">{texto}</text>;
    };
    return (
      <div className={compact ? "flex h-full flex-col" : "flex min-h-80 flex-col"}>
        {drill}
        <div className={`flex min-h-0 flex-1 ${layout}`}>
          <div className={`relative ${larguraRosca}`}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={fatias} dataKey={numericKey} nameKey="__rotulo" onClick={aoClicarCategoria} style={aoClicarCategoria ? { cursor: "pointer" } : undefined} innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none" isAnimationActive={!compact} label={numerosNaRosca ? rotuloFatia : false} labelLine={false}>
                  {fatias.map((fatia, index) => <Cell key={index} fill={corFatia(fatia, index)} fillOpacity={opacidadeDa(fatia as unknown as Record<string, unknown>)} />)}
                </Pie>
                <Tooltip contentStyle={tooltipContentStyle} formatter={(value) => [`${formatValue(value, settings)} (${pct(Number(value))})`, labelFor(numericKey)]} labelFormatter={(_, payload) => String(payload?.[0]?.payload?.__original ?? "")} />
              </PieChart>
            </ResponsiveContainer>
            {/* Total no furo da rosca: HTML por cima do SVG, centralizado no mesmo box. */}
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div>
                <p className={`font-semibold tracking-tight text-neutral-900 dark:text-neutral-100 ${compact ? "text-sm" : "text-xl"}`}>{formatCompactValue(total, settings)}</p>
                <p className={`text-neutral-500 dark:text-neutral-400 ${compact ? "text-[9px]" : "text-[11px]"}`}>total</p>
              </div>
            </div>
          </div>
          {legenda !== "oculta" && (
            <ul className={`min-w-0 ${legenda === "direita" ? `flex flex-col gap-1 ${compact ? "w-[45%] text-[12px]" : "w-full max-w-xs text-sm"}${emApresentacao ? " max-h-full overflow-y-auto" : ""}` : `flex max-w-full flex-wrap justify-center gap-x-3 gap-y-1 ${compact ? "text-[12px]" : "text-sm"}`}`}>
              {fatias.map((fatia, index) => {
                const valor = Number(fatia[numericKey]);
                return (
                  <li key={index} className="flex min-w-0 items-center gap-1.5" title={`${fatia.__original}: ${formatValue(valor, settings)} (${pct(valor)})`}>
                    <i className="size-2 shrink-0 rounded-sm" style={{ background: corFatia(fatia, index) }} />
                    <span className={`font-medium text-neutral-950 dark:text-neutral-50 ${legenda === "direita" ? "truncate" : "max-w-[10rem] truncate"}`}>{fatia.__rotulo}</span>
                    <span className={`shrink-0 tabular-nums text-neutral-800 dark:text-neutral-200 ${legenda === "direita" ? "ml-auto pl-2" : ""}`}>{ajustes.conteudoRotulo === "valor" && ajustes.rotulos !== "nunca" ? formatCompactValue(valor, settings) : pct(valor)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {nota && <p className="pr-2 text-right text-[10px] text-neutral-500 dark:text-neutral-400">{nota}</p>}
      </div>
    );
  }
  if (type === "progress") {
    const valor = Number(preview.value ?? preview.rows[0]?.[numericKey] ?? 0);
    return (
      <div className={compact ? "h-full" : "h-32"}>
        <BarraProgresso valor={valor} meta={settings.goal} formatar={(v) => formatValue(v, settings)} cor={primary} corTrilha={cores.gridline} compacto={compact} />
      </div>
    );
  }
  if (type === "gauge") {
    if (cartoesInfo) {
      const aviso = settings.goal ? undefined : "Defina uma meta em Formatar → Valores para ver o % de cada categoria.";
      return (
        <div className={compact ? "h-full" : "h-80"}>
          <MedidoresPorCategoria
            cartoes={cartoesInfo.cartoes}
            meta={settings.goal}
            corPadrao={primary}
            corTrilha={cores.gridline}
            compacto={compact}
            rodape={[aviso, cartoesInfo.rodape].filter(Boolean).join(" ") || undefined}
          />
        </div>
      );
    }
    const value = Number(preview.value ?? preview.rows[0]?.[numericKey] ?? 0);
    const goal = settings.goal;
    const pct = goal ? Math.max(0, Math.min(1, value / goal)) : null;
    const circumference = 251.2; // π × 80 — comprimento do semicírculo do arco abaixo
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1">
        <svg viewBox="0 0 200 110" width={compact ? 110 : 180} height={compact ? 61 : 99}>
          <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke={cores.gridline} strokeWidth={14} strokeLinecap="round" />
          {pct !== null && (
            <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke={primary} strokeWidth={14} strokeLinecap="round" strokeDasharray={`${pct * circumference} ${circumference}`} />
          )}
        </svg>
        <p className={`-mt-1 font-semibold tracking-tight text-neutral-900 dark:text-neutral-100 ${compact ? "text-base" : "text-3xl"}`}>{pct !== null ? `${Math.round(pct * 100)}%` : formatValue(value, settings)}</p>
        {!compact && (
          <p className="max-w-[220px] text-center text-xs text-neutral-500 dark:text-neutral-400">
            {goal ? `${formatValue(value, settings)} de ${formatValue(goal, settings)}` : "Defina uma meta nas configurações da visualização pra ver o progresso."}
          </p>
        )}
      </div>
    );
  }
  const multi = numericKeys.length > 1;
  const series = multi ? numericKeys : [numericKey];
  // Ordena, corta na quantidade escolhida e junta o resto em "Outros" (ver grafico.ts).
  const dados = comRotuloCurto(prepararDados(linhasDoGrafico, categoryKey, series, type, ajustes, rotular, undefined, contexto));
  const chartData = dados.linhas;
  linhasVisiveis = chartData;
  const n = chartData.length;
  const horizontal = type === "bar" && settings.orientation === "horizontal";
  const rolagem = ajustes.rolagem;
  // Nome da coluna: gira só quando não cabe (meses "jan".."dez" ficam retos); com
  // rolagem cada coluna ganha largura para o nome.
  const maiorNome = Math.min(18, Math.max(3, ...chartData.map((l) => l.__rotulo.length)));
  const larguraColuna = Math.max(compact ? 46 : 64, Math.min(maiorNome, 16) * 6.5);
  const profundidade = type === "bar" && ajustes.efeito3d ? (compact ? 4 : 7) : 0;
  // Número em cada ponto só quando cabe sem colidir (vizinhos, eixo); com rolagem cada
  // categoria tem espaço fixo. "Sempre" e "Esconder" são escolha da pessoa.
  const limiteRotulos = type === "line" ? 6 : horizontal ? 15 : 8;
  const rotulosDeDado = ajustes.rotulos === "sempre" || (ajustes.rotulos === "auto" && (n <= limiteRotulos || rolagem));
  const dentro = type === "bar" && ajustes.posicaoRotulo !== "fora";
  const conteudo = multi ? "valor" : ajustes.conteudoRotulo;
  const labelFormatter = (value: unknown) => textoRotulo(value, dados.total, type === "line" ? "valor" : conteudo, (v) => formatCompactValue(v, settings));
  const eixoValor = (value: unknown) => formatCompactValue(value, settings);
  const cortar = (limite: number) => (value: unknown) => {
    const texto = String(value ?? "");
    return texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto;
  };
  const pct = (valor: unknown) => (typeof valor === "number" && dados.total ? ` (${(valor / dados.total).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })})` : "");
  const tick = { fontSize: 11, fill: cores.ink.muted };
  const tooltip = (
    <Tooltip
      contentStyle={tooltipContentStyle}
      cursor={{ fill: cores.cursorTint }}
      labelFormatter={(label, payload) => String(payload?.[0]?.payload?.__original ?? label)}
      formatter={(value, name) => [`${formatValue(value, settings)}${!multi && type === "bar" && conteudo !== "valor" ? pct(value) : ""}`, labelFor(String(name))]}
    />
  );
  // Legenda: automática só com mais de uma série (uma série o título já nomeia).
  const posLegenda = ajustes.legenda === "auto" ? (multi ? "base" : "oculta") : ajustes.legenda;
  const legenda = posLegenda !== "oculta" && (
    <Legend
      verticalAlign={posLegenda === "topo" ? "top" : posLegenda === "direita" ? "middle" : "bottom"}
      align={posLegenda === "direita" ? "right" : "center"}
      layout={posLegenda === "direita" ? "vertical" : "horizontal"}
      wrapperStyle={{ fontSize: 13, color: cores.ink.primary, ...(posLegenda === "direita" ? { paddingLeft: 12 } : {}) }}
      formatter={(value) => labelFor(String(value))}
    />
  );
  const comValor = chartData.filter((l) => !l.__outros && typeof l[numericKey] === "number");
  const media = comValor.length ? comValor.reduce((s, l) => s + Number(l[numericKey]), 0) / comValor.length : null;
  const linhaMedia = ajustes.linhaMedia && media !== null && (
    <ReferenceLine
      {...(horizontal ? { x: media } : { y: media })}
      stroke={cores.ink.muted}
      strokeDasharray="4 4"
      ifOverflow="extendDomain"
      label={{ value: `média ${formatCompactValue(media, settings)}`, position: horizontal ? "top" : "right", fill: cores.ink.muted, fontSize: 10 }}
    />
  );
  const nota = notaCorte(dados);
  // Períodos demais para ler: um clique troca a granularidade (mês -> trimestre -> ano).
  const nivelMaior = granularidade ? nivelAcima(granularidade) : undefined;
  const agruparAcima =
    granularidade && nivelMaior && onGranularidade && n > 24 ? (
      <button type="button" onClick={() => onGranularidade(categoryKey, nivelMaior)} onMouseDown={(event) => event.stopPropagation()} className="rounded border border-bp-primary/40 px-1.5 py-0.5 font-semibold text-bp-primary hover:bg-bp-primary-muted">
        São {n} {nomeDosPeriodos(granularidade, n)}: agrupar por {nomeDaGranularidade(nivelMaior).toLowerCase()}
      </button>
    ) : null;
  // Eixos e rótulos de dados (aba Formatar → Eixo Y/X, Rótulos de dados) — ver eixos.tsx.
  const originalPorRotulo = new Map(chartData.map((linha) => [linha.__rotulo, linha.__original]));
  const nomeCompleto = (texto: string) => originalPorRotulo.get(texto) ?? texto;
  const planoCat = planejarEixoCategorias({
    rotulos: chartData.map((linha) => linha.__rotulo),
    estilo: emApresentacao && horizontal ? { ...settings.eixoCategorias, quandoNaoCouber: "encurtar" } : settings.eixoCategorias,
    encurtarDatas: emApresentacao,
    larguraVisual: larguraArea,
    horizontal,
    corPadrao: cores.ink.primary,
    tituloPadrao: labelFor(categoryKey),
    larguraColuna: rolagem && !horizontal ? larguraColuna : undefined,
  });
  const planoValSalvo = planejarEixoValores(settings.eixoValores, cores.ink.secondary, cores.gridline, multi ? "" : labelFor(numericKey));
  // Apresentação: barras horizontais sempre com o eixo dos valores (X) visível.
  const planoVal = emApresentacao && horizontal ? { ...planoValSalvo, mostrar: true } : planoValSalvo;
  const escalaRotulo = (settings.rotulosDados?.tamanho ?? 12) / 10;
  const tickCategoria = planoCat.mostrar ? <TickCategoria plano={planoCat} horizontal={horizontal} nomeCompleto={nomeCompleto} /> : false;
  // Espaço à direita/acima para o número na ponta da barra e o rótulo da média.
  const folgaRotulo = rotulosDeDado && !dentro ? Math.round((conteudo === "ambos" ? 96 : conteudo === "percentual" ? 48 : 42) * escalaRotulo) : 16;
  // Colunas: o 1º nome (inclinado ou centralizado) não pode passar da borda esquerda. A margem
  // cobre só o que o eixo de valores e a meia coluna ainda não cobrem.
  const larguraEixoValores = planoVal.mostrar ? (planoVal.titulo ? 70 : 55) : 0;
  const meiaColuna = (rolagem ? larguraColuna : Math.max(0, larguraArea - larguraEixoValores - 28) / Math.max(1, n)) / 2;
  const folgaEsquerda = type === "bar" && !horizontal && planoCat.mostrar ? Math.max(0, Math.ceil(planoCat.folgaInicio - larguraEixoValores - meiaColuna)) : 0;
  const margem = {
    top: 18 + profundidade + (ajustes.linhaMedia && horizontal ? 12 : 0),
    right: Math.max(horizontal ? folgaRotulo : 28, ajustes.linhaMedia && !horizontal ? 72 : 0) + profundidade,
    left: folgaEsquerda,
    bottom: 0,
  };

  const grafico = (
    <ResponsiveContainer width="100%" height="100%">
      {type === "bar" ? (
        <BarChart data={chartData} layout={horizontal ? "vertical" : "horizontal"} margin={margem} barCategoryGap={profundidade ? "28%" : "18%"}>
          <CartesianGrid vertical={horizontal && planoVal.grade} horizontal={!horizontal && planoVal.grade} stroke={planoVal.corGrade} strokeDasharray={planoVal.tracejado} />
          {horizontal ? (
            <>
              <XAxis type="number" hide={!planoVal.mostrar} tick={planoVal.tick} tickLine={false} axisLine={false} tickFormatter={eixoValor} domain={planoVal.dominio} allowDataOverflow={planoVal.corta} height={planoVal.titulo ? 42 : 30} label={planoVal.titulo ? { value: planoVal.titulo.texto, position: "insideBottom", offset: 0, style: planoVal.titulo.estilo } : undefined} />
              <YAxis type="category" dataKey={ROTULO} hide={planoCat.espaco === 0} tick={tickCategoria} tickLine={false} axisLine={false} width={planoCat.espaco} interval={0} label={planoCat.titulo ? { value: planoCat.titulo.texto, angle: -90, position: "insideLeft", style: planoCat.titulo.estilo } : undefined} />
            </>
          ) : (
            <>
              <XAxis type="category" dataKey={ROTULO} hide={planoCat.espaco === 0} tick={tickCategoria} tickLine={false} interval={granularidade && !rolagem ? "preserveStartEnd" : 0} minTickGap={granularidade ? 8 : 5} height={planoCat.espaco} label={planoCat.titulo ? { value: planoCat.titulo.texto, position: "insideBottom", offset: 0, style: planoCat.titulo.estilo } : undefined} />
              <YAxis type="number" hide={!planoVal.mostrar} tick={planoVal.tick} tickLine={false} axisLine={false} width={planoVal.titulo ? 70 : 55} tickFormatter={eixoValor} domain={planoVal.dominio} allowDataOverflow={planoVal.corta} label={planoVal.titulo ? { value: planoVal.titulo.texto, angle: -90, position: "insideLeft", style: planoVal.titulo.estilo } : undefined} />
            </>
          )}
          {tooltip}
          {legenda}
          {linhaMedia}
          {series.map((key, index) => {
            const cor = multi ? corCategorica(index) : primary;
            return (
              <Bar key={key} dataKey={key} name={key} fill={cor} stackId={multi && settings.empilhar ? "pilha" : undefined} onClick={aoClicarCategoria} style={aoClicarCategoria ? { cursor: "pointer" } : undefined} radius={profundidade ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} isAnimationActive={!compact} shape={profundidade ? barra3d(profundidade) : undefined}>
                {!multi && chartData.map((linha, i) => <Cell key={i} fill={linha.__outros ? cores.ink.muted : corDaCategoria(linha, cor)} fillOpacity={opacidadeDa(linha as unknown as Record<string, unknown>)} />)}
                {rotulosDeDado && (
                  <LabelList
                    dataKey={key}
                    content={criarRotuloDeDado({
                      formatar: labelFormatter,
                      horizontal,
                      posicao: ajustes.posicaoRotulo,
                      estilo: settings.rotulosDados,
                      corFora: cores.ink.secondary,
                      corBarra: cor,
                      deslocamento: profundidade,
                    })}
                  />
                )}
              </Bar>
            );
          })}
        </BarChart>
      ) : (
        <LineChart
          data={chartData}
          margin={{ ...margem, right: ajustes.linhaMedia ? 72 : 28 }}
          onClick={
            aoClicarCategoria
              ? (estado: unknown) => {
                  const { activeIndex, activePayload } = (estado ?? {}) as { activeIndex?: unknown; activePayload?: { payload?: unknown }[] };
                  const linha = activePayload?.[0]?.payload ?? (activeIndex != null ? chartData[Number(activeIndex)] : undefined);
                  if (linha) aoClicarCategoria(linha);
                }
              : undefined
          }
        >
          <CartesianGrid vertical={false} stroke={cores.gridline} />
          <XAxis dataKey={ROTULO} tick={tick} tickLine={false} interval={rolagem ? 0 : "preserveStartEnd"} minTickGap={12} tickFormatter={cortar(12)} />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={55} tickFormatter={eixoValor} />
          {tooltip}
          {legenda}
          {linhaMedia}
          {series.map((key, index) => (
            <Line key={key} type="monotone" dataKey={key} name={key} stroke={multi ? corCategorica(index) : primary} strokeWidth={2} isAnimationActive={!compact} dot={{ r: 3, fill: multi ? corCategorica(index) : (accentColor ?? cores.status.good) }}>
              {rotulosDeDado && <LabelList dataKey={key} position="top" formatter={labelFormatter} fill={cores.ink.secondary} fontSize={10} />}
            </Line>
          ))}
        </LineChart>
      )}
    </ResponsiveContainer>
  );
  // Barra de rolagem: cada categoria ganha espaço fixo; o gráfico cresce e a caixa rola.
  const tamanhoRolagem = horizontal ? n * (compact ? 26 : 32) + 50 : n * larguraColuna + 70;
  // Quando as categorias mudam (troca de período/filtro), a caixa recomeça do topo/início:
  // a key recria o container. Sem isso o scrollTop antigo fica (o navegador só o limita ao
  // novo máximo) e as primeiras barras somem. Atualização só de valores mantém a posição.
  const chaveRolagem = `${horizontal ? "h" : "v"}|${chartData.map((linha) => String(linha[ROTULO] ?? "")).join("\u0001")}`;
  const area = rolagem ? (
    <div
      key={chaveRolagem}
      ref={refArea}
      className={`min-h-0 flex-1 [overflow-anchor:none] ${horizontal ? "overflow-y-auto" : "overflow-x-auto"}`}
    >
      <div style={horizontal ? { height: `max(100%, ${tamanhoRolagem}px)` } : { width: `max(100%, ${tamanhoRolagem}px)`, height: "100%" }}>{grafico}</div>
    </div>
  ) : (
    <div ref={refArea} className="min-h-0 flex-1">{grafico}</div>
  );
  return (
    <div className="flex flex-col" style={{ height: chartHeight }}>
      {drill}
      {area}
      {(nota || agruparAcima) && (
        <p className="flex flex-wrap items-center justify-end gap-2 pr-2 text-right text-[10px] text-neutral-500 dark:text-neutral-400">
          {nota}
          {agruparAcima}
        </p>
      )}
    </div>
  );
}

/** Drill da hierarquia de data (como no Power BI): sobe (Mês -> Trimestre -> Ano) ou desce
 * (Mês -> Semana -> Dia -> Hora) o nível do Eixo deste visual. */
function BotoesDrill({ granularidade, onTrocar }: { granularidade: Granularidade; onTrocar: (nivel: Granularidade) => void }) {
  const acima = nivelAcima(granularidade);
  const abaixo = nivelAbaixo(granularidade);
  const classe =
    "grid size-5 place-items-center rounded border border-neutral-200 bg-white text-neutral-600 hover:border-bp-primary hover:text-bp-primary disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300";
  return (
    <div className="flex shrink-0 items-center justify-end gap-1 pb-1 text-[10px] text-neutral-500 dark:text-neutral-400" onMouseDown={(event) => event.stopPropagation()}>
      <button type="button" className={classe} disabled={!acima} onClick={() => acima && onTrocar(acima)} title={acima ? "Subir para " + nomeDaGranularidade(acima) : "Já está no nível mais alto"} aria-label="Subir um nível da data">
        <ArrowUp className="size-3" />
      </button>
      <span className="min-w-14 text-center font-semibold" title="Nível da data no Eixo">
        {nomeDaGranularidade(granularidade)}
      </span>
      <button type="button" className={classe} disabled={!abaixo} onClick={() => abaixo && onTrocar(abaixo)} title={abaixo ? "Descer para " + nomeDaGranularidade(abaixo) : "Já está no nível mais baixo"} aria-label="Descer um nível da data">
        <ArrowDown className="size-3" />
      </button>
    </div>
  );
}

/** Barra com profundidade: face da frente + topo claro + lateral escura. Só aparência —
 * o comprimento da face continua proporcional ao valor. */
function barra3d(profundidade: number) {
  return function Barra3d(props: unknown) {
    const { x = 0, y = 0, width = 0, height = 0, fill = "#888" } = props as { x?: number; y?: number; width?: number; height?: number; fill?: string };
    let [bx, by, bw, bh] = [x, y, width, height];
    if (bw < 0) { bx += bw; bw = -bw; }
    if (bh < 0) { by += bh; bh = -bh; }
    if (!bw || !bh) return <g />;
    const d = profundidade;
    const topo = `${bx},${by} ${bx + d},${by - d} ${bx + bw + d},${by - d} ${bx + bw},${by}`;
    const lado = `${bx + bw},${by} ${bx + bw + d},${by - d} ${bx + bw + d},${by + bh - d} ${bx + bw},${by + bh}`;
    return (
      <g>
        <polygon points={lado} fill={fill} />
        <polygon points={lado} fill="#000" fillOpacity={0.28} />
        <polygon points={topo} fill={fill} />
        <polygon points={topo} fill="#fff" fillOpacity={0.3} />
        <rect x={bx} y={by} width={bw} height={bh} fill={fill} />
      </g>
    );
  };
}

/** Chave interna do rótulo exibido no eixo (o valor original fica intacto na linha). */
const ROTULO = "__rotulo";
/** Valor do filtro cruzado quando se clica em "Outros" (vai junto com a lista `excluir`). */
const VALOR_OUTROS = "__outros__";
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Rótulo legível da categoria: mês numérico (campo *_month, das partes de data do
 * weKnow) vira "jan"…"dez", "2026-08" vira "ago/26" e data ISO vira DD/MM/AAAA. */
function rotuloCategoria(chave: string, valor: unknown): string {
  if (valor === null || valor === undefined || valor === "") return "—";
  const texto = String(valor);
  if (/(_month|_mes)$/i.test(chave) && /^\d{1,2}$/.test(texto) && Number(texto) >= 1 && Number(texto) <= 12) return MESES[Number(texto) - 1];
  const anoMes = /^(\d{4})-(\d{2})$/.exec(texto);
  if (anoMes && Number(anoMes[2]) >= 1 && Number(anoMes[2]) <= 12) return `${MESES[Number(anoMes[2]) - 1]}/${anoMes[1].slice(2)}`;
  const data = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]00:00(?::00(?:\.0+)?)?)?$/.exec(texto);
  if (data) return `${data[3]}/${data[2]}/${data[1]}`;
  return texto;
}


/** Tipos que só servem de categoria (nunca são série de valores no gráfico). */
const TIPOS_SO_CATEGORIA = new Set<string>(["identificador", "texto", "texto_longo", "booleano", "data", "data_hora"]);

function PreviewTable({ preview, formatoColunas }: { preview: IndicatorPreview; formatoColunas?: Record<string, FormatoColuna> }) {
  // Identificador na primeira coluna: ordem numérica (1, 2, 10). Código e texto saem
  // como vieram (sem separador de milhar); Booleano vira Sim/Não.
  const primeira = preview.columns[0];
  const linhas = primeira && preview.columnTipos?.[primeira] === "identificador" ? [...preview.rows].sort((a, b) => compararIdentificadores(a[primeira], b[primeira])) : preview.rows;
  const celula = (coluna: string, valor: unknown) => {
    const tipo = preview.columnTipos?.[coluna];
    if (tipo === "booleano") return simNao(valor) ?? (valor == null ? "" : String(valor));
    if (tipo === "identificador" || tipo === "texto" || tipo === "texto_longo") return valor == null ? "" : String(valor);
    return formatValue(valor, formatoDaColuna(formatoColunas, coluna));
  };
  return <div className="h-full overflow-auto rounded-lg border border-neutral-200 dark:border-neutral-800"><table className="w-full text-sm"><thead className="bg-neutral-50 dark:bg-neutral-800"><tr>{preview.columns.map((column) => <th key={column} className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-neutral-500 dark:text-neutral-400">{preview.columnLabels?.[column] ?? column}</th>)}</tr></thead><tbody>{linhas.slice(0, 50).map((row, index) => <tr key={index} className="border-t border-neutral-100 dark:border-neutral-800">{preview.columns.map((column) => <td key={column} className="whitespace-nowrap px-3 py-2 text-neutral-700 dark:text-neutral-300">{celula(column, row[column])}</td>)}</tr>)}</tbody></table></div>;
}


/** Colunas numéricas da prévia (pra "Casas decimais por coluna"): nem texto, nem código,
 * nem data, nem booleano, e com pelo menos um valor número. */
const TIPOS_NAO_NUMERICOS = new Set(["texto", "texto_longo", "identificador", "booleano", "data", "data_hora"]);
function colunasNumericasDe(preview: IndicatorPreview): ColunaNumerica[] {
  return preview.columns
    .filter((key) => !TIPOS_NAO_NUMERICOS.has(String(preview.columnTipos?.[key] ?? "")) && preview.rows.some((row) => typeof row[key] === "number"))
    .map((key) => ({ key, label: preview.columnLabels?.[key] ?? key }));
}

/** Planilha (grade estilo weKnow): todas as linhas, na ordem da consulta, com a fonte,
 * tamanhos e cores da aba Formatar → "Planilha" — ver PlanilhaVisual.tsx. */
function PreviewPlanilha({ preview, estilo, formatoColunas }: { preview: IndicatorPreview; estilo?: EstiloPlanilha; formatoColunas?: Record<string, FormatoColuna> }) {
  const celula = (coluna: string, valor: unknown) => {
    const tipo = preview.columnTipos?.[coluna];
    if (tipo === "data" || tipo === "data_hora") {
      const data = formatarDataCurta(valor, estilo?.formatoData);
      if (data) return data;
    }
    if (tipo === "booleano") return simNao(valor) ?? (valor == null ? "" : String(valor));
    if (tipo === "identificador" || tipo === "texto" || tipo === "texto_longo") return valor == null ? "" : String(valor);
    return formatValue(valor, formatoDaColuna(formatoColunas, coluna));
  };
  return (
    <PlanilhaVisual
      colunas={preview.columns.map((key) => ({ key, label: preview.columnLabels?.[key] ?? key }))}
      linhas={preview.rows}
      formatar={celula}
      estilo={estilo}
    />
  );
}

function DashboardComposer({ dashboards, dashboardName, setDashboardName, myIndicators, onDuplicate, onPublish, publishingId, publishErrorMessage, tiles, setTiles, secoes, setSecoes, activeSection, setActiveSection, alteracoesPendentes, configFiltros, setConfigFiltros, onOpen, onSave, saving, saved, error, dashboardId, dashboardStatus, onPublishDashboard, publishingDashboard, publishDashboardError, shareToken, onShare, sharing, onRevokeShare, collaborators, onInviteCollaborator, inviting, inviteError, onRemoveCollaborator, schedule, onSaveSchedule, savingSchedule, focoIndicador, onFocoMostrado, metadados, onOpenMetadados, onNewDashboard, datasets, onNovoIndicadorDaFonte, onEditarIndicador, modelo, disposicao, onDisposicaoChange, editorIndicador, construcao, marcados, onMarcarCampo, onAlterarCampo, painelDetalhes }: { dashboards: StudioDashboard[]; dashboardName: string; setDashboardName: (name: string) => void; myIndicators: IndicatorSummary[]; onDuplicate: (indicator: IndicatorSummary) => void; onPublish: (indicator: IndicatorSummary, justification: string) => void; publishingId?: number | string; publishErrorMessage?: string; tiles: DashboardTile[]; setTiles: Dispatch<SetStateAction<DashboardTile[]>>; secoes: string[]; setSecoes: (secoes: string[]) => void; activeSection: string; setActiveSection: (secao: string) => void; alteracoesPendentes: boolean; configFiltros: ConfigFiltros; setConfigFiltros: (config: ConfigFiltros) => void; onOpen: (dashboard: StudioDashboard) => void; onSave: () => void; saving: boolean; saved: boolean; error: boolean; dashboardId: number | string | null; dashboardStatus: string; onPublishDashboard: () => void; publishingDashboard: boolean; publishDashboardError: boolean; shareToken: string | null; onShare: () => void; sharing: boolean; onRevokeShare: () => void; collaborators: DashboardCollaborator[]; onInviteCollaborator: (cdUsuario: string) => void; inviting: boolean; inviteError?: string; onRemoveCollaborator: (cdUsuario: string) => void; schedule: DashboardSchedule | null; onSaveSchedule: (schedule: { enabled: boolean; frequency: "weekly" | "monthly"; recipients: string[] }) => void; savingSchedule: boolean; focoIndicador: string | null; onFocoMostrado: () => void; metadados: string[]; onOpenMetadados: () => void; onNewDashboard: () => void; datasets: CatalogDataset[]; onNovoIndicadorDaFonte: (datasetId: string, visualization?: VisualizationType, orientation?: IndicatorDraft["visualizationSettings"]["orientation"]) => void; onEditarIndicador: (indicator: IndicatorSummary) => void; modelo: ModeloMetadados; disposicao: Disposicao; onDisposicaoChange: (disposicao: Disposicao) => void; editorIndicador?: ReactNode; construcao?: ConstrucaoVisual; marcados?: string[]; onMarcarCampo?: (datasetId: string, campo: CatalogField) => void; onAlterarCampo?: (datasetId: string, campo: CatalogField, patch: { tipo?: TipoCampo; label?: string }) => void; painelDetalhes?: ReactNode }) {
  const { width: canvasWidth, containerRef: canvasRef, element: canvasEl, mounted: canvasMounted } = useLarguraDoContainer();
  const [presentationMode, setPresentationMode] = useState(false);
  // Apresentação em tela cheia (botão "Apresentação"): o painel ocupa a tela toda, escalado
  // para caber (apresentacao/EscalaApresentacao.tsx). O "Exportar PDF" liga só o
  // presentationMode (sem tela cheia) e continua imprimindo como antes.
  const [telaCheia, setTelaCheia] = useState(false);
  const apresentando = presentationMode && telaCheia;
  const telaCheiaDoNavegadorRef = useRef(false);
  function entrarNaApresentacao() {
    setPresentationMode(true);
    setTelaCheia(true);
    const raiz = document.documentElement;
    if (!document.fullscreenElement && typeof raiz.requestFullscreen === "function") {
      raiz
        .requestFullscreen()
        .then(() => {
          telaCheiaDoNavegadorRef.current = true;
        })
        .catch(() => {
          /* sem permissão (ex.: dentro de iframe): segue sem a tela cheia do navegador */
        });
    }
  }
  function sairDaApresentacao() {
    setPresentationMode(false);
    setTelaCheia(false);
    if (telaCheiaDoNavegadorRef.current && document.fullscreenElement && typeof document.exitFullscreen === "function") {
      document.exitFullscreen().catch(() => undefined);
    }
    telaCheiaDoNavegadorRef.current = false;
  }
  useEffect(() => {
    if (!apresentando) return;
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape" && !evento.defaultPrevented) sairDaApresentacao();
    };
    // Esc com a tela cheia do navegador ligada: o navegador sai da tela cheia (e não manda
    // o keydown) — sair dela também sai da apresentação.
    const aoMudarTelaCheia = () => {
      if (!document.fullscreenElement && telaCheiaDoNavegadorRef.current) sairDaApresentacao();
    };
    window.addEventListener("keydown", aoTeclar);
    document.addEventListener("fullscreenchange", aoMudarTelaCheia);
    return () => {
      window.removeEventListener("keydown", aoTeclar);
      document.removeEventListener("fullscreenchange", aoMudarTelaCheia);
    };
  }, [apresentando]);
  // Disposição "Fixo": o painel vira uma página de largura × altura definidas, desenhada
  // nesse tamanho e escalada pra caber (ver Disposicao.tsx). "Livre" = como sempre foi.
  const fixo = disposicao.modo === "fixo";
  const [alturaVisivel, setAlturaVisivel] = useState(0);
  useEffect(() => {
    if (!fixo || disposicao.exibicao !== "tela") return;
    const medir = () => {
      const topo = canvasEl?.getBoundingClientRect().top ?? 0;
      setAlturaVisivel(Math.max(240, window.innerHeight - Math.max(0, topo) - 32));
    };
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [fixo, disposicao.exibicao, presentationMode, canvasEl]);
  const larguraUtil = Math.max(0, canvasWidth - 32); // p-4 do canvas, dos dois lados
  const empilhar = fixo && presentationMode && canvasWidth > 0 && canvasWidth < 768 && disposicao.telasPequenas === "empilhar";
  const paginaFixa = fixo && !empilhar;
  const escala = paginaFixa ? escalaDaDisposicao(disposicao, larguraUtil, alturaVisivel) : 1;
  // Página escalada: só a escala, sem o calcDragPosition da createScaledStrategy. Na
  // versão 2.2 do react-grid-layout ela calcula o início do arraste pela posição na
  // TELA (ignora onde o grid está) e o card pulava pra baixo ao começar a arrastar;
  // sem ela o grid calcula relativo ao próprio container, já dividindo pela escala.
  const estrategiaEscala = useMemo(() => (paginaFixa && escala !== 1 ? { ...transformStrategy, scale: escala } : undefined), [paginaFixa, escala]);
  const maxLinhas = paginaFixa ? Math.max(1, Math.floor((disposicao.altura - 16) / (36 + 16))) : Infinity;
  // Seções (abas) e a ativa vêm do StudioPage (layout.secoes, salvas no "Salvar
  // painel") — regras em secoes.ts.
  const visibleTiles = tiles.filter((tile) => (tile.section || "Geral") === activeSection);
  // Veio do catálogo ("Abrir painel"): vai para a seção do card, rola até ele e o
  // destaca por alguns segundos.
  const [destacado, setDestacado] = useState<string | null>(null);
  // Card selecionado no canvas: a lateral mostra "Personalizar gráfico" dele.
  const [selecionado, setSelecionado] = useState<string | null>(null);
  // Filtro cruzado: a categoria clicada num gráfico filtra os outros gráficos do mesmo
  // metadado e dos metadados ligados a ele na visão Modelo (etapa de metadados).
  const [filtroCruzado, setFiltroCruzado] = useState<FiltroCruzado | null>(null);
  // "Editar interações" (Power BI): a origem é um chip da barra ou um visual (filtro
  // cruzado); cada visual mostra Filtrar / Nenhum. Fica em layout.filtros (alvo/interacoes).
  const [modoInteracoes, setModoInteracoes] = useState(false);
  const [origemInteracao, setOrigemInteracao] = useState<{ tipo: "chip" | "visual"; id: string } | null>(null);
  useEffect(() => {
    if (presentationMode) setModoInteracoes(false);
  }, [presentationMode]);
  useEffect(() => {
    if (!modoInteracoes) setOrigemInteracao(null);
  }, [modoInteracoes]);
  function datasetDoTile(tile: DashboardTile): string | undefined {
    const indicador = myIndicators.find((item) => String(item.id) === String(tile.indicator_id));
    return indicador ? String(indicador.dataset_id) : undefined;
  }
  // Filtros em níveis: o backend resolve o que vale para cada card (níveis, filtro
  // cruzado e, na Apresentação, as escolhas de quem está vendo) — contexto_filtros.
  const visualizador = useEscolhas();
  useEffect(() => {
    if (!presentationMode) visualizador.zerar();
  }, [presentationMode]);
  const [painelFiltrosAberto, setPainelFiltrosAberto] = useState(() => {
    try {
      return window.localStorage.getItem("bp.studio.painelFiltros") !== "0";
    } catch {
      return true;
    }
  });
  function alternarPainelFiltros(aberto: boolean) {
    setPainelFiltrosAberto(aberto);
    try {
      window.localStorage.setItem("bp.studio.painelFiltros", aberto ? "1" : "0");
    } catch {
      /* sem armazenamento: só não lembra a escolha */
    }
    window.setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  }
  function contextoDoTile(tile: DashboardTile): Record<string, unknown> {
    return {
      config: comBarraCoerente(configFiltros),
      tile_id: tile.id,
      secao: tile.section || "Geral",
      modelo,
      escolhas: presentationMode ? visualizador.escolhas : {},
      extras: presentationMode ? extrasParaEnvio(visualizador.extras) : [],
      cruzado:
        filtroCruzado && filtroCruzado.valor != null
          ? cruzadoParaEnvio({ tile_id: filtroCruzado.tileId, dataset: filtroCruzado.dataset, campo: filtroCruzado.campo, valor: filtroCruzado.valor, granularidade: filtroCruzado.granularidade, excluir: filtroCruzado.excluir, campoRotulo: "", rotulo: filtroCruzado.rotulo })
          : null,
    };
  }
  function campoDoFiltro(item: Pick<ItemFiltro, "dataset" | "campo">): { campo: CatalogField; fonte: CatalogDataset } | null {
    const fontes = item.dataset ? datasets.filter((dataset) => dataset.id === item.dataset) : datasets.filter((dataset) => metadados.includes(dataset.id));
    for (const fonte of fontes) {
      const campo = fonte.fields.find((field) => field.key.toLowerCase() === item.campo.toLowerCase());
      if (campo) return { campo, fonte };
    }
    return null;
  }
  // Lista de valores dos filtros: SELECT DISTINCT no Oracle (limite e cache curto no backend).
  function buscarValoresDoCampo(item: Pick<ItemFiltro, "dataset" | "campo">): BuscarValores | undefined {
    const achado = campoDoFiltro(item);
    if (!achado) return undefined;
    return (busca: string) =>
      apiFetch<{ valores: ValorEscalar[]; mais: boolean }>(`/studio/catalog/${achado.fonte.id}/valores`, {
        method: "POST",
        body: JSON.stringify({ campo: achado.campo.key, busca: busca || null }),
      });
  }
  // Barra do topo: na edição mostra (e muda) os valores padrão e dá para arrastar os chips
  // para mudar a ordem; na Apresentação funciona como para quem visualiza.
  const idsDaSecao = new Set(visibleTiles.map((tile) => tile.id));
  const filtrosDaBarra: FiltroDaBarra[] = ordemDaBarra(configFiltros)
    .filter((item) => valeNaSecao(item, activeSection, idsDaSecao))
    .map((item) => {
      const achado = campoDoFiltro(item);
      return {
        id: item.id,
        nivel: item.nivel,
        secao: item.secao,
        tile_id: item.tile_id,
        dataset: item.dataset,
        campo: item.campo,
        rotulo: item.rotulo || achado?.campo.label || item.campo || "Período",
        tipo: item.tipo,
        tipo_campo: achado ? tipoDoCampo(achado.campo) : item.tipo === "data" ? "data" : null,
        travado: presentationMode ? item.travado || item.tipo === "topn" : false,
        valor: presentationMode ? (visualizador.escolhas[item.id] ?? item.padrao) : item.padrao,
        padrao: item.padrao,
        aplicaA: textoAplicaA(item, tiles.map((tile) => ({ id: tile.id, titulo: tile.title }))),
      };
    });
  function mudarPadrao(id: string, padrao: ValorFiltro) {
    setConfigFiltros({ ...configFiltros, itens: configFiltros.itens.map((item) => (item.id === id ? { ...item, padrao } : item)) });
  }
  const camposExtras = configFiltros.permitir_extras
    ? datasets
        .filter((dataset) => metadados.includes(dataset.id))
        .flatMap((fonte) => fonte.fields.filter((campo) => campo.is_filterable !== false).map((campo) => ({ dataset: fonte.id, fonte: fonte.name, campo: campo.key, rotulo: campo.label, tipo_campo: tipoDoCampo(campo) })))
    : [];
  // Aviso discreto no card: período (filtro de data) que vale para ele.
  function avisoDoTile(tile: DashboardTile): string | null {
    const fonte = datasetDoTile(tile);
    const candidatos = configFiltros.itens.filter((filtro) => filtro.tipo === "data" && filtro.campo && valeNaSecao(filtro, tile.section || "Geral", new Set([tile.id])) && (!filtro.dataset || filtro.dataset === fonte) && aplicaAoVisual(filtro, tile.id));
    // Apresentação: o período do painel/página já aparece nos chips do cabeçalho — o selo
    // no card só aparece quando o visual tem período próprio (filtro no nível do visual).
    const item = apresentando ? candidatos.find((filtro) => filtro.nivel === "visual") : candidatos[0];
    if (!item) return null;
    const texto = resumoDoValor("data", presentationMode ? (visualizador.escolhas[item.id] ?? item.padrao) : item.padrao);
    return texto === "Todos" ? null : texto;
  }
  // Aviso "Ignora: …": filtros do painel/página que este visual não recebe ("Aplicar a").
  function ignoraDoTile(tile: DashboardTile): string | null {
    const nomes = filtrosIgnorados(configFiltros, tile.id, tile.section || "Geral").map((item) => item.rotulo || campoDoFiltro(item)?.campo.label || item.campo || "Período");
    return nomes.length ? "Ignora: " + nomes.join(", ") : null;
  }
  // "Editar interações": o visual é filtrado pela origem escolhida (chip ou visual)?
  // null = não se aplica (é a própria origem, ou filtro de outra página).
  function estadoInteracao(tile: DashboardTile): boolean | null {
    if (!origemInteracao) return null;
    if (origemInteracao.tipo === "visual") return origemInteracao.id === tile.id ? null : filtraNoCruzado(configFiltros, origemInteracao.id, tile.id);
    const item = configFiltros.itens.find((filtro) => filtro.id === origemInteracao.id);
    if (!item || item.nivel === "visual") return null;
    if (item.nivel === "pagina" && (item.secao || "Geral") !== (tile.section || "Geral")) return null;
    return aplicaAoVisual(item, tile.id);
  }
  function alternarInteracao(tile: DashboardTile) {
    const atual = estadoInteracao(tile);
    if (atual === null || !origemInteracao) return;
    if (origemInteracao.tipo === "visual") {
      setConfigFiltros(comInteracao(configFiltros, origemInteracao.id, tile.id, !atual));
      return;
    }
    const origemId = origemInteracao.id;
    setConfigFiltros({ ...configFiltros, itens: configFiltros.itens.map((filtro) => (filtro.id === origemId ? comVisualNoFiltro(filtro, tile.id, !atual) : filtro)) });
  }
  const rotuloOrigemInteracao = !origemInteracao
    ? ""
    : origemInteracao.tipo === "visual"
      ? tiles.find((tile) => tile.id === origemInteracao.id)?.title || "Visual"
      : filtrosDaBarra.find((filtro) => filtro.id === origemInteracao.id)?.rotulo || "Filtro";
  function selecionarCategoria(tile: DashboardTile, campo: string, valor: string | number | null, rotulo: string, granularidade?: Granularidade, excluir?: (string | number)[]) {
    const dataset = datasetDoTile(tile);
    if (!dataset || valor == null) return;
    setFiltroCruzado((atual) =>
      atual && atual.tileId === tile.id && atual.campo === campo && atual.valor === valor ? null : { tileId: tile.id, dataset, campo, valor, rotulo, granularidade, excluir },
    );
  }
  const rotuloFiltroCruzado = filtroCruzado
    ? datasets.find((dataset) => dataset.id === filtroCruzado.dataset)?.fields.find((item) => item.key === filtroCruzado.campo)?.label ?? filtroCruzado.campo
    : "";
  const tileSelecionado = selecionado ? tiles.find((tile) => tile.id === selecionado) : undefined;
  const indicadorSelecionado = tileSelecionado ? myIndicators.find((indicator) => String(indicator.id) === String(tileSelecionado.indicator_id)) : undefined;
  const fonteSelecionada = indicadorSelecionado ? datasets.find((dataset) => dataset.id === String(indicadorSelecionado.dataset_id))?.name : undefined;
  // Campos (eixo/valores) do indicador do card selecionado, com o rótulo do metadado.
  const datasetSelecionado = indicadorSelecionado ? datasets.find((dataset) => dataset.id === String(indicadorSelecionado.dataset_id)) : undefined;
  function rotuloCampo(key: string): string {
    if (key === CONTAGEM_DE_REGISTROS) return ROTULO_CONTAGEM_DE_REGISTROS;
    return campoDaFonte(datasetSelecionado, key)?.label ?? key;
  }
  const valoresSelecionados: ValorDoVisual[] = indicadorSelecionado
    ? [
        ...(indicadorSelecionado.dimensions ?? []).map((key) => {
          // Mesmo tipo da coluna Dados (tipoDoCampo): data no Eixo mostra o nível (· Mês).
          const tipo = tipoDoCampo(campoDaFonte(datasetSelecionado, key), key);
          const nivel = ehData(tipo) ? " · " + nomeDaGranularidade(indicadorSelecionado.granularidades?.[key] ?? GRANULARIDADE_PADRAO) : "";
          return { key, label: rotuloCampo(key) + nivel, papel: "eixo" as const, tipo };
        }),
        ...(indicadorSelecionado.metrics ?? []).map((key) => ({ key, label: rotuloDaMedida(datasetSelecionado, key, indicadorSelecionado.medidas?.[key]), papel: "valor" as const })),
      ]
    : [];
  const tileEmFoco = focoIndicador ? tiles.find((tile) => String(tile.indicator_id) === focoIndicador) : undefined;
  useEffect(() => {
    if (!tileEmFoco) return;
    setActiveSection(tileEmFoco.section || "Geral");
    setDestacado(tileEmFoco.id);
    onFocoMostrado();
    // Sem limpeza no retorno: limpar o foco logo acima re-executa o efeito, e a
    // limpeza cancelaria a rolagem antes dela acontecer.
    window.setTimeout(() => document.querySelector(`[data-tile-id="${tileEmFoco.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 250);
    window.setTimeout(() => setDestacado(null), 4000);
  }, [tileEmFoco?.id]);
  // Editor do indicador aberto dentro do painel: esconde o canvas e rola até ele.
  const editorVisivel = Boolean(editorIndicador) && !presentationMode;
  // O visual em construção nasce DENTRO do canvas, na mesma página dos outros cards
  // (como no Power BI): a prévia vira um card no grid e só os controles (título,
  // Detalhes, Descartar, Salvar) ficam na faixa acima do canvas.
  const editorCabecalho =
    editorVisivel && isValidElement(editorIndicador)
      ? cloneElement(editorIndicador as ReactElement<{ modo?: string }>, { modo: "cabecalho" })
      : editorIndicador;
  const editorCorpo =
    editorVisivel && isValidElement(editorIndicador)
      ? cloneElement(editorIndicador as ReactElement<{ modo?: string }>, { modo: "corpo" })
      : null;
  useEffect(() => {
    if (!editorVisivel) return;
    window.setTimeout(() => document.getElementById("editor-indicador")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, [editorVisivel]);

  // Lateral mostra só os indicadores feitos sobre os metadados deste painel; sem
  // metadados escolhidos, nenhum (em vez do catálogo inteiro de indicadores).
  const indicadoresDoPainel = myIndicators.filter((indicator) => metadados.includes(String(indicator.dataset_id)));
  function addIndicator(indicator: IndicatorSummary) { setTiles([...tiles, { ...tileFromIndicator(indicator), section: activeSection }]); }
  // Criar, renomear, duplicar, mover e excluir seção mexem juntos nas abas, nos cards e
  // nos filtros — só na tela; vão para o servidor no "Salvar painel".
  const estadoSecoes = (): EstadoSecoes => ({ secoes, tiles, filtros: configFiltros });
  function aplicarSecoes(estado: EstadoSecoes) {
    setSecoes(estado.secoes);
    setTiles(estado.tiles);
    setConfigFiltros(estado.filtros);
  }
  function criarNovaSecao(nome: string) {
    aplicarSecoes(criarSecao(estadoSecoes(), nome));
    setActiveSection(nome.trim());
  }
  function renomearUmaSecao(de: string, para: string) {
    aplicarSecoes(renomearSecao(estadoSecoes(), de, para));
    if (activeSection === de) setActiveSection(para.trim());
  }
  function duplicarUmaSecao(nome: string) {
    const { estado, nova } = duplicarSecao(estadoSecoes(), nome, generateId);
    aplicarSecoes(estado);
    setActiveSection(nova);
  }
  function excluirUmaSecao(nome: string) {
    if (secoes.length <= 1) return; // a barra já avisa; o PATCH também recusa
    const vizinha = vizinhaDe(secoes, nome);
    const estado = excluirSecao(estadoSecoes(), nome);
    aplicarSecoes(estado);
    const restantes = new Set(estado.tiles.map((tile) => tile.id));
    if (selecionado && !restantes.has(selecionado)) setSelecionado(null);
    if (filtroCruzado && !restantes.has(filtroCruzado.tileId)) setFiltroCruzado(null);
    if (activeSection === nome && vizinha) setActiveSection(vizinha);
  }
  function duplicateTile(tile: DashboardTile) {
    // Página fixa: a cópia nasce 16 px deslocada e por cima (como no Power BI).
    const pagina = tile.pagina
      ? { ...tile.pagina, x: Math.min(tile.pagina.x + 16, Math.max(0, disposicao.largura - tile.pagina.w)), y: Math.min(tile.pagina.y + 16, Math.max(0, disposicao.altura - tile.pagina.h)) }
      : undefined;
    setTiles([...tiles, { ...tile, id: generateId(), y: Infinity, pagina, z: undefined }]);
  }
  // Não existe renderização de PDF no backend (exigiria navegador headless —
  // dependência nova e pesada). O "export" real é a impressão do navegador:
  // entra em apresentação (sem sidebar/toolbars) e abre o diálogo de imprimir,
  // de onde a pessoa escolhe "Salvar como PDF". Ver print:hidden no JSX abaixo.
  // Painel já salvo: relatório A4 paisagem padronizado (o mesmo da visualização — capa,
  // filtros, uma seção por aba, gráficos e tabelas uniformes). Sem código ainda: impressão.
  const [relatorioPdf, setRelatorioPdf] = useState(false);
  const fecharRelatorioPdf = () => setRelatorioPdf(false);
  function exportarPdf() {
    if (dashboardId != null) {
      if (alteracoesPendentes) window.alert("O PDF sai com a versão salva do painel. Salve antes para incluir as alterações não salvas.");
      setRelatorioPdf(true);
      return;
    }
    const estavaEmApresentacao = presentationMode;
    if (!estavaEmApresentacao) setPresentationMode(true);
    window.setTimeout(() => {
      window.print();
      if (!estavaEmApresentacao) setPresentationMode(false);
    }, 60);
  }
  function setTileColor(id: string, color: string | undefined) {
    setTiles(tiles.map((tile) => (tile.id === id ? { ...tile, color } : tile)));
  }
  // Layout real do react-grid-layout (unidades de grid, não pixels) — espelha
  // os tiles da seção ativa a cada render; ao arrastar/redimensionar,
  // `onLayoutChange` devolve as novas coordenadas pra cada item e a gente grava
  // de volta no tile por id (tiles de outras seções ficam fora do layout, mas
  // mantêm suas coordenadas intocadas).
  // Sem compactação (noCompactor), o tile fica exatamente onde foi solto — dá pra
  // mover pra cima, pra baixo e pros lados livremente. Como não há mais compactor
  // vertical pra resolver `y: Infinity` (tile recém-adicionado, ou `null` vindo do
  // JSON salvo), esses tiles são posicionados aqui embaixo do último tile.
  const gridLayout: Layout = (() => {
    let bottom = visibleTiles.reduce(
      (max, tile) => (Number.isFinite(tile.y) ? Math.max(max, tile.y + tile.h) : max),
      0,
    );
    return visibleTiles.map((tile) => {
      let y = tile.y;
      if (!Number.isFinite(y)) {
        y = bottom;
        bottom += tile.h;
      }
      return { i: tile.id, x: tile.x, y, w: tile.w, h: tile.h, minW: 2, minH: 2 };
    });
  })();
  const compactar = Boolean(disposicao.compactar);
  // Lugar do visual em construção no grid: ocupa espaço e participa da colisão como
  // qualquer outro card (os outros descem quando ele é arrastado por cima deles).
  const [slotNovoVisual, setSlotNovoVisual] = useState<Caixa | null>(null);
  // Último lugar do visual novo ao fechar o editor: o card salvo nasce exatamente ali.
  const ultimoSlotRef = useRef<{ caixa: Caixa; fechadoEm: number } | null>(null);
  const baseSlot = defaultTileSize(construcao?.tipo ?? "kpi");
  const tamanhoSlot = { w: Math.max(baseSlot.w, 6), h: Math.max(baseSlot.h, 7) };
  const editorNoCanvas = Boolean(editorCorpo);
  useEffect(() => {
    if (!editorNoCanvas) {
      if (slotNovoVisual) {
        ultimoSlotRef.current = { caixa: slotNovoVisual, fechadoEm: Date.now() };
        setSlotNovoVisual(null);
      }
      return;
    }
    if (slotNovoVisual) return;
    const livre = encontrarEspacoLivre(gridLayout, tamanhoSlot.w, tamanhoSlot.h, maxLinhas);
    setSlotNovoVisual({ x: livre.x, y: livre.y, w: tamanhoSlot.w, h: tamanhoSlot.h });
  }, [editorNoCanvas]);
  // Card sem posição (recém-criado chega com y = Infinity) ganha posição de verdade
  // já no estado: o que é salvo (x, y, largura, altura) é exatamente o que aparece na
  // tela ao recarregar. Antes ia "null" pro JSON e, ao reabrir, o card mudava de lugar.
  useEffect(() => {
    if (!tiles.some((tile) => !Number.isFinite(tile.x) || !Number.isFinite(tile.y))) return;
    const ultimo = ultimoSlotRef.current;
    const slot = ultimo && Date.now() - ultimo.fechadoEm < 5000 ? ultimo.caixa : null;
    ultimoSlotRef.current = null;
    let usouSlot = false;
    const resultado: DashboardTile[] = [];
    tiles.forEach((tile, indice) => {
      if (Number.isFinite(tile.x) && Number.isFinite(tile.y)) {
        resultado.push(tile);
        return;
      }
      const secao = tile.section || "Geral";
      const ocupados = [...resultado, ...tiles.slice(indice + 1).filter((outro) => Number.isFinite(outro.x) && Number.isFinite(outro.y))].filter(
        (outro) => (outro.section || "Geral") === secao,
      );
      if (slot && !usouSlot && !ocupados.some((outro) => colide(slot, outro))) {
        usouSlot = true;
        resultado.push({ ...tile, x: slot.x, y: slot.y, w: slot.w, h: slot.h });
        return;
      }
      const w = Math.min(tile.w, COLUNAS_GRID);
      const livre = encontrarEspacoLivre(ocupados, w, tile.h, maxLinhas);
      resultado.push({ ...tile, x: livre.x, y: livre.y, w });
    });
    // Só aplica se ninguém mexeu nos cards nesse meio-tempo (ex.: o grid já posicionou).
    setTiles((atuais) => (atuais === tiles ? resultado : atuais));
  }, [tiles]);
  const layoutDoCanvas: Layout =
    editorCorpo && slotNovoVisual ? [...gridLayout, { i: ID_NOVO_VISUAL, ...slotNovoVisual, minW: 3, minH: 4 }] : gridLayout;
  // O react-grid-layout às vezes devolve no onLayoutChange o layout ANTERIOR (um passo
  // atrasado). Aplicar esse eco revertia o estado, o grid devolvia o outro e os dois se
  // realimentavam sem fim (React #185 ao salvar um visual novo: altura do card 5/7/5/7).
  // Eco de um layout que o grid já recebeu é ignorado; arrastar/redimensionar sempre vale.
  const layoutsRecentesRef = useRef<string[]>([]);
  const interacaoRef = useRef(false);
  const chaveAtualDoLayout = chaveDoLayout(layoutDoCanvas);
  if (layoutsRecentesRef.current[layoutsRecentesRef.current.length - 1] !== chaveAtualDoLayout) {
    layoutsRecentesRef.current = [...layoutsRecentesRef.current, chaveAtualDoLayout].slice(-4);
  }

  // Arrastar/redimensionar: o react-grid-layout move o card livremente (allowOverlap)
  // e o compactador abaixo resolve as colisões a partir das posições de ANTES do
  // arraste — o card arrastado fica onde a pessoa pôs e os que encostam nele descem
  // (e voltam ao lugar se ela desistir). Nunca sobra sobreposição. Se algum card for
  // parar fora da página fixa, a sombra fica vermelha e, ao soltar, tudo volta.
  const gridRef = useRef<HTMLDivElement>(null);
  const arrasteRef = useRef<{ id: string; inicial: LayoutItem[] } | null>(null);
  const ignorarMudancasRef = useRef(false);
  const [versaoGrid, setVersaoGrid] = useState(0);
  useEffect(() => {
    ignorarMudancasRef.current = false;
  }, [versaoGrid]);
  const compactador = useMemo<Compactor>(
    () => ({
      type: null,
      allowOverlap: true,
      compact(layout: Layout): Layout {
        const arraste = arrasteRef.current;
        if (!arraste) return resolverLayout(layout, null, compactar);
        const inicial = new Map(arraste.inicial.map((item) => [item.i, item] as const));
        const base = layout.map((item) => (item.i === arraste.id ? item : inicial.get(item.i) ?? item));
        return resolverLayout(base, arraste.id, compactar);
      },
    }),
    [compactar],
  );
  function marcarPosicaoInvalida(invalida: boolean) {
    gridRef.current?.classList.toggle("posicao-invalida", invalida);
  }
  const iniciarArraste: EventCallback = (layout, item, _novo, _sombra, evento) => {
    if (!item) return;
    evento?.preventDefault();
    window.getSelection()?.removeAllRanges();
    document.body.classList.add("arrastando-visual");
    ignorarMudancasRef.current = false;
    arrasteRef.current = { id: item.i, inicial: layout.map((entrada) => ({ ...entrada })) };
    marcarPosicaoInvalida(false);
  };
  const duranteArraste: EventCallback = (layout, _antigo, item, sombra) => {
    if (!arrasteRef.current) return;
    const resolvido = compactador.compact(layout, COLUNAS_GRID);
    // A sombra que o react-grid-layout desenha é copiada do card ANTES deste
    // movimento (fica um passo atrasada). Esse mesmo objeto vira a sombra logo depois
    // deste callback, então ajusta aqui para mostrar exatamente onde o card vai cair.
    const destino = item ? resolvido.find((entrada) => entrada.i === item.i) : undefined;
    if (sombra && destino) {
      sombra.x = destino.x;
      sombra.y = destino.y;
      sombra.w = destino.w;
      sombra.h = destino.h;
    }
    marcarPosicaoInvalida(foraDaPagina(resolvido, maxLinhas));
  };
  const terminarArraste: EventCallback = (layout) => {
    document.body.classList.remove("arrastando-visual");
    interacaoRef.current = true;
    const invalida = Boolean(arrasteRef.current) && foraDaPagina(layout, maxLinhas);
    arrasteRef.current = null;
    marcarPosicaoInvalida(false);
    if (invalida) {
      // Posição inválida: não grava e remonta o grid com as posições de antes.
      ignorarMudancasRef.current = true;
      setVersaoGrid((versao) => versao + 1);
    }
  };
  useEffect(() => () => document.body.classList.remove("arrastando-visual"), []);
  function handleLayoutChange(layout: Layout) {
    if (ignorarMudancasRef.current || arrasteRef.current) return;
    const recentes = layoutsRecentesRef.current;
    const chave = chaveDoLayout(layout);
    if (!interacaoRef.current && chave !== recentes[recentes.length - 1] && recentes.includes(chave)) return;
    interacaoRef.current = false;
    const slot = layout.find((entry) => entry.i === ID_NOVO_VISUAL);
    if (slot && slotNovoVisual && (slot.x !== slotNovoVisual.x || slot.y !== slotNovoVisual.y || slot.w !== slotNovoVisual.w || slot.h !== slotNovoVisual.h)) {
      setSlotNovoVisual({ x: slot.x, y: slot.y, w: slot.w, h: slot.h });
    }
    // Sempre sobre o estado atual (nunca o "tiles" de um render antigo) e sem novo estado
    // quando nada mudou: o grid avisa onLayoutChange com o layout que já está no estado, e
    // gravar um array novo a cada aviso fazia grid e estado se realimentarem sem fim
    // (React #185 ao salvar um visual novo: altura do card alternando 5/7).
    setTiles((atuais) => {
      let mudou = false;
      const proximos = atuais.map((tile) => {
        const item = layout.find((entry) => entry.i === tile.id);
        if (!item || (item.x === tile.x && item.y === tile.y && item.w === tile.w && item.h === tile.h)) return tile;
        mudou = true;
        return { ...tile, x: item.x, y: item.y, w: item.w, h: item.h };
      });
      return mudou ? proximos : atuais;
    });
  }
  // Painel lateral de criação (Painel/Modelos/Meus indicadores) à direita, estilo
  // Power BI, recolhível pra dar a largura toda ao canvas.
  const [painelAberto, setPainelAberto] = useState(() => {
    try {
      return window.localStorage.getItem("bp.studio.painelLateral") !== "0";
    } catch {
      return true;
    }
  });
  function alternarPainel() {
    setPainelAberto((atual) => {
      const proximo = !atual;
      try {
        window.localStorage.setItem("bp.studio.painelLateral", proximo ? "1" : "0");
      } catch {
        /* sem armazenamento: só não lembra a escolha */
      }
      return proximo;
    });
    window.setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  }
  // ---- Modo apresentação (tela cheia, ajuste à tela) --------------------------------
  // Só renderização: usa o x/y/w/h salvo de cada card, sem compactar nem mudar o estado
  // (onLayoutChange desligado). Margens menores só na tela; nada disso vai para o painel.
  const leituraMaisAntiga = useLeituraMaisAntiga(apresentando ? visibleTiles.map((tile) => tile.id) : []);
  const compactadorFixo = useMemo<Compactor>(() => ({ type: null, allowOverlap: true, compact: (layout: Layout) => layout }), []);
  // Histórico de desfazer/refazer da página fixa: zera ao trocar de painel.
  const historicoPaginaRef = useRef<HistoricoPagina>(historicoVazio());
  const andarNoHistoricoRef = useRef<(direcao: "desfazer" | "refazer") => boolean>(() => false);
  useEffect(() => {
    historicoPaginaRef.current = historicoVazio();
  }, [dashboardId]);
  // ---- Página fixa (Disposição "Fixo"), estilo Power BI --------------------------------
  // Posição livre em px da página e camada por card (paginaFixa.ts). Painel antigo, sem
  // "pagina" salva, usa a conversão exata do grid: abre onde sempre esteve.
  const camadas = camadasEfetivas(visibleTiles);
  const caixasDaPagina = new Map(visibleTiles.map((tile) => [tile.id, caixaDoTile(tile, disposicao.largura)] as const));
  const slotNaPagina = editorCorpo && slotNovoVisual ? pxDoGrid(slotNovoVisual, disposicao.largura) : null;
  const alturaPagina = alturaDoConteudo([...caixasDaPagina.values(), ...(slotNaPagina ? [slotNaPagina] : [])], disposicao.altura);
  function moverNaPagina(id: string, caixa: CaixaPx) {
    if (id === ID_NOVO_VISUAL) {
      setSlotNovoVisual(gridDoPx(caixa, disposicao.largura));
      return;
    }
    // Grava a posição em px e mantém o x/y/w/h do grid aproximado (modo livre e
    // visualizadores antigos continuam com um layout coerente).
    historicoPaginaRef.current = registrar(historicoPaginaRef.current, fotografar(tiles));
    setTiles((atuais) => atuais.map((tile) => (tile.id === id ? { ...tile, pagina: caixa, ...gridDoPx(caixa, disposicao.largura) } : tile)));
  }
  function mudarCamada(id: string, para: "frente" | "tras") {
    const novas = reordenarCamada(visibleTiles, id, para);
    historicoPaginaRef.current = registrar(historicoPaginaRef.current, fotografar(tiles));
    setTiles((atuais) => atuais.map((tile) => (novas.has(tile.id) ? { ...tile, z: novas.get(tile.id) } : tile)));
  }
  // Ctrl+Z / Ctrl+Y (ou Ctrl+Shift+Z) na página fixa: mover, redimensionar e camada
  // (historicoPagina.ts). Só na tela; vai para o servidor no "Salvar painel".
  function andarNoHistorico(direcao: "desfazer" | "refazer"): boolean {
    const resultado = passo(historicoPaginaRef.current, direcao, fotografar(tiles));
    if (!resultado) return false;
    historicoPaginaRef.current = resultado.historico;
    setTiles((atuais) => aplicarFoto(atuais, resultado.foto));
    return true;
  }
  andarNoHistoricoRef.current = andarNoHistorico;
  const editandoPaginaFixa = paginaFixa && !presentationMode;
  useEffect(() => {
    if (!editandoPaginaFixa) return;
    const aoTeclar = (evento: KeyboardEvent) => {
      const direcao = atalhoDoHistorico(evento);
      // Durante um arraste o Esc cancela; desfazer só depois de soltar.
      if (!direcao || document.body.classList.contains("arrastando-visual")) return;
      if (andarNoHistoricoRef.current(direcao)) evento.preventDefault();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [editandoPaginaFixa]);
  if (apresentando) {
    const MARGEM_APRESENTACAO = 6;
    const empilharNaApresentacao = fixo && window.innerWidth < 768 && disposicao.telasPequenas === "empilhar";
    const layoutApresentacao = empilharNaApresentacao ? empilharLayout(gridLayout) : gridLayout;
    const linhas = Math.max(1, layoutApresentacao.reduce((maximo, item) => Math.max(maximo, item.y + item.h), 0));
    const alturaConteudo = linhas * 36 + (linhas + 1) * MARGEM_APRESENTACAO;
    const paginaFixaNaApresentacao = fixo && !empilharNaApresentacao;
    const abas =
      secoes.length > 1 ? (
        <nav className="flex shrink-0 items-center gap-1" aria-label="Páginas do painel">
          {secoes.map((secao) => (
            <button
              key={secao}
              type="button"
              onClick={() => setActiveSection(secao)}
              aria-current={secao === activeSection ? "page" : undefined}
              className={"rounded-md px-2 py-1 text-xs font-semibold " + (secao === activeSection ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200")}
            >
              {secao}
            </button>
          ))}
        </nav>
      ) : null;
    const cartaoDaApresentacao = (tile: DashboardTile) => {
      const selo = avisoDoTile(tile);
      const ignora = ignoraDoTile(tile);
      return (
        <div
          key={tile.id}
          data-tile-id={tile.id}
          style={{ ...(tile.color ? { borderLeftColor: tile.color, borderLeftWidth: 3 } : {}), ...estiloDoCartao(tile) }}
          className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-neutral-200/80 bg-white p-2 dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-start gap-1.5" style={{ marginBottom: espacoConteudo(tile) }}>
            <div className="flex min-w-0 flex-1 items-start">
              <CabecalhoCard tile={tile} />
            </div>
            {/* Selos na faixa do título — nunca por cima do gráfico. */}
            {ignora && (
              <span title="Este visual não é filtrado por estes filtros do painel" className="max-w-[40%] shrink-0 truncate rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                {ignora}
              </span>
            )}
            {selo && (
              <span title="Período próprio deste visual" className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-[9px] font-medium text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                {selo}
              </span>
            )}
            <SituacaoDoCard tileId={tile.id} />
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <TilePreview
              tile={tile}
              apresentacao
              contexto={contextoDoTile(tile)}
              categoriaSelecionada={filtroCruzado && filtroCruzado.tileId === tile.id ? filtroCruzado.valor : undefined}
              onSelecionar={(campo, valor, rotulo, granularidade, excluir) => selecionarCategoria(tile, campo, valor, rotulo, granularidade, excluir)}
            />
          </div>
        </div>
      );
    };
    return (
      <div className="fixed inset-0 z-[80] flex flex-col overflow-hidden bg-neutral-100 dark:bg-neutral-950">
        <CabecalhoApresentacao
          titulo={dashboardName}
          abas={abas}
          filtros={
            <BarraFiltros
              filtros={filtrosDaBarra}
              onMudar={visualizador.escolher}
              buscarValores={(filtro) => buscarValoresDoCampo(filtro)}
              historico={visualizador}
              extras={visualizador.extras}
              onExtras={visualizador.mudarExtras}
              camposExtras={camposExtras}
              permitirExtras={Boolean(configFiltros.permitir_extras)}
              buscarValoresExtra={(extra) => buscarValoresDoCampo(extra)}
              cruzado={
                filtroCruzado && filtroCruzado.valor != null
                  ? { tile_id: filtroCruzado.tileId, dataset: filtroCruzado.dataset, campo: filtroCruzado.campo, valor: filtroCruzado.valor, granularidade: filtroCruzado.granularidade, excluir: filtroCruzado.excluir, campoRotulo: rotuloFiltroCruzado, rotulo: filtroCruzado.rotulo }
                  : null
              }
              onLimparCruzado={() => setFiltroCruzado(null)}
            />
          }
          atualizadoEm={leituraMaisAntiga}
          onAtualizar={() => atualizarTodosOsVisuais("studio")}
          onSair={sairDaApresentacao}
        />
        <div className="min-h-0 flex-1 p-1.5">
          {visibleTiles.length === 0 ? (
            <div className="grid h-full place-items-center text-sm text-neutral-500 dark:text-neutral-400">Nada na página “{activeSection}”.</div>
          ) : (
            <EscalaApresentacao
              key={activeSection}
              largura={paginaFixaNaApresentacao ? disposicao.largura : undefined}
              altura={paginaFixaNaApresentacao ? alturaPagina : alturaConteudo}
              ampliarAte={paginaFixaNaApresentacao ? 2 : 1}
              chavePreferencia="bp.studio.apresentacao.escala"
            >
              {(larguraDesenho) =>
                paginaFixaNaApresentacao ? (
                  // Página fixa: mesma posição em px e mesma camada do editor.
                  <PaginaFixaEstatica
                    largura={disposicao.largura}
                    alturaDesenho={alturaPagina}
                    itens={visibleTiles.map((tile) => ({ id: tile.id, caixa: caixasDaPagina.get(tile.id) ?? caixaDoTile(tile, disposicao.largura), z: camadas.get(tile.id) ?? 1, conteudo: cartaoDaApresentacao(tile) }))}
                  />
                ) : (
                <GridLayout
                  className="studio-grid"
                  width={larguraDesenho}
                  layout={layoutApresentacao}
                  gridConfig={{ cols: COLUNAS_GRID, rowHeight: 36, margin: [MARGEM_APRESENTACAO, MARGEM_APRESENTACAO], maxRows: Infinity }}
                  dragConfig={{ enabled: false }}
                  resizeConfig={{ enabled: false }}
                  compactor={compactadorFixo}
                >
                  {visibleTiles.map(cartaoDaApresentacao)}
                </GridLayout>
                )
              }
            </EscalaApresentacao>
          )}
        </div>
      </div>
    );
  }
  // ---- Card do canvas do editor (grid responsivo e página fixa) --------------------
  function cartaoDoCanvas(tile: DashboardTile, naPagina: boolean) {
              // Cor livre (hex), não mais um conjunto fixo de classes Tailwind — só dá
              // pra aplicar via style inline (a borda muda de cor por card individual).
              // Preenchimento e fundo vêm da aba Formatar → Geral (ver EstiloCard.tsx).
          const borderStyle = { ...(tile.color ? { borderLeftColor: tile.color, borderLeftWidth: 4 } : {}), ...estiloDoCartao(tile) };
              return (
                <div key={tile.id} data-tile-id={tile.id} style={borderStyle} className={`${naPagina ? "h-full w-full " : ""}group flex flex-col rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 shadow-sm transition-shadow hover:shadow-md ${presentationMode ? "" : "[&.react-draggable-dragging]:z-40 [&.react-draggable-dragging]:shadow-xl"} ${destacado === tile.id ? "ring-2 ring-bp-primary ring-offset-2 dark:ring-offset-neutral-900" : selecionado === tile.id && !presentationMode ? "ring-2 ring-bp-primary/70" : ""}`} onClick={() => { if (presentationMode) return; if (modoInteracoes) { setOrigemInteracao({ tipo: "visual", id: tile.id }); return; } setSelecionado(tile.id); }}>
                  {modoInteracoes && <SeloInteracao origem={origemInteracao?.tipo === "visual" && origemInteracao.id === tile.id} filtrando={estadoInteracao(tile)} onAlternar={() => alternarInteracao(tile)} />}
                  <TileHeaderBar
                    camadas={naPagina && !presentationMode ? { frente: () => mudarCamada(tile.id, "frente"), tras: () => mudarCamada(tile.id, "tras") } : undefined}
                    tile={tile}
                    presentationMode={presentationMode}
                    ativo={selecionado === tile.id}
                    onDuplicate={() => duplicateTile(tile)}
                    onSetColor={(color) => setTileColor(tile.id, color)}
                    onRemove={() => setTiles(tiles.filter((item) => item.id !== tile.id))}
                    quantidadeFiltros={configFiltros.itens.filter((item) => item.nivel === "visual" && item.tile_id === tile.id).length}
                    onAbrirFiltros={() => {
                      setSelecionado(tile.id);
                      alternarPainelFiltros(true);
                      if (!painelAberto) alternarPainel();
                    }}
                    onCommentsChange={(comments) => setTiles(tiles.map((item) => (item.id === tile.id ? { ...item, comments } : item)))}
                    onSettingsChange={(visualizationSettings) => setTiles(tiles.map((item) => (item.id === tile.id ? { ...item, visualizationSettings } : item)))}
                    onRenomear={(title) => setTiles(tiles.map((item) => (item.id === tile.id ? { ...item, title } : item)))}
                  />
                  <div className="min-h-0 flex-1 overflow-hidden">
                    <TilePreview tile={tile} contexto={contextoDoTile(tile)} avisoPainel={avisoDoTile(tile)} avisoIgnora={ignoraDoTile(tile)} categoriaSelecionada={filtroCruzado && filtroCruzado.tileId === tile.id ? filtroCruzado.valor : undefined} onSelecionar={modoInteracoes ? undefined : (campo, valor, rotulo, granularidade, excluir) => selecionarCategoria(tile, campo, valor, rotulo, granularidade, excluir)} />
                  </div>
                </div>
              );
  }
  // Página fixa (estilo Power BI): cada card na sua posição em px, com camada própria.
  const slotDoVisualNovo =
    editorCorpo && slotNovoVisual ? (
      <div data-tile-id={ID_NOVO_VISUAL} className="flex h-full flex-col rounded-lg bg-white shadow-sm ring-1 ring-bp-primary/40 dark:bg-neutral-900">
        <div className="alca-arraste flex shrink-0 cursor-move items-center gap-1.5 rounded-t-lg bg-bp-primary-muted px-3 py-1 text-[11px] font-semibold text-bp-primary dark:bg-bp-primary/20" title="Arraste para mudar o lugar do visual novo">
          <GripVertical className="size-3.5" /> Visual novo — arraste para posicionar
        </div>
        <div className="min-h-0 flex-1">{editorCorpo}</div>
      </div>
    ) : null;
  const itensDaPagina: ItemPagina[] = [
    ...visibleTiles.map((tile) => ({ id: tile.id, caixa: caixasDaPagina.get(tile.id) ?? caixaDoTile(tile, disposicao.largura), z: camadas.get(tile.id) ?? 1, conteudo: cartaoDoCanvas(tile, true) })),
    ...(slotNaPagina && slotDoVisualNovo ? [{ id: ID_NOVO_VISUAL, caixa: slotNaPagina, z: visibleTiles.length + 1, conteudo: slotDoVisualNovo }] : []),
  ];
  return <div className={presentationMode ? "block" : `grid gap-4 ${painelAberto ? (painelFiltrosAberto && !painelDetalhes ? "xl:grid-cols-[minmax(0,1fr)_760px]" : "xl:grid-cols-[minmax(0,1fr)_480px]") : "xl:grid-cols-[minmax(0,1fr)_44px]"}`}>
    {!presentationMode && (
      <aside className={`print:hidden xl:order-last ${painelAberto ? "space-y-3 xl:sticky xl:top-0 xl:max-h-[calc(100vh-6rem)] xl:self-start xl:overflow-y-auto xl:pr-1" : "xl:self-start"}`}>
        {!painelAberto ? (
          <button type="button" onClick={alternarPainel} title="Mostrar painel de criação" className="flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white p-2 text-xs font-semibold text-neutral-600 shadow-sm hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 xl:min-h-[420px] xl:flex-col xl:justify-start xl:py-3">
            <PanelRightOpen className="size-4 shrink-0" />
          <span className="xl:[writing-mode:vertical-rl]">Visualizações · Dados · Indicadores</span>
          </button>
        ) : (<>
        <div className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-3 py-2 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <span className="text-xs font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">Criação</span>
            {!painelFiltrosAberto && (
              <button type="button" onClick={() => alternarPainelFiltros(true)} title="Mostrar o painel Filtros" className="ml-auto mr-1 flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-bp-primary hover:bg-bp-primary-muted">
                <Filter className="size-3.5" /> Filtros
              </button>
            )}
          <button type="button" onClick={alternarPainel} title="Recolher painel de criação" aria-label="Recolher painel de criação" className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-bp-primary dark:hover:bg-neutral-800"><PanelRightClose className="size-4" /></button>
        </div>
      {/* "Detalhes" do visual em construção abrem aqui na lateral (no lugar de Painel /
          Visualizações / Dados), sem cobrir o canvas: o gráfico continua à vista. */}
          {painelDetalhes ?? (<>
          <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 shadow-sm">
          <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Painel</h2>
          {/* Seletor em vez da lista de todos os painéis na lateral — o desenvolvedor
              trabalha um painel por vez, com os metadados dele. */}
          <select
            value={dashboardId == null ? "" : String(dashboardId)}
            onChange={(event) => {
              const painel = dashboards.find((item) => String(item.id) === event.target.value);
              if (painel) onOpen(painel);
            }}
            className="mt-3 w-full rounded-lg border border-neutral-200 bg-white px-2 py-2 text-sm outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          >
            {dashboardId == null && <option value="">Novo painel (ainda não salvo)</option>}
            {dashboards.map((item) => (
              <option key={item.id} value={String(item.id)}>
                #{item.id} · {item.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onNewDashboard}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-bp-primary/40 bg-bp-primary-muted px-3 py-2 text-xs font-semibold text-bp-primary hover:border-bp-primary"
          >
            <Plus className="size-3.5" /> Novo painel
          </button>
        </section>
          {/* Visualizações + Dados lado a lado, estilo Power BI. */}
          <div className={"grid items-start gap-2 " + (painelFiltrosAberto ? "grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)]" : "grid-cols-2")}>
            {painelFiltrosAberto && (
              <PainelFiltros
                config={configFiltros}
                onChange={setConfigFiltros}
                datasets={datasets}
                metadados={metadados}
                secao={activeSection}
                card={tileSelecionado ? { id: tileSelecionado.id, titulo: tileSelecionado.title, dataset: indicadorSelecionado ? String(indicadorSelecionado.dataset_id) : undefined, filtrosIndicador: indicadorSelecionado?.filters ?? [] } : null}
                buscarValores={buscarValoresDoCampo}
                onFechar={() => alternarPainelFiltros(false)}
                visuais={tiles.map((tile) => ({ id: tile.id, titulo: tile.title, secao: tile.section || "Geral" }))}
              />
            )}
            <PainelVisualizacoes
              tile={tileSelecionado}
              fonte={fonteSelecionada}
              valores={valoresSelecionados}
              onChange={(patch) => {
                if (!tileSelecionado) return;
                setTiles(tiles.map((tile) => (tile.id === tileSelecionado.id ? { ...tile, ...patch } : tile)));
              }}
              onAplicarDadosATodos={(dados) => setTiles(tiles.map((tile) => ({ ...tile, dados: { ...dados } })))}
              totalVisuais={tiles.length}
              onLimparSelecao={() => setSelecionado(null)}
              onNovoVisual={(type, orientation) => onNovoIndicadorDaFonte(metadados[0] ?? "", type, orientation)}
              onEditarIndicador={indicadorSelecionado ? () => onEditarIndicador(indicadorSelecionado) : undefined}
            construcao={construcao}
            />
            <PainelDados
              key={metadados.join("|")}
              datasets={datasets}
              metadados={metadados}
              onEditar={onOpenMetadados}
                onNovoIndicador={(datasetId) => onNovoIndicadorDaFonte(datasetId)}
              marcados={marcados}
              onMarcar={onMarcarCampo}
              onAlterarCampo={onAlterarCampo}
              />
          </div>
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 shadow-sm">
        <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Meus indicadores</h2>
        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">Só os indicadores dos metadados deste painel. Clique no nome pra adicionar à seção "{activeSection}" — depois clique no card pra personalizar o gráfico.</p>
        <div className="mt-3 space-y-2">
          {metadados.length === 0 ? (
              <div className="rounded-lg border border-dashed border-neutral-200 dark:border-neutral-800 p-3 text-center text-xs text-neutral-500 dark:text-neutral-400">
                Este painel ainda não tem metadados.
                <button type="button" onClick={onOpenMetadados} className="mt-2 block w-full font-semibold text-bp-primary hover:underline">
                  Escolher metadados
                </button>
              </div>
            ) : indicadoresDoPainel.length === 0 ? (
              <p className="rounded-lg border border-dashed border-neutral-200 dark:border-neutral-800 p-3 text-center text-xs text-neutral-400 dark:text-neutral-500">Nenhum indicador destes metadados ainda — use "Novo indicador".</p>
            ) : null}
          {indicadoresDoPainel.map((indicator) => (
            <IndicatorRow key={indicator.id} indicator={indicator} onAdd={() => addIndicator(indicator)} onDuplicate={() => onDuplicate(indicator)} onPublish={(justification) => onPublish(indicator, justification)} publishing={publishingId === indicator.id} />
          ))}
        </div>
        {publishErrorMessage && <p className="mt-2 text-[11px] text-red-600 dark:text-red-400">Não foi possível publicar: {publishErrorMessage}</p>}
      </section>
          </>)}
        </>)}
      </aside>
    )}
    <section className="flex flex-col overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800 p-4">
        {dashboardId != null && !presentationMode && <span className="font-mono text-sm font-medium text-neutral-400" title="Código do painel (use na busca)">#{dashboardId}</span>}
        {presentationMode ? <span className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">{dashboardName}</span> : <input value={dashboardName} title={dashboardName} aria-label="Nome do painel" onChange={(event) => setDashboardName(event.target.value)} className="min-w-64 max-w-full flex-1 basis-[28rem] truncate border-0 bg-transparent text-lg font-semibold text-neutral-900 dark:text-neutral-100 outline-none" />}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!presentationMode && alteracoesPendentes && !saving && (
            <span role="status" className="print:hidden flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-amber-700 dark:text-amber-300">
              <span className="size-2 rounded-full bg-amber-500" aria-hidden /> Alterações não salvas
            </span>
          )}
          {!presentationMode && saved && !saving && !alteracoesPendentes && <span className="text-xs font-medium text-bp-green-dark">Alterações salvas</span>}
          {!presentationMode && error && <span className="text-xs text-red-600 dark:text-red-400">Falha ao salvar</span>}
          {!presentationMode && (
            <button type="button" title="Exportar como PDF (imprimir)" onClick={exportarPdf} className="print:hidden flex items-center gap-2 rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-sm font-semibold text-neutral-600 dark:text-neutral-300 hover:border-bp-primary/40 hover:text-bp-primary">
              <FileDown className="size-4" /> Exportar PDF
            </button>
          )}
          {!presentationMode && (
            <button
              type="button"
              title="Editar interações (como no Power BI): escolha um filtro da barra ou um visual de origem e marque, em cada visual, Filtrar ou Nenhum"
              onClick={() => setModoInteracoes((atual) => !atual)}
              className={"print:hidden flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold " + (modoInteracoes ? "border-bp-primary bg-bp-primary-muted text-bp-primary" : "border-neutral-200 text-neutral-600 hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-800 dark:text-neutral-300")}
            >
              <IconeInteracoes className="size-4" /> {modoInteracoes ? "Concluir interações" : "Editar interações"}
            </button>
          )}
          <button type="button" title="Atualizar todos os visuais do painel (ignora o cache)" onClick={() => atualizarTodosOsVisuais("studio")} className="print:hidden flex items-center gap-2 rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-sm font-semibold text-neutral-600 dark:text-neutral-300 hover:border-bp-primary/40 hover:text-bp-primary">
            <RefreshCw className="size-4" /> Atualizar tudo
          </button>
          {!presentationMode && <DisposicaoBotao valor={disposicao} onChange={onDisposicaoChange} />}
          <button type="button" title={presentationMode ? "Sair da apresentação" : "Modo apresentação"} onClick={() => (presentationMode ? sairDaApresentacao() : entrarNaApresentacao())} className="print:hidden flex items-center gap-2 rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-sm font-semibold text-neutral-600 dark:text-neutral-300 hover:border-bp-primary/40 hover:text-bp-primary">
            {presentationMode ? <Minimize2 className="size-4" /> : <Presentation className="size-4" />}
            {presentationMode ? "Sair" : "Apresentação"}
          </button>
          {!presentationMode && <button type="button" disabled={!dashboardName.trim() || saving} onClick={onSave} className="print:hidden flex items-center gap-2 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50">{saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}Salvar painel</button>}
        </div>
      </div>
      {!presentationMode && dashboardId != null && (
        <DashboardShareBar
          dashboardStatus={dashboardStatus}
          onPublish={onPublishDashboard}
          publishing={publishingDashboard}
          publishError={publishDashboardError}
          shareToken={shareToken}
          onShare={onShare}
          sharing={sharing}
          onRevokeShare={onRevokeShare}
          collaborators={collaborators}
          onInviteCollaborator={onInviteCollaborator}
          inviting={inviting}
          inviteError={inviteError}
          onRemoveCollaborator={onRemoveCollaborator}
          schedule={schedule}
          onSaveSchedule={onSaveSchedule}
          savingSchedule={savingSchedule}
        />
      )}
      <BarraFiltros
          filtros={filtrosDaBarra}
          onMudar={presentationMode ? visualizador.escolher : mudarPadrao}
          buscarValores={(filtro) => buscarValoresDoCampo(filtro)}
          historico={presentationMode ? visualizador : undefined}
          extras={presentationMode ? visualizador.extras : []}
          onExtras={presentationMode ? visualizador.mudarExtras : undefined}
          camposExtras={camposExtras}
          permitirExtras={presentationMode && configFiltros.permitir_extras}
          buscarValoresExtra={(extra) => buscarValoresDoCampo(extra)}
          cruzado={
            filtroCruzado && filtroCruzado.valor != null
              ? { tile_id: filtroCruzado.tileId, dataset: filtroCruzado.dataset, campo: filtroCruzado.campo, valor: filtroCruzado.valor, granularidade: filtroCruzado.granularidade, excluir: filtroCruzado.excluir, campoRotulo: rotuloFiltroCruzado, rotulo: filtroCruzado.rotulo }
              : null
          }
          onLimparCruzado={() => setFiltroCruzado(null)}
          onSelecionarChip={modoInteracoes ? (id) => setOrigemInteracao({ tipo: "chip", id }) : undefined}
          chipSelecionado={origemInteracao?.tipo === "chip" ? origemInteracao.id : null}
          onReordenar={presentationMode ? undefined : (ids) => setConfigFiltros({ ...configFiltros, barra: ids })}
          rotulo={presentationMode ? undefined : "Padrões do painel"}
          vazio={presentationMode ? undefined : "Nenhum filtro visível na barra — use o painel Filtros (arraste campos de Dados)."}
        />
        {modoInteracoes && !presentationMode && (
          <div className="print:hidden flex flex-wrap items-center gap-2 border-b border-bp-primary/30 bg-bp-primary-muted px-4 py-2 text-xs text-bp-primary">
            <IconeInteracoes className="size-3.5 shrink-0" />
            {origemInteracao ? (
              <span>
                Origem: <b>{rotuloOrigemInteracao}</b>
                {origemInteracao.tipo === "visual" ? " (filtro cruzado)" : " (filtro da barra)"}. Em cada visual, clique em <b>Filtrar</b> ou <b>Nenhum</b>.
              </span>
            ) : (
              <span>Clique num filtro da barra ou num visual (origem do filtro cruzado) e marque, em cada visual, se ele é filtrado.</span>
            )}
            <button type="button" onClick={() => setModoInteracoes(false)} className="ml-auto rounded-md px-2 py-0.5 font-semibold hover:bg-white/60 dark:hover:bg-neutral-800">
              Concluir
            </button>
          </div>
        )}
        {editorVisivel && (
        <div id="editor-indicador" className="bg-neutral-50/70 px-4 pt-4 dark:bg-neutral-900/50">
          {editorCabecalho}
        </div>
      )}
      <div
        ref={canvasRef}
        className={"min-h-[600px] flex-1 bg-neutral-50/70 dark:bg-neutral-900/50 p-4" }
        // Clique no espaço vazio do canvas tira a seleção (como no Power BI): aí o
        // painel Visualizações volta a criar um visual novo em vez de trocar o atual.
        onClick={(evento) => {
          const alvo = evento.target as HTMLElement;
          if (presentationMode || !canvasEl?.contains(alvo)) return;
          if (!alvo.closest("[data-tile-id]")) setSelecionado(null);
        }}
      >
        {visibleTiles.length === 0 && !editorCorpo ? (
          <div className="grid min-h-[520px] place-items-center rounded-xl border-2 border-dashed border-neutral-200 dark:border-neutral-800 bg-white/60 dark:bg-neutral-900/40 text-center">
            <div><LayoutDashboard className="mx-auto mb-3 size-10 text-neutral-300 dark:text-neutral-600" /><p className="font-medium text-neutral-700 dark:text-neutral-300">{tiles.length === 0 ? "Seu canvas está vazio" : `Nada na seção "${activeSection}" ainda`}</p><p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Crie um indicador e ele aparecerá aqui.</p></div>
          </div>
        ) : canvasMounted ? (
          <PaginaDisposicao disposicao={disposicao} escala={escala} ativo={paginaFixa} mostrarInfo={!presentationMode} alturaDesenho={paginaFixa ? alturaPagina : undefined}>
          {paginaFixa ? (
            presentationMode ? (
              <PaginaFixaEstatica largura={disposicao.largura} alturaDesenho={alturaPagina} itens={itensDaPagina} />
            ) : (
              <CanvasPaginaFixa
                largura={disposicao.largura}
                altura={disposicao.altura}
                alturaDesenho={alturaPagina}
                escala={escala}
                itens={itensDaPagina}
                selecionado={selecionado}
                onSelecionar={(id) => {
                  if (!modoInteracoes && id !== ID_NOVO_VISUAL) setSelecionado(id);
                }}
                onMudar={moverNaPagina}
                grade={disposicao.grade ?? GRADE_PADRAO}
              />
            )
          ) : (
          <GridLayout
            // Ligar/desligar "Compactar verticalmente" remonta o grid, que já nasce compactado.
            key={versaoGrid + (compactar ? "-compacto" : "")}
            innerRef={gridRef}
            className="studio-grid"
            width={paginaFixa ? disposicao.largura : canvasWidth}
            layout={empilhar ? empilharLayout(layoutDoCanvas) : layoutDoCanvas}
            gridConfig={{ cols: COLUNAS_GRID, rowHeight: 36, margin: [16, 16], maxRows: maxLinhas }}
            positionStrategy={estrategiaEscala}
            style={paginaFixa ? { minHeight: disposicao.altura } : undefined}
            // Arrasta só pela alça (cabeçalho do card / faixa do visual novo), como no
            // Power BI: assim clicar no gráfico (filtro cruzado) ou selecionar texto
            // nunca vira arraste. Botões, campos e popovers (.no-drag) nunca arrastam.
            dragConfig={{ enabled: !presentationMode, handle: ".alca-arraste", cancel: TILE_DRAG_CANCEL, bounded: paginaFixa }}
            resizeConfig={{ enabled: !presentationMode }}
            compactor={compactador}
            onDragStart={iniciarArraste}
            onDrag={duranteArraste}
            onDragStop={terminarArraste}
            onResizeStart={iniciarArraste}
            onResize={duranteArraste}
            onResizeStop={terminarArraste}
            onLayoutChange={empilhar ? undefined : handleLayoutChange}
          >
            {editorCorpo && slotNovoVisual && (
              <div key={ID_NOVO_VISUAL} data-tile-id={ID_NOVO_VISUAL} className="flex h-full flex-col">
                <div
                  className="alca-arraste flex shrink-0 items-center gap-1.5 rounded-t-lg bg-bp-primary-muted px-3 py-1 text-[11px] font-semibold text-bp-primary dark:bg-bp-primary/20"
                  title="Arraste por aqui para mudar o lugar do visual novo"
                >
                  <GripVertical className="size-3.5" /> Visual novo — arraste por aqui
                </div>
                <div className="min-h-0 flex-1">{editorCorpo}</div>
              </div>
            )}
                {visibleTiles.map((tile) => cartaoDoCanvas(tile, false))}
          </GridLayout>
          )}
          </PaginaDisposicao>
        ) : null}
      </div>
      <BarraSecoes
        secoes={secoes}
        ativa={activeSection}
        contagem={contarCards(tiles)}
        editavel={!presentationMode}
        publicado={dashboardStatus === "published"}
        onAtivar={setActiveSection}
        onCriar={criarNovaSecao}
        onRenomear={renomearUmaSecao}
        onDuplicar={duplicarUmaSecao}
        onMover={(nome, destino) => aplicarSecoes(moverSecao(estadoSecoes(), nome, destino))}
        onExcluir={excluirUmaSecao}
      />
    </section>
    {relatorioPdf && dashboardId != null && <RelatorioPdfDoPainel dashboardId={dashboardId} onFechar={fecharRelatorioPdf} />}
  </div>;
}

/** "Editar interações": selo no canto do visual — Origem, Filtrar ou Nenhum (clique alterna). */
/** Apresentação: ícone pequeno no canto do card quando o visual deu erro ou está com
 * dados desatualizados (mais que o dobro do intervalo de recarga). Detalhe no tooltip. */
function SituacaoDoCard({ tileId }: { tileId: string }) {
  const situacao = useSituacaoVisual(tileId);
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const relogio = window.setInterval(() => setAgora(Date.now()), 30_000);
    return () => window.clearInterval(relogio);
  }, []);
  if (situacao?.erro) {
    return (
      <span title={"Erro ao carregar este visual: " + situacao.erro} aria-label="Erro ao carregar este visual" className="shrink-0 text-red-500">
        <AlertTriangle className="size-3" />
      </span>
    );
  }
  if (situacao?.em && estaDesatualizado(situacao, agora)) {
    return (
      <span title={"Dados desatualizados — lidos em " + situacao.em.toLocaleString("pt-BR")} aria-label="Dados desatualizados" className="shrink-0 text-amber-500">
        <Clock3 className="size-3" />
      </span>
    );
  }
  return null;
}

function SeloInteracao({ origem, filtrando, onAlternar }: { origem: boolean; filtrando: boolean | null; onAlternar: () => void }) {
  if (origem) {
    return <span className="no-drag pointer-events-none absolute right-2 top-2 z-30 rounded-full bg-bp-primary px-2 py-0.5 text-[10px] font-semibold text-white shadow">Origem</span>;
  }
  if (filtrando === null) return null;
  return (
    <button
      type="button"
      onClick={(evento) => {
        evento.stopPropagation();
        onAlternar();
      }}
      title={filtrando ? "Filtrar: este visual é filtrado pela origem (clique para Nenhum)" : "Nenhum: este visual ignora a origem (clique para Filtrar)"}
      className={
        "no-drag absolute right-2 top-2 z-30 flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold shadow-sm " +
        (filtrando ? "border-bp-primary bg-bp-primary-muted text-bp-primary" : "border-neutral-300 bg-white text-neutral-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-300")
      }
    >
      {filtrando ? <IconeFiltrar className="size-3" /> : <IconeNenhum className="size-3" />}
      {filtrando ? "Filtrar" : "Nenhum"}
    </button>
  );
}

/** Elementos dentro do card que nunca iniciam arrasto: controles e popovers. */
const TILE_DRAG_CANCEL = ".no-drag, button, input, textarea, select, a, [contenteditable='true'], .react-resizable-handle";

/** Cabeçalho do card no canvas: título e o toolbar de ações (renomear, filtro,
 * comentários, ajustes, duplicar, cor, remover). O toolbar flutua FORA do card,
 * acima da borda superior (estilo Power BI), pra não cobrir o título nem a área
 * de arrastar — aparece no hover ou com o card selecionado e some durante o
 * arrasto/redimensionamento. O filtro deste card fica aqui — não em
 * `TilePreview` — porque só o cabeçalho tem espaço/contexto pra um popover sem
 * atrapalhar o gráfico abaixo. */
function TileHeaderBar({ tile, presentationMode, ativo, camadas, onDuplicate, onSetColor, onRemove, quantidadeFiltros, onAbrirFiltros, onCommentsChange, onSettingsChange, onRenomear }: {
  tile: DashboardTile;
  presentationMode: boolean;
  /** Card selecionado no canvas — mantém o toolbar visível sem precisar do hover. */
  ativo: boolean;
  onDuplicate: () => void;
  onSetColor: (color: string | undefined) => void;
  onRemove: () => void;
  /** Filtros deste visual (painel lateral Filtros). */
  quantidadeFiltros: number;
  onAbrirFiltros: () => void;
  onCommentsChange: (comments: TileComment[]) => void;
  onSettingsChange: (settings: IndicatorDraft["visualizationSettings"]) => void;
  onRenomear: (titulo: string) => void;
  /** Página fixa: "Trazer para frente" / "Enviar para trás" (camada salva no layout). */
  camadas?: { frente: () => void; tras: () => void };
}) {
  const { usuario } = useAuth();
  // Nome do card sendo editado direto no cabeçalho (lápis ou dois cliques no título).
  const [renomeando, setRenomeando] = useState(false);
  const [ajustesOpen, setAjustesOpen] = useState(false);
  const temAjustes = tile.visualization === "bar" || tile.visualization === "line" || tile.visualization === "donut";

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [draftComment, setDraftComment] = useState("");
  const colorPickerRef = useRef<HTMLDivElement>(null);
  // Popover flutuante agora (antes empurrava o gráfico do card pra baixo, cobrindo
  // o indicador) — sem um jeito de clicar fora pra fechar, ele ficava aberto por
  // cima do conteúdo até alguém achar o ícone de novo, que pode nem estar visível
  // (o toolbar do header só aparece no hover do card).
  useEffect(() => {
    if (!colorOpen && !ajustesOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (colorPickerRef.current && !colorPickerRef.current.contains(event.target as Node)) {
        setColorOpen(false);
        setAjustesOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [colorOpen, ajustesOpen]);
  const comments = tile.comments ?? [];
  const activeCount = quantidadeFiltros;
  function addComment() {
    if (!draftComment.trim()) return;
    onCommentsChange([...comments, { id: generateId(), author: usuario?.nome ?? usuario?.cd_usuario ?? "Alguém", text: draftComment.trim(), created_at: new Date().toISOString() }]);
    setDraftComment("");
  }
  function removeComment(id: string) {
    onCommentsChange(comments.filter((item) => item.id !== id));
  }
  return (
    <>
      <div ref={colorPickerRef} className={"relative flex items-center gap-2" + (presentationMode ? "" : " alca-arraste")} style={{ marginBottom: espacoConteudo(tile) }}>
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {/* Alça: o card arrasta só pelo cabeçalho (ver dragConfig.handle). */}
          {!presentationMode && <GripVertical aria-hidden="true" className="size-4 shrink-0 text-neutral-300 dark:text-neutral-600" />}
          <CabecalhoCard tile={tile} onRenomear={presentationMode ? undefined : onRenomear} renomeando={renomeando} onRenomeando={setRenomeando} />
          {/* Mesma largura da alça à direita: título centralizado fica no meio do card de verdade. */}
          {!presentationMode && <span aria-hidden="true" className="size-4 shrink-0" />}
        </div>
        {/* Toolbar fora do card, logo acima da borda superior: não cobre título nem
            área de arrastar. O pb-2 transparente faz a "ponte" entre o card e o
            toolbar, pra o hover não cair no vão. Some enquanto o card é arrastado
            ou redimensionado (classes que o react-grid-layout põe no item). */}
        {!presentationMode && (
          <div className={`no-drag absolute bottom-full right-0 z-30 mb-3 pb-2 transition-opacity print:hidden [.react-draggable-dragging_&]:pointer-events-none [.react-draggable-dragging_&]:opacity-0 [.resizing_&]:pointer-events-none [.resizing_&]:opacity-0 ${ativo || commentsOpen || colorOpen || ajustesOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100"}`}>
          <div className="flex cursor-default items-center gap-0.5 rounded-lg bg-white px-0.5 shadow-md ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-700">
            <button type="button" title="Renomear (ou dois cliques no título)" onClick={() => setRenomeando(true)} className="rounded p-1.5 text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-bp-primary"><Pencil className="size-3.5" /></button>
            <button type="button" title="Filtros deste visual (painel Filtros)" onClick={onAbrirFiltros} className={`relative rounded p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-bp-primary ${activeCount > 0 ? "text-bp-primary" : "text-neutral-400 dark:text-neutral-500"}`}>
              <Filter className="size-3.5" />
              {activeCount > 0 && <span className="absolute -right-1 -top-1 flex size-3.5 items-center justify-center rounded-full bg-bp-primary text-[9px] font-bold text-white">{activeCount}</span>}
            </button>
            <button type="button" title="Comentários" onClick={() => setCommentsOpen((current) => !current)} className={`relative rounded p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-bp-primary ${commentsOpen || comments.length > 0 ? "text-bp-primary" : "text-neutral-400 dark:text-neutral-500"}`}>
              <MessageSquare className="size-3.5" />
              {comments.length > 0 && <span className="absolute -right-1 -top-1 flex size-3.5 items-center justify-center rounded-full bg-bp-primary text-[9px] font-bold text-white">{comments.length}</span>}
            </button>
            {temAjustes && (
              <button type="button" title="Ajustes do gráfico (quantidade, ordem, legenda, rolagem…)" onClick={() => { setAjustesOpen((current) => !current); setColorOpen(false); }} className={`rounded p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-bp-primary ${ajustesOpen ? "text-bp-primary" : "text-neutral-400 dark:text-neutral-500"}`}><SlidersHorizontal className="size-3.5" /></button>
            )}
            {camadas && (
              <>
                <button type="button" title="Trazer para frente" aria-label="Trazer para frente" onClick={camadas.frente} className="rounded p-1.5 text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-bp-primary"><BringToFront className="size-3.5" /></button>
                <button type="button" title="Enviar para trás" aria-label="Enviar para trás" onClick={camadas.tras} className="rounded p-1.5 text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-bp-primary"><SendToBack className="size-3.5" /></button>
              </>
            )}
            <button type="button" title="Duplicar" onClick={onDuplicate} className="rounded p-1.5 text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-bp-primary"><Copy className="size-3.5" /></button>
            <button type="button" title="Cor" onClick={() => { setColorOpen((current) => !current); setAjustesOpen(false); }} className={`rounded p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-bp-primary ${colorOpen ? "text-bp-primary" : "text-neutral-400 dark:text-neutral-500"}`}><Palette className="size-3.5" /></button>
            <button type="button" title="Remover" onClick={onRemove} className="rounded p-1.5 text-neutral-400 dark:text-neutral-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400"><X className="size-3.5" /></button>
          </div>
          </div>
        )}
        {ajustesOpen && temAjustes && !presentationMode && (
          <div className="no-drag absolute right-0 top-full z-30 mt-2 w-80 max-w-[90vw] cursor-default rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-3 shadow-lg">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Ajustes deste card</p>
            <AjustesGraficoPanel tipo={tile.visualization} settings={tile.visualizationSettings ?? defaultVisualizationSettings()} onChange={onSettingsChange} compact chaveCategorias={tile.id} semCorBase />
          </div>
        )}
        {colorOpen && !presentationMode && (
          <div className="no-drag absolute right-0 top-full z-30 mt-2 w-64 cursor-default space-y-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-2.5 shadow-lg">
            <HexColorPicker
              color={tile.color ?? "#1a707e"}
              onChange={(hex) => onSetColor(hex)}
              style={{ width: "100%", height: 140 }}
            />
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 font-mono text-[11px] text-neutral-400 dark:text-neutral-500">#</span>
              <HexColorInput
                color={tile.color ?? "#1a707e"}
                onChange={(hex) => onSetColor(hex)}
                className="w-0 min-w-0 flex-1 rounded border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-1.5 py-1 font-mono text-[11px] uppercase outline-none focus:border-bp-primary"
              />
              <button
                type="button"
                onClick={() => {
                  onSetColor(undefined);
                  setColorOpen(false);
                }}
                className="shrink-0 rounded border border-neutral-200 dark:border-neutral-700 px-1.5 py-1 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 hover:border-bp-primary/40 hover:text-bp-primary"
              >
                Padrão
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {TILE_COLOR_PRESETS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  onClick={() => {
                    onSetColor(hex);
                    setColorOpen(false);
                  }}
                  style={{ background: hex }}
                  className={`size-5 rounded-full ${tile.color?.toLowerCase() === hex ? "ring-2 ring-offset-2 ring-bp-primary dark:ring-offset-neutral-800" : ""}`}
                />
              ))}
            </div>
          </div>
        )}
      </div>
      {commentsOpen && !presentationMode && (
        <div className="no-drag mb-3 cursor-default space-y-2 rounded-lg bg-neutral-50 dark:bg-neutral-800 p-2">
          {comments.length === 0 && <p className="text-[11px] text-neutral-400 dark:text-neutral-500">Nenhum comentário ainda.</p>}
          {comments.map((item) => (
            <div key={item.id} className="rounded-md bg-white dark:bg-neutral-900 p-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">{item.author}</span>
                <button type="button" onClick={() => removeComment(item.id)} className="text-neutral-400 dark:text-neutral-500 hover:text-red-600 dark:hover:text-red-400"><X className="size-3" /></button>
              </div>
              <p className="mt-0.5 text-[11px] leading-4 text-neutral-600 dark:text-neutral-400">{item.text}</p>
            </div>
          ))}
          <div className="flex items-center gap-1">
            <input value={draftComment} onChange={(event) => setDraftComment(event.target.value)} onKeyDown={(event) => event.key === "Enter" && addComment()} placeholder="Escrever um comentário…" className="w-0 min-w-0 flex-1 rounded border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-1.5 py-1 text-[11px] outline-none focus:border-bp-primary" />
            <button type="button" onClick={addComment} disabled={!draftComment.trim()} className="shrink-0 rounded p-1 text-bp-primary hover:bg-bp-primary-muted disabled:opacity-40"><Send className="size-3.5" /></button>
          </div>
        </div>
      )}
    </>
  );
}

/** Uma linha de "Meus indicadores": nome, status, ações (duplicar/publicar) e um
 * expansor com a documentação de governança + histórico de mudanças — sem isso a
 * documentação capturada no builder ficava invisível depois de salva. */
function IndicatorRow({ indicator, onAdd, onDuplicate, onPublish, publishing }: {
  indicator: IndicatorSummary;
  onAdd: () => void;
  onDuplicate: () => void;
  onPublish: (justification: string) => void;
  publishing: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const historyQuery = useQuery({
    queryKey: ["studio", "indicator-history", indicator.id],
    queryFn: () => apiFetch<unknown>(`/studio/indicators/${indicator.id}/history`).then(normalizeChangeLog),
    enabled: expanded,
  });

  function handlePublish() {
    const justification = window.prompt(
      "Justificativa da aprovação/publicação (fica registrada no histórico do indicador):",
      "",
    );
    if (justification === null) return;
    onPublish(justification);
  }

  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-2.5 text-xs hover:border-bp-primary/40">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onAdd} className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-bp-primary">
          <Plus className="size-4 shrink-0 text-bp-primary" />
          <span className="truncate font-medium">{indicator.name}</span>
        </button>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${indicator.status === "published" ? "bg-bp-green-muted text-bp-green-dark" : "bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400"}`}>
          {indicator.status === "published" ? "Publicado" : "Rascunho"}
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-3 pl-6">
        <button type="button" onClick={onDuplicate} className="inline-flex items-center gap-1 font-medium text-neutral-500 dark:text-neutral-400 hover:text-bp-primary hover:underline">
          <Copy className="size-3" /> Duplicar
        </button>
        {indicator.status !== "published" && (
          <button type="button" disabled={publishing} onClick={handlePublish} className="inline-flex items-center gap-1 font-medium text-bp-primary hover:underline disabled:opacity-50">
            <Check className="size-3" /> Publicar
          </button>
        )}
        <button type="button" onClick={() => setExpanded((current) => !current)} className="inline-flex items-center gap-1 font-medium text-neutral-500 dark:text-neutral-400 hover:text-bp-primary hover:underline">
          <FileText className="size-3" /> {expanded ? "Ocultar documentação" : "Ver documentação"}
        </button>
      </div>
      {expanded && (
        <div className="mt-2 space-y-2 rounded-md bg-neutral-50 dark:bg-neutral-800 p-2.5 pl-6">
          {indicator.objective || indicator.formula_description ? (
            <>
              {indicator.objective && <p><span className="font-semibold text-neutral-600 dark:text-neutral-400">Objetivo: </span><span className="text-neutral-600 dark:text-neutral-400">{indicator.objective}</span></p>}
              {indicator.formula_description && <p><span className="font-semibold text-neutral-600 dark:text-neutral-400">Memória de cálculo: </span><span className="text-neutral-600 dark:text-neutral-400">{indicator.formula_description}</span></p>}
              {indicator.business_owner && <p><span className="font-semibold text-neutral-600 dark:text-neutral-400">Responsável de negócio: </span><span className="text-neutral-600 dark:text-neutral-400">{indicator.business_owner}</span></p>}
              {indicator.known_limitations && <p><span className="font-semibold text-neutral-600 dark:text-neutral-400">Limitações: </span><span className="text-neutral-600 dark:text-neutral-400">{indicator.known_limitations}</span></p>}
            </>
          ) : (
            <p className="italic text-neutral-400 dark:text-neutral-500">Sem objetivo/memória de cálculo registrados ainda — necessário pra aprovar/publicar.</p>
          )}
          <div className="border-t border-neutral-200 dark:border-neutral-800 pt-2">
            <p className="mb-1 flex items-center gap-1 font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400"><History className="size-3" /> Histórico</p>
            {historyQuery.isLoading && <p className="text-neutral-400 dark:text-neutral-500">Carregando…</p>}
            {historyQuery.data?.length === 0 && <p className="text-neutral-400 dark:text-neutral-500">Sem mudanças registradas.</p>}
            {historyQuery.data?.map((entry) => (
              <p key={entry.id} className="text-neutral-500 dark:text-neutral-400">
                {new Date(entry.changed_at).toLocaleString("pt-BR")} — <span className="font-medium">{entry.changed_by}</span>{" "}
                {entry.previous_status && entry.new_status ? `(${entry.previous_status} → ${entry.new_status})` : entry.change_type}
                {entry.justification ? `: ${entry.justification}` : ""}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Publicar (torna o painel elegível pro link público) e gerar/revogar o link
 * só-leitura sem login — ver rota pública `/painel-publico/:token`. Publicar um
 * painel segue a mesma regra de governança dos indicadores (só Admin/Governança). */
function DashboardShareBar({
  dashboardStatus,
  onPublish,
  publishing,
  publishError,
  shareToken,
  onShare,
  sharing,
  onRevokeShare,
}: {
  dashboardStatus: string;
  onPublish: () => void;
  publishing: boolean;
  publishError: boolean;
  shareToken: string | null;
  onShare: () => void;
  sharing: boolean;
  onRevokeShare: () => void;
  collaborators: DashboardCollaborator[];
  onInviteCollaborator: (cdUsuario: string) => void;
  inviting: boolean;
  inviteError?: string;
  onRemoveCollaborator: (cdUsuario: string) => void;
  schedule: DashboardSchedule | null;
  onSaveSchedule: (schedule: { enabled: boolean; frequency: "weekly" | "monthly"; recipients: string[] }) => void;
  savingSchedule: boolean;
}) {
  const [copiado, setCopiado] = useState(false);
  const publicado = dashboardStatus === "published";
  const link = shareToken ? `${window.location.origin}/painel-publico/${shareToken}` : null;
  return (
    <div className="border-b border-neutral-100 dark:border-neutral-800">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-xs">
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${publicado ? "bg-bp-green-muted text-bp-green-dark" : "bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400"}`}>
          {publicado ? "Publicado" : "Rascunho"}
        </span>
        {!publicado && (
          <button type="button" disabled={publishing} onClick={onPublish} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 dark:border-neutral-800 px-2 py-1 font-semibold text-bp-primary hover:border-bp-primary/40 disabled:opacity-50">
            <Check className="size-3" /> Publicar painel
          </button>
        )}
        {publishError && <span className="text-red-600 dark:text-red-400">Só Administração ou Governança pode publicar.</span>}
        {publicado && !link && (
          <button type="button" disabled={sharing} onClick={onShare} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 dark:border-neutral-800 px-2 py-1 font-semibold text-bp-primary hover:border-bp-primary/40 disabled:opacity-50">
            <Share2 className="size-3" /> Gerar link público (sem login)
          </button>
        )}
        {publicado && link && (
          <>
            <input readOnly value={link} onFocus={(e) => e.target.select()} className="w-64 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800 px-2 py-1 text-neutral-600 dark:text-neutral-400" />
            <button
              type="button"
              onClick={() => {
                void copiarTexto(link).then((ok) => {
                  if (!ok) return;
                  setCopiado(true);
                  setTimeout(() => setCopiado(false), 2000);
                });
              }}
              className="rounded-md border border-neutral-200 dark:border-neutral-800 px-2 py-1 font-semibold text-neutral-600 dark:text-neutral-400 hover:border-bp-primary/40 hover:text-bp-primary"
            >
              {copiado ? "Copiado!" : "Copiar"}
            </button>
            <button type="button" onClick={onRevokeShare} className="text-neutral-500 dark:text-neutral-400 underline hover:text-red-600 dark:hover:text-red-400">Revogar link</button>
          </>
        )}
        {!publicado && !publishError && (
          <span className="text-neutral-400 dark:text-neutral-500">Publique o painel pra poder gerar um link público.</span>
        )}
      </div>
    </div>
  );
}

function TilePreview({ tile, contexto, avisoPainel, avisoIgnora, onSelecionar, categoriaSelecionada, apresentacao = false }: { apresentacao?: boolean; tile: DashboardTile; contexto: Record<string, unknown>; avisoPainel?: string | null; avisoIgnora?: string | null; onSelecionar?: (campo: string, valor: string | number | null, rotulo: string, granularidade?: Granularidade, excluir?: (string | number)[]) => void; categoriaSelecionada?: string | number | null }) {
  // Cartão com Eixo e cartão "Total" ligado: o total geral vem na mesma consulta.
  // Barra/rosca: total geral também (base do "Outros" calculado no banco).
  const configTile = tile.visualizationSettings ?? defaultVisualizationSettings();
  const comTotal = pedeTotal(tile.visualization, configTile);
  const ordemMedida = ordemDaMedida(tile.visualization, configTile);
  const limiteItens = limiteDoVisual(tile.visualization, configTile);
  // Drill (subir/descer nível de data) neste card: vale só nesta visualização.
  const [drill, setDrill] = useState<Record<string, Granularidade>>({});
  // Aba "Dados" do visual: quando carregar (imediato / visível / clique), recarga e cache.
  const caixa = useRef<HTMLDivElement>(null);
  const forcar = useForcar();
  const [recargaMinima, setRecargaMinima] = useState(RECARGA_MINIMA_S);
  const carga = useCarregamentoVisual({ dados: tile.dados, recargaMinimaS: recargaMinima, ref: caixa });
  const cacheVisual = tile.dados?.cache ?? null;
  const previewQuery = useQuery({
    queryKey: ["studio", "tile-preview", tile.indicator_id, contexto, comTotal, ordemMedida, limiteItens, drill, cacheVisual],
    // Filtros do painel (níveis, cruzado e escolhas da Apresentação): o backend resolve o
    // que vale para este card (contexto_filtros) — mesma regra do painel publicado.
    // Cada visual entra na fila do navegador: primeiro os visíveis, de cima para baixo.
    queryFn: ({ signal }) => {
      const forcado = forcar.consumir();
      return naFila(
        prioridadeDoVisual(tile.y, tile.x, carga.visivel),
        () =>
          apiFetch<unknown>(`/studio/indicators/${tile.indicator_id}/preview`, {
            method: "POST",
            signal,
            body: JSON.stringify({ parameters: {}, filters: [], limit: tile.visualization === "planilha" || tile.visualization === "table" || configTile.rolagem === true || configTile.limite === -1 ? 5000 : 100, incluir_total: comTotal, ordem_medida: ordemMedida, limite_itens: limiteItens, granularidades: drill, contexto_filtros: contexto, forcar: forcado, cache_visual: cacheVisual }),
          }).then((bruto) => ({ preview: normalizePreview(bruto), meta: metaDaResposta(bruto) })),
        signal,
      );
    },
    // Indicador recém-criado já chega com o preview embutido (ver saveIndicator) —
    // usado como placeholder enquanto a consulta de verdade roda. Sem isso, mudar o
    // filtro do painel não afetava tiles recém-adicionados (a consulta nunca rodava
    // de novo porque a query ficava `enabled: false` pra eles).
    placeholderData: tile.preview ? { preview: tile.preview, meta: metaDaResposta(null) } : undefined,
    staleTime: 60 * 1000,
    enabled: carga.habilitado,
    refetchInterval: carga.refetchInterval,
  });
  const minimoDaFonte = previewQuery.data?.meta?.recarga_minima_s;
  useEffect(() => {
    if (typeof minimoDaFonte === "number" && minimoDaFonte !== recargaMinima) setRecargaMinima(minimoDaFonte);
  }, [minimoDaFonte, recargaMinima]);
  const atualizar = () => {
    forcar.marcar();
    void previewQuery.refetch();
  };
  // "Atualizar tudo" do painel: só os visuais que já carregaram (ou estão carregando).
  useAoAtualizarTudo("studio", () => {
    if (carga.habilitado) atualizar();
  });

  // Não usar `tile.preview` como preferência sobre a query: com `placeholderData`
  // ele já entra em `previewQuery.data` no primeiro render, e uma vez que a consulta
  // de verdade (já com o filtro do painel) responde, `previewQuery.data` precisa
  // vencer — senão o tile recém-criado nunca refletia o filtro global.
  const preview = previewQuery.data?.preview;
  // Apresentação: "Atualizado há X min" e erro vão para o cabeçalho e para um ícone no
  // canto do card (apresentacao/situacoes.ts) — nada por cima do gráfico.
  const leituraDoVisual = previewQuery.data?.meta?.dados_de || previewQuery.data?.meta?.executed_at || null;
  const erroDoVisual = previewQuery.isError ? (previewQuery.error instanceof ApiError ? previewQuery.error.message : "Erro ao consultar este indicador.") : null;
  useEffect(() => {
    if (!apresentacao) return;
    const lida = leituraDoVisual ? new Date(leituraDoVisual) : null;
    publicarSituacao(tile.id, { em: lida && !Number.isNaN(lida.getTime()) ? lida : null, erro: erroDoVisual, intervalo: carga.intervalo ?? null });
  }, [apresentacao, tile.id, leituraDoVisual, erroDoVisual, carga.intervalo]);
  useEffect(() => {
    if (!apresentacao) return;
    return () => publicarSituacao(tile.id, null);
  }, [apresentacao, tile.id]);
  const numero = tile.visualization === "kpi";
  const cardBaixo = useCardBaixo(caixa, numero && !apresentacao);
  const visual = preview ? (
    <PreviewVisual preview={preview} type={tile.visualization} settings={tile.visualizationSettings ?? defaultVisualizationSettings()} compact chartHeight="100%" accentColor={tile.color} onSelecionarCategoria={onSelecionar} categoriaSelecionada={categoriaSelecionada} onCategorias={(categorias) => publicarCategorias(tile.id, categorias)} onEixoData={(ehData) => publicarEixoData(tile.id, ehData)} onColunas={(colunas) => publicarColunas(tile.id, colunas)} onGranularidade={(chave, granularidade) => setDrill((atual) => ({ ...atual, [chave]: granularidade }))} />
  ) : null;
  const atualizado = <AtualizadoHa meta={previewQuery.data?.meta} carregando={previewQuery.isFetching} onAtualizar={atualizar} intervalo={carga.intervalo} pausado={carga.recargaPausada} />;
  const seloIgnora = (
    <span title="Este visual não é filtrado por estes filtros do painel" className="pointer-events-none absolute right-0 top-0 z-10 max-w-[70%] truncate rounded bg-amber-50/95 px-1.5 py-0.5 text-[9px] font-medium text-amber-700 dark:bg-amber-950/80 dark:text-amber-300">
      {avisoIgnora}
    </span>
  );
  const seloPeriodo = (
    <span title="Filtro de período do painel aplicado neste visual" className="pointer-events-none absolute left-0 top-0 z-10 max-w-[60%] truncate rounded bg-neutral-100/90 px-1.5 py-0.5 text-[9px] font-medium text-neutral-500 dark:bg-neutral-800/90 dark:text-neutral-400">
      {avisoPainel}
    </span>
  );
  let corpo: ReactNode;
  if (!carga.habilitado) {
    corpo = carga.aguardandoClique ? <CarregarVisual onCarregar={carga.carregar} /> : <SkeletonVisual tipo={tile.visualization} />;
  } else if (preview) {
    corpo = (
      <>
        {/* Avisos discretos: filtro de período do painel aplicado / visual que ignora filtros. */}
        {!numero && !apresentacao && avisoIgnora && seloIgnora}
        {!numero && !apresentacao && avisoPainel && seloPeriodo}
        {numero ? (
          // Card de número: selos e "Atualizado há" em faixas próprias, no fluxo — nunca
          // por cima do valor. Em card baixo eles somem antes de o número encolher.
          <div className="flex h-full min-h-0 flex-col">
            {!apresentacao && !cardBaixo && (avisoIgnora || avisoPainel) && (
              <div className="relative h-4 shrink-0">
                {avisoIgnora && seloIgnora}
                {avisoPainel && seloPeriodo}
              </div>
            )}
            <div className="min-h-0 flex-1">{visual}</div>
            {!apresentacao && !cardBaixo && <div className="relative h-4 shrink-0">{atualizado}</div>}
          </div>
        ) : (
          <>
            {visual}
            {!apresentacao && atualizado}
          </>
        )}
      </>
    );
  } else if (previewQuery.isLoading || previewQuery.isFetching) {
    corpo = <SkeletonVisual tipo={tile.visualization} />;
  } else if (previewQuery.isError) {
    const message = previewQuery.error instanceof ApiError ? previewQuery.error.message : "Erro ao consultar este indicador.";
    corpo = <ErroVisual mensagem={message} onTentar={atualizar} />;
  } else {
    corpo = <div className="grid h-full place-items-center rounded-lg bg-neutral-50 dark:bg-neutral-800 text-xs text-neutral-400 dark:text-neutral-500">A visualização será carregada ao abrir o painel.</div>;
  }
  return (
    <div ref={caixa} className="relative h-full overflow-hidden">
      {corpo}
    </div>
  );
}

function StudioLoading() { return <div className="grid min-h-[560px] place-items-center"><div className="text-center"><LoaderCircle className="mx-auto size-8 animate-spin text-bp-primary" /><p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Preparando o Studio…</p></div></div>; }
function ErrorState({ message, onRetry, compact = false }: { message: string; onRetry: () => void; compact?: boolean }) { return <div className={`grid place-items-center text-center ${compact ? "min-h-80" : "min-h-[520px]"}`}><div><p className="text-sm font-medium text-red-700 dark:text-red-400">{message}</p><button type="button" onClick={onRetry} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300"><RefreshCw className="size-3.5" />Tentar novamente</button></div></div>; }

export function normalizeCatalog(response: unknown): CatalogDataset[] {
  const envelope = response as { datasets?: unknown[]; items?: unknown[] } | null;
  const raw = Array.isArray(response) ? response : envelope?.datasets ?? envelope?.items ?? [];
  return raw.map((item, index) => {
    const dataset = item as Record<string, unknown>;
    const allFields = normalizeFields(dataset.fields ?? dataset.columns);
    const declaredMetrics = normalizeFields(dataset.metrics ?? dataset.measures).map((field) => ({ ...field, kind: "metric" as const }));
    const inferredMetrics = allFields.filter((field) => field.default_aggregation || field.kind === "metric").map((field) => ({ ...field, kind: "metric" as const }));
    const metrics = declaredMetrics.length ? declaredMetrics : inferredMetrics;
    return { id: String(dataset.id ?? dataset.slug ?? index), name: String(dataset.name ?? dataset.label ?? `Dataset ${index + 1}`), description: typeof dataset.description === "string" ? dataset.description : null, domain: typeof dataset.domain_slug === "string" ? dataset.domain_slug : typeof dataset.domain === "string" ? dataset.domain : null, fields: allFields.filter((field) => field.kind !== "metric" || !metrics.some((metric) => metric.key === field.key)), metrics, conexao_id: typeof dataset.connection_id === "number" ? dataset.connection_id : null, conexao_nome: typeof dataset.connection_name === "string" ? dataset.connection_name : null, conexao_tipo: typeof dataset.connection_type === "string" ? dataset.connection_type : null };
  });
}
function normalizeFields(value: unknown): CatalogField[] { if (!Array.isArray(value)) return []; return value.map((item) => { if (typeof item === "string") return { key: item, label: item }; const field = item as Record<string, unknown>; const isMetric = field.kind === "metric" || field.semantic_type === "measure" || (field.semantic_type === undefined && typeof field.default_aggregation === "string"); return { key: String(field.key ?? field.name ?? field.slug), label: String(field.label ?? field.title ?? field.name ?? field.key), data_type: typeof field.data_type === "string" ? field.data_type : typeof field.type === "string" ? field.type : undefined, description: typeof field.description === "string" ? field.description : null, kind: isMetric ? "metric" : "dimension", default_aggregation: typeof field.default_aggregation === "string" ? field.default_aggregation : null, is_filterable: field.is_filterable !== false, tipo: ehTipoCampo(field.tipo) ? field.tipo : null, tipo_manual: field.tipo_manual === true, rotulo_manual: field.rotulo_manual === true }; }); }
function normalizePreview(response: unknown): IndicatorPreview {
  const data = response as Record<string, unknown> | null;
  const rowsRaw = Array.isArray(response) ? response : data && Array.isArray(data.rows) ? data.rows : data && Array.isArray(data.data) ? data.data : [];
  const rows = rowsRaw.filter((row): row is PreviewRow => Boolean(row) && typeof row === "object" && !Array.isArray(row));
  const rawColumns = data && Array.isArray(data.columns) ? data.columns : null;
  const columns = rawColumns ? rawColumns.map((column) => typeof column === "string" ? column : String((column as Record<string, unknown>).key ?? "")).filter(Boolean) : Object.keys(rows[0] ?? {});
  const columnLabels: Record<string, string> = {};
  const columnTipos: Record<string, TipoCampo> = {};
  const columnPapeis: Record<string, "dimensao" | "medida"> = {};
  const columnGranularidades: Record<string, Granularidade> = {};
  const columnAgregacoes: Record<string, string> = {};
  if (rawColumns) {
    for (const column of rawColumns) {
      if (typeof column === "string") continue;
      const entry = column as Record<string, unknown>;
      const key = String(entry.key ?? "");
      if (key && typeof entry.label === "string") columnLabels[key] = entry.label;
      if (key && ehTipoCampo(entry.tipo)) columnTipos[key] = entry.tipo;
      if (key && (entry.papel === "dimensao" || entry.papel === "medida")) columnPapeis[key] = entry.papel;
      if (key && ehGranularidade(entry.granularidade)) columnGranularidades[key] = entry.granularidade;
      if (key && typeof entry.agregacao === "string") columnAgregacoes[key] = entry.agregacao;
    }
  }
  return {
    columns,
    columnLabels,
    columnTipos,
    columnPapeis,
    columnGranularidades,
    columnAgregacoes,
    rows,
    total: data && data.total && typeof data.total === "object" && !Array.isArray(data.total) ? (data.total as Record<string, string | number | null>) : null,
    total_rows: data && typeof data.total_rows === "number" ? data.total_rows : undefined,
    value: data && (typeof data.value === "string" || typeof data.value === "number" || data.value === null) ? data.value : undefined,
    query_duration_ms: data && typeof data.query_duration_ms === "number" ? data.query_duration_ms : undefined,
  };
}
function normalizeIndicator(response: unknown, fallback: IndicatorDraft): SavedIndicator { const item = (response && typeof response === "object" ? response : {}) as Record<string, unknown>; return { ...fallback, id: typeof item.id === "string" || typeof item.id === "number" ? item.id : generateId(), name: typeof item.name === "string" ? item.name : fallback.name }; }

/** Lista real de indicadores (`GET /studio/indicators`) — dataset_id vira string pra
 * bater com `CatalogDataset.id` (normalizeCatalog também converte pra string). */
/** Agregação e nome de cada item de Valores de um indicador salvo. O nome salvo só vira
 * "renomeado" se não for um dos automáticos (ver rotuloDaMedida). */
function lerGranularidades(bruto: unknown): Record<string, Granularidade> {
  const lidas: Record<string, Granularidade> = {};
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return lidas;
  for (const [chave, valor] of Object.entries(bruto as Record<string, unknown>)) if (ehGranularidade(valor)) lidas[chave] = valor;
  return lidas;
}
function lerMedidas(measures: Record<string, unknown>[]): Record<string, MedidaConfig> {
  const medidas: Record<string, MedidaConfig> = {};
  for (const measure of measures) {
    const field = typeof measure.field === "string" ? measure.field : "";
    if (!field || typeof measure.aggregation !== "string") continue;
    medidas[field] = { aggregation: measure.aggregation, ...(typeof measure.label === "string" && measure.label.trim() ? { label: measure.label } : {}) };
  }
  return medidas;
}

/** Ajustes em objeto (planilha, eixos, rótulos de dados) do JSON de visualização. */
function objetosDoVisual(visualization: Record<string, unknown>): Partial<IndicatorDraft["visualizationSettings"]> {
  const saida: Record<string, unknown> = {};
  for (const chave of ["planilha", "eixoCategorias", "eixoValores", "rotulosDados"]) {
    const valor = visualization[chave];
    if (valor && typeof valor === "object" && !Array.isArray(valor)) saida[chave] = valor;
  }
  return saida as Partial<IndicatorDraft["visualizationSettings"]>;
}

function normalizeIndicatorSummaries(response: unknown): IndicatorSummary[] {
  if (!Array.isArray(response)) return [];
  return response
    .map((raw): IndicatorSummary | null => {
      if (!raw || typeof raw !== "object") return null;
      const item = raw as Record<string, unknown>;
      if (typeof item.id !== "string" && typeof item.id !== "number") return null;
      const definition = (item.definition && typeof item.definition === "object" ? item.definition : {}) as Record<string, unknown>;
      const visualization = (item.visualization && typeof item.visualization === "object" ? item.visualization : {}) as Record<string, unknown>;
      const measures = Array.isArray(definition.measures) ? (definition.measures as Record<string, unknown>[]) : [];
      const filtersRaw = Array.isArray(definition.filters) ? (definition.filters as Record<string, unknown>[]) : [];
      const visualizationType: VisualizationType = VISUALIZATIONS.some((option) => option.type === visualization.type) ? (visualization.type as VisualizationType) : "kpi";
      return {
        id: item.id,
        name: typeof item.name === "string" ? item.name : "Indicador",
        description: typeof item.description === "string" ? item.description : "",
        dataset_id: String(item.dataset_id ?? ""),
        status: (typeof item.status === "string" ? item.status : "draft") as IndicatorSummary["status"],
        visualization: visualizationType,
        visualizationSettings: {
          showDataLabels: visualization.showDataLabels !== false,
          numberFormat: (["number", "currency", "percent"].includes(String(visualization.numberFormat)) ? visualization.numberFormat : "number") as IndicatorDraft["visualizationSettings"]["numberFormat"],
          orientation: visualization.orientation === "horizontal" ? "horizontal" : "vertical",
          ...lerAjustes(visualization),
          // Aparência do Cartão (número único ou cartões por categoria) e meta do Medidor.
          ...(visualization.kpi && typeof visualization.kpi === "object" && !Array.isArray(visualization.kpi) ? { kpi: visualization.kpi as IndicatorDraft["visualizationSettings"]["kpi"] } : {}),
          ...(typeof visualization.goal === "number" ? { goal: visualization.goal } : {}),
        // Planilha, eixos e rótulos de dados (aba Formatar) — guardados como vieram.
        ...objetosDoVisual(visualization),
        },
        dimensions: Array.isArray(definition.dimensions) ? definition.dimensions.filter((d): d is string => typeof d === "string") : [],
        metrics: measures.map((measure) => String(measure.field ?? "")).filter(Boolean),
        medidas: lerMedidas(measures),
        granularidades: lerGranularidades(definition.date_grain),
        filters: filtersRaw.map((item2) => ({
          field: String(item2.field ?? ""),
          operator: (["eq", "ne", "in", "gte", "lte", "contains"].includes(String(item2.operator)) ? item2.operator : "eq") as StudioFilter["operator"],
          value: item2.value == null ? "" : String(item2.value),
        })),
        objective: typeof item.objective === "string" ? item.objective : "",
        formula_description: typeof item.formula_description === "string" ? item.formula_description : "",
        business_owner: typeof item.business_owner === "string" ? item.business_owner : "",
        technical_owner: typeof item.technical_owner === "string" ? item.technical_owner : "",
        update_frequency: (UPDATE_FREQUENCIES.some((option) => option.value === item.update_frequency) ? item.update_frequency : "") as UpdateFrequency,
        data_classification: (["publico", "interno", "restrito", "sensivel_lgpd"].includes(String(item.data_classification)) ? item.data_classification : "interno") as DataClassification,
        known_limitations: typeof item.known_limitations === "string" ? item.known_limitations : "",
      };
    })
    .filter((item): item is IndicatorSummary => item !== null);
}
function normalizeCollaborators(rawLayout: unknown): DashboardCollaborator[] {
  const raw = rawLayout && typeof rawLayout === "object" && !Array.isArray(rawLayout) ? (rawLayout as { collaborators?: unknown[] }).collaborators : undefined;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({
      cd_usuario: String(item.cd_usuario ?? ""),
      role: String(item.role ?? "viewer"),
      added_by: typeof item.added_by === "string" ? item.added_by : undefined,
      added_at: typeof item.added_at === "string" ? item.added_at : undefined,
    }))
    .filter((item) => item.cd_usuario);
}
function normalizeSchedule(rawLayout: unknown): DashboardSchedule | null {
  const raw = rawLayout && typeof rawLayout === "object" && !Array.isArray(rawLayout) ? (rawLayout as { schedule?: unknown }).schedule : undefined;
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const frequency = item.frequency === "monthly" ? "monthly" : "weekly";
  return {
    enabled: Boolean(item.enabled),
    frequency,
    recipients: Array.isArray(item.recipients) ? item.recipients.filter((value): value is string => typeof value === "string") : [],
    last_sent_at: typeof item.last_sent_at === "string" ? item.last_sent_at : null,
  };
}
function normalizeMetadados(rawLayout: unknown): string[] {
  const raw = rawLayout && typeof rawLayout === "object" && !Array.isArray(rawLayout) ? (rawLayout as { metadados?: unknown }).metadados : undefined;
  return Array.isArray(raw) ? raw.map((value) => String(value)) : [];
}
function normalizeDashboards(response: unknown): StudioDashboard[] { const envelope = response as { dashboards?: unknown[]; items?: unknown[] } | null; const raw = Array.isArray(response) ? response : envelope?.dashboards ?? envelope?.items ?? []; return raw.filter((item): item is StudioDashboard => Boolean(item) && typeof item === "object" && "id" in item && "name" in item).map((item) => { const rawLayout = item.layout as unknown; const layoutItems = rawLayout && typeof rawLayout === "object" && !Array.isArray(rawLayout) && Array.isArray((rawLayout as { items?: unknown[] }).items) ? (rawLayout as { items: unknown[] }).items : Array.isArray(rawLayout) ? rawLayout : []; const tiles = layoutItems.map((rawTile, index) => normalizeTile(rawTile, index)).filter((tile): tile is DashboardTile => tile !== null); return { ...item, tiles, secoes: secoesDoLayout(rawLayout, tiles), filtros: configDoLayout(rawLayout, (item as Record<string, unknown>).filters), collaborators: normalizeCollaborators(rawLayout), schedule: normalizeSchedule(rawLayout), metadados: normalizeMetadados(rawLayout), modelo: normalizeModelo(rawLayout), disposicao: normalizeDisposicao(rawLayout), pastaId: rawLayout && typeof rawLayout === "object" && !Array.isArray(rawLayout) && typeof (rawLayout as { pasta_id?: unknown }).pasta_id === "number" ? (rawLayout as { pasta_id: number }).pasta_id : undefined }; }); }

/** Tamanho inicial do tile por tipo de visualização — kpi/gauge/donut nascem num
 * quadrado pequeno, o resto numa faixa larga. Só o ponto de partida: livre pra
 * redimensionar depois. */
/** Colunas do grid do canvas (gridConfig do GridLayout). */
const COLUNAS_GRID = 12;
type Caixa = { x: number; y: number; w: number; h: number };
function colide(a: Caixa, b: Caixa): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
/**
 * Resolve as colisões do canvas sem nunca sobrepor visuais. O item fixo (o que está
 * sendo arrastado/redimensionado) fica onde a pessoa colocou e os que encostam nele
 * descem, em cascata (reflow). Com compactar, depois sobe tudo até não sobrar
 * buraco (compactação vertical — opção da Dimensão do painel).
 */
function resolverLayout(layout: Layout, fixoId: string | null, compactar: boolean): LayoutItem[] {
  const itens = layout.map((item) => ({ ...item }));
  const fixo = fixoId ? itens.find((item) => item.i === fixoId) : undefined;
  const ordenados = itens.filter((item) => item !== fixo).sort((a, b) => a.y - b.y || a.x - b.x);
  const colocados: LayoutItem[] = fixo ? [fixo] : [];
  for (const item of ordenados) {
    let bate = colocados.find((outro) => colide(item, outro));
    while (bate) {
      item.y = bate.y + bate.h;
      bate = colocados.find((outro) => colide(item, outro));
    }
    colocados.push(item);
  }
  if (!compactar) return itens;
  const prontos: LayoutItem[] = [];
  for (const item of [...itens].sort((a, b) => a.y - b.y || a.x - b.x)) {
    while (item.y > 0 && !prontos.some((outro) => colide({ x: item.x, y: item.y - 1, w: item.w, h: item.h }, outro))) item.y -= 1;
    prontos.push(item);
  }
  return itens;
}
/** Primeiro espaço livre (de cima pra baixo, da esquerda pra direita) que cabe w × h. */
function encontrarEspacoLivre(ocupados: readonly Caixa[], w: number, h: number, maxLinhas: number): { x: number; y: number } {
  const largura = Math.min(Math.max(1, w), COLUNAS_GRID);
  const fundo = ocupados.reduce((max, item) => Math.max(max, item.y + item.h), 0);
  const ultimaLinha = Number.isFinite(maxLinhas) ? maxLinhas - h : fundo;
  for (let y = 0; y <= ultimaLinha; y++) {
    for (let x = 0; x + largura <= COLUNAS_GRID; x++) {
      const caixa = { x, y, w: largura, h };
      if (!ocupados.some((item) => colide(caixa, item))) return { x, y };
    }
  }
  return { x: 0, y: fundo };
}
/** Algum visual ficou fora da página fixa (passou do fim ou das laterais)? */
function foraDaPagina(layout: readonly Caixa[], maxLinhas: number): boolean {
  return Number.isFinite(maxLinhas) && layout.some((item) => item.y < 0 || item.x < 0 || item.y + item.h > maxLinhas || item.x + item.w > COLUNAS_GRID);
}
/** Id do card do visual em construção no grid do canvas (não é um tile salvo). */
const ID_NOVO_VISUAL = "__novo-visual__";
/** Posições dos cards (sem o visual em construção) como texto, para comparar layouts. */
function chaveDoLayout(layout: Layout): string {
  return layout
    .filter((item) => item.i !== ID_NOVO_VISUAL)
    .map((item) => item.i + ":" + item.x + "," + item.y + "," + item.w + "," + item.h)
    .sort()
    .join("|");
}
function defaultTileSize(visualization: VisualizationType): { w: number; h: number } {
  if (visualization === "kpi") return { w: 4, h: 3 };
  if (visualization === "progress") return { w: 6, h: 3 };
  if (visualization === "gauge" || visualization === "donut") return { w: 4, h: 5 };
  return { w: 8, h: 5 };
}
function tileFromIndicator(indicator: SavedIndicator | IndicatorSummary, preview?: IndicatorPreview): DashboardTile {
  // `y: Infinity` é o jeito documentado do react-grid-layout de colocar o item
  // no fim da pilha — o `gridLayout` do StudioPage resolve pra próxima linha livre.
  return { id: generateId(), indicator_id: indicator.id, title: indicator.name, visualization: indicator.visualization, visualizationSettings: indicator.visualizationSettings, x: 0, y: Infinity, ...defaultTileSize(indicator.visualization), section: "Geral", preview };
}
/** `index` só entra como fallback pra empilhar tiles antigos (salvos só com
 * `size`, sem x/y/w/h) em ordem vertical — dashboards novos já trazem coordenadas
 * reais do grid, ver `saveDashboard`. */
function normalizeTile(value: unknown, index: number): DashboardTile | null {
  if (!value || typeof value !== "object") return null;
  const tile = value as Record<string, unknown>;
  const indicatorId = tile.indicatorId ?? tile.indicator_id;
  if (typeof indicatorId !== "string" && typeof indicatorId !== "number") return null;
  const visualization = VISUALIZATIONS.some((option) => option.type === tile.visualization) ? (tile.visualization as VisualizationType) : "kpi";
  const rawSettings = tile.visualizationSettings as Partial<IndicatorDraft["visualizationSettings"]> | undefined;
  const legacySize = tile.size === "compact" || tile.size === "full" ? tile.size : "wide";
  const legacyDefault = defaultTileSize(visualization);
  const legacyW = legacySize === "compact" ? 4 : legacySize === "full" ? 12 : legacyDefault.w;
  const legacyH = legacyDefault.h;
  const color = typeof tile.color === "string" && /^#[0-9a-f]{6}$/i.test(tile.color) ? tile.color : undefined;
  return {
    id: String(tile.id ?? generateId()),
    indicator_id: indicatorId,
    title: String(tile.title ?? "Indicador"),
    visualization,
    visualizationSettings: { ...defaultVisualizationSettings(), ...rawSettings },
    x: typeof tile.x === "number" ? tile.x : 0,
    y: typeof tile.y === "number" ? tile.y : index * legacyH,
    w: typeof tile.w === "number" ? tile.w : legacyW,
    h: typeof tile.h === "number" ? tile.h : legacyH,
    color,
    estilo: tile.estilo && typeof tile.estilo === "object" && !Array.isArray(tile.estilo) ? (tile.estilo as EstiloCard) : undefined,
    section: typeof tile.section === "string" && tile.section.trim() ? tile.section : "Geral",
    filters: normalizeTileFilters(tile.filters),
    comments: normalizeTileComments(tile.comments),
    dados: normalizarDados(tile.dados),
    pagina: lerCaixaPx(tile.pagina),
    z: lerCamada(tile.z),
    lgpd_publico: tile.lgpd_publico === "abreviar_nome" ? "abreviar_nome" : undefined,
  };
}
function normalizeTileComments(raw: unknown): TileComment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({
      id: String(item.id ?? generateId()),
      author: String(item.author ?? "Alguém"),
      text: String(item.text ?? ""),
      created_at: typeof item.created_at === "string" ? item.created_at : new Date().toISOString(),
    }))
    .filter((item) => item.text);
}
function normalizeTileFilters(raw: unknown): StudioFilter[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({
      field: String(item.field ?? ""),
      operator: (["eq", "ne", "in", "gte", "lte", "contains"].includes(String(item.operator)) ? item.operator : "eq") as StudioFilter["operator"],
      value: item.value == null ? "" : String(item.value),
    }))
    .filter((item) => item.field);
}
function defaultVisualizationSettings(): IndicatorDraft["visualizationSettings"] { return { showDataLabels: true, numberFormat: "number", orientation: "vertical" }; }
/** Valor do filtro no tipo do campo (tipoDoCampo: tipo do metadado, fallback data_type). */
function coerceFilterValue(value: string, field?: CatalogField): string | number { if (field && (ehNumerico(tipoDoCampo(field)) || field.data_type === "integer" || field.data_type === "number")) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : value; } return value; }
function formatValue(value: unknown, format: IndicatorDraft["visualizationSettings"]["numberFormat"] | OpcoesNumero = "number") { return formatarNumero(value, format); }
function formatCompactValue(value: unknown, format: IndicatorDraft["visualizationSettings"]["numberFormat"] | OpcoesNumero) { if (typeof value !== "number") return String(value ?? ""); return formatarNumero(value, format, true); }
/** Slug de painel novo: único (o backend recusa slug repetido — "Novo painel" duas vezes
 * dava "Falha ao salvar") e sempre começando por letra, como o backend exige. */
function slugUnico(nome: string): string {
  const base = slugify(nome).replace(/^[^a-z]+/, "").slice(0, 80).replace(/-+$/, "");
  return (base.length >= 2 ? base : "painel") + "-" + Date.now().toString(36);
}
function slugify(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80) || `indicador-${Date.now()}`; }
function errorMessage(error: unknown): string { return error instanceof ApiError ? error.message : "Ocorreu um erro inesperado."; }
function normalizeChangeLog(response: unknown): IndicatorChangeLogEntry[] {
  if (!Array.isArray(response)) return [];
  return response
    .map((raw): IndicatorChangeLogEntry | null => {
      if (!raw || typeof raw !== "object") return null;
      const item = raw as Record<string, unknown>;
      if (typeof item.id !== "number") return null;
      return {
        id: item.id,
        changed_by: String(item.changed_by ?? ""),
        changed_at: String(item.changed_at ?? ""),
        change_type: String(item.change_type ?? ""),
        previous_status: typeof item.previous_status === "string" ? item.previous_status : null,
        new_status: typeof item.new_status === "string" ? item.new_status : null,
        justification: typeof item.justification === "string" ? item.justification : null,
      };
    })
    .filter((item): item is IndicatorChangeLogEntry => item !== null);
}
