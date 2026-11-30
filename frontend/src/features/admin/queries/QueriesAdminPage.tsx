import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import CodeMirror from "@uiw/react-codemirror";
import { sql as sqlLang } from "@codemirror/lang-sql";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  AlertTriangle,
  ChevronDown,
  CircleCheck,
  Code2,
  Copy,
  Database,
  History,
  Info,
  LayoutGrid,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  TerminalSquare,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/app/useAuth";
import { apiFetch, ApiError } from "@/lib/api";
import { copiarTexto } from "@/lib/clipboard";
import type { SqlLabPreview } from "@/features/studio/types";
import { ResumoSincronizacao, resumoEmFrase, type ResumoCampos } from "@/features/studio/ResumoSincronizacao";
import { BadgeBanco, dialetoDoBanco, ORACLE_PADRAO, SeletorBanco, type BancoEscolhido } from "@/features/conexoes/SeletorBanco";

type QuerySourceOrigin = "native" | "sql_lab";

type QuerySourceSummary = {
  dataset_id: number;
  name: string;
  domain_slug: string | null;
  origin: QuerySourceOrigin;
  has_sql: boolean;
  has_pending: boolean;
};

type DependentItem = {
  id: number;
  slug: string;
  name: string;
  status: string;
  /** Só indicadores: colunas da fonte que a definição do indicador usa. */
  campos_usados?: string[];
};

type DatasetVersion = {
  id: number;
  changed_by: string;
  changed_at: string;
  change_type: string;
  previous_sql_text: string | null;
  new_sql_text: string | null;
  justification: string | null;
  /** Banco antes/depois (0 = Oracle MV padrão; null = entrada antiga, sem registro). */
  previous_connection_id: number | null;
  new_connection_id: number | null;
  new_connection_name: string | null;
  new_connection_type: string | null;
};

type CampoFonte = { key: string; label: string };

type QuerySourceDetail = {
  dataset_id: number;
  name: string;
  domain_slug: string | null;
  query_identifier: string;
  sql_text: string | null;
  parameters: string[];
  default_parameters: Record<string, unknown>;
  origin: QuerySourceOrigin;
  editable: boolean;
  /** Banco onde o SQL roda: 0 = Oracle MV padrão do .env. */
  connection_id: number;
  connection_name: string | null;
  connection_type: string | null;
  dependent_indicators: DependentItem[];
  dependent_dashboards: DependentItem[];
  versions: DatasetVersion[];
  /** Colunas reais da versão salva (sem campos calculados). */
  campos: CampoFonte[];
  /** Última entrada do histórico — volta no salvar pra detectar edição simultânea. */
  ultima_versao_id: number | null;
  /** Só na resposta do salvar: o que a sincronização de campos gravou, ou o aviso quando não deu para ler as colunas. */
  resumo_campos?: ResumoCampos | null;
  aviso_campos?: string | null;
};

const CHANGE_TYPE_LABEL: Record<string, string> = {
  created: "Criação",
  sql_saved: "SQL salvo",
  sql_restored: "Versão restaurada",
  sql_updated: "SQL atualizado",
  metadata_updated: "Metadados atualizados",
  sql_submitted: "Rascunho enviado (fluxo antigo)",
  sql_rejected: "Rascunho rejeitado (fluxo antigo)",
};

/** Entradas que representam uma versão que já esteve ativa (as únicas restauráveis). */
const TIPOS_RESTAURAVEIS = new Set(["created", "sql_updated", "sql_saved", "sql_restored"]);

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

function plural(n: number, singular: string, pluralForm: string): string {
  return n + " " + (n === 1 ? singular : pluralForm);
}

function dataHora(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR");
}

type DiffLine = { type: "same" | "added" | "removed"; text: string };

/** Diff linha-a-linha simples (LCS), sem depender de nenhuma lib — os SQLs
 * aqui são curtos o bastante (poucas centenas de linhas) pra um DP O(n·m). */
function diffLines(previous: string, next: string): DiffLine[] {
  const a = previous.split("\n");
  const b = next.split("\n");
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      result.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: "removed", text: a[i] });
      i++;
    } else {
      result.push({ type: "added", text: b[j] });
      j++;
    }
  }
  while (i < a.length) {
    result.push({ type: "removed", text: a[i] });
    i++;
  }
  while (j < b.length) {
    result.push({ type: "added", text: b[j] });
    j++;
  }
  return result;
}

/** Nomes de bind (:nome) que o SQL do editor realmente usa — espelha
 * _bind_names_used do backend. O formulário de teste precisa ser construído
 * a partir disso (e não da lista de parâmetros cadastrada na fonte): o
 * executor nativo em Python aceita nomes "lógicos" (ex. bucket, dt_fim) que
 * viram outra coisa no SQL cru (ex. dt_fim_exclusivo) — testar o texto direto
 * contra o Oracle só pode usar os nomes que aparecem nele. */
function extractBindNames(sql: string): string[] {
  const semStringsEComentarios = sql.replace(/'(?:[^']|'')*'|--.*?$|\/\*[\s\S]*?\*\//gm, " ");
  const nomes = new Set<string>();
  for (const match of semStringsEComentarios.matchAll(/(?<!:):([a-zA-Z_]\w*)/g)) {
    nomes.add(match[1]);
  }
  return Array.from(nomes).sort();
}

/** Banco da fonte no formato do seletor do SQL Lab (id 0/vazio = Oracle MV padrão). */
function bancoDaFonte(id: number | null | undefined, nome: string | null | undefined, tipo: string | null | undefined): BancoEscolhido {
  if (!id) return ORACLE_PADRAO;
  const dbType = tipo || "oracle";
  return { id, nome: nome || "Conexão #" + id, db_type: dbType, sigla: dbType.slice(0, 3).toUpperCase(), cor: "#64748b", endereco: "" };
}

