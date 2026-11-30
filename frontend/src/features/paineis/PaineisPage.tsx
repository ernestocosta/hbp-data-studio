import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Briefcase,
  Building2,
  ChevronRight,
  FileSearch,
  Folder,
  FolderOpen,
  FolderPlus,
  HeartPulse,
  LayoutDashboard,
  LayoutGrid,
  LoaderCircle,
  Pencil,
  Pill,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { useAuth } from "@/app/useAuth";
import { apiFetch, ApiError } from "@/lib/api";

import { CHAVE_CATEGORIAS, CHAVE_PASTAS, type CategoriaPainel, type PastaPainel } from "./pastas";

export type PainelSetorItem = {
  id: number;
  name: string;
  description: string | null;
  setor_slug: string;
  setor_nome: string;
  total_indicadores: number;
  updated_at: string;
  pasta_id?: number | null;
  pasta_nome?: string | null;
  /** "published" para todos; "draft" (rascunho) só chega para quem edita. */
  status?: string;
};

const ehRascunho = (painel: PainelSetorItem) => Boolean(painel.status) && painel.status !== "published";

/** "3 painéis publicados · 2 em rascunho" (sem a parte dos rascunhos quando não há). */
function resumoDosPaineis(paineis: PainelSetorItem[]): string {
  const rascunhos = paineis.filter(ehRascunho).length;
  const publicados = paineis.length - rascunhos;
  const partes: string[] = [];
  if (publicados || !rascunhos) partes.push(publicados ? plural(publicados, "painel publicado", "painéis publicados") : "Nenhum painel publicado ainda");
  if (rascunhos) partes.push(plural(rascunhos, "em rascunho", "em rascunho"));
  return partes.join(" · ");
}

type Setor = { slug: string; nome: string; paineis: PainelSetorItem[]; pastas: PastaPainel[]; categoria?: CategoriaPainel };

const ICONES_SETOR: Record<string, LucideIcon> = {
  faturamento: Receipt,
  financeiro: Wallet,
  assistencial: Stethoscope,
  administrativo: Building2,
  farmacia: Pill,
  enfermagem: HeartPulse,
  diretoria: Briefcase,
  qualidade: ShieldCheck,
  prontuario: FileSearch,
};

const SETOR_FATURAMENTO = "faturamento";
const FATURAMENTO_CARD = {
  nome: "Faturamento — visão geral",
  descricao: "Realizado, contas retidas e ciclo da conta, direto do Soul MV.",
};

function iconeDoSetor(slug: string): LucideIcon {
  return ICONES_SETOR[slug] ?? LayoutGrid;
}

function formatarData(valor: string): string {
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? "—" : data.toLocaleDateString("pt-BR");
}

function plural(n: number, um: string, varios: string): string {
  return n + " " + (n === 1 ? um : varios);
}

function mensagemDeErro(erro: unknown, padrao: string): string {
  return erro instanceof ApiError ? erro.message : padrao;
}

/** Vitrine: setores (categorias) → pastas → painéis publicados. Quem usa o Studio
 * também cria, renomeia e exclui pastas aqui e começa um painel novo dentro delas. */
