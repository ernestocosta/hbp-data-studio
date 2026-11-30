import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Code2,
  Database,
  FileArchive,
  FileText,
  LayoutDashboard,
  LayoutGrid,
  List,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sigma,
  TerminalSquare,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { IconeTipoCampo } from "@/features/studio/IconeTipoCampo";

import { useAuth } from "@/app/useAuth";
import { IconeBanco } from "@/features/conexoes/NovaConexaoDialog";
import { chaveBanco, ID_ORACLE_PADRAO, suportaSql } from "@/features/conexoes/SeletorBanco";
import { conexoesApi, corDoDriver, enderecoConexao } from "@/features/conexoes/tipos";
import { EditarMetadadoModal } from "@/features/studio/EditarMetadadoModal";
import { normalizeCatalog, SqlLabModal } from "@/features/studio/StudioPage";
import type { CatalogDataset, CatalogField } from "@/features/studio/types";
import { apiFetch, ApiError } from "@/lib/api";

/**
 * "Metadados": o catálogo de fontes de dados do Studio separado por banco de dados.
 * Sem banco escolhido, a tela mostra só os bancos (nenhuma consulta misturada); ao
 * escolher um, aparecem os metadados dele com abas de categoria, busca (nome, código,
 * descrição ou campo), filtro de uso, lista ou grade e o detalhe na lateral (campos,
 * métricas, painéis que usam, Editar, Ver SQL e Excluir). O banco escolhido fica na URL
 * (?banco=0), então dá para recarregar ou mandar o link.
 */

const CATEGORIA_VAZIA = "Sem categoria";
const CORES_CATEGORIA: Record<string, string> = {
  faturamento: "#0e9fb3",
  administrativo: "#8b5cf6",
  assistencial: "#16a34a",
  enfermagem: "#d97706",
  financeiro: "#0284c7",
  "rh": "#db2777",
  [CATEGORIA_VAZIA.toLowerCase()]: "#64748b",
};
const PALETA = ["#0e9fb3", "#8b5cf6", "#16a34a", "#d97706", "#db2777", "#0284c7", "#ca8a04", "#dc2626"];
const VISAO_KEY = "bp.metadados.visao";
const POR_PAGINA = [10, 20, 50];

type Uso = "todos" | "uso" | "sem";
type Visao = "lista" | "grade";

type Banco = {
  chave: string;
  nome: string;
  tipo: string;
  endereco: string;
  padrao: boolean;
  /** true ativo/testada ok, false falhou ou inativa, null sem teste. */
  status: boolean | null;
  statusTexto: string;
};

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

function categoriaDe(dataset: CatalogDataset): string {
  return dataset.domain || CATEGORIA_VAZIA;
}

function corDaCategoria(nome: string): string {
  const chave = normalizar(nome);
  if (CORES_CATEGORIA[chave]) return CORES_CATEGORIA[chave];
  let soma = 0;
  for (const letra of chave) soma = (soma * 31 + letra.charCodeAt(0)) >>> 0;
  return PALETA[soma % PALETA.length];
}

/** Painéis (nome) que usam cada metadado — lido de layout.metadados de cada painel. */
function usoPorMetadado(resposta: unknown): Map<string, string[]> {
  const uso = new Map<string, string[]>();
  const lista = Array.isArray(resposta) ? resposta : [];
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const painel = item as { name?: unknown; layout?: unknown };
    const layout = painel.layout && typeof painel.layout === "object" && !Array.isArray(painel.layout) ? (painel.layout as { metadados?: unknown }) : {};
    const ids = Array.isArray(layout.metadados) ? layout.metadados : [];
    for (const id of ids) {
      const chave = String(id);
      uso.set(chave, [...(uso.get(chave) ?? []), String(painel.name ?? "Painel")]);
    }
  }
  return uso;
}

function IconeCampo({ campo, metrica }: { campo: CatalogField; metrica: boolean }) {
  const classe = "size-3 shrink-0 text-neutral-400";
  if (metrica || campo.kind === "metric") return <Sigma className={classe} />;
  return <IconeTipoCampo campo={campo} className={classe} />;
}

function camposSemMetricas(dataset: CatalogDataset): CatalogField[] {
  return dataset.fields.filter((campo) => !dataset.metrics.some((metrica) => metrica.key === campo.key));
}

function lerVisao(): Visao {
  try {
    return window.localStorage.getItem(VISAO_KEY) === "grade" ? "grade" : "lista";
  } catch {
    return "lista";
  }
}

function plural(n: number, um: string, varios: string): string {
  return n + " " + (n === 1 ? um : varios);
}