export function QueriesAdminPage() {
  const { usuario } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [domainFilter, setDomainFilter] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftSql, setDraftSql] = useState("");
  const [observacao, setObservacao] = useState("");
  const [testParams, setTestParams] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<SqlLabPreview>();
  const [expandedVersion, setExpandedVersion] = useState<number | null>(null);
  const [modoVersao, setModoVersao] = useState<"sql" | "diff">("sql");
  // Banco onde o SQL do editor roda (teste e gravação) — fontes podem vir de vários bancos.
  const [banco, setBanco] = useState<BancoEscolhido>(ORACLE_PADRAO);
  const [trocandoBanco, setTrocandoBanco] = useState(false);
  // Seletor de fonte no topo (substitui a antiga barra lateral).
  const [seletorAberto, setSeletorAberto] = useState(false);
  // Texto exato que passou no último teste: salvar só libera com o SQL atual testado.
  const [sqlTestado, setSqlTestado] = useState<string | null>(null);
  // Última versão do histórico quando o editor abriu (detecção de edição simultânea).
  const [versaoBaseId, setVersaoBaseId] = useState<number | null>(null);
  // Versão do histórico carregada no editor pra restaurar (vira "Versão restaurada").
  const [restaurandoDe, setRestaurandoDe] = useState<DatasetVersion | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [conflito, setConflito] = useState<string | null>(null);
  // Prévia da sincronização dos campos com as colunas do SQL novo (Oracle MV), mostrada
  // na confirmação do Salvar, e os campos ausentes no SQL que o usuário marcou para remover.
  const [resumoCampos, setResumoCampos] = useState<ResumoCampos | null>(null);
  const [removerCampos, setRemoverCampos] = useState<string[]>([]);
  // Aviso de conflito ao lado do Salvar: rola até ele quando o 409 chega.
  const conflitoSalvarRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (conflito) conflitoSalvarRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [conflito]);
  const editorRef = useRef<HTMLDivElement>(null);

  // Só quem edita SQL (developer/admin) vê os botões de editar/restaurar; governança só consulta.
  const canSubmit = usuario?.role === "admin" || usuario?.roles?.includes("developer");

  // "dataset" é o id real da fonte; "native" é só um atalho pra telas (ex.
  // Faturamento) que conhecem o identificador nativo mas não o id — resolvido
  // pelo backend e depois trocado na URL (ver efeito abaixo) pra manter os dois
  // sempre convergindo pra um único registro (nunca duas entradas pra mesma fonte).
  const selected = useMemo(() => {
    const datasetKey = searchParams.get("dataset");
    if (datasetKey) return { mode: "dataset" as const, key: datasetKey };
    const nativeKey = searchParams.get("native");
    if (nativeKey) return { mode: "native" as const, key: nativeKey };
    return null;
  }, [searchParams]);

  const listQuery = useQuery({
    queryKey: ["admin", "queries"],
    queryFn: () => apiFetch<QuerySourceSummary[]>("/admin/queries"),
  });

  const detailQuery = useQuery({
    queryKey: ["admin", "queries", selected?.mode, selected?.key],
    queryFn: () =>
      selected!.mode === "dataset"
        ? apiFetch<QuerySourceDetail>("/admin/queries/dataset/" + selected!.key)
        : apiFetch<QuerySourceDetail>("/admin/queries/by-native/" + encodeURIComponent(selected!.key)),
    enabled: !!selected,
  });
  const fonte = detailQuery.data;

  // Depois de resolver um ?native=, troca pro ?dataset=<id> real — assim a
  // fonte fica destacada na lista e um refresh/compartilhamento do link não
  // depende de refazer a resolução.
  useEffect(() => {
    if (selected?.mode === "native" && detailQuery.data) {
      setSearchParams({ dataset: String(detailQuery.data.dataset_id) }, { replace: true });
    }
  }, [selected, detailQuery.data, setSearchParams]);

  // Ao carregar uma versão pra restaurar, rola até o editor.
  useEffect(() => {
    if (restaurandoDe) editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [restaurandoDe]);

  function selectItem(item: QuerySourceSummary) {
    setSeletorAberto(false);
    setEditing(false);
    setPreview(undefined);
    setRestaurandoDe(null);
    setConflito(null);
    setSearchParams({ dataset: String(item.dataset_id) });
  }

  /** Abre o editor com o SQL salvo da fonte — ou com o SQL de uma versão do histórico (restaurar). */
  function abrirEditor(atual: QuerySourceDetail, versao?: DatasetVersion) {
    const sql = versao ? versao.new_sql_text ?? "" : atual.sql_text ?? "";
    setDraftSql(sql);
    setBanco(
      versao && versao.new_connection_id !== null
        ? bancoDaFonte(versao.new_connection_id, versao.new_connection_name, versao.new_connection_type)
        : bancoDaFonte(atual.connection_id, atual.connection_name, atual.connection_type),
    );
    setTrocandoBanco(false);
    setSqlTestado(null);
    setObservacao("");
    // Sem valor de bind, a prévia falha (ORA-01008) pra qualquer SQL com
    // parâmetro — pré-preenche com o default cadastrado no dataset (quando o
    // nome bate) e deixa o resto em branco pro dev completar antes de testar.
    const seeded: Record<string, string> = {};
    for (const name of extractBindNames(sql)) {
      const defaultValue = atual.default_parameters[name];
      seeded[name] = defaultValue === undefined || defaultValue === null ? "" : String(defaultValue);
    }
    setTestParams(seeded);
    setPreview(undefined);
    testSql.reset();
    setVersaoBaseId(atual.ultima_versao_id);
    setRestaurandoDe(versao ?? null);
    setConfirmando(false);
    setConflito(null);
    setResumoCampos(null);
    setRemoverCampos([]);
    setEditing(true);
  }

  function fecharEditor() {
    setEditing(false);
    setRestaurandoDe(null);
    setConfirmando(false);
    setConflito(null);
    setResumoCampos(null);
    setRemoverCampos([]);
  }

  // Recalculado a cada edição do SQL — os campos do formulário de teste têm
  // que seguir o texto atual do editor, não a lista de parâmetros cadastrada
  // na fonte (que pode ter nomes "lógicos" que não existem no SQL cru).
  // Binds (:nome) só existem no Oracle MV padrão; nos outros bancos a prévia roda o SQL como está.
  const testParamNames = useMemo(() => (banco.id ? [] : extractBindNames(draftSql)), [draftSql, banco.id]);

  function coercedTestParams(): Record<string, string | number> {
    const result: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(testParams)) {
      result[name] = /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : value;
    }
    return result;
  }

  const testSql = useMutation({
    mutationFn: (sqlParaTestar: string) =>
      apiFetch<SqlLabPreview>("/studio/catalog/sql-preview", {
        method: "POST",
        body: JSON.stringify({
          sql_text: sqlParaTestar,
          parameters: banco.id ? {} : coercedTestParams(),
          limit: 20,
          connection_id: banco.id || null,
        }),
      }),
    onMutate: () => {
      setPreview(undefined);
      setSqlTestado(null);
    },
    onSuccess: (data, sqlParaTestar) => {
      setPreview(data);
      setSqlTestado(sqlParaTestar);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Erro ao testar o SQL."),
  });

  function testar() {
    if (!testSql.isPending) testSql.mutate(draftSql);
  }

  // Regras do Salvar: SQL atual testado sem erro + alguma diferença (SQL ou banco) em relação à versão salva.
  const testeOk = preview !== undefined && sqlTestado === draftSql;
  const testeDesatualizado = preview !== undefined && sqlTestado !== null && sqlTestado !== draftSql;
  const algoMudou =
    !!fonte && (draftSql.trim() !== (fonte.sql_text ?? "").trim() || banco.id !== (fonte.connection_id || 0));
  // Depois de um 409 (fonte alterada por outra pessoa) o Salvar só volta com "Recarregar".
  const podeSalvar = testeOk && algoMudou && !conflito;
  const motivoSemSalvar = conflito
    ? "Esta fonte foi alterada por outra pessoa — clique em Recarregar antes de salvar."
    : !algoMudou
    ? "Nenhuma alteração em relação à versão salva."
    : testeDesatualizado
      ? "O SQL mudou depois do teste — teste de novo antes de salvar."
      : !testeOk
        ? "Teste o SQL (sem erro) antes de salvar."
        : "";

  // Colunas do teste atual × colunas da versão salva (removidas ou renomeadas).
  const comparacaoColunas = useMemo(() => {
    if (!fonte || !preview || !testeOk || fonte.campos.length === 0) return null;
    const doTeste = new Set(preview.columns.map((coluna) => coluna.key.toLowerCase()));
    const salvas = new Set(fonte.campos.map((campo) => campo.key.toLowerCase()));
    return {
      removidas: fonte.campos.filter((campo) => !doTeste.has(campo.key.toLowerCase())),
      novas: preview.columns.filter((coluna) => !salvas.has(coluna.key.toLowerCase())),
    };
  }, [fonte, preview, testeOk]);

  // Coluna -> indicadores dependentes que a usam.
  const usoPorColuna = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const indicador of fonte?.dependent_indicators ?? []) {
      for (const chave of indicador.campos_usados ?? []) {
        const k = chave.toLowerCase();
        mapa.set(k, [...(mapa.get(k) ?? []), indicador.name]);
      }
    }
    return mapa;
  }, [fonte]);

  const totalIndicadores = fonte?.dependent_indicators.length ?? 0;
  const totalPaineis = fonte?.dependent_dashboards.length ?? 0;
  const temDependentes = totalIndicadores + totalPaineis > 0;
  const removidas = comparacaoColunas?.removidas ?? [];
  const removidasEmUso = removidas.filter((campo) => usoPorColuna.has(campo.key.toLowerCase()));

  const salvar = useMutation({
    mutationFn: () =>
      apiFetch<QuerySourceDetail>("/admin/queries/dataset/" + fonte!.dataset_id + "/save", {
        method: "POST",
        body: JSON.stringify({
          sql_text: draftSql,
          connection_id: banco.id,
          observacao: observacao.trim() || null,
          versao_base_id: versaoBaseId,
          restaurada_de: restaurandoDe?.id ?? null,
          sincronizar_campos: true,
          remover_campos: removerCampos,
        }),
      }),
    onSuccess: async (salva) => {
      const resumo = salva.resumo_campos;
      const campos = resumo && (resumo.novos > 0 || resumo.removidos.length > 0) ? " Campos: " + resumoEmFrase(resumo) + "." : "";
      toast.success(
        (restaurandoDe
          ? "Versão restaurada — indicadores e painéis desta fonte já usam esta versão."
          : "Fonte salva — indicadores e painéis desta fonte já usam esta versão.") + campos,
      );
      if (salva.aviso_campos) toast.warning(salva.aviso_campos);
      fecharEditor();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "queries"] }),
        // Campos novos aparecem no painel "Dados" do editor de painéis e no modal Editar metadado.
        queryClient.invalidateQueries({ queryKey: ["studio", "catalog"] }),
      ]);
    },
    onError: (error) => {
      setConfirmando(false);
      if (error instanceof ApiError && error.status === 409) {
        setConflito(error.message);
        return;
      }
      toast.error(error instanceof ApiError ? error.message : "Não foi possível salvar.");
    },
  });

  // Antes de salvar no Oracle MV: o que vai acontecer com os campos (novos, sem mudança,
  // ausentes no SQL). Só lê as colunas (SELECT ... WHERE 1 = 0), não grava nada.
  const previaCampos = useMutation({
    mutationFn: () =>
      apiFetch<ResumoCampos>("/admin/queries/dataset/" + fonte!.dataset_id + "/campos/previa", {
        method: "POST",
        body: JSON.stringify({ sql_text: draftSql, connection_id: banco.id }),
      }),
    onSuccess: (resumo) => {
      setResumoCampos(resumo);
      setRemoverCampos([]);
      setConfirmando(true);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Não foi possível ler as colunas do SQL."),
  });

  function alternarRemoverCampo(key: string) {
    setRemoverCampos((atual) => (atual.includes(key) ? atual.filter((item) => item !== key) : [...atual, key]));
  }

  function clicarSalvar() {
    if (!podeSalvar || salvar.isPending || previaCampos.isPending) return;
    if (!banco.id) {
      // Oracle MV: sempre mostra o resumo dos campos com Confirmar antes de gravar.
      previaCampos.mutate();
      return;
    }
    setResumoCampos(null);
    setRemoverCampos([]);
    if (temDependentes) {
      setConfirmando(true);
      return;
    }
    salvar.mutate();
  }

  async function recarregarFonte() {
    const atualizada = await detailQuery.refetch();
    if (atualizada.data) abrirEditor(atualizada.data);
    await queryClient.invalidateQueries({ queryKey: ["admin", "queries"] });
  }

  function restaurarVersao(versao: DatasetVersion) {
    if (!fonte) return;
    if (editing && algoMudou && !window.confirm("Descartar as alterações do editor e carregar esta versão?")) return;
    abrirEditor(fonte, versao);
  }

  const wasNative = fonte?.origin === "native";

  const domains = useMemo(() => {
    const slugs = new Set<string>();
    for (const item of listQuery.data ?? []) {
      if (item.domain_slug) slugs.add(item.domain_slug);
    }
    return Array.from(slugs).sort();
  }, [listQuery.data]);

  const filteredItems = useMemo(() => {
    const termo = search.trim().toLowerCase();
    return (listQuery.data ?? []).filter((item) => {
      if (domainFilter && item.domain_slug !== domainFilter) return false;
      if (termo && !item.name.toLowerCase().includes(termo)) return false;
      return true;
    });
  }, [listQuery.data, search, domainFilter]);

  const nativeItems = filteredItems.filter((item) => item.origin === "native");
  const sqlLabItems = filteredItems.filter((item) => item.origin === "sql_lab");
  const fonteAtual =
    selected?.mode === "dataset" ? listQuery.data?.find((item) => String(item.dataset_id) === selected.key) : undefined;

  async function copySql(texto: string | null | undefined) {
    if (!texto) return;
    if (await copiarTexto(texto)) toast.success("SQL copiado.");
    else toast.error("Não foi possível copiar — selecione o SQL e use Ctrl+C.");
  }

  // Selo "Versão atual": só a última entrada do histórico (ultima_versao_id), nunca por SQL igual.
  function ehVersaoAtual(versao: DatasetVersion): boolean {
    return !!fonte && fonte.ultima_versao_id !== null && versao.id === fonte.ultima_versao_id;
  }

  // Restaurar não aparece para versão com o mesmo SQL/banco da atual: o salvar recusaria (sem diferença).
  function mesmoConteudoDaAtual(versao: DatasetVersion): boolean {
    if (!fonte || versao.new_sql_text === null) return false;
    const mesmoSql = versao.new_sql_text.trim() === (fonte.sql_text ?? "").trim();
    const mesmoBanco = versao.new_connection_id === null || versao.new_connection_id === (fonte.connection_id || 0);
    return mesmoSql && mesmoBanco;
  }

  return (
    <div className="flex h-full flex-col gap-4 p-6">
      <div>
        <div className="mb-1 flex items-center gap-2 text-bp-primary">
          <Code2 className="size-5" />
          <span className="text-xs font-semibold uppercase tracking-[0.14em]">Administração</span>
        </div>
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Consultas SQL</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          SQL de cada fonte de dados — nativas (fixas no código) e do SQL Lab. Edite, teste e salve: cada
          gravação vira uma versão no histórico e pode ser restaurada.
        </p>
      </div>

      {/* Seletor de fonte no topo (antes era uma barra lateral fixa). */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setSeletorAberto((atual) => !atual)}
          aria-expanded={seletorAberto}
          className="flex w-full items-center gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-left shadow-sm hover:border-bp-primary/60 dark:border-neutral-800 dark:bg-neutral-900"
        >
          <Database className="size-4 shrink-0 text-bp-primary" />
          <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Fonte</span>
          <span className="min-w-0 truncate text-sm font-semibold text-neutral-800 dark:text-neutral-100">
            {fonteAtual?.name ?? fonte?.name ?? "Escolha uma fonte de dados…"}
          </span>
          <span className="ml-auto shrink-0 text-xs text-neutral-400">{(listQuery.data ?? []).length} fontes</span>
          <ChevronDown className={cx("size-4 shrink-0 text-neutral-400 transition-transform", seletorAberto && "rotate-180")} />
        </button>
        {seletorAberto && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setSeletorAberto(false)} aria-hidden />
            <div className="absolute left-0 right-0 top-full z-40 mt-1 flex max-h-[70vh] flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900">
              <div className="space-y-2 border-b border-neutral-100 p-3 dark:border-neutral-800">
                <div className="flex items-center gap-2 rounded-lg border border-neutral-200 px-2 py-1.5 dark:border-neutral-700">
                  <Search className="size-3.5 text-neutral-400" />
                  <input
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setSeletorAberto(false);
                    }}
                    placeholder="Buscar fonte…"
                    className="w-full bg-transparent text-sm outline-none placeholder:text-neutral-400 dark:text-neutral-100"
                  />
                </div>
                {domains.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {[null, ...domains].map((slug) => (
                      <button
                        key={slug ?? "todos"}
                        type="button"
                        onClick={() => setDomainFilter(slug)}
                        className={cx(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                          domainFilter === slug
                            ? "bg-bp-primary-muted text-bp-primary"
                            : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400",
                        )}
                      >
                        {slug ?? "Todos"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid flex-1 gap-3 overflow-y-auto p-2 md:grid-cols-2">
                <QueryGroup title="Fontes nativas" items={nativeItems} selected={selected} onSelect={selectItem} emptyLabel="Nenhuma fonte nativa neste filtro." />
                <QueryGroup title="Fontes do SQL Lab" items={sqlLabItems} selected={selected} onSelect={selectItem} emptyLabel="Nenhuma fonte de SQL Lab neste filtro." />
              </div>
            </div>
          </>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <section className="min-h-0 min-w-0 flex-1 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          {!selected && (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Escolha uma fonte no seletor acima pra ver o SQL, os parâmetros e quem depende dela.
            </p>
          )}
          {selected && detailQuery.isLoading && <p className="text-sm text-neutral-500 dark:text-neutral-400">Carregando…</p>}
          {selected && detailQuery.isError && (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
              {detailQuery.error instanceof ApiError ? detailQuery.error.message : "Não foi possível carregar esta fonte."}
            </p>
          )}
          {selected && fonte && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">{fonte.name}</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono dark:bg-neutral-800">{fonte.query_identifier}</span>
                    <BadgeBanco nome={fonte.connection_name} tipo={fonte.connection_type} />
                    {fonte.domain_slug && (
                      <span className="rounded bg-bp-green-muted px-1.5 py-0.5 font-semibold uppercase tracking-wide text-bp-green-dark">
                        {fonte.domain_slug}
                      </span>
                    )}
                    {fonte.origin === "native" ? (
                      <span className="whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                        Nativa — SQL fixo no código
                      </span>
                    ) : (
                      <span className="whitespace-nowrap rounded bg-bp-primary-muted px-1.5 py-0.5 font-semibold uppercase tracking-wide text-bp-primary">
                        SQL Lab
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => void copySql(fonte.sql_text)}
                    className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
                  >
                    <Copy className="size-3.5" /> Copiar
                  </button>
                  {fonte.editable && canSubmit && !editing && (
                    <button
                      type="button"
                      onClick={() => abrirEditor(fonte)}
                      className="flex items-center gap-1.5 rounded-lg bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                    >
                      <Pencil className="size-3.5" />
                      {fonte.origin === "native" ? "Criar versão no SQL Lab" : "Editar SQL"}
                    </button>
                  )}
                </div>
              </div>

              {!editing ? (
                <CodeMirror
                  value={fonte.sql_text ?? "-- sem SQL cadastrado"}
                  editable={false}
                  theme={oneDark}
                  extensions={[sqlLang({ dialect: dialetoDoBanco(fonte.connection_type ?? "oracle"), upperCaseKeywords: true })]}
                  basicSetup={{ foldGutter: false }}
                  className="overflow-x-auto rounded-lg border border-neutral-200 text-xs dark:border-neutral-800"
                />
              ) : (
                <div ref={editorRef} className="space-y-2 rounded-lg border border-bp-primary/40 bg-bp-primary-muted/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-bp-primary">
                      <TerminalSquare className="size-3.5" /> {restaurandoDe ? "Restaurando versão" : "Editando SQL"}
                    </span>
                    <button type="button" onClick={fecharEditor} aria-label="Fechar editor" className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200">
                      <X className="size-4" />
                    </button>
                  </div>
                  {restaurandoDe && (
                    <p className="flex items-start gap-1.5 rounded-lg border border-sky-300 bg-sky-50 p-2 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-300">
                      <RotateCcw className="mt-0.5 size-3.5 shrink-0" />
                      Versão de {dataHora(restaurandoDe.changed_at)} ({restaurandoDe.changed_by}) carregada no editor. Teste e salve
                      para restaurá-la — a restauração vira uma nova versão no histórico.
                    </p>
                  )}
                  <p className="flex items-start gap-1.5 rounded-lg border border-neutral-300 bg-white p-2 text-xs text-neutral-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
                    <Info className="mt-0.5 size-3.5 shrink-0" />
                    Salvar aplica na hora: indicadores e painéis desta fonte passam a usar a nova versão. Toda gravação entra
                    no histórico de versões.
                    {wasNative && " Salvar cria a versão no SQL Lab e substitui o SQL nativo desta fonte."}
                  </p>
                  {conflito && (
                    <div className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                      <p className="flex items-start gap-1.5 font-semibold">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {conflito}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void copySql(draftSql)}
                          className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 py-1 font-semibold hover:bg-red-100 dark:border-red-800 dark:bg-neutral-900"
                        >
                          <Copy className="size-3.5" /> Copiar meu SQL
                        </button>
                        <button
                          type="button"
                          onClick={() => void recarregarFonte()}
                          className="flex items-center gap-1.5 rounded-lg bg-red-600 px-2.5 py-1 font-semibold text-white hover:opacity-90"
                        >
                          <RefreshCw className="size-3.5" /> Recarregar
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="rounded-lg border border-neutral-300 bg-white p-2 dark:border-neutral-700 dark:bg-neutral-900">
                    <div className="flex flex-wrap items-center gap-2">
                      <Database className="size-3.5 text-neutral-400" />
                      <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">Banco onde o SQL roda:</span>
                      <BadgeBanco nome={banco.id ? banco.nome : null} tipo={banco.db_type} />
                      {banco.id !== (fonte.connection_id || 0) && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                          Troca de banco — vale ao salvar
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setTrocandoBanco((atual) => !atual)}
                        className="ml-auto text-xs font-semibold text-bp-primary hover:underline"
                      >
                        {trocandoBanco ? "Fechar" : "Trocar banco"}
                      </button>
                    </div>
                    {trocandoBanco && (
                      <div className="mt-3">
                        <SeletorBanco
                          selecionado={banco.id}
                          onEscolher={(escolhido) => {
                            setBanco(escolhido);
                            setTrocandoBanco(false);
                            setPreview(undefined);
                            setSqlTestado(null);
                            testSql.reset();
                          }}
                        />
                      </div>
                    )}
                  </div>
                  {/* F5 só testa com o foco no editor SQL; fora dele o navegador recarrega normalmente. */}
                  <div
                    onKeyDownCapture={(e) => {
                      if (e.key === "F5") {
                        e.preventDefault();
                        e.stopPropagation();
                        testar();
                      }
                    }}
                  >
                    <CodeMirror
                      value={draftSql}
                      onChange={(value) => setDraftSql(value)}
                      height="360px"
                      theme={oneDark}
                      extensions={[sqlLang({ dialect: dialetoDoBanco(banco.db_type), upperCaseKeywords: true })]}
                      basicSetup={{ foldGutter: false }}
                      className="overflow-x-auto rounded-lg border border-neutral-200 text-xs dark:border-neutral-800"
                    />
                  </div>
                  {testParamNames.length > 0 && (
                    <div>
                      <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                        Parâmetros do teste
                      </h4>
                      <div className="flex flex-wrap gap-2">
                        {testParamNames.map((param) => (
                          <label key={param} className="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300">
                            <span className="font-mono text-neutral-500 dark:text-neutral-400">{param}=</span>
                            <input
                              value={testParams[param] ?? ""}
                              onChange={(e) => setTestParams((prev) => ({ ...prev, [param]: e.target.value }))}
                              placeholder="valor"
                              className="w-28 rounded border border-neutral-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900"
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {preview && (
                    <div className="space-y-1.5">
                      <p
                        className={cx(
                          "flex items-center gap-1.5 text-xs font-semibold",
                          testeOk ? "text-emerald-600 dark:text-emerald-400" : "text-neutral-500 dark:text-neutral-400",
                        )}
                      >
                        <CircleCheck className="size-3.5" /> Teste ok — {preview.columns.length} coluna(s), {preview.rows.length} linha(s) na amostra.
                      </p>
                      <div className="max-h-56 overflow-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
                        <table className="w-full text-xs">
                          <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-800">
                            <tr>
                              {preview.columns.map((coluna) => (
                                <th key={coluna.key} className="whitespace-nowrap px-2 py-1.5 text-left font-semibold text-neutral-500 dark:text-neutral-400">
                                  {coluna.label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {preview.rows.map((linha, indice) => (
                              <tr key={indice} className="border-t border-neutral-100 dark:border-neutral-800">
                                {preview.columns.map((coluna) => (
                                  <td key={coluna.key} className="whitespace-nowrap px-2 py-1 text-neutral-700 dark:text-neutral-300">
                                    {linha[coluna.key] == null ? "" : String(linha[coluna.key])}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  {testSql.isError && (
                    <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
                      {testSql.error instanceof ApiError ? testSql.error.message : "Erro ao testar o SQL."}
                    </p>
                  )}

                  {comparacaoColunas && removidas.length > 0 && (
                    <AvisoColunas removidas={removidas} novas={comparacaoColunas.novas} usoPorColuna={usoPorColuna} />
                  )}

                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                      Observação (opcional)
                    </span>
                    <textarea
                      value={observacao}
                      onChange={(e) => setObservacao(e.target.value)}
                      placeholder="Ex.: inclui exames de imagem no total."
                      rows={2}
                      maxLength={2000}
                      className="w-full rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={testar}
                      disabled={testSql.isPending}
                      title="Testar (F5 com o foco no editor)"
                      className="flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-bp-primary hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                    >
                      <Play className="size-3.5" /> {testSql.isPending ? "Testando…" : "Testar (F5)"}
                    </button>
                    <button
                      type="button"
                      onClick={clicarSalvar}
                      disabled={!podeSalvar || salvar.isPending || previaCampos.isPending}
                      title={podeSalvar ? "Salva esta versão e registra no histórico" : motivoSemSalvar}
                      className="flex items-center gap-1.5 rounded-lg bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      <Save className="size-3.5" /> {salvar.isPending ? "Salvando…" : previaCampos.isPending ? "Lendo colunas…" : "Salvar"}
                    </button>
                    {conflito ? (
                      // Mesmo aviso do topo, aqui do lado do Salvar: quem clicou em Salvar lá embaixo vê na hora.
                      <span
                        ref={conflitoSalvarRef}
                        role="alert"
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                      >
                        <AlertTriangle className="size-3.5 shrink-0" /> {conflito}
                        <button
                          type="button"
                          onClick={() => void copySql(draftSql)}
                          className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 py-1 font-semibold hover:bg-red-100 dark:border-red-800 dark:bg-neutral-900"
                        >
                          <Copy className="size-3.5" /> Copiar meu SQL
                        </button>
                        <button
                          type="button"
                          onClick={() => void recarregarFonte()}
                          className="flex items-center gap-1.5 rounded-lg bg-red-600 px-2.5 py-1 font-semibold text-white hover:opacity-90"
                        >
                          <RefreshCw className="size-3.5" /> Recarregar
                        </button>
                      </span>
                    ) : (
                      !podeSalvar &&
                      motivoSemSalvar && (
                        <span className={cx("text-xs font-medium", testeDesatualizado ? "text-amber-600 dark:text-amber-400" : "text-neutral-500 dark:text-neutral-400")}>
                          {motivoSemSalvar}
                        </span>
                      )
                    )}
                  </div>
                </div>
              )}

              {fonte.parameters.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Parâmetros</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {fonte.parameters.map((param) => (
                      <span key={param} className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                        {param}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  <LayoutGrid className="size-3.5" /> Indicadores e painéis que usam esta fonte
                </h3>
                {!temDependentes ? (
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhum indicador ou painel depende desta fonte.</p>
                ) : (
                  <ListaDependentes indicadores={fonte.dependent_indicators} paineis={fonte.dependent_dashboards} />
                )}
              </div>

              {fonte.editable && (
                <div>
                  <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                    <History className="size-3.5" /> Histórico de versões
                  </h3>
                  {fonte.versions.length === 0 ? (
                    <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhuma mudança registrada ainda.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {fonte.versions.map((version) => {
                        const aberta = expandedVersion === version.id;
                        const temSql = version.new_sql_text !== null;
                        const temDiff = temSql && version.previous_sql_text !== null;
                        const restauravel = TIPOS_RESTAURAVEIS.has(version.change_type) && temSql;
                        const atual = ehVersaoAtual(version);
                        const trocouBanco =
                          version.previous_connection_id !== null &&
                          version.new_connection_id !== null &&
                          version.previous_connection_id !== version.new_connection_id;
                        return (
                          <div key={version.id} className="overflow-hidden rounded-lg border border-neutral-100 dark:border-neutral-800">
                            <button
                              type="button"
                              onClick={() => {
                                if (!temSql) return;
                                setExpandedVersion(aberta ? null : version.id);
                                setModoVersao("sql");
                              }}
                              className="flex w-full items-center justify-between gap-2 bg-neutral-50 px-3 py-2 text-left text-sm dark:bg-neutral-800/60"
                            >
                              <span className="min-w-0">
                                <span className="text-neutral-400 dark:text-neutral-500">{dataHora(version.changed_at)}</span>
                                {" — "}
                                <span className="font-medium text-neutral-800 dark:text-neutral-200">
                                  {CHANGE_TYPE_LABEL[version.change_type] ?? version.change_type}
                                </span>
                                {" · "}
                                <span className="text-neutral-600 dark:text-neutral-300">{version.changed_by}</span>
                                {atual && (
                                  <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                                    Versão atual
                                  </span>
                                )}
                                {version.justification && (
                                  <span className="mt-0.5 block truncate text-xs text-neutral-500 dark:text-neutral-400">{version.justification}</span>
                                )}
                              </span>
                              {temSql && <ChevronDown className={cx("size-4 shrink-0 text-neutral-400 transition-transform", aberta && "rotate-180")} />}
                            </button>
                            {aberta && temSql && (
                              <div className="space-y-2 bg-neutral-50/60 p-2 dark:bg-neutral-900">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => setModoVersao("sql")}
                                    className={cx("rounded px-2 py-0.5 font-semibold", modoVersao === "sql" ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-500")}
                                  >
                                    SQL da versão
                                  </button>
                                  {temDiff && (
                                    <button
                                      type="button"
                                      onClick={() => setModoVersao("diff")}
                                      className={cx("rounded px-2 py-0.5 font-semibold", modoVersao === "diff" ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-500")}
                                    >
                                      Diferença para a anterior
                                    </button>
                                  )}
                                  {version.new_connection_id !== null && (
                                    <span className="flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                                      Banco: <BadgeBanco nome={version.new_connection_name} tipo={version.new_connection_type} />
                                      {trocouBanco && <span className="font-semibold text-amber-600 dark:text-amber-400">(troca de banco)</span>}
                                    </span>
                                  )}
                                  <span className="ml-auto flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => void copySql(version.new_sql_text)}
                                      className="flex items-center gap-1 rounded border border-neutral-200 px-2 py-0.5 font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
                                    >
                                      <Copy className="size-3" /> Copiar
                                    </button>
                                    {restauravel && canSubmit && !atual && !mesmoConteudoDaAtual(version) && (
                                      <button
                                        type="button"
                                        onClick={() => restaurarVersao(version)}
                                        className="flex items-center gap-1 rounded bg-bp-primary px-2 py-0.5 font-semibold text-white hover:opacity-90"
                                      >
                                        <RotateCcw className="size-3" /> Restaurar
                                      </button>
                                    )}
                                  </span>
                                </div>
                                {modoVersao === "diff" && temDiff ? (
                                  <div className="max-h-96 space-y-0.5 overflow-auto rounded bg-neutral-950 p-2 font-mono text-xs">
                                    {diffLines(version.previous_sql_text ?? "", version.new_sql_text ?? "").map((line, index) => (
                                      <div
                                        key={index}
                                        className={
                                          line.type === "added"
                                            ? "bg-emerald-950/60 text-emerald-300"
                                            : line.type === "removed"
                                              ? "bg-red-950/60 text-red-300"
                                              : "text-neutral-400"
                                        }
                                      >
                                        {line.type === "added" ? "+ " : line.type === "removed" ? "- " : "  "}
                                        {line.text || " "}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <CodeMirror
                                    value={version.new_sql_text ?? ""}
                                    editable={false}
                                    maxHeight="384px"
                                    theme={oneDark}
                                    extensions={[sqlLang({ dialect: dialetoDoBanco(version.new_connection_type ?? fonte.connection_type ?? "oracle"), upperCaseKeywords: true })]}
                                    basicSetup={{ foldGutter: false }}
                                    className="overflow-x-auto rounded border border-neutral-200 text-xs dark:border-neutral-800"
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {confirmando && fonte && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="confirmar-salvar-titulo">
          <div className="max-h-[85vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-5 shadow-xl dark:border-neutral-800 dark:bg-neutral-900">
            <h2 id="confirmar-salvar-titulo" className="flex items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100">
              <AlertTriangle className="size-4 text-amber-500" /> {restaurandoDe ? "Confirmar restauração" : "Confirmar alteração"}
            </h2>
            {temDependentes ? (
              <>
                <p className="text-sm text-neutral-700 dark:text-neutral-300">
                  Esta alteração afeta {plural(totalIndicadores, "indicador", "indicadores")} e {plural(totalPaineis, "painel", "painéis")}.
                  Ao salvar, todos passam a usar a nova versão na hora.
                </p>
                <ListaDependentes indicadores={fonte.dependent_indicators} paineis={fonte.dependent_dashboards} />
              </>
            ) : (
              <p className="text-sm text-neutral-700 dark:text-neutral-300">Nenhum indicador ou painel usa esta fonte ainda.</p>
            )}
            {resumoCampos ? (
              <div className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
                <ResumoSincronizacao resumo={resumoCampos} remover={removerCampos} onAlternarRemover={alternarRemoverCampo} />
              </div>
            ) : (
              comparacaoColunas &&
              removidas.length > 0 && <AvisoColunas removidas={removidas} novas={comparacaoColunas.novas} usoPorColuna={usoPorColuna} />
            )}
            {!resumoCampos && removidasEmUso.length > 0 && (
              <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                {plural(removidasEmUso.length, "coluna usada", "colunas usadas")} por indicador dependente deixa(m) de existir — esses
                indicadores podem quebrar.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmando(false)}
                className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => salvar.mutate()}
                disabled={salvar.isPending}
                className="flex items-center gap-1.5 rounded-lg bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                <Save className="size-3.5" /> {salvar.isPending ? "Salvando…" : temDependentes ? "Salvar mesmo assim" : "Confirmar e salvar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Indicadores e painéis dependentes, com link (abre em nova aba pra não perder o editor). */
function ListaDependentes({ indicadores, paineis }: { indicadores: DependentItem[]; paineis: DependentItem[] }) {
  return (
    <div className="space-y-1.5 text-sm">
      {indicadores.map((indicator) => (
        <div key={"ind-" + indicator.id} className="flex items-center gap-2 rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-800/60">
          <Database className="size-3.5 shrink-0 text-neutral-400" />
          <Link to={"/studio?indicator=" + indicator.id} target="_blank" rel="noreferrer" className="font-medium text-bp-primary hover:underline">
            {indicator.name}
          </Link>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">indicador · {indicator.status}</span>
        </div>
      ))}
      {paineis.map((dashboard) => (
        <div key={"dash-" + dashboard.id} className="flex items-center gap-2 rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-800/60">
          <LayoutGrid className="size-3.5 shrink-0 text-neutral-400" />
          <Link to={"/paineis/" + dashboard.id} target="_blank" rel="noreferrer" className="font-medium text-bp-primary hover:underline">
            {dashboard.name}
          </Link>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">painel · {dashboard.status}</span>
        </div>
      ))}
    </div>
  );
}

/** Colunas da versão salva que não aparecem no teste atual (removidas ou renomeadas). Não bloqueia o salvar. */
function AvisoColunas({
  removidas,
  novas,
  usoPorColuna,
}: {
  removidas: CampoFonte[];
  novas: { key: string; label: string }[];
  usoPorColuna: Map<string, string[]>;
}) {
  return (
    <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <p className="flex items-center gap-1.5 font-semibold">
        <AlertTriangle className="size-3.5 shrink-0" /> Colunas removidas ou renomeadas em relação à versão salva
      </p>
      <ul className="space-y-1">
        {removidas.map((campo) => {
          const usadoPor = usoPorColuna.get(campo.key.toLowerCase()) ?? [];
          return (
            <li key={campo.key} className="flex flex-wrap items-center gap-1.5">
              <span
                className={cx(
                  "rounded px-1.5 py-0.5 font-mono",
                  usadoPor.length > 0 ? "bg-red-600 font-semibold text-white" : "bg-amber-100 dark:bg-amber-900/50",
                )}
              >
                {campo.key}
              </span>
              {campo.label !== campo.key && <span className="text-amber-700 dark:text-amber-300">({campo.label})</span>}
              {usadoPor.length > 0 && <span className="font-semibold text-red-700 dark:text-red-400">usada por: {usadoPor.join(", ")}</span>}
            </li>
          );
        })}
      </ul>
      {novas.length > 0 && (
        <p className="text-amber-800 dark:text-amber-300">
          Colunas novas no teste: <span className="font-mono">{novas.map((coluna) => coluna.key).join(", ")}</span>
        </p>
      )}
    </div>
  );
}

function QueryGroup({
  title,
  items,
  selected,
  onSelect,
  emptyLabel,
}: {
  title: string;
  items: QuerySourceSummary[];
  selected: { mode: "dataset" | "native"; key: string } | null;
  onSelect: (item: QuerySourceSummary) => void;
  emptyLabel?: string;
}) {
  if (items.length === 0 && !emptyLabel) return null;
  return (
    <div>
      <h3 className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400 dark:text-neutral-500">{title}</h3>
      {items.length === 0 ? (
        <p className="px-2 pb-2 text-xs text-neutral-400 dark:text-neutral-500">{emptyLabel}</p>
      ) : (
        <div className="space-y-0.5">
          {items.map((item) => {
            const isSelected = selected?.mode === "dataset" && Number(selected.key) === item.dataset_id;
            return (
              <button
                key={item.dataset_id}
                type="button"
                onClick={() => onSelect(item)}
                aria-label={"Ver SQL da fonte " + item.name}
                aria-current={isSelected ? "true" : undefined}
                className={cx(
                  "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm",
                  isSelected
                    ? "bg-bp-primary-muted text-bp-primary"
                    : "text-neutral-700 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800",
                )}
              >
                <Code2 className="size-3.5 shrink-0" />
                <span className="truncate">{item.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