export function PaineisPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const setorAtivo = searchParams.get("setor");
  const pastaAtiva = searchParams.get("pasta");
  const [busca, setBusca] = useState("");
  const [formPasta, setFormPasta] = useState<{ pasta?: PastaPainel; setorSugerido?: string } | null>(null);
  const [formCategoria, setFormCategoria] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { usuario } = useAuth();
  const podeEditar = usuario?.role === "admin" || Boolean(usuario?.roles?.some((papel) => papel === "creator" || papel === "governance"));
  // A tela de Faturamento (antes uma aba do menu) agora fica dentro do setor Faturamento.
  const temFaturamento =
    usuario?.role === "admin" || Boolean(usuario?.domains?.includes("*") || usuario?.domains?.includes("faturamento"));

  const query = useQuery({
    queryKey: ["paineis", "por-setor"],
    queryFn: () => apiFetch<PainelSetorItem[]>("/paineis"),
  });
  const pastasQuery = useQuery({
    queryKey: CHAVE_PASTAS,
    queryFn: () => apiFetch<PastaPainel[]>("/paineis/pastas"),
  });
  const categoriasQuery = useQuery({
    queryKey: CHAVE_CATEGORIAS,
    queryFn: () => apiFetch<CategoriaPainel[]>("/paineis/categorias"),
    enabled: podeEditar,
  });

  // Studio → "Nova pasta" chega aqui com ?nova=1: já abre o formulário.
  useEffect(() => {
    if (searchParams.get("nova") !== "1" || !podeEditar) return;
    setFormPasta({ setorSugerido: setorAtivo ?? undefined });
    const proximo = new URLSearchParams(searchParams);
    proximo.delete("nova");
    setSearchParams(proximo, { replace: true });
  }, [searchParams, podeEditar]);

  const excluirPasta = useMutation({
    mutationFn: (pasta: PastaPainel) => apiFetch<unknown>("/paineis/pastas/" + pasta.id, { method: "DELETE" }),
    onSuccess: async (_resposta, pasta) => {
      await queryClient.invalidateQueries({ queryKey: CHAVE_PASTAS });
      await queryClient.invalidateQueries({ queryKey: ["paineis", "por-setor"] });
      if (pastaAtiva === String(pasta.id)) setSearchParams({ setor: pasta.setor_slug });
    },
  });

  const ehAdmin = usuario?.role === "admin";

  const excluirPainel = useMutation({
    mutationFn: (painel: PainelSetorItem) => apiFetch<unknown>("/studio/dashboards/" + painel.id, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["paineis"] });
      await queryClient.invalidateQueries({ queryKey: CHAVE_PASTAS });
      await queryClient.invalidateQueries({ queryKey: CHAVE_CATEGORIAS });
    },
  });

  function confirmarExclusaoPainel(painel: PainelSetorItem) {
    if (window.confirm("Excluir o painel “" + painel.name + "”? Essa ação não pode ser desfeita.")) excluirPainel.mutate(painel);
  }

  const excluirCategoria = useMutation({
    mutationFn: (categoria: CategoriaPainel) => apiFetch<unknown>("/paineis/categorias/" + categoria.id, { method: "DELETE" }),
    onSuccess: async (_resposta, categoria) => {
      await queryClient.invalidateQueries({ queryKey: CHAVE_CATEGORIAS });
      await queryClient.invalidateQueries({ queryKey: CHAVE_PASTAS });
      await queryClient.invalidateQueries({ queryKey: ["paineis"] });
      if (setorAtivo === categoria.slug) setSearchParams({});
    },
  });

  function confirmarExclusaoCategoria(categoria: CategoriaPainel) {
    if (categoria.em_uso.length && ehAdmin) {
      if (
        window.confirm(
          "Excluir a categoria “" + categoria.nome + "” mesmo em uso (" + categoria.em_uso.join(", ") + ")?\n\n" +
            "Pastas, painéis, demandas e acessos dela serão APAGADOS. Metadados e indicadores não são apagados, só ficam sem categoria.",
        )
      )
        excluirCategoria.mutate(categoria);
      return;
    }
    if (categoria.em_uso.length) {
      window.alert("Não dá pra excluir “" + categoria.nome + "”: ela ainda tem " + categoria.em_uso.join(", ") + ". Mova ou exclua isso antes.");
      return;
    }
    if (window.confirm("Excluir a categoria “" + categoria.nome + "”?")) excluirCategoria.mutate(categoria);
  }

  const setores = useMemo<Setor[]>(() => {
    const mapa = new Map<string, Setor>();
    const setorDe = (slug: string, nome: string) => {
      const atual = mapa.get(slug) ?? { slug, nome, paineis: [], pastas: [] };
      mapa.set(slug, atual);
      return atual;
    };
    // Quem edita vê também as categorias ainda vazias (recém-criadas), pra criar pastas nelas.
    for (const categoria of categoriasQuery.data ?? []) setorDe(categoria.slug, categoria.nome).categoria = categoria;
    for (const pasta of pastasQuery.data ?? []) setorDe(pasta.setor_slug, pasta.setor_nome).pastas.push(pasta);
    for (const painel of query.data ?? []) setorDe(painel.setor_slug, painel.setor_nome).paineis.push(painel);
    if (temFaturamento && query.data && !mapa.has(SETOR_FATURAMENTO)) setorDe(SETOR_FATURAMENTO, "Faturamento");
    return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [query.data, pastasQuery.data, categoriasQuery.data, temFaturamento]);

  const setor = setorAtivo ? setores.find((item) => item.slug === setorAtivo) : undefined;
  const pasta = pastaAtiva ? (pastasQuery.data ?? []).find((item) => String(item.id) === pastaAtiva) : undefined;
  const termo = busca.trim().toLocaleLowerCase("pt-BR");
  const bate = (painel: PainelSetorItem) =>
    !termo || (painel.name + " " + (painel.description ?? "") + " " + painel.setor_nome + " " + (painel.pasta_nome ?? "") + " #" + painel.id).toLocaleLowerCase("pt-BR").includes(termo);
  const extrasDoSetor = (slug: string) => (temFaturamento && slug === SETOR_FATURAMENTO ? 1 : 0);
  const carregando = query.isLoading || pastasQuery.isLoading;

  function abrirSetor(slug: string) {
    setBusca("");
    setSearchParams({ setor: slug });
  }

  function abrirPasta(item: PastaPainel) {
    setBusca("");
    setSearchParams({ setor: item.setor_slug, pasta: String(item.id) });
  }

  function confirmarExclusao(item: PastaPainel) {
    const total = (query.data ?? []).filter((painel) => painel.pasta_id === item.id).length;
    const aviso = total
      ? "Os " + plural(total, "painel publicado", "painéis publicados") + " dela voltam a ficar sem pasta (nada é apagado)."
      : "Nenhum painel é apagado.";
    if (window.confirm("Excluir a pasta “" + item.nome + "”? " + aviso)) excluirPasta.mutate(item);
  }

  const titulo = pasta ? pasta.nome : setor ? setor.nome : "Escolha um setor";
  const subtitulo = pasta
    ? "Pasta em " + pasta.setor_nome + "."
    : setor
      ? plural(setor.pastas.length, "pasta", "pastas") + " · " + plural(setor.paineis.length + extrasDoSetor(setor.slug), "painel", "painéis") + " neste setor."
      : "Selecione um setor para ver as pastas e os painéis publicados.";

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-1.5 text-bp-primary">
            <LayoutGrid className="size-5" />
            <button type="button" onClick={() => setSearchParams({})} className="text-xs font-semibold uppercase tracking-[0.14em] hover:underline">
              Painéis por setor
            </button>
            {setor && (
              <>
                <ChevronRight className="size-3.5 text-neutral-400" />
                <button type="button" onClick={() => abrirSetor(setor.slug)} className="text-xs font-semibold uppercase tracking-[0.14em] hover:underline">
                  {setor.nome}
                </button>
              </>
            )}
          </div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
            {pasta && <FolderOpen className="size-6 text-bp-primary" />}
            {titulo}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">{subtitulo}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {podeEditar && !setor && (
            <button
              type="button"
              onClick={() => setFormCategoria(true)}
              className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-2 text-sm font-semibold text-neutral-700 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-200"
            >
              <Plus className="size-4" /> Nova categoria
            </button>
          )}
          {podeEditar && (
            <button
              type="button"
              onClick={() => setFormPasta({ setorSugerido: setor?.slug })}
              className="flex items-center gap-1.5 rounded-md border border-bp-primary/40 bg-bp-primary-muted px-3 py-2 text-sm font-semibold text-bp-primary hover:border-bp-primary"
            >
              <FolderPlus className="size-4" /> Nova pasta
            </button>
          )}
          {podeEditar && pasta && (
            <button
              type="button"
              onClick={() => navigate("/studio?pasta=" + pasta.id)}
              className="flex items-center gap-1.5 rounded-md bg-bp-primary px-3 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover"
            >
              <Plus className="size-4" /> Novo painel nesta pasta
            </button>
          )}
          <label className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            <input
              value={busca}
              onChange={(event) => setBusca(event.target.value)}
              placeholder="Nome ou código (#93)…"
              className="w-full rounded-md border border-neutral-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/15 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />
          </label>
        </div>
      </header>

      {(setor || pasta) && (
        <button
          type="button"
          onClick={() => (pasta && setor ? abrirSetor(setor.slug) : setSearchParams({}))}
          className="flex w-fit items-center gap-2 text-sm font-medium text-neutral-600 hover:text-bp-primary dark:text-neutral-400"
        >
          <ArrowLeft className="size-4" />
          {pasta && setor ? "Voltar para " + setor.nome : "Todos os setores"}
        </button>
      )}

      {carregando && (
        <div className="grid min-h-60 place-items-center">
          <LoaderCircle className="size-8 animate-spin text-bp-primary" />
        </div>
      )}
      {query.isError && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {mensagemDeErro(query.error, "Não foi possível carregar os painéis.")}
        </p>
      )}
      {excluirCategoria.isError && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {mensagemDeErro(excluirCategoria.error, "Não foi possível excluir a categoria.")}
        </p>
      )}
      {excluirPainel.isError && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {mensagemDeErro(excluirPainel.error, "Não foi possível excluir o painel.")}
        </p>
      )}
      {excluirPasta.isError && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {mensagemDeErro(excluirPasta.error, "Não foi possível excluir a pasta.")}
        </p>
      )}

      {/* Busca: painéis de todos os setores/pastas que batem com o termo. */}
      {!carregando && termo && (
        <GradePaineis
          onExcluir={podeEditar ? confirmarExclusaoPainel : undefined}
          paineis={(query.data ?? []).filter((painel) => bate(painel) && (!setor || painel.setor_slug === setor.slug) && (!pasta || painel.pasta_id === pasta.id))}
          mostrarSetor
          vazio="Nenhum painel encontrado."
        />
      )}

      {/* Nível 1: setores */}
      {!carregando && !termo && !setor && !pasta && (
        <>
          {setores.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
              Nenhum painel publicado ou pasta disponível ainda.
              {podeEditar && (
                <button type="button" onClick={() => setFormPasta({})} className="mt-2 block w-full font-semibold text-bp-primary hover:underline">
                  Criar a primeira pasta
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {setores.map((item) => {
                const Icone = iconeDoSetor(item.slug);
                const totalPaineis = item.paineis.length + extrasDoSetor(item.slug);
                return (
                  <div key={item.slug} className="group relative">
                    <button
                      type="button"
                      onClick={() => abrirSetor(item.slug)}
                      className="flex w-full items-center gap-4 rounded-xl border border-neutral-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-bp-primary hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900"
                    >
                      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-bp-primary-muted text-bp-primary">
                        <Icone className="size-6" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-semibold text-neutral-900 dark:text-neutral-100">{item.nome}</span>
                        <span className="text-sm text-neutral-500 dark:text-neutral-400">
                          {plural(item.pastas.length, "pasta", "pastas")} · {plural(totalPaineis, "painel", "painéis")}
                        </span>
                      </span>
                      <ChevronRight className="size-5 text-neutral-300 transition group-hover:text-bp-primary dark:text-neutral-600" />
                    </button>
                    {podeEditar && item.categoria && (
                      <button
                        type="button"
                        onClick={() => item.categoria && confirmarExclusaoCategoria(item.categoria)}
                        disabled={excluirCategoria.isPending}
                        title={item.categoria.em_uso.length ? "Em uso: " + item.categoria.em_uso.join(", ") : "Excluir categoria"}
                        aria-label={"Excluir a categoria " + item.nome}
                        className="absolute right-11 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-neutral-300 opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 disabled:opacity-40 dark:text-neutral-600 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                );
              })}
              {podeEditar && (
                <button
                  type="button"
                  onClick={() => setFormCategoria(true)}
                  className="group flex w-full items-center gap-4 rounded-xl border-2 border-dashed border-neutral-300 bg-white/50 p-5 text-left transition hover:-translate-y-0.5 hover:border-bp-primary hover:bg-bp-primary-muted/40 dark:border-neutral-700 dark:bg-neutral-900/40"
                >
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl border-2 border-dashed border-bp-primary/40 text-bp-primary transition group-hover:border-solid group-hover:bg-white dark:group-hover:bg-neutral-900">
                    <Plus className="size-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold text-neutral-800 group-hover:text-bp-primary dark:text-neutral-100">Nova categoria</span>
                    <span className="text-sm text-neutral-500 dark:text-neutral-400">Um setor novo para organizar pastas e painéis</span>
                  </span>
                </button>
              )}
            </div>
          )}
        </>
      )}

      {/* Nível 2: pastas do setor + painéis sem pasta */}
      {!carregando && !termo && setor && !pasta && (
        <div className="flex flex-col gap-6">
          <section>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              <Folder className="size-4" /> Pastas
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {setor.pastas.map((item) => {
                const paineis = setor.paineis.filter((painel) => painel.pasta_id === item.id);
                return (
                  <div
                    key={item.id}
                    className="group flex flex-col rounded-xl border border-neutral-200 bg-white shadow-sm transition hover:border-bp-primary hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900"
                  >
                    <button type="button" onClick={() => abrirPasta(item)} className="flex flex-1 items-start gap-3 p-5 text-left">
                      <Folder className="mt-0.5 size-6 shrink-0 text-bp-primary" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-semibold text-neutral-900 dark:text-neutral-100">{item.nome}</span>
                        <span className="text-sm text-neutral-500 dark:text-neutral-400">
                          {resumoDosPaineis(paineis)}
                        </span>
                        <span className="mt-2 block space-y-0.5">
                          {paineis.slice(0, 3).map((painel) => (
                            <span key={painel.id} className="flex items-center gap-1.5 truncate text-xs text-neutral-600 dark:text-neutral-300">
                              <LayoutDashboard className="size-3 shrink-0 text-neutral-400" />
                              <span className="truncate">{painel.name}</span>
                              <span className="shrink-0 font-mono text-[10px] text-neutral-400" title="Código do painel">#{painel.id}</span>
                            </span>
                          ))}
                          {paineis.length > 3 && <span className="block text-[11px] text-neutral-400">+ {paineis.length - 3} outro(s)</span>}
                        </span>
                      </span>
                      <ChevronRight className="size-5 shrink-0 text-neutral-300 transition group-hover:text-bp-primary dark:text-neutral-600" />
                    </button>
                    {podeEditar && (
                      <div className="flex items-center gap-1 border-t border-neutral-100 px-3 py-2 dark:border-neutral-800">
                        <button
                          type="button"
                          onClick={() => navigate("/studio?pasta=" + item.id)}
                          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-bp-primary hover:bg-bp-primary-muted"
                        >
                          <Plus className="size-3.5" /> Novo painel
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormPasta({ pasta: item })}
                          className="ml-auto flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-neutral-500 hover:bg-neutral-100 hover:text-bp-primary dark:hover:bg-neutral-800"
                        >
                          <Pencil className="size-3.5" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => confirmarExclusao(item)}
                          disabled={excluirPasta.isPending}
                          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-neutral-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="size-3.5" /> Excluir
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {podeEditar && (
                <button
                  type="button"
                  onClick={() => setFormPasta({ setorSugerido: setor.slug })}
                  className="grid min-h-32 place-items-center rounded-xl border-2 border-dashed border-bp-primary/40 p-5 text-center hover:border-bp-primary"
                >
                  <span>
                    <FolderPlus className="mx-auto mb-1.5 size-6 text-bp-primary" />
                    <span className="block font-semibold text-bp-primary">Nova pasta em {setor.nome}</span>
                  </span>
                </button>
              )}
              {setor.pastas.length === 0 && !podeEditar && <p className="text-sm text-neutral-500 dark:text-neutral-400">Este setor ainda não tem pastas.</p>}
            </div>
          </section>

          {(setor.paineis.some((painel) => !painel.pasta_id) || extrasDoSetor(setor.slug) > 0) && (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                <LayoutDashboard className="size-4" /> Painéis sem pasta
              </h2>
              <GradePaineis
                onExcluir={podeEditar ? confirmarExclusaoPainel : undefined}
                paineis={setor.paineis.filter((painel) => !painel.pasta_id)}
                faturamento={extrasDoSetor(setor.slug) > 0}
                vazio=""
              />
            </section>
          )}
        </div>
      )}

      {/* Nível 3: painéis da pasta */}
      {!carregando && !termo && pasta && (
        <GradePaineis
          onExcluir={podeEditar ? confirmarExclusaoPainel : undefined}
          paineis={(query.data ?? []).filter((painel) => painel.pasta_id === pasta.id)}
          vazio={
            podeEditar
              ? "Nenhum painel nesta pasta ainda. Use “Novo painel nesta pasta” — o rascunho aparece aqui para você; os demais usuários veem depois de publicado."
              : "Nenhum painel publicado nesta pasta ainda."
          }
        />
      )}
      {!carregando && !termo && pastaAtiva && !pasta && pastasQuery.data && (
        <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
          Pasta não encontrada.
        </div>
      )}

      {formCategoria && (
        <FormularioCategoria
          existentes={categoriasQuery.data ?? []}
          onFechar={() => setFormCategoria(false)}
          onSalva={(categoria) => {
            setFormCategoria(false);
            setSearchParams({ setor: categoria.slug });
          }}
        />
      )}
      {formPasta && (
        <FormularioPasta
          pasta={formPasta.pasta}
          setorSugerido={formPasta.setorSugerido}
          categorias={categoriasQuery.data ?? []}
          carregandoCategorias={categoriasQuery.isLoading}
          onFechar={() => setFormPasta(null)}
          onSalva={(salva, montarPainel) => {
            setFormPasta(null);
            if (montarPainel) {
              navigate("/studio?pasta=" + salva.id);
              return;
            }
            setSearchParams({ setor: salva.setor_slug, pasta: String(salva.id) });
          }}
        />
      )}
    </div>
  );
}

function GradePaineis({ paineis, mostrarSetor = false, faturamento = false, vazio, onExcluir }: { paineis: PainelSetorItem[]; mostrarSetor?: boolean; faturamento?: boolean; vazio: string; onExcluir?: (painel: PainelSetorItem) => void }) {
  if (paineis.length === 0 && !faturamento) {
    return vazio ? (
      <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">{vazio}</div>
    ) : null;
  }
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {faturamento && (
        <Link
          to="/faturamento"
          className="group flex flex-col rounded-xl border border-neutral-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-bp-primary hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-start gap-3">
            <Receipt className="mt-0.5 size-5 shrink-0 text-bp-primary" />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">{FATURAMENTO_CARD.nome}</h2>
              <p className="mt-1 line-clamp-2 text-sm text-neutral-500 dark:text-neutral-400">{FATURAMENTO_CARD.descricao}</p>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-neutral-100 pt-3 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            <span>Painel nativo</span>
            <span>Dados ao vivo do MV</span>
          </div>
        </Link>
      )}
      {paineis.map((painel) => (
        <Link
          key={painel.id}
          to={"/paineis/" + painel.id}
          state={{ setor: painel.setor_slug }}
          className="group flex flex-col rounded-xl border border-neutral-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-bp-primary hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-start gap-3">
            <LayoutDashboard className="mt-0.5 size-5 shrink-0 text-bp-primary" />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
                {painel.name}
                <span className="ml-2 align-middle font-mono text-[11px] font-medium text-neutral-400 dark:text-neutral-500" title="Código do painel">#{painel.id}</span>
                {ehRascunho(painel) && (
                  <span
                    className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                    title="Rascunho: só quem edita no Studio vê este painel aqui. Publique para liberar aos demais."
                  >
                    Rascunho
                  </span>
                )}
              </h2>
              <p className="mt-1 line-clamp-2 text-sm text-neutral-500 dark:text-neutral-400">{painel.description || "Sem descrição."}</p>
            </div>
            {onExcluir && (
              <button
                type="button"
                onClick={(evento) => {
                  evento.preventDefault();
                  evento.stopPropagation();
                  onExcluir(painel);
                }}
                className="shrink-0 rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                title="Excluir painel"
                aria-label={"Excluir o painel " + painel.name}
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-neutral-100 pt-3 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            <span className="min-w-0 truncate">
              {mostrarSetor && <span className="mr-2 rounded bg-bp-green-muted px-1.5 py-0.5 font-semibold uppercase text-bp-green-dark">{painel.setor_nome}</span>}
              {mostrarSetor && painel.pasta_nome && (
                <span className="mr-2 inline-flex items-center gap-1">
                  <Folder className="size-3" /> {painel.pasta_nome}
                </span>
              )}
              {painel.total_indicadores} indicador(es)
            </span>
            <span className="shrink-0">Atualizado em {formatarData(painel.updated_at)}</span>
          </div>
        </Link>
      ))}
    </div>
  );
}

/** Criar ou editar uma pasta: nome + categoria (setor). */
export function FormularioPasta({
  pasta,
  setorSugerido,
  categorias,
  carregandoCategorias,
  onFechar,
  onSalva,
}: {
  pasta?: PastaPainel;
  setorSugerido?: string;
  categorias: CategoriaPainel[];
  carregandoCategorias: boolean;
  onFechar: () => void;
  onSalva: (pasta: PastaPainel, montarPainel: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const sugerida = categorias.find((categoria) => categoria.slug === setorSugerido);
  const [nome, setNome] = useState(pasta?.nome ?? "");
  const [categoria, setCategoria] = useState<string>(pasta ? String(pasta.domain_id ?? "") : sugerida ? String(sugerida.id) : "");
  // "+ Nova categoria…" abre um campo aqui mesmo (antes era um window.prompt).
  const [novaCategoria, setNovaCategoria] = useState<string | null>(null);

  // As categorias chegam depois do primeiro render: aplica a sugestão (setor aberto) quando vierem.
  useEffect(() => {
    if (!pasta && sugerida && categoria === "") setCategoria(String(sugerida.id));
  }, [sugerida?.id]);

  const criarCategoria = useMutation({
    mutationFn: (nomeCategoria: string) => apiFetch<CategoriaPainel>("/paineis/categorias", { method: "POST", body: JSON.stringify({ nome: nomeCategoria }) }),
    onSuccess: async (nova) => {
      await queryClient.invalidateQueries({ queryKey: CHAVE_CATEGORIAS });
      setCategoria(String(nova.id));
      setNovaCategoria(null);
    },
  });

  function criarNovaCategoria() {
    const nomeCategoria = (novaCategoria ?? "").trim();
    if (nomeCategoria.length >= 2 && !criarCategoria.isPending) criarCategoria.mutate(nomeCategoria);
  }

  const salvar = useMutation({
    mutationFn: (_montar: boolean) => {
      const corpo = JSON.stringify({ nome: nome.trim(), domain_id: categoria === "" ? null : Number(categoria) });
      return pasta
        ? apiFetch<PastaPainel>("/paineis/pastas/" + pasta.id, { method: "PATCH", body: corpo })
        : apiFetch<PastaPainel>("/paineis/pastas", { method: "POST", body: corpo });
    },
    onSuccess: async (salva, montar) => {
      await queryClient.invalidateQueries({ queryKey: CHAVE_PASTAS });
      await queryClient.invalidateQueries({ queryKey: ["paineis", "por-setor"] });
      onSalva(salva, montar);
    },
  });

  function enviar(montar: boolean) {
    if (!nome.trim() || salvar.isPending) return;
    salvar.mutate(montar);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24" onClick={onFechar}>
      <form
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          enviar(false);
        }}
        className="w-full max-w-md rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-3 dark:border-neutral-800">
          <h2 className="flex items-center gap-2 font-semibold text-neutral-900 dark:text-neutral-100">
            <FolderPlus className="size-5 text-bp-primary" /> {pasta ? "Editar pasta" : "Nova pasta"}
          </h2>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Nome da pasta
            <input
              autoFocus
              value={nome}
              onChange={(event) => setNome(event.target.value)}
              maxLength={120}
              placeholder="Ex.: Faturamento 2026, Diretoria, Contas médicas"
              className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />
          </label>
          <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Categoria (setor)
            <select
              value={categoria}
              onChange={(event) => {
                if (event.target.value === "__nova__") {
                  setNovaCategoria("");
                  return;
                }
                setCategoria(event.target.value);
              }}
              className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            >
              <option value="">Geral (sem categoria)</option>
              {categorias.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.nome}
                </option>
              ))}
              <option value="__nova__">+ Nova categoria…</option>
            </select>
            {novaCategoria !== null && (
              <span className="mt-2 flex items-center gap-1.5 rounded-lg border border-bp-primary/30 bg-bp-primary-muted/50 p-2">
                <input
                  autoFocus
                  value={novaCategoria}
                  onChange={(event) => setNovaCategoria(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      criarNovaCategoria();
                    }
                    if (event.key === "Escape") setNovaCategoria(null);
                  }}
                  maxLength={100}
                  placeholder="Nome da nova categoria"
                  className="min-w-0 flex-1 rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-sm font-normal outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
                <button
                  type="button"
                  onClick={criarNovaCategoria}
                  disabled={novaCategoria.trim().length < 2 || criarCategoria.isPending}
                  className="flex shrink-0 items-center gap-1 rounded-md bg-bp-primary px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
                >
                  {criarCategoria.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Criar
                </button>
                <button
                  type="button"
                  onClick={() => setNovaCategoria(null)}
                  aria-label="Cancelar nova categoria"
                  className="shrink-0 rounded-md p-1.5 text-neutral-400 hover:bg-white hover:text-neutral-700 dark:hover:bg-neutral-800"
                >
                  <X className="size-3.5" />
                </button>
              </span>
            )}
            <span className="mt-1 block font-normal text-neutral-500 dark:text-neutral-400">
              {carregandoCategorias || criarCategoria.isPending
                ? "Carregando categorias…"
                : "Os painéis salvos nesta pasta passam a aparecer nesta categoria em Painéis por setor."}
            </span>
          </label>
          {criarCategoria.isError && <p className="text-sm text-red-600 dark:text-red-400">{mensagemDeErro(criarCategoria.error, "Não foi possível criar a categoria.")}</p>}
          {salvar.isError && <p className="text-sm text-red-600 dark:text-red-400">{mensagemDeErro(salvar.error, "Não foi possível salvar a pasta.")}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-neutral-100 px-5 py-3 dark:border-neutral-800">
          <button type="button" onClick={onFechar} className="rounded-lg border border-neutral-200 px-3 py-2 text-sm font-semibold text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">
            Cancelar
          </button>
          {!pasta && (
            <button
              type="button"
              onClick={() => enviar(true)}
              disabled={!nome.trim() || salvar.isPending}
              className="rounded-lg border border-bp-primary/40 bg-bp-primary-muted px-3 py-2 text-sm font-semibold text-bp-primary disabled:opacity-50"
            >
              Criar e montar painel
            </button>
          )}
          <button
            type="submit"
            disabled={!nome.trim() || salvar.isPending}
            className="flex items-center gap-1.5 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
          >
            {salvar.isPending && <LoaderCircle className="size-4 animate-spin" />}
            {pasta ? "Salvar" : "Criar pasta"}
          </button>
        </div>
      </form>
    </div>
  );
}

const SUGESTOES_CATEGORIA = ["Diretoria", "Qualidade", "Enfermagem", "Farmácia", "Suprimentos", "Administrativo", "Assistencial", "Financeiro"];

function slugDaCategoria(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Criar uma categoria (setor) nova de Painéis por setor — com sugestões, aviso de nome
 * repetido e prévia de como o card vai aparecer na vitrine. */
function FormularioCategoria({
  existentes,
  onFechar,
  onSalva,
}: {
  existentes: CategoriaPainel[];
  onFechar: () => void;
  onSalva: (categoria: CategoriaPainel) => void;
}) {
  const queryClient = useQueryClient();
  const [nome, setNome] = useState("");
  const limpo = nome.trim();
  const slug = slugDaCategoria(limpo);
  const repetida = limpo
    ? existentes.find((item) => item.slug === slug || item.nome.toLocaleLowerCase("pt-BR") === limpo.toLocaleLowerCase("pt-BR"))
    : undefined;
  const valido = limpo.length >= 2 && !repetida;
  const Icone = iconeDoSetor(slug);
  const sugestoes = SUGESTOES_CATEGORIA.filter((sugestao) => !existentes.some((item) => item.slug === slugDaCategoria(sugestao)));
  const salvar = useMutation({
    mutationFn: () => apiFetch<CategoriaPainel>("/paineis/categorias", { method: "POST", body: JSON.stringify({ nome: limpo }) }),
    onSuccess: async (nova) => {
      await queryClient.invalidateQueries({ queryKey: CHAVE_CATEGORIAS });
      onSalva(nova);
    },
  });

  useEffect(() => {
    const aoTeclar = (event: KeyboardEvent) => {
      if (event.key === "Escape") onFechar();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4 backdrop-blur-[2px]" onClick={onFechar}>
      <form
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (valido && !salvar.isPending) salvar.mutate();
        }}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div className="relative bg-gradient-to-br from-bp-primary-muted via-white to-white px-6 pb-5 pt-6 dark:via-neutral-900 dark:to-neutral-900">
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="absolute right-3 top-3 rounded-md p-1.5 text-neutral-400 hover:bg-white hover:text-neutral-700 dark:hover:bg-neutral-800"
          >
            <X className="size-4" />
          </button>
          <span className="grid size-11 place-items-center rounded-xl bg-bp-primary text-white shadow-sm">
            <LayoutGrid className="size-5" />
          </span>
          <h2 className="mt-3 text-lg font-semibold text-neutral-900 dark:text-neutral-100">Nova categoria</h2>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">Um setor novo na vitrine de Painéis por setor, com as pastas e os painéis dele.</p>
        </div>

        <div className="space-y-5 px-6 py-5">
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Nome</span>
            <input
              autoFocus
              value={nome}
              onChange={(event) => setNome(event.target.value)}
              maxLength={100}
              placeholder="Ex.: Diretoria, Qualidade, Suprimentos"
              className={
                "mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 dark:bg-neutral-800 dark:text-neutral-100 " +
                (repetida
                  ? "border-red-300 focus:border-red-400 focus:ring-red-100 dark:border-red-800"
                  : "border-neutral-200 focus:border-bp-primary focus:ring-bp-primary/15 dark:border-neutral-700")
              }
            />
            {repetida && <span className="mt-1 block text-xs text-red-600 dark:text-red-400">Já existe a categoria “{repetida.nome}”.</span>}
          </label>

          {sugestoes.length > 0 && (
            <div>
              <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Sugestões</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {sugestoes.map((sugestao) => (
                  <button
                    key={sugestao}
                    type="button"
                    onClick={() => setNome(sugestao)}
                    className={
                      "rounded-full border px-2.5 py-1 text-xs font-medium transition " +
                      (limpo === sugestao
                        ? "border-bp-primary bg-bp-primary-muted text-bp-primary"
                        : "border-neutral-200 text-neutral-600 hover:border-bp-primary/50 hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300")
                    }
                  >
                    {sugestao}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Como vai aparecer</span>
            <div className="mt-1.5 flex items-center gap-4 rounded-xl border border-neutral-200 bg-neutral-50/60 p-4 dark:border-neutral-800 dark:bg-neutral-800/40">
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-bp-primary-muted text-bp-primary">
                <Icone className="size-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={"block truncate text-base font-semibold " + (limpo ? "text-neutral-900 dark:text-neutral-100" : "text-neutral-400")}>
                  {limpo || "Nome da categoria"}
                </span>
                <span className="text-sm text-neutral-500 dark:text-neutral-400">0 pastas · 0 painéis</span>
              </span>
              <ChevronRight className="size-5 text-neutral-300 dark:text-neutral-600" />
            </div>
          </div>

          <div className="flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            <p>
              A categoria também vira um <b>setor de acesso</b>: quem tem acesso restrito a setores só vê os painéis dela depois de liberado em Papéis e
              acessos.
            </p>
          </div>
          {salvar.isError && <p className="text-sm text-red-600 dark:text-red-400">{mensagemDeErro(salvar.error, "Não foi possível criar a categoria.")}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-neutral-100 bg-neutral-50/60 px-6 py-3 dark:border-neutral-800 dark:bg-neutral-900">
          <button
            type="button"
            onClick={onFechar}
            className="rounded-lg px-3 py-2 text-sm font-semibold text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!valido || salvar.isPending}
            className="flex items-center gap-1.5 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-bp-primary-hover disabled:opacity-50"
          >
            {salvar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
            Criar categoria
          </button>
        </div>
      </form>
    </div>
  );
}