export function MetadadosPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { usuario } = useAuth();
  const podeVerSql = usuario?.role === "admin" || Boolean(usuario?.roles?.some((papel) => papel === "developer" || papel === "governance"));
  const [params, setParams] = useSearchParams();
  const banco = params.get("banco") ?? "";
  const [buscaBanco, setBuscaBanco] = useState("");
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState<string>("");
  const [uso, setUso] = useState<Uso>("todos");
  const [visao, setVisao] = useState<Visao>(lerVisao);
  const [porPagina, setPorPagina] = useState(10);
  const [pagina, setPagina] = useState(1);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [sqlLabAberto, setSqlLabAberto] = useState(false);
  const [recemCriado, setRecemCriado] = useState<string | null>(null);

  const catalogQuery = useQuery({
    queryKey: ["studio", "catalog"],
    queryFn: () => apiFetch<unknown>("/studio/catalog"),
    staleTime: 5 * 60 * 1000,
  });
  const dashboardsQuery = useQuery({
    queryKey: ["studio", "dashboards"],
    queryFn: () => apiFetch<unknown>("/studio/dashboards"),
  });
  // Conexões cadastradas (admin/desenvolvedor). Sem permissão, os bancos saem só dos metadados.
  const conexoesQuery = useQuery({ queryKey: ["conexoes", "lista"], queryFn: conexoesApi.listar, retry: false, staleTime: 60 * 1000 });
  const driversQuery = useQuery({ queryKey: ["conexoes", "drivers"], queryFn: conexoesApi.drivers, retry: false, staleTime: 30 * 60 * 1000 });
  const drivers = driversQuery.data?.drivers;

  const datasets = useMemo(() => normalizeCatalog(catalogQuery.data), [catalogQuery.data]);
  const usoMapa = useMemo(() => usoPorMetadado(dashboardsQuery.data), [dashboardsQuery.data]);

  // Um metadado = um banco. Bancos = conexões que aceitam SQL + qualquer banco de onde já
  // vem algum metadado (Oracle MV padrão sempre primeiro).
  const bancos = useMemo(() => {
    const mapa = new Map<string, Banco>();
    for (const conexao of conexoesQuery.data ?? []) {
      const chave = String(conexao.id);
      const driver = drivers?.find((item) => item.id === conexao.db_type);
      const temMetadado = datasets.some((dataset) => chaveBanco(dataset.conexao_id) === chave);
      if (!temMetadado && (!conexao.is_active || !suportaSql(driver, conexao.db_type))) continue;
      const padrao = conexao.id === ID_ORACLE_PADRAO;
      const status = !conexao.is_active ? false : conexao.last_test_ok;
      mapa.set(chave, {
        chave,
        nome: padrao ? "Oracle MV" : conexao.name,
        tipo: conexao.db_type,
        endereco: padrao ? "Soul MV — conexão institucional" : enderecoConexao(conexao, drivers),
        padrao,
        status: padrao ? true : status,
        statusTexto: padrao ? "Conexão padrão" : !conexao.is_active ? "Conexão inativa" : conexao.last_test_ok === false ? "Último teste falhou" : conexao.last_test_ok ? "Conexão ativa" : "Ainda não testada",
      });
    }
    for (const dataset of datasets) {
      const chave = chaveBanco(dataset.conexao_id);
      if (mapa.has(chave)) continue;
      const padrao = chave === String(ID_ORACLE_PADRAO);
      mapa.set(chave, {
        chave,
        nome: padrao ? "Oracle MV" : dataset.conexao_nome || "Conexão " + chave,
        tipo: dataset.conexao_tipo || "oracle",
        endereco: padrao ? "Soul MV — conexão institucional" : "",
        padrao,
        status: padrao ? true : null,
        statusTexto: padrao ? "Conexão padrão" : "Conexão de dados",
      });
    }
    return [...mapa.values()].sort((a, b) => (a.padrao ? -1 : b.padrao ? 1 : a.nome.localeCompare(b.nome, "pt-BR")));
  }, [conexoesQuery.data, drivers, datasets]);

  const porBanco = useMemo(() => {
    const mapa = new Map<string, CatalogDataset[]>();
    for (const dataset of datasets) {
      const chave = chaveBanco(dataset.conexao_id);
      mapa.set(chave, [...(mapa.get(chave) ?? []), dataset]);
    }
    return mapa;
  }, [datasets]);

  const bancoAtual = bancos.find((item) => item.chave === banco) ?? null;
  const doBanco = bancoAtual ? (porBanco.get(bancoAtual.chave) ?? []) : [];
  const contagemCategorias = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const dataset of doBanco) mapa.set(categoriaDe(dataset), (mapa.get(categoriaDe(dataset)) ?? 0) + 1);
    return [...mapa.entries()].sort((a, b) => (a[0] === CATEGORIA_VAZIA ? 1 : b[0] === CATEGORIA_VAZIA ? -1 : a[0].localeCompare(b[0], "pt-BR")));
  }, [doBanco]);

  const termo = normalizar(busca);
  const filtrados = doBanco.filter((dataset) => {
    if (categoria && categoriaDe(dataset) !== categoria) return false;
    const paineis = usoMapa.get(dataset.id) ?? [];
    if (uso === "uso" && !paineis.length) return false;
    if (uso === "sem" && paineis.length) return false;
    if (!termo) return true;
    const campos = [...dataset.fields, ...dataset.metrics].map((campo) => campo.label + " " + campo.key).join(" ");
    return normalizar(dataset.name + " " + dataset.id + " " + (dataset.description ?? "") + " " + (dataset.domain ?? "") + " " + campos).includes(termo);
  });
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const visiveis = filtrados.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);
  const datasetDetalhe = detalhe ? datasets.find((dataset) => dataset.id === detalhe) ?? null : null;

  // Trocou banco/filtro: volta para a página 1.
  useEffect(() => {
    setPagina(1);
  }, [banco, categoria, busca, uso, porPagina]);

  // Banco que não existe mais (ou sem permissão): volta para a escolha de banco.
  useEffect(() => {
    if (banco && !catalogQuery.isLoading && !conexoesQuery.isLoading && !bancoAtual) {
      setParams({}, { replace: true });
    }
  }, [banco, bancoAtual, catalogQuery.isLoading, conexoesQuery.isLoading, setParams]);

  function escolherBanco(chave: string | null) {
    setCategoria("");
    setBusca("");
    setUso("todos");
    setDetalhe(null);
    setMenu(null);
    setParams(chave === null ? {} : { banco: chave });
  }

  function mudarVisao(nova: Visao) {
    setVisao(nova);
    try {
      window.localStorage.setItem(VISAO_KEY, nova);
    } catch {
      /* sem armazenamento: só não lembra a escolha */
    }
  }

  const excluir = useMutation({
    mutationFn: (dataset: CatalogDataset) => apiFetch<unknown>("/studio/catalog/" + dataset.id, { method: "DELETE" }),
    onSuccess: (_resposta, dataset) => {
      if (detalhe === dataset.id) setDetalhe(null);
      return queryClient.invalidateQueries({ queryKey: ["studio", "catalog"] });
    },
  });

  function confirmarExclusao(dataset: CatalogDataset) {
    const paineis = usoMapa.get(dataset.id) ?? [];
    const aviso = paineis.length
      ? "\n\nEle é usado em " + paineis.length + " painel(is): " + paineis.slice(0, 5).join(", ") + (paineis.length > 5 ? "…" : "") + ". Os cards desses painéis param de funcionar."
      : "";
    if (window.confirm("Excluir o metadado “" + dataset.name + "”?" + aviso)) excluir.mutate(dataset);
  }

  const verSql = (id: string) => navigate("/admin/consultas?dataset=" + id);
  const termoBanco = normalizar(buscaBanco);
  const bancosVisiveis = termoBanco ? bancos.filter((item) => normalizar(item.nome + " " + corDoDriver(drivers, item.tipo).nome).includes(termoBanco)) : bancos;
  const carregando = catalogQuery.isLoading;

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <nav className="mb-1 flex items-center gap-1.5 text-xs text-neutral-400">
            <Database className="size-3.5 text-bp-primary" />
            {bancoAtual ? (
              <>
                <button type="button" onClick={() => escolherBanco(null)} className="font-semibold uppercase tracking-[0.14em] text-bp-primary hover:underline">
                  Metadados
                </button>
                <span>/</span>
                <span className="font-semibold text-neutral-600 dark:text-neutral-300">{bancoAtual.nome}</span>
              </>
            ) : (
              <span className="font-semibold uppercase tracking-[0.14em] text-bp-primary">Metadados</span>
            )}
          </nav>
          <h1 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">Fontes de dados dos painéis</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {datasets.length} metadado(s) em {plural(bancos.length, "banco", "bancos")}. Escolha um banco para ver os metadados dele — cada banco tem os seus.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {podeVerSql && (
            <button
              type="button"
              onClick={() => navigate("/admin/weknow")}
              className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-2 text-sm font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
            >
              <FileArchive className="size-4" /> Importar do weKnow
            </button>
          )}
          <button
            type="button"
            onClick={() => setSqlLabAberto(true)}
            className="flex items-center gap-1.5 rounded-md bg-bp-primary px-3 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover"
          >
            <Plus className="size-4" /> Novo metadado (SQL Lab)
          </button>
        </div>
      </header>

      {catalogQuery.isError && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {catalogQuery.error instanceof ApiError ? catalogQuery.error.message : "Não foi possível carregar o catálogo."}
        </p>
      )}
      {excluir.isError && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {excluir.error instanceof ApiError ? excluir.error.message : "Não foi possível excluir o metadado."}
        </p>
      )}

      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        {/* Faixa de bancos no topo. */}
        <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 bg-neutral-50/80 px-3 py-2.5 dark:border-neutral-800 dark:bg-neutral-950/40">
          <span className="px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
            Bancos de dados <span className="ml-1 text-neutral-500">{bancos.length}</span>
          </span>
          {bancos.length > 3 && (
            <label className="relative w-full sm:w-48">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
              <input
                value={buscaBanco}
                onChange={(event) => setBuscaBanco(event.target.value)}
                placeholder="Localizar banco…"
                className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-8 pr-2 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
              />
            </label>
          )}
          <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto p-0.5">
            {bancosVisiveis.map((item) => {
              const { sigla, cor, nome } = corDoDriver(drivers, item.tipo);
              const ativo = item.chave === banco;
              return (
                <button
                  key={item.chave}
                  type="button"
                  onClick={() => escolherBanco(ativo ? null : item.chave)}
                  title={nome + (item.endereco ? " · " + item.endereco : "")}
                  className={cx(
                    "flex shrink-0 items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition",
                    ativo
                      ? "border-bp-primary bg-bp-primary-muted ring-1 ring-bp-primary/40"
                      : "border-neutral-200 bg-white hover:border-bp-primary/50 dark:border-neutral-700 dark:bg-neutral-900",
                  )}
                >
                  <IconeBanco sigla={sigla} cor={cor} tamanho="md" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                      {item.nome}
                      {item.padrao && <SeloPadrao />}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                      <PontoStatus status={item.status} /> {nome}
                    </span>
                  </span>
                  <span className="ml-1 rounded-full bg-neutral-100 px-2 text-[11px] font-semibold tabular-nums text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                    {porBanco.get(item.chave)?.length ?? 0}
                  </span>
                </button>
              );
            })}
            {!carregando && bancosVisiveis.length === 0 && <span className="px-2 py-2 text-xs text-neutral-400">Nenhum banco encontrado.</span>}
          </div>
          {podeVerSql && (
            <button type="button" onClick={() => navigate("/admin/conexoes")} className="ml-auto shrink-0 px-1 text-xs font-semibold text-bp-primary hover:underline">
              Conexões ›
            </button>
          )}
        </div>

        {carregando ? (
          <div className="grid min-h-72 place-items-center">
            <LoaderCircle className="size-8 animate-spin text-bp-primary" />
          </div>
        ) : !bancoAtual ? (
          <EscolhaDeBanco
            bancos={bancos}
            porBanco={porBanco}
            uso={usoMapa}
            drivers={drivers}
            onEscolher={escolherBanco}
            onNovaConexao={podeVerSql ? () => navigate("/admin/conexoes") : undefined}
            onNovoMetadado={() => setSqlLabAberto(true)}
          />
        ) : (
          <div className="flex min-h-[28rem] flex-col">
            {/* Cabeçalho do banco escolhido. */}
            <div className="flex flex-wrap items-center gap-4 border-b border-neutral-200 px-4 py-4 dark:border-neutral-800 sm:px-5">
              <IconeBanco sigla={corDoDriver(drivers, bancoAtual.tipo).sigla} cor={corDoDriver(drivers, bancoAtual.tipo).cor} tamanho="lg" />
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  {bancoAtual.nome} {bancoAtual.padrao && <SeloPadrao />}
                </h2>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                  <span>{corDoDriver(drivers, bancoAtual.tipo).nome}</span>
                  {bancoAtual.endereco && <span className="truncate">{bancoAtual.endereco}</span>}
                  <span className="flex items-center gap-1">
                    <PontoStatus status={bancoAtual.status} /> {bancoAtual.statusTexto}
                  </span>
                </p>
              </div>
              <div className="flex gap-6 px-2">
                <Numero valor={doBanco.length} rotulo="Metadados" />
                <Numero valor={doBanco.filter((dataset) => (usoMapa.get(dataset.id) ?? []).length > 0).length} rotulo="Em uso" />
                <Numero valor={doBanco.filter((dataset) => !(usoMapa.get(dataset.id) ?? []).length).length} rotulo="Sem uso" />
              </div>
              <div className="ml-auto flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => escolherBanco(null)}
                  className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-2 text-sm font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
                >
                  <ArrowLeft className="size-4" /> Bancos
                </button>
                <button
                  type="button"
                  onClick={() => setSqlLabAberto(true)}
                  className="flex items-center gap-1.5 rounded-md bg-bp-primary px-3 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover"
                >
                  <Plus className="size-4" /> Novo metadado neste banco
                </button>
              </div>
            </div>

            {doBanco.length === 0 ? (
              <div className="grid flex-1 place-items-center px-4 py-14 text-center">
                <div>
                  <TerminalSquare className="mx-auto mb-2 size-8 text-bp-primary" />
                  <p className="font-medium text-neutral-700 dark:text-neutral-200">Nenhum metadado em {bancoAtual.nome}</p>
                  <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                    {bancoAtual.status === false
                      ? "A conexão está com problema. Teste em Administração › Conexões de dados antes de criar metadados."
                      : "Crie o primeiro metadado deste banco pelo SQL Lab (escolha este banco no primeiro passo)."}
                  </p>
                  <button type="button" onClick={() => setSqlLabAberto(true)} className="mt-3 font-semibold text-bp-primary hover:underline">
                    Criar no SQL Lab
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Abas de categoria. */}
                <div className="flex gap-1 overflow-x-auto border-b border-neutral-200 px-3 dark:border-neutral-800">
                  <AbaCategoria ativa={categoria === ""} onClick={() => setCategoria("")} rotulo="Todas" total={doBanco.length} />
                  {contagemCategorias.map(([nome, total]) => (
                    <AbaCategoria key={nome} ativa={categoria === nome} onClick={() => setCategoria(nome)} rotulo={nome} total={total} cor={corDaCategoria(nome)} />
                  ))}
                </div>

                {/* Busca, uso e visão. */}
                <div className="flex flex-wrap items-center gap-2 px-4 py-3">
                  <label className="relative min-w-56 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
                    <input
                      value={busca}
                      onChange={(event) => setBusca(event.target.value)}
                      placeholder={"Buscar em " + bancoAtual.nome + " por nome, código, descrição ou campo…"}
                      className="w-full rounded-md border border-neutral-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/15 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                    />
                  </label>
                  <Segmentos
                    valor={uso}
                    onChange={setUso}
                    opcoes={[
                      ["todos", "Todos"],
                      ["uso", "Em uso"],
                      ["sem", "Sem uso"],
                    ]}
                  />
                  <Segmentos
                    valor={visao}
                    onChange={mudarVisao}
                    opcoes={[
                      ["lista", <span key="l" className="flex items-center gap-1"><List className="size-3.5" /> Lista</span>],
                      ["grade", <span key="g" className="flex items-center gap-1"><LayoutGrid className="size-3.5" /> Grade</span>],
                    ]}
                  />
                </div>

                <div className="flex-1 px-4 pb-2">
                  {filtrados.length === 0 ? (
                    <p className="py-12 text-center text-sm text-neutral-500 dark:text-neutral-400">Nenhum metadado com esses filtros em {bancoAtual.nome}.</p>
                  ) : visao === "lista" ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[720px] text-sm">
                        <thead>
                          <tr className="border-b border-neutral-200 text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400 dark:border-neutral-800">
                            <th className="px-2 py-2">Nome do metadado</th>
                            <th className="px-2 py-2">Categoria</th>
                            <th className="px-2 py-2">Estrutura</th>
                            <th className="px-2 py-2">Uso</th>
                            <th className="w-10 px-2 py-2" />
                          </tr>
                        </thead>
                        <tbody>
                          {visiveis.map((dataset) => {
                            const paineis = usoMapa.get(dataset.id) ?? [];
                            return (
                              <tr
                                key={dataset.id}
                                onClick={() => setDetalhe(dataset.id)}
                                className={cx(
                                  "cursor-pointer border-b border-neutral-100 transition-colors hover:bg-neutral-50 dark:border-neutral-800/70 dark:hover:bg-neutral-800/40",
                                  (detalhe === dataset.id || recemCriado === dataset.id) && "bg-bp-primary-muted/60",
                                )}
                              >
                                <td className="px-2 py-2.5">
                                  <div className="flex items-center gap-3">
                                    <span className="grid size-8 shrink-0 place-items-center rounded-md bg-bp-primary-muted text-bp-primary">
                                      <FileText className="size-4" />
                                    </span>
                                    <span className="min-w-0">
                                      <span className="block truncate font-semibold text-neutral-900 dark:text-neutral-100" title={dataset.name}>
                                        {dataset.name} <span className="text-[11px] font-normal text-neutral-400">#{dataset.id}</span>
                                      </span>
                                      <span className="block max-w-xl truncate text-xs text-neutral-500 dark:text-neutral-400">{dataset.description || "Sem descrição."}</span>
                                    </span>
                                  </div>
                                </td>
                                <td className="px-2 py-2.5">
                                  <SeloCategoria nome={categoriaDe(dataset)} />
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-xs text-neutral-600 dark:text-neutral-300">
                                  {plural(camposSemMetricas(dataset).length, "campo", "campos")} · {plural(dataset.metrics.length, "métrica", "métricas")}
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-xs">
                                  <TextoUso paineis={paineis} />
                                </td>
                                <td className="px-2 py-2.5 text-right" onClick={(event) => event.stopPropagation()}>
                                  <MenuAcoes
                                    aberto={menu === dataset.id}
                                    onAlternar={() => setMenu(menu === dataset.id ? null : dataset.id)}
                                    onFechar={() => setMenu(null)}
                                    onDetalhe={() => setDetalhe(dataset.id)}
                                    onEditar={() => setEditando(dataset.id)}
                                    onVerSql={podeVerSql ? () => verSql(dataset.id) : undefined}
                                    onExcluir={() => confirmarExclusao(dataset)}
                                    excluindo={excluir.isPending}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                      {visiveis.map((dataset) => {
                        const paineis = usoMapa.get(dataset.id) ?? [];
                        return (
                          <article
                            key={dataset.id}
                            onClick={() => setDetalhe(dataset.id)}
                            className={cx(
                              "flex cursor-pointer flex-col gap-2 rounded-xl border bg-white p-3 shadow-sm transition hover:border-bp-primary/50 dark:bg-neutral-900",
                              detalhe === dataset.id || recemCriado === dataset.id ? "border-bp-primary ring-2 ring-bp-primary/20" : "border-neutral-200 dark:border-neutral-800",
                            )}
                          >
                            <div className="flex items-start gap-2">
                              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-bp-primary-muted text-bp-primary">
                                <FileText className="size-4" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-semibold text-neutral-900 dark:text-neutral-100" title={dataset.name}>
                                  {dataset.name}
                                </span>
                                <span className="text-[11px] text-neutral-400">#{dataset.id}</span>
                              </span>
                              <span onClick={(event) => event.stopPropagation()}>
                                <MenuAcoes
                                  aberto={menu === dataset.id}
                                  onAlternar={() => setMenu(menu === dataset.id ? null : dataset.id)}
                                  onFechar={() => setMenu(null)}
                                  onDetalhe={() => setDetalhe(dataset.id)}
                                  onEditar={() => setEditando(dataset.id)}
                                  onVerSql={podeVerSql ? () => verSql(dataset.id) : undefined}
                                  onExcluir={() => confirmarExclusao(dataset)}
                                  excluindo={excluir.isPending}
                                />
                              </span>
                            </div>
                            <p className="line-clamp-2 text-xs text-neutral-600 dark:text-neutral-300">{dataset.description || "Sem descrição."}</p>
                            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                              <SeloCategoria nome={categoriaDe(dataset)} />
                              <TextoUso paineis={paineis} />
                            </div>
                            <p className="flex items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
                              <span className="flex items-center gap-1">
                                <Type className="size-3" /> {camposSemMetricas(dataset).length}
                              </span>
                              <span className="flex items-center gap-1">
                                <Sigma className="size-3" /> {dataset.metrics.length}
                              </span>
                            </p>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Rodapé: total e páginas. */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 px-4 py-2.5 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                  <span>
                    Exibindo {visiveis.length} de {filtrados.length} metadado(s)
                    {filtrados.length !== doBanco.length && <> (filtrados de {doBanco.length})</>}
                  </span>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5">
                      Por página
                      <select
                        value={porPagina}
                        onChange={(event) => setPorPagina(Number(event.target.value))}
                        className="rounded-md border border-neutral-200 bg-white px-1.5 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                      >
                        {POR_PAGINA.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Paginacao pagina={paginaAtual} total={totalPaginas} onIr={setPagina} />
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {datasetDetalhe && (
        <DetalheMetadado
          dataset={datasetDetalhe}
          paineis={usoMapa.get(datasetDetalhe.id) ?? []}
          banco={bancos.find((item) => item.chave === chaveBanco(datasetDetalhe.conexao_id)) ?? null}
          drivers={drivers}
          onFechar={() => setDetalhe(null)}
          onEditar={() => setEditando(datasetDetalhe.id)}
          onVerSql={podeVerSql ? () => verSql(datasetDetalhe.id) : undefined}
          onExcluir={() => confirmarExclusao(datasetDetalhe)}
          excluindo={excluir.isPending}
        />
      )}

      {sqlLabAberto && (
        <SqlLabModal
          onClose={() => setSqlLabAberto(false)}
          onCreated={(bruto) => {
            setSqlLabAberto(false);
            queryClient.invalidateQueries({ queryKey: ["studio", "catalog"] });
            const novo = normalizeCatalog([bruto])[0];
            if (novo) {
              setRecemCriado(novo.id);
              setCategoria("");
              setBusca("");
              setUso("todos");
              setParams({ banco: chaveBanco(novo.conexao_id) });
              setDetalhe(novo.id);
            }
          }}
        />
      )}
      {editando && <EditarMetadadoModal datasetId={editando} onClose={() => setEditando(null)} onViewSql={podeVerSql ? (id) => verSql(id) : undefined} />}
    </div>
  );
}

function SeloPadrao() {
  return <span className="rounded border border-neutral-300 px-1 text-[9px] font-bold uppercase leading-4 text-neutral-500 dark:border-neutral-600 dark:text-neutral-400">padrão</span>;
}

function PontoStatus({ status }: { status: boolean | null }) {
  return <span className={cx("inline-block size-1.5 shrink-0 rounded-full", status === true ? "bg-emerald-500" : status === false ? "bg-red-500" : "bg-neutral-400")} />;
}

function Numero({ valor, rotulo }: { valor: number; rotulo: string }) {
  return (
    <div>
      <div className="text-lg font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">{valor}</div>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">{rotulo}</div>
    </div>
  );
}

function SeloCategoria({ nome }: { nome: string }) {
  const cor = corDaCategoria(nome);
  return (
    <span className="inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ color: cor, backgroundColor: cor + "1f" }}>
      {nome}
    </span>
  );
}

function TextoUso({ paineis }: { paineis: string[] }) {
  return (
    <span className={cx("inline-flex items-center gap-1", paineis.length ? "text-neutral-600 dark:text-neutral-300" : "text-neutral-400")} title={paineis.join(", ")}>
      <LayoutDashboard className="size-3.5" />
      {paineis.length ? plural(paineis.length, "painel", "painéis") : "Sem uso"}
    </span>
  );
}

function AbaCategoria({ ativa, onClick, rotulo, total, cor }: { ativa: boolean; onClick: () => void; rotulo: string; total: number; cor?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors",
        ativa ? "border-bp-primary text-neutral-900 dark:text-neutral-100" : "border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200",
      )}
    >
      {cor && <span className="size-2 rounded-full" style={{ backgroundColor: cor }} />}
      {rotulo}
      <span className={cx("rounded-full px-1.5 text-[10px] tabular-nums", ativa ? "bg-bp-primary-muted text-bp-primary" : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800")}>{total}</span>
    </button>
  );
}

function Segmentos<T extends string>({ valor, onChange, opcoes }: { valor: T; onChange: (valor: T) => void; opcoes: [T, ReactNode][] }) {
  return (
    <div className="flex overflow-hidden rounded-md border border-neutral-200 dark:border-neutral-700">
      {opcoes.map(([chave, rotulo]) => (
        <button
          key={chave}
          type="button"
          onClick={() => onChange(chave)}
          className={cx(
            "px-3 py-1.5 text-xs font-semibold",
            valor === chave ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-500 hover:bg-neutral-50 dark:text-neutral-400 dark:hover:bg-neutral-800",
          )}
        >
          {rotulo}
        </button>
      ))}
    </div>
  );
}

function Paginacao({ pagina, total, onIr }: { pagina: number; total: number; onIr: (pagina: number) => void }) {
  if (total <= 1) return null;
  const numeros = new Set([1, total, pagina - 1, pagina, pagina + 1].filter((n) => n >= 1 && n <= total));
  const lista = [...numeros].sort((a, b) => a - b);
  const botao = "grid h-7 min-w-7 place-items-center rounded-md border px-1.5 text-xs font-semibold disabled:opacity-40";
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Página anterior" disabled={pagina <= 1} onClick={() => onIr(pagina - 1)} className={cx(botao, "border-neutral-200 dark:border-neutral-700")}>
        <ChevronLeft className="size-3.5" />
      </button>
      {lista.map((n, indice) => (
        <span key={n} className="flex items-center gap-1">
          {indice > 0 && n - lista[indice - 1] > 1 && <span className="px-0.5 text-neutral-400">…</span>}
          <button
            type="button"
            onClick={() => onIr(n)}
            className={cx(botao, n === pagina ? "border-bp-primary text-bp-primary" : "border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300")}
          >
            {n}
          </button>
        </span>
      ))}
      <button type="button" aria-label="Próxima página" disabled={pagina >= total} onClick={() => onIr(pagina + 1)} className={cx(botao, "border-neutral-200 dark:border-neutral-700")}>
        <ChevronRight className="size-3.5" />
      </button>
    </div>
  );
}

function MenuAcoes({
  aberto,
  onAlternar,
  onFechar,
  onDetalhe,
  onEditar,
  onVerSql,
  onExcluir,
  excluindo,
}: {
  aberto: boolean;
  onAlternar: () => void;
  onFechar: () => void;
  onDetalhe: () => void;
  onEditar: () => void;
  onVerSql?: () => void;
  onExcluir: () => void;
  excluindo: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onFechar();
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto, onFechar]);
  const item = "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-semibold";
  const executar = (acao: () => void) => () => {
    onFechar();
    acao();
  };
  return (
    <div ref={ref} className="relative inline-block">
      <button type="button" aria-label="Ações" onClick={onAlternar} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200">
        <MoreHorizontal className="size-4" />
      </button>
      {aberto && (
        <div className="absolute right-0 top-full z-30 mt-1 w-44 rounded-lg border border-neutral-200 bg-white p-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
          <button type="button" onClick={executar(onDetalhe)} className={cx(item, "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800")}>
            <Type className="size-3.5" /> Campos e detalhes
          </button>
          <button type="button" onClick={executar(onEditar)} className={cx(item, "text-bp-primary hover:bg-bp-primary-muted")}>
            <Pencil className="size-3.5" /> Editar
          </button>
          {onVerSql && (
            <button type="button" onClick={executar(onVerSql)} className={cx(item, "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800")}>
              <Code2 className="size-3.5" /> Ver SQL
            </button>
          )}
          <button type="button" disabled={excluindo} onClick={executar(onExcluir)} className={cx(item, "text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40")}>
            <Trash2 className="size-3.5" /> Excluir
          </button>
        </div>
      )}
    </div>
  );
}

function EscolhaDeBanco({
  bancos,
  porBanco,
  uso,
  drivers,
  onEscolher,
  onNovaConexao,
  onNovoMetadado,
}: {
  bancos: Banco[];
  porBanco: Map<string, CatalogDataset[]>;
  uso: Map<string, string[]>;
  drivers: Parameters<typeof corDoDriver>[0];
  onEscolher: (chave: string) => void;
  onNovaConexao?: () => void;
  onNovoMetadado: () => void;
}) {
  if (!bancos.length) {
    return (
      <div className="grid min-h-72 place-items-center px-4 text-center">
        <div>
          <TerminalSquare className="mx-auto mb-2 size-8 text-bp-primary" />
          <p className="font-medium text-neutral-700 dark:text-neutral-200">Nenhum metadado ainda</p>
          <button type="button" onClick={onNovoMetadado} className="mt-2 font-semibold text-bp-primary hover:underline">
            Criar o primeiro no SQL Lab
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="px-4 py-8 sm:px-8">
      <div className="mb-1 grid size-11 place-items-center rounded-xl bg-bp-primary-muted text-bp-primary">
        <Database className="size-5" />
      </div>
      <h2 className="mt-3 text-lg font-semibold text-neutral-900 dark:text-neutral-100">Selecione um banco de dados</h2>
      <p className="mb-6 mt-1 max-w-2xl text-sm text-neutral-500 dark:text-neutral-400">
        Os metadados ficam separados por banco. Clique em um banco aqui embaixo ou na faixa acima para ver as consultas dele.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {bancos.map((item) => {
          const lista = porBanco.get(item.chave) ?? [];
          const { sigla, cor, nome } = corDoDriver(drivers, item.tipo);
          const categorias = new Map<string, number>();
          for (const dataset of lista) categorias.set(categoriaDe(dataset), (categorias.get(categoriaDe(dataset)) ?? 0) + 1);
          const emUso = lista.filter((dataset) => (uso.get(dataset.id) ?? []).length > 0).length;
          return (
            <button
              key={item.chave}
              type="button"
              onClick={() => onEscolher(item.chave)}
              className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-bp-primary/60 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900"
            >
              <span className="flex items-center gap-3">
                <IconeBanco sigla={sigla} cor={cor} tamanho="lg" />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
                    {item.nome} {item.padrao && <SeloPadrao />}
                  </span>
                  <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400">
                    {nome}
                    {item.endereco ? " · " + item.endereco : ""}
                  </span>
                </span>
              </span>
              <span className="flex items-end justify-between gap-2">
                <span>
                  <span className="block text-2xl font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">{lista.length}</span>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">metadados</span>
                </span>
                <span className="text-right text-xs text-neutral-500 dark:text-neutral-400">
                  <span className="flex items-center justify-end gap-1">
                    <PontoStatus status={item.status} /> {item.statusTexto}
                  </span>
                  {emUso} em uso em painéis
                </span>
              </span>
              {lista.length > 0 ? (
                <>
                  <span className="flex h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                    {[...categorias.entries()].map(([categoria, total]) => (
                      <span key={categoria} style={{ width: (total / lista.length) * 100 + "%", backgroundColor: corDaCategoria(categoria) }} />
                    ))}
                  </span>
                  <span className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                    {[...categorias.entries()].map(([categoria, total]) => (
                      <span key={categoria} className="flex items-center gap-1">
                        <span className="size-2 rounded-sm" style={{ backgroundColor: corDaCategoria(categoria) }} />
                        {categoria} {total}
                      </span>
                    ))}
                  </span>
                </>
              ) : (
                <span className="text-xs text-neutral-400">Nenhum metadado criado neste banco ainda.</span>
              )}
              <span className="mt-auto text-xs font-semibold text-bp-primary">Abrir metadados →</span>
            </button>
          );
        })}
        {onNovaConexao && (
          <button
            type="button"
            onClick={onNovaConexao}
            className="grid min-h-44 place-items-center rounded-xl border-2 border-dashed border-neutral-200 text-sm font-semibold text-neutral-500 hover:border-bp-primary/50 hover:text-bp-primary dark:border-neutral-800 dark:text-neutral-400"
          >
            <span className="flex items-center gap-1.5">
              <Plus className="size-4" /> Nova conexão de banco
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

function DetalheMetadado({
  dataset,
  paineis,
  banco,
  drivers,
  onFechar,
  onEditar,
  onVerSql,
  onExcluir,
  excluindo,
}: {
  dataset: CatalogDataset;
  paineis: string[];
  banco: Banco | null;
  drivers: Parameters<typeof corDoDriver>[0];
  onFechar: () => void;
  onEditar: () => void;
  onVerSql?: () => void;
  onExcluir: () => void;
  excluindo: boolean;
}) {
  useEffect(() => {
    const aoTeclar = (event: KeyboardEvent) => {
      if (event.key === "Escape") onFechar();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);
  const campos = camposSemMetricas(dataset);
  const visual = banco ? corDoDriver(drivers, banco.tipo) : null;
  return (
    <>
      <button type="button" aria-label="Fechar detalhes" onClick={onFechar} className="fixed inset-0 z-40 cursor-default bg-black/20" />
      <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-start gap-3 border-b border-neutral-200 px-4 py-4 dark:border-neutral-800">
          {visual ? <IconeBanco sigla={visual.sigla} cor={visual.cor} tamanho="md" /> : <Database className="mt-1 size-5 text-bp-primary" />}
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">{dataset.name}</h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              <span>#{dataset.id}</span>
              {banco && <span>· {banco.nome}</span>}
              <SeloCategoria nome={categoriaDe(dataset)} />
            </p>
          </div>
          <button type="button" aria-label="Fechar" onClick={onFechar} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 text-sm">
          <p className="text-neutral-600 dark:text-neutral-300">{dataset.description || "Sem descrição."}</p>
          <div>
            <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Usado em</h4>
            {paineis.length ? (
              <ul className="space-y-1">
                {paineis.map((nome, indice) => (
                  <li key={nome + indice} className="flex items-center gap-1.5 text-neutral-700 dark:text-neutral-200">
                    <LayoutDashboard className="size-3.5 text-neutral-400" /> {nome}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-neutral-400">Não usado em painel.</p>
            )}
          </div>
          <div>
            <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Métricas ({dataset.metrics.length})</h4>
            <ListaCampos itens={dataset.metrics.map((campo) => ({ campo, metrica: true }))} vazio="Nenhuma métrica." />
          </div>
          <div>
            <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Campos ({campos.length})</h4>
            <ListaCampos itens={campos.map((campo) => ({ campo, metrica: false }))} vazio="Nenhum campo." />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-neutral-200 px-4 py-3 dark:border-neutral-800">
          <button
            type="button"
            onClick={onExcluir}
            disabled={excluindo}
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold text-neutral-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
          >
            <Trash2 className="size-3.5" /> Excluir
          </button>
          <span className="flex-1" />
          {onVerSql && (
            <button
              type="button"
              onClick={onVerSql}
              className="flex items-center gap-1 rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
            >
              <Code2 className="size-3.5" /> Ver SQL
            </button>
          )}
          <button type="button" onClick={onEditar} className="flex items-center gap-1 rounded-md bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-bp-primary-hover">
            <Pencil className="size-3.5" /> Editar
          </button>
        </div>
      </aside>
    </>
  );
}

function ListaCampos({ itens, vazio }: { itens: { campo: CatalogField; metrica: boolean }[]; vazio: string }) {
  if (!itens.length) return <p className="text-xs text-neutral-400">{vazio}</p>;
  return (
    <ul className="space-y-0.5 rounded-lg border border-neutral-100 p-2 dark:border-neutral-800">
      {itens.map(({ campo, metrica }) => (
        <li key={campo.key} className="flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-300" title={campo.description ?? campo.key}>
          <IconeCampo campo={campo} metrica={metrica} />
          <span className="truncate">{campo.label}</span>
          <span className="truncate font-mono text-[10px] text-neutral-400">{campo.key}</span>
          {metrica && campo.default_aggregation && (
            <span className="ml-auto shrink-0 rounded bg-bp-primary-muted px-1 text-[9px] font-semibold uppercase text-bp-primary">{campo.default_aggregation}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
