import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { FileDown, LoaderCircle, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { apiFetch, ApiError } from "@/lib/api";
import { formatarDataCurta, formatarNumero, formatoDaColuna, type FormatoColuna, type FormatoNumero, type OpcoesNumero } from "@/lib/formatoNumero";
import { useCoresGrafico } from "@/lib/useChartColors";
import { CabecalhoTexto } from "@/features/studio/EstiloCard";
import { KpiVisual, ROTULO_KPI_PADRAO } from "@/features/studio/KpiVisual";
import { PaginaFixaEstatica } from "@/features/studio/CanvasPaginaFixa";
import { alturaDoConteudo, caixaDoTile, camadasEfetivas } from "@/features/studio/paginaFixa";
import { useCardBaixo } from "@/features/studio/alturaDoCard";
import { BarraProgresso } from "@/features/studio/BarraProgresso";
import { EscalaApresentacao } from "@/features/studio/apresentacao/EscalaApresentacao";
import { useApresentacao } from "@/features/studio/apresentacao/contexto";
import { CartoesPorCategoria, MedidoresPorCategoria, cartoesDaPrevia } from "@/features/studio/CartoesCategoria";
import type { EstiloCard, EstiloEixoCategorias, EstiloEixoValores, EstiloKpi, EstiloPlanilha, EstiloRotulosDados, IndicatorPreview, TipoCampo, VisualizationSettings } from "@/features/studio/types";
import { PreviewVisual } from "@/features/studio/StudioPage";
import { PlanilhaVisual } from "@/features/studio/PlanilhaVisual";
import { ehGranularidade, type Granularidade } from "@/features/studio/periodos";
import { BarraFiltros } from "@/features/filtros/BarraFiltros";
import type { BuscarValores } from "@/features/filtros/EditorValorFiltro";
import { useEscolhas } from "@/features/filtros/useEscolhas";
import { cruzadoParaEnvio, extrasParaEnvio, textoAplicaA, valeNaSecao, type CampoExtra, type CruzadoAtivo, type FiltroDaBarra, type ValorEscalar } from "@/features/filtros/tipos";
import {
  AtualizadoHa,
  CarregarVisual,
  ErroVisual,
  SkeletonVisual,
  metaDaResposta,
  naFila,
  normalizarDados,
  prioridadeDoVisual,
  useAoAtualizarTudo,
  useCarregamentoVisual,
  useForcar,
} from "@/features/paineis/carregamento";
import { BotaoExcel } from "@/features/exportar/BotaoExcel";
import { RelatorioPdf } from "@/features/exportar/RelatorioPdf";
import { textoDosFiltros } from "@/features/exportar/filtrosTexto";

type PreviewColumn = { key: string; label: string; data_type: string; tipo?: string | null; papel?: "dimensao" | "medida" | null; granularidade?: string | null; agregacao?: string | null };
type PreviewResponse = {
  columns: PreviewColumn[];
  rows: Record<string, string | number | null>[];
  total_rows: number;
  total?: Record<string, string | number | null> | null;
  // Cache e "Atualizado há X min" (ver features/paineis/carregamento.tsx).
  executed_at?: string | null;
  dados_de?: string | null;
  cache_status?: string | null;
};
export type PublicTile = {
  id: string;
  title: string;
  visualization: {
    type?: "kpi" | "bar" | "line" | "table" | "planilha" | "donut" | "gauge" | "progress";
    goal?: number;
    // Ajustes do card (visualizationSettings), juntados pelo backend em montar_painel.
    numberFormat?: "number" | "currency" | "percent";
    casasDecimais?: number;
    sufixo?: string;
    /** Casas decimais/sufixo por coluna (só Tabela e Planilha). */
    formatoColunas?: Record<string, FormatoColuna>;
    kpi?: EstiloKpi;
    planilha?: EstiloPlanilha;
    // Barras/colunas: orientação, rótulos e eixos (aba Formatar do Studio) — mesmo desenho do Studio.
    orientation?: "vertical" | "horizontal";
    rotulos?: "auto" | "sempre" | "nunca";
    showDataLabels?: boolean;
    posicaoRotulo?: "fora" | "dentro" | "centro";
    corPrincipal?: string;
    eixoCategorias?: EstiloEixoCategorias;
    eixoValores?: EstiloEixoValores;
    rotulosDados?: EstiloRotulosDados;
    /** Limite de itens do visual (-1 = sem limite) — o corte já vem feito do banco. */
    limite?: number;
    ordem?: string;
  };
  // Formatação do card (aba Formatar → Geral do Studio): título, subtítulo, divisor.
  estilo?: EstiloCard;
  /** Página fixa: posição livre em px da página e camada (Studio, estilo Power BI). */
  pagina?: { x: number; y: number; w: number; h: number } | null;
  z?: number | null;
  size: string;
  // Coordenadas livres do grid do builder (ver StudioPage/DashboardComposer) —
  // ausentes em painéis publicados antes do grid livre, que só tinham `size`.
  x?: number | null;
  y?: number | null;
  w?: number | null;
  h?: number | null;
  preview: PreviewResponse | null;
  preview_error: string | null;
  /** Filtro de período do painel aplicado neste card (texto do aviso). */
  periodo_aplicado?: string | null;
  /** Filtros visíveis do painel que este card ignora ("Aplicar a") — aviso no visual. */
  ignora?: string[];
  /** Em texto (relatório PDF): filtros da barra que valem neste card, sem o período. */
  filtros_aplicados?: string[];
  /** Em texto: filtros fixos do próprio indicador (regra de negócio). */
  regras_indicador?: string[];
  /** Seção/aba do card. */
  section?: string;
  /** Fonte (metadado) do indicador — filtro cruzado. */
  dataset?: string | null;
  /** Estrutura sem dados (consulta com sem_dados): o visual pede os dados em .../visual/{id}. */
  pendente?: boolean;
  /** Aba "Dados" do visual: carregamento, recarga periódica e cache. */
  dados?: unknown;
  /** Intervalo mínimo de recarga permitido pela fonte (s). */
  recarga_minima_s?: number;
};
export type PeriodoPublico = { campo?: { dataset: string; campo: string } | null; relativo?: unknown; de?: string | null; ate?: string | null; descricao?: string | null };
export type PublicDashboard = {
  name: string;
  description: string | null;
  tiles: PublicTile[];
  periodo?: PeriodoPublico | null;
  /** Barra de filtros: só os visíveis (os ocultos nunca chegam ao navegador). */
  filtros?: FiltroDaBarra[];
  secoes?: string[];
  /** Barra das abas: no topo (padrão) ou embaixo, como no weKnow. */
  abas_posicao?: "topo" | "embaixo";
  /** Página fixa (Disposição "Fixo"); null/ausente = painel livre (grid responsivo). */
  disposicao?: { modo: "fixo"; largura: number; altura: number; telasPequenas?: "fixa" | "empilhar" } | null;
  permitir_extras?: boolean;
  campos_extras?: CampoExtra[];
};

/** Aviso discreto no card: filtro de período do painel aplicado nele. */
export function AvisoPeriodo({ texto }: { texto?: string | null }) {
  if (!texto) return null;
  return (
    <span title="Filtro de período do painel aplicado neste visual" className="ml-auto shrink-0 self-start rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
      {texto}
    </span>
  );
}

/** Aviso discreto no card: filtros do painel que ele ignora ("Aplicar a" de quem editou). */
export function AvisoIgnora({ lista }: { lista?: string[] }) {
  const { ativo: emApresentacao } = useApresentacao();
  if (!lista?.length || emApresentacao) return null;   // no telão o selo só poluiria a tela
  return (
    <span title="Este visual não é filtrado por estes filtros do painel" className="max-w-48 truncate rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
      Ignora: {lista.join(", ")}
    </span>
  );
}

function formatValue(value: unknown, format?: FormatoNumero | OpcoesNumero): string {
  if (typeof value !== "number") return String(value ?? "—");
  return formatarNumero(value, format);
}

/**
 * Painel publicado para quem só visualiza (link público e Painéis por setor): barra de
 * filtros no topo, abas das seções e filtro cruzado. Tudo o que a pessoa escolhe vai só
 * na consulta (POST .../consulta) — o painel salvo nunca muda.
 */
export function usePainelVisualizador(base: string | null) {
  const historico = useEscolhas();
  const [cruzado, setCruzado] = useState<CruzadoAtivo | null>(null);
  // Escolhas da barra: vão na estrutura do painel e em cada visual.
  const corpo = { escolhas: historico.escolhas, extras: extrasParaEnvio(historico.extras), cruzado: cruzadoParaEnvio(cruzado) };
  const query = useQuery({
    queryKey: ["painel-visualizador", base, historico.escolhas, historico.extras, cruzado],
    queryFn: () =>
      apiFetch<PublicDashboard>(base + "/consulta", {
        method: "POST",
        // Só a estrutura (barra, abas, posição): cada visual busca os dados dele sozinho,
        // assim um visual lento não segura os outros.
        body: JSON.stringify({ ...corpo, sem_dados: true }),
      }),
    enabled: Boolean(base),
    retry: false,
    placeholderData: (anterior) => anterior,
  });
  function buscar(corpo: Record<string, unknown>): BuscarValores {
    return (busca: string) =>
      apiFetch<{ valores: ValorEscalar[]; mais: boolean }>(base + "/valores", { method: "POST", body: JSON.stringify({ ...corpo, busca: busca || null }) }).then((resposta) => ({
        valores: resposta.valores,
        mais: resposta.mais,
      }));
  }
  return { query, historico, cruzado, setCruzado, buscar, base, corpo };
}

export type ControlePainel = ReturnType<typeof usePainelVisualizador>;

/** `telao`: tela cheia para apresentação (TV/telão). Ajusta o painel ao tamanho do monitor — as linhas esticam
 * até a altura da tela e o conjunto é ampliado pela largura (textos, legendas e números crescem juntos). Só
 * renderização: nada disso é salvo no painel. */
export function PainelVisualizador({ controle, cabecalho, telao = false }: { controle: ControlePainel; cabecalho?: ReactNode; telao?: boolean }) {
  const { query, historico, cruzado, setCruzado, buscar } = controle;
  const dashboard = query.data;
  const secoes = dashboard?.secoes?.length ? dashboard.secoes : ["Geral"];
  const [secaoEscolhida, setSecao] = useState<string | null>(null);
  const [tela, setTela] = useState(() => ({ largura: window.innerWidth, altura: window.innerHeight }));
  useEffect(() => {
    if (!telao) return;
    const medir = () => setTela({ largura: window.innerWidth, altura: window.innerHeight });
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [telao]);
  const secao = secaoEscolhida && secoes.includes(secaoEscolhida) ? secaoEscolhida : secoes[0];
  if (!dashboard) return null;
  const tilesDaSecao = dashboard.tiles.filter((tile) => (tile.section || "Geral") === secao);
  const idsDaSecao = new Set(tilesDaSecao.map((tile) => tile.id));
  const visuaisDoPainel = dashboard.tiles.map((tile) => ({ id: tile.id, titulo: tile.title }));
  // Texto dos filtros que estão valendo agora (vai no cabeçalho do Excel).
  const filtrosTexto = textoDosFiltros(dashboard.filtros, historico.extras, cruzado);
  const filtros = (dashboard.filtros ?? [])
    .filter((filtro) => valeNaSecao(filtro, secao, idsDaSecao))
    .map((filtro) => ({ ...filtro, aplicaA: textoAplicaA(filtro, visuaisDoPainel) }));
  // Só usa o grid livre (x/y/w/h) quando todo tile já tem coordenadas — painéis
  // publicados antes do grid livre no builder só têm `size` e caem no layout
  // antigo de 3 tamanhos fixos, empilhado em ordem.
  const hasFreeLayout =
    tilesDaSecao.length > 0 && tilesDaSecao.every((tile) => typeof tile.x === "number" && typeof tile.y === "number" && typeof tile.w === "number" && typeof tile.h === "number");
  // Abas das seções: no topo (pílulas) ou embaixo com sublinhado na ativa, como no weKnow
  // (Disposição do painel → "Abas das páginas").
  const abasEmbaixo = dashboard.abas_posicao === "embaixo";
  const barraAbas =
    secoes.length > 1 ? (
      abasEmbaixo ? (
        <nav className="sticky bottom-0 z-20 -mx-4 mt-4 flex flex-wrap gap-6 border-t border-neutral-200 bg-white px-4 print:hidden lg:-mx-6 lg:px-6 dark:border-neutral-800 dark:bg-neutral-900">
          {secoes.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setSecao(item)}
              aria-current={item === secao ? "page" : undefined}
              className={`-mt-px border-t-2 py-2.5 text-xs font-bold ${item === secao ? "border-bp-primary text-bp-primary" : "border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
            >
              {item}
            </button>
          ))}
        </nav>
      ) : (
        <div className="mb-4 flex flex-wrap gap-1 print:hidden">
          {secoes.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setSecao(item)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${item === secao ? "bg-white text-bp-primary shadow-sm dark:bg-neutral-800" : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
            >
              {item}
            </button>
          ))}
        </div>
      )
    ) : null;
  // Card do painel: no grid responsivo ou, na página fixa, ocupando a caixa em px.
  const cartaoDoPainel = (tile: PublicTile, naPagina: boolean) => (
        <article
          data-card-painel=""
          key={tile.id}
          className={
            naPagina
              ? "flex h-full w-full flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900"
              :             hasFreeLayout
              ? "flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900"
              : `${tile.size === "compact" ? "col-span-12 md:col-span-4" : tile.size === "full" ? "col-span-12" : "col-span-12 md:col-span-8"} min-h-52 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900`
          }
          style={!naPagina && hasFreeLayout ? { gridColumn: `${(tile.x ?? 0) + 1} / span ${tile.w ?? 12}`, gridRow: `${(tile.y ?? 0) + 1} / span ${tile.h ?? 4}` } : undefined}
        >
          <div className="mb-3 flex shrink-0">
            <CabecalhoTexto titulo={tile.title} estilo={tile.estilo} visualizacao={tile.visualization?.type ?? "kpi"} />
            <span data-selos-card="" className="ml-auto flex shrink-0 items-start gap-1">
              <AvisoIgnora lista={tile.ignora} />
              <AvisoPeriodo texto={tile.periodo_aplicado} />
              {(tile.visualization?.type === "planilha" || tile.visualization?.type === "table") && (
                <BotaoExcel base={controle.base} corpo={controle.corpo} tileId={tile.id} titulo={tile.title} filtrosTexto={filtrosTexto} />
              )}
            </span>
          </div>
          <div className={hasFreeLayout || naPagina ? "min-h-0 flex-1" : undefined}>
            <VisualDoPainel
              base={controle.base}
              corpo={controle.corpo}
              tile={tile}
              fill={hasFreeLayout || naPagina}
              selecionado={cruzado && cruzado.tile_id === tile.id ? cruzado.valor : null}
              onSelecionar={
                tile.dataset
                  ? (campo, valor, rotulo, campoRotulo, granularidade, excluir) =>
                      setCruzado((atual) =>
                        atual && atual.tile_id === tile.id && atual.campo === campo && atual.valor === valor
                          ? null
                          : { tile_id: tile.id, dataset: String(tile.dataset), campo, valor, rotulo, campoRotulo, granularidade, excluir },
                      )
                  : undefined
              }
            />
          </div>
        </article>
  );
  const grade = (alturaLinha = 36, espaco?: number) => (
    <div className="grid grid-cols-12 gap-4" style={hasFreeLayout ? { gridAutoRows: alturaLinha + "px", ...(espaco ? { gap: espaco } : {}) } : undefined}>
      {tilesDaSecao.length === 0 && <p className="col-span-12 text-sm text-neutral-500 dark:text-neutral-400">Este painel ainda não tem indicadores.</p>}
      {tilesDaSecao.map((tile) => cartaoDoPainel(tile, false))}
    </div>
  );
  const barraDeFiltros = (
    <BarraFiltros
      filtros={filtros}
      onMudar={historico.escolher}
      buscarValores={(filtro) => buscar({ filtro_id: filtro.id, secao })}
      historico={historico}
      extras={historico.extras}
      onExtras={historico.mudarExtras}
      camposExtras={dashboard.campos_extras ?? []}
      permitirExtras={Boolean(dashboard.permitir_extras)}
      buscarValoresExtra={(extra) => buscar({ dataset: extra.dataset, campo: extra.campo, secao })}
      cruzado={cruzado}
      onLimparCruzado={() => setCruzado(null)}
      carregando={query.isFetching}
    />
  );
  const pilulasDeAbas = secoes.map((item) => (
    <button
      key={item}
      type="button"
      onClick={() => setSecao(item)}
      className={`rounded-md px-3 py-1.5 text-xs font-semibold ${item === secao ? "bg-white text-bp-primary shadow-sm dark:bg-neutral-800" : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
    >
      {item}
    </button>
  ));
  // Página fixa (Disposição "Fixo" no Studio): a mesma página do editor, com os cards nas
  // mesmas posições (px) e camadas, escalada para caber na largura. Em tela pequena com
  // "Empilhar os cards", cai no grid responsivo, como no Studio.
  const disposicaoFixa = dashboard.disposicao?.modo === "fixo" ? dashboard.disposicao : null;
  const empilharPagina = disposicaoFixa?.telasPequenas === "empilhar" && tela.largura < 768;
  const paginaFixa = disposicaoFixa && hasFreeLayout && !empilharPagina ? disposicaoFixa : null;
  const camadasDaPagina = camadasEfetivas(tilesDaSecao.map((tile) => ({ id: tile.id, z: tile.z ?? undefined })));
  const caixasDaPagina = paginaFixa ? tilesDaSecao.map((tile) => ({ tile, caixa: caixaDoTile(tile, paginaFixa.largura) })) : [];
  const alturaDaPagina = paginaFixa ? alturaDoConteudo(caixasDaPagina.map((item) => item.caixa), paginaFixa.altura) : 0;
  const paginaDoPainel = paginaFixa ? (
    <PaginaFixaEstatica
      largura={paginaFixa.largura}
      alturaDesenho={alturaDaPagina}
      itens={caixasDaPagina.map(({ tile, caixa }) => ({ id: tile.id, caixa, z: camadasDaPagina.get(tile.id) ?? 1, conteudo: cartaoDoPainel(tile, true) }))}
    />
  ) : null;
  if (telao && paginaFixa && paginaDoPainel) {
    const MARGEM = 24;
    const comFiltros = filtros.length > 0 || Boolean(dashboard.permitir_extras);
    const reservado = MARGEM * 2 + (cabecalho ? 52 : 0) + (comFiltros ? 56 : 0) + (secoes.length > 1 ? 48 : 0);
    const largura = paginaFixa.largura + MARGEM * 2;
    const altura = reservado + alturaDaPagina;
    return (
      <EscalaApresentacao largura={largura} altura={altura} ampliarAte={4} chavePreferencia="painel-telao">
        {() => (
          <div style={{ width: largura, height: altura, padding: MARGEM }}>
            {cabecalho}
            {comFiltros && <div className="mb-3">{barraDeFiltros}</div>}
            {secoes.length > 1 && <div className="mb-3 flex flex-wrap gap-1">{pilulasDeAbas}</div>}
            {paginaDoPainel}
          </div>
        )}
      </EscalaApresentacao>
    );
  }
  // Telão: o painel preenche a tela nas duas direções. A largura de desenho acompanha o número de linhas
  // (mais linhas = desenho mais largo = escala menor), assim nada fica cortado nem sobra espaço vazio.
  if (telao && hasFreeLayout && tilesDaSecao.length > 0) {
    const ESPACO = 12;
    const LINHA_MINIMA = 22;
    const MARGEM = 24;
    const linhas = Math.max(1, tilesDaSecao.reduce((maior, tile) => Math.max(maior, (tile.y ?? 0) + (tile.h ?? 4)), 0));
    const comFiltros = filtros.length > 0 || Boolean(dashboard.permitir_extras);
    const reservado = MARGEM * 2 + (cabecalho ? 52 : 0) + (comFiltros ? 56 : 0) + (secoes.length > 1 ? 48 : 0);
    const razao = Math.max(0.5, tela.largura) / Math.max(1, tela.altura);
    const alturaMinima = reservado + linhas * LINHA_MINIMA + (linhas - 1) * ESPACO;
    const largura = Math.round(Math.min(2400, Math.max(1280, alturaMinima * razao)));
    const alturaTela = Math.round(largura / razao);
    const alturaLinha = Math.max(LINHA_MINIMA, Math.floor((alturaTela - reservado - (linhas - 1) * ESPACO) / linhas));
    const altura = reservado + linhas * alturaLinha + (linhas - 1) * ESPACO;
    return (
      <EscalaApresentacao largura={largura} altura={altura} ampliarAte={4} chavePreferencia="painel-telao">
        {() => (
          <div style={{ width: largura, height: altura, padding: MARGEM }}>
            {cabecalho}
            {comFiltros && <div className="mb-3">{barraDeFiltros}</div>}
            {secoes.length > 1 && <div className="mb-3 flex flex-wrap gap-1">{pilulasDeAbas}</div>}
            {grade(alturaLinha, ESPACO)}
          </div>
        )}
      </EscalaApresentacao>
    );
  }
  return (
    <>
      {cabecalho}
      <div className="sticky top-0 z-20 -mx-4 mb-4 lg:-mx-6">
        {barraDeFiltros}
      </div>
      {!abasEmbaixo && barraAbas}
      {paginaFixa && paginaDoPainel ? (
        <PaginaFixaAjustada largura={paginaFixa.largura} altura={alturaDaPagina}>
          {paginaDoPainel}
        </PaginaFixaAjustada>
      ) : (
        grade()
      )}
      {abasEmbaixo && barraAbas}
    </>
  );
}

/** Página fixa no visualizador: ajusta à largura disponível (como "Ajustar à largura"
 * no Studio). clientWidth é medida de layout, sem a escala. */
function PaginaFixaAjustada({ largura, altura, children }: { largura: number; altura: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [disponivel, setDisponivel] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setDisponivel(el.clientWidth);
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, []);
  const escala = disponivel > 0 ? disponivel / largura : 1;
  return (
    <div ref={ref} className="w-full">
      <div style={{ width: largura * escala, height: altura * escala }}>
        <div style={{ width: largura, height: altura, transform: escala === 1 ? undefined : "scale(" + escala + ")", transformOrigin: "0 0" }}>{children}</div>
      </div>
    </div>
  );
}

/** Painel só-leitura, sem login — link gerado no Studio (ver botão "Compartilhar"
 * em Meus dashboards). Renderiza exatamente os tiles calculados pelo servidor;
 * quem abre esse link nunca escolhe qual indicador consultar. */
export function PublicDashboardPage() {
  const { token } = useParams<{ token: string }>();
  const controle = usePainelVisualizador(token ? `/public/dashboards/${encodeURIComponent(token)}` : null);
  const query = controle.query;
  const [pdf, setPdf] = useState(false);

  if (query.isLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-bp-cream">
        <LoaderCircle className="size-8 animate-spin text-bp-primary" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    const message = query.error instanceof ApiError ? query.error.message : "Link inválido.";
    return (
      <div className="grid min-h-screen place-items-center bg-bp-cream p-6 text-center">
        <div>
          <p className="text-lg font-semibold text-neutral-800 dark:text-neutral-200">Painel não disponível</p>
          <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">{message}</p>
        </div>
      </div>
    );
  }

  const dashboard = query.data;
  return (
    <div className="min-h-screen bg-bp-cream p-4 lg:p-6">
      <PainelVisualizador
        controle={controle}
        cabecalho={
          <>
            <header className="mb-5 flex items-center gap-2 text-bp-primary">
              <Sparkles className="size-4" />
              <span className="text-xs font-bold uppercase tracking-[0.16em]">BP Analytics Studio · link público</span>
              <button
                type="button"
                onClick={() => setPdf(true)}
                className="ml-auto flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-bp-primary print:hidden"
              >
                <FileDown className="size-3.5" /> Exportar PDF
              </button>
            </header>
            <h1 className="mb-1 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">{dashboard.name}</h1>
            {dashboard.description && <p className="mb-5 text-sm text-neutral-500 dark:text-neutral-400">{dashboard.description}</p>}
          </>
        }
      />
      {pdf && <RelatorioPdf controle={controle} onFechar={() => setPdf(false)} />}
    </div>
  );
}

type AoSelecionar = (campo: string, valor: string | number, rotulo: string, campoRotulo: string, granularidade?: string, excluir?: (string | number)[]) => void;

/** Prévia do painel publicado no formato da prévia do Studio — barras, linha e rosca usam
 * o mesmo desenho do Studio (PreviewVisual): ordem, cores por categoria, legenda, rolagem,
 * eixos e rótulos iguais nos dois lugares. */
function paraPreviewDoStudio(preview: PreviewResponse): IndicatorPreview {
  const porColuna = <T,>(valor: (coluna: PreviewColumn) => T | null | undefined): Record<string, T> => {
    const saida: Record<string, T> = {};
    for (const coluna of preview.columns) {
      const v = valor(coluna);
      if (v !== null && v !== undefined) saida[coluna.key] = v;
    }
    return saida;
  };
  return {
    columns: preview.columns.map((coluna) => coluna.key),
    columnLabels: porColuna((coluna) => coluna.label),
    columnTipos: porColuna((coluna) => coluna.tipo as TipoCampo | null | undefined),
    columnPapeis: porColuna((coluna) => coluna.papel),
    columnGranularidades: porColuna<Granularidade>((coluna) => (ehGranularidade(coluna.granularidade) ? coluna.granularidade : null)),
    columnAgregacoes: porColuna((coluna) => coluna.agregacao),
    rows: preview.rows,
    total_rows: preview.total_rows,
    total: preview.total ?? null,
  };
}

const VISUAL_PADRAO: VisualizationSettings = { showDataLabels: true, numberFormat: "number", orientation: "vertical" };

export function PublicTileBody({ tile, fill = false, onSelecionar, selecionado = null }: { tile: PublicTile; fill?: boolean; onSelecionar?: AoSelecionar; selecionado?: string | number | null }) {
  // SVG (stroke/fill) não responde à classe `dark:` do Tailwind, só a valor JS —
  // ver useChartColors.ts, usado pelos outros gráficos do app pelo mesmo motivo.
  const cores = useCoresGrafico();
  const boxClass = fill ? "h-full" : "h-40";
  if (tile.preview_error) {
    return <p className={`grid ${boxClass} place-items-center text-center text-sm text-red-600 dark:text-red-400`}>{tile.preview_error}</p>;
  }
  const preview = tile.preview;
  if (!preview) return <p className={`grid ${boxClass} place-items-center text-sm text-neutral-400 dark:text-neutral-500`}>Sem dados.</p>;

  const numericKeys = preview.columns.filter((column) => preview.rows.some((row) => typeof row[column.key] === "number"));
  const type = tile.visualization.type ?? "kpi";
  const ajustes = tile.visualization;
  // Cartão / Medidor com campo em Eixo: um por categoria (mesma regra do Studio).
  const porCategoria =
    type === "kpi" || type === "gauge"
      ? cartoesDaPrevia({
          colunas: preview.columns.map((c) => ({ key: c.key, label: c.label, tipo: c.tipo ?? null, papel: c.papel ?? null })),
          linhas: preview.rows,
          total: preview.total,
          totalLinhas: preview.total_rows,
          settings: tile.visualization as unknown as Partial<VisualizationSettings>,
          formatar: (valor: unknown) => formatValue(valor, ajustes),
          medidor: type === "gauge",
        })
      : null;
  if (porCategoria && type === "kpi") {
    return (
      <div className={boxClass}>
        <CartoesPorCategoria cartoes={porCategoria.cartoes} estilo={tile.visualization.kpi} compacto rodape={porCategoria.rodape} />
      </div>
    );
  }
  if (porCategoria && type === "gauge") {
    return (
      <div className={boxClass}>
        <MedidoresPorCategoria cartoes={porCategoria.cartoes} meta={tile.visualization.goal} corPadrao={cores.sequencial1} corTrilha={cores.gridline} compacto rodape={porCategoria.rodape} />
      </div>
    );
  }

  if (type === "kpi") {
    // Mesmo card de número do Studio (KpiVisual), com a aparência da aba Formatar.
    const itens =
      numericKeys.length > 1
        ? numericKeys.map((column) => ({ rotulo: column.label, valor: formatValue(preview.rows[0]?.[column.key] ?? null, ajustes) }))
        : [
            {
              rotulo: ajustes.kpi?.rotulo?.trim() || ROTULO_KPI_PADRAO,
              valor: formatValue(numericKeys[0] ? preview.rows[0]?.[numericKeys[0].key] : null, ajustes),
            },
          ];
    return (
      <div className={boxClass}>
        <KpiVisual itens={itens} estilo={ajustes.kpi} />
      </div>
    );
  }
  if (type === "planilha") {
    // Mesma planilha do Studio (fonte, tamanhos, cores e formato de data da aba Formatar → "Planilha").
    const tipoDa = (chave: string) => preview.columns.find((c) => c.key === chave)?.tipo;
    const formatarCelula = (chave: string, valor: unknown) => {
      const tipo = tipoDa(chave);
      if (tipo === "booleano") return valor === true || valor === 1 || valor === "S" ? "Sim" : valor === false || valor === 0 || valor === "N" ? "Não" : valor == null ? "" : String(valor);
      if (tipo === "identificador" || tipo === "texto" || tipo === "texto_longo") return valor == null ? "" : String(valor);
      if (tipo === "data" || tipo === "data_hora") {
        const data = formatarDataCurta(valor, tile.visualization.planilha?.formatoData);
        if (data) return data;
      }
      return formatValue(valor as string | number | null, formatoDaColuna(tile.visualization.formatoColunas, chave));
    };
    return (
      <div className={fill ? "h-full" : "h-72"}>
        <PlanilhaVisual colunas={preview.columns.map((c) => ({ key: c.key, label: c.label }))} linhas={preview.rows} formatar={formatarCelula} estilo={tile.visualization.planilha} />
      </div>
    );
  }
  if (type === "table") {
    return (
      <div className={`${fill ? "h-full" : "max-h-52"} overflow-auto rounded-lg border border-neutral-200 dark:border-neutral-800`}>
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-800"><tr>{preview.columns.map((c) => <th key={c.key} className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-neutral-500 dark:text-neutral-400">{c.label}</th>)}</tr></thead>
          <tbody>{preview.rows.map((row, i) => <tr key={i} className="border-t border-neutral-100 dark:border-neutral-800">{preview.columns.map((c) => <td key={c.key} className="whitespace-nowrap px-3 py-2 text-neutral-700 dark:text-neutral-300">{formatarDataCurta(row[c.key]) ?? formatValue(row[c.key], formatoDaColuna(tile.visualization.formatoColunas, c.key))}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  if (type === "progress") {
    const key = numericKeys[0]?.key;
    const valor = Number(key ? preview.rows[0]?.[key] ?? 0 : 0);
    return (
      <div className={boxClass}>
        <BarraProgresso valor={valor} meta={ajustes.goal} formatar={(v) => formatValue(v, ajustes)} cor={cores.sequencial1} corTrilha={cores.gridline} compacto />
      </div>
    );
  }
  if (type === "gauge") {
    const key = numericKeys[0]?.key;
    const value = Number(key ? preview.rows[0]?.[key] ?? 0 : 0);
    const goal = tile.visualization.goal;
    const pct = goal ? Math.max(0, Math.min(1, value / goal)) : null;
    const circumference = 251.2;
    return (
      <div className={`flex ${boxClass} flex-col items-center justify-center gap-1`}>
        <svg viewBox="0 0 200 110" width={140} height={77}>
          <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke={cores.gridline} strokeWidth={14} strokeLinecap="round" />
          {pct !== null && <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke={cores.sequencial1} strokeWidth={14} strokeLinecap="round" strokeDasharray={`${pct * circumference} ${circumference}`} />}
        </svg>
        <p className="-mt-1 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">{pct !== null ? `${Math.round(pct * 100)}%` : formatValue(value, ajustes)}</p>
        {goal && <p className="text-xs text-neutral-500 dark:text-neutral-400">{formatValue(value, ajustes)} de {formatValue(goal, ajustes)}</p>}
      </div>
    );
  }
  // Barras, colunas, linha e rosca: o mesmo visual do Studio, com os ajustes da aba Formatar.
  const settings = { ...VISUAL_PADRAO, ...(tile.visualization as unknown as Partial<VisualizationSettings>) } as VisualizationSettings;
  const rotuloDoCampo = (campo: string) => preview.columns.find((c) => c.key === campo)?.label ?? campo;
  return (
    <div className={fill ? "h-full" : "h-64"}>
      <PreviewVisual
        preview={paraPreviewDoStudio(preview)}
        type={type}
        settings={settings}
        compact
        chartHeight="100%"
        categoriaSelecionada={selecionado}
        onSelecionarCategoria={
          onSelecionar
            ? (campo, valor, rotulo, granularidade, excluir) => {
                if (valor === null) return;
                onSelecionar(campo, valor, rotulo, rotuloDoCampo(campo), granularidade, excluir);
              }
            : undefined
        }
      />
    </div>
  );
}

/** Um visual do painel, carregado sozinho: pede os dados em .../visual/{id} na fila do
 * navegador (visíveis do topo primeiro), respeitando a aba "Dados" do visual (imediato,
 * ao ficar visível ou ao clicar; recarga periódica pausada fora da tela/aba oculta).
 * Erro fica só neste visual, com "Tentar de novo". Painel antigo (tile já com dados):
 * mostra direto. */
function VisualDoPainel({
  base,
  corpo,
  tile,
  fill = false,
  onSelecionar,
  selecionado = null,
}: {
  base: string | null;
  corpo: Record<string, unknown>;
  tile: PublicTile;
  fill?: boolean;
  onSelecionar?: AoSelecionar;
  selecionado?: string | number | null;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const forcar = useForcar();
  const dados = normalizarDados(tile.dados);
  const carga = useCarregamentoVisual({ dados, recargaMinimaS: tile.recarga_minima_s ?? 30, ref: caixa });
  const pendente = tile.pendente === true;
  const query = useQuery({
    queryKey: ["painel-visual", base, tile.id, corpo],
    queryFn: ({ signal }) => {
      const forcado = forcar.consumir();
      return naFila(
        prioridadeDoVisual(tile.y, tile.x, carga.visivel),
        () =>
          apiFetch<PublicTile>(`${base}/visual/${encodeURIComponent(tile.id)}`, {
            method: "POST",
            signal,
            body: JSON.stringify({ ...corpo, forcar: forcado }),
          }),
        signal,
      );
    },
    enabled: Boolean(base) && pendente && carga.habilitado,
    refetchInterval: carga.refetchInterval,
    retry: false,
    staleTime: 30 * 1000,
    // Trocar o filtro mantém o gráfico anterior na tela até o novo chegar.
    placeholderData: (anterior) => anterior,
  });
  const atualizar = () => {
    forcar.marcar();
    void query.refetch();
  };
  useAoAtualizarTudo(base, () => {
    if (pendente && carga.habilitado) atualizar();
  });
  // Card de número: "Atualizado há" numa faixa própria (nunca sobre o valor); some em card baixo.
  const numero = tile.visualization?.type === "kpi";
  const cardBaixo = useCardBaixo(caixa, numero && fill);
  let conteudo: ReactNode;
  if (!pendente) {
    conteudo = <PublicTileBody tile={tile} fill={fill} onSelecionar={onSelecionar} selecionado={selecionado} />;
  } else if (!carga.habilitado) {
    conteudo = carga.aguardandoClique ? <CarregarVisual onCarregar={carga.carregar} /> : <SkeletonVisual tipo={tile.visualization?.type} />;
  } else if (query.data) {
    const resolvido: PublicTile = { ...tile, ...query.data, pendente: false };
    conteudo = resolvido.preview_error ? (
      <ErroVisual mensagem={resolvido.preview_error} onTentar={atualizar} />
    ) : numero && fill ? (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1">
          <PublicTileBody tile={resolvido} fill={fill} onSelecionar={onSelecionar} selecionado={selecionado} />
        </div>
        {!cardBaixo && (
          <div className="relative h-4 shrink-0">
            <AtualizadoHa meta={metaDaResposta(resolvido.preview)} carregando={query.isFetching} onAtualizar={atualizar} intervalo={carga.intervalo} pausado={carga.recargaPausada} />
          </div>
        )}
      </div>
    ) : (
      <>
        <PublicTileBody tile={resolvido} fill={fill} onSelecionar={onSelecionar} selecionado={selecionado} />
        <AtualizadoHa meta={metaDaResposta(resolvido.preview)} carregando={query.isFetching} onAtualizar={atualizar} intervalo={carga.intervalo} pausado={carga.recargaPausada} />
      </>
    );
  } else if (query.isError) {
    const mensagem = query.error instanceof ApiError ? query.error.message : "Não foi possível carregar este visual.";
    conteudo = <ErroVisual mensagem={mensagem} onTentar={atualizar} />;
  } else {
    conteudo = <SkeletonVisual tipo={tile.visualization?.type} />;
  }
  return (
    <div ref={caixa} className={fill ? "relative h-full" : pendente && !query.data ? "relative h-40" : "relative"}>
      {conteudo}
    </div>
  );
}
