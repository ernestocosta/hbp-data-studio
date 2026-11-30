import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Database, Folder, FolderInput, FolderOpen, FolderPlus, LayoutDashboard, LoaderCircle, Plus, Search, Trash2 } from "lucide-react";

import { FormularioPasta } from "@/features/paineis/PaineisPage";
import { CHAVE_CATEGORIAS, type CategoriaPainel, type PastaPainel } from "@/features/paineis/pastas";
import { useAuth } from "@/app/useAuth";
import { apiFetch, ApiError } from "@/lib/api";

import type { StudioDashboard } from "./types";

/**
 * Passo 0 do Studio: em qual pasta fica o painel (e os metadados escolhidos pra ele).
 * As pastas são as de Painéis por setor (categoria › pasta › painéis) — salvas no
 * servidor. Duas escolhas no topo: usar uma pasta que já existe (seletor por
 * categoria ou os cartões abaixo) ou criar uma pasta ali mesmo (o mesmo formulário de
 * Painéis por setor, sem sair do Studio). Dentro da pasta a pessoa abre, cria ou move
 * painéis (rascunhos inclusive) entre as pastas.
 */

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

const SEM_PASTA = "sem";

export function PastasEtapa({
  pastas,
  carregando,
  dashboards,
  pastaAtualId,
  onAbrirPainel,
  onNovoPainel,
  onMoverPainel,
  movendoId,
}: {
  pastas: PastaPainel[];
  carregando?: boolean;
  dashboards: StudioDashboard[];
  pastaAtualId: number | null;
  onAbrirPainel: (painel: StudioDashboard) => void;
  onNovoPainel: (pastaId: number | null) => void;
  onMoverPainel: (painel: StudioDashboard, pastaId: number | null) => void;
  /** Não usado mais: a pasta nova é criada aqui mesmo. Mantido por compatibilidade. */
  onNovaPasta?: () => void;
  movendoId?: number | string;
}) {
  const [aberta, setAberta] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [movendo, setMovendo] = useState<string | number | null>(null);
  const [criando, setCriando] = useState(false);
  const categoriasQuery = useQuery({
    queryKey: CHAVE_CATEGORIAS,
    queryFn: () => apiFetch<CategoriaPainel[]>("/paineis/categorias"),
  });
  const queryClient = useQueryClient();
  const { usuario } = useAuth();
  const ehAdmin = usuario?.role === "admin";

  // Exclusões feitas aqui mesmo no Studio (as mesmas de Painéis por setor).
  const atualizarListas = async () => {
    await queryClient.invalidateQueries({ queryKey: ["studio", "dashboards"] });
    await queryClient.invalidateQueries({ queryKey: ["paineis"] });
    await queryClient.invalidateQueries({ queryKey: CHAVE_CATEGORIAS });
  };
  const avisarErro = (erro: unknown, padrao: string) => window.alert(erro instanceof ApiError ? erro.message : padrao);
  const excluirPainel = useMutation({
    mutationFn: (painel: StudioDashboard) => apiFetch<unknown>("/studio/dashboards/" + painel.id, { method: "DELETE" }),
    onSuccess: atualizarListas,
    onError: (erro) => avisarErro(erro, "Não foi possível excluir o painel."),
  });
  const excluirPasta = useMutation({
    mutationFn: (pasta: PastaPainel) => apiFetch<unknown>("/paineis/pastas/" + pasta.id, { method: "DELETE" }),
    onSuccess: async () => {
      setAberta(null);
      await atualizarListas();
    },
    onError: (erro) => avisarErro(erro, "Não foi possível excluir a pasta."),
  });
  const excluirCategoria = useMutation({
    mutationFn: (categoria: CategoriaPainel) => apiFetch<unknown>("/paineis/categorias/" + categoria.id, { method: "DELETE" }),
    onSuccess: atualizarListas,
    onError: (erro) => avisarErro(erro, "Não foi possível excluir a categoria."),
  });

  function confirmarExclusaoPainel(painel: StudioDashboard) {
    if (window.confirm("Excluir o painel “" + painel.name + "”? Essa ação não pode ser desfeita.")) excluirPainel.mutate(painel);
  }

  function confirmarExclusaoPasta(pasta: PastaPainel) {
    const total = (porPasta.get(String(pasta.id)) ?? []).length;
    const aviso = total
      ? "Os " + total + " painel(is) dela vão para “Sem pasta” (nenhum painel é apagado)."
      : "Nenhum painel é apagado.";
    if (window.confirm("Excluir a pasta “" + pasta.nome + "”? " + aviso)) excluirPasta.mutate(pasta);
  }

  function confirmarExclusaoCategoria(slug: string, nome: string) {
    const categoria = (categoriasQuery.data ?? []).find((item) => item.slug === slug);
    if (!categoria) {
      window.alert("Categoria “" + nome + "” não encontrada. Atualize a página e tente de novo.");
      return;
    }
    if (categoria.em_uso.length && !ehAdmin) {
      window.alert("Não dá pra excluir “" + nome + "”: ela ainda tem " + categoria.em_uso.join(", ") + ". Só o admin exclui categoria em uso.");
      return;
    }
    const mensagem = categoria.em_uso.length
      ? "Excluir a categoria “" + nome + "” mesmo em uso (" + categoria.em_uso.join(", ") + ")?\n\n" +
        "Pastas, painéis, demandas e acessos dela serão APAGADOS. Metadados e indicadores não são apagados, só ficam sem categoria."
      : "Excluir a categoria “" + nome + "”?";
    if (window.confirm(mensagem)) excluirCategoria.mutate(categoria);
  }

  const idsDePasta = new Set(pastas.map((pasta) => pasta.id));
  const chaveDoPainel = (painel: StudioDashboard) => (painel.pastaId != null && idsDePasta.has(painel.pastaId) ? String(painel.pastaId) : SEM_PASTA);
  const porPasta = new Map<string, StudioDashboard[]>();
  dashboards.forEach((painel) => {
    const chave = chaveDoPainel(painel);
    porPasta.set(chave, [...(porPasta.get(chave) ?? []), painel]);
  });

  // Categorias (setores) com as pastas de cada uma, como em Painéis por setor.
  const categorias = new Map<string, { nome: string; pastas: PastaPainel[] }>();
  [...pastas]
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .forEach((pasta) => {
      const categoria = categorias.get(pasta.setor_slug) ?? { nome: pasta.setor_nome, pastas: [] };
      categoria.pastas.push(pasta);
      categorias.set(pasta.setor_slug, categoria);
    });
  const ordenadas = [...categorias.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome, "pt-BR"));
  const termo = normalizar(busca);
  const bate = (pasta: PastaPainel) =>
    !termo || normalizar(pasta.nome + " " + pasta.setor_nome).includes(termo) || (porPasta.get(String(pasta.id)) ?? []).some((painel) => normalizar(painel.name).includes(termo));
  const semPasta = porPasta.get(SEM_PASTA) ?? [];

  if (aberta !== null) {
    const pasta = pastas.find((item) => String(item.id) === aberta);
    const paineis = porPasta.get(aberta) ?? [];
    const pastaId = pasta ? pasta.id : null;
    return (
      <section className="rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center gap-3 border-b border-neutral-100 px-5 py-4 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => setAberta(null)}
            className="flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
          >
            <ArrowLeft className="size-3.5" /> Pastas
          </button>
          <div className="flex min-w-0 items-center gap-2">
            <FolderOpen className="size-5 shrink-0 text-bp-primary" />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold text-neutral-900 dark:text-neutral-100">{pasta ? pasta.nome : "Sem pasta"}</h2>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {pasta ? pasta.setor_nome + " · " : ""}
                {paineis.length} painel{paineis.length === 1 ? "" : "s"} (rascunhos inclusive)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNovoPainel(pastaId)}
            className="ml-auto flex items-center gap-1.5 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-bp-primary-hover"
          >
            <Plus className="size-4" /> Novo painel {pasta ? "nesta pasta" : "sem pasta"}
          </button>
          {pasta && (
            <button
              type="button"
              onClick={() => confirmarExclusaoPasta(pasta)}
              disabled={excluirPasta.isPending}
              className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 className="size-4" /> Excluir pasta
            </button>
          )}
        </div>

        <div className="p-5">
          {paineis.length === 0 ? (
            <div className="grid min-h-60 place-items-center rounded-xl border-2 border-dashed border-neutral-200 text-center dark:border-neutral-800">
              <div className="max-w-sm">
                <LayoutDashboard className="mx-auto mb-3 size-9 text-neutral-300 dark:text-neutral-600" />
                <p className="font-medium text-neutral-700 dark:text-neutral-200">Pasta vazia</p>
                <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                  Crie o primeiro painel: no próximo passo você escolhe os metadados dele. Ao salvar, o painel fica guardado nesta pasta.
                </p>
                <button type="button" onClick={() => onNovoPainel(pastaId)} className="mt-3 font-semibold text-bp-primary hover:underline">
                  + Novo painel
                </button>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-neutral-100 overflow-hidden rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
              {paineis.map((painel) => {
                const publicado = painel.status === "published";
                const emMovimento = movendoId != null && String(movendoId) === String(painel.id);
                return (
                  <li key={painel.id} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/50">
                    <LayoutDashboard className="size-4 shrink-0 text-neutral-400" />
                    <button type="button" onClick={() => onAbrirPainel(painel)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-sm font-semibold text-neutral-900 hover:text-bp-primary dark:text-neutral-100">{painel.name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                        <span>{(painel.tiles ?? []).length} card(s)</span>
                        <span className="flex items-center gap-1">
                          <Database className="size-3" /> {(painel.metadados ?? []).length} metadado(s)
                        </span>
                      </span>
                    </button>
                    <span
                      className={cx(
                        "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                        publicado ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300" : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
                      )}
                    >
                      {publicado ? "Publicado" : "Rascunho"}
                    </span>
                    {movendo === painel.id ? (
                      <select
                        autoFocus
                        defaultValue=""
                        onBlur={() => setMovendo(null)}
                        onChange={(event) => {
                          const destino = event.target.value;
                          setMovendo(null);
                          if (destino === "") return;
                          onMoverPainel(painel, destino === SEM_PASTA ? null : Number(destino));
                        }}
                        className="max-w-56 rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                      >
                        <option value="" disabled>
                          Mover para…
                        </option>
                        {ordenadas.map(([slug, categoria]) => (
                          <optgroup key={slug} label={categoria.nome}>
                            {categoria.pastas
                              .filter((item) => String(item.id) !== aberta)
                              .map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.nome}
                                </option>
                              ))}
                          </optgroup>
                        ))}
                        {aberta !== SEM_PASTA && <option value={SEM_PASTA}>Sem pasta</option>}
                      </select>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setMovendo(painel.id)}
                        disabled={emMovimento}
                        title="Mover este painel (e os metadados dele) para outra pasta"
                        className="flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300"
                      >
                        {emMovimento ? <LoaderCircle className="size-3.5 animate-spin" /> : <FolderInput className="size-3.5" />} Mover
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onAbrirPainel(painel)}
                      className="flex items-center gap-1 rounded-md bg-bp-primary-muted px-2.5 py-1 text-xs font-semibold text-bp-primary hover:bg-bp-primary hover:text-white"
                    >
                      Abrir <ChevronRight className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => confirmarExclusaoPainel(painel)}
                      disabled={excluirPainel.isPending}
                      title="Excluir painel"
                      aria-label={"Excluir o painel " + painel.name}
                      className="rounded-md p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    );
  }

  const cartaoPasta = (chave: string, nome: string, detalhe: string, destaque: boolean, cinza = false) => {
    const paineis = porPasta.get(chave) ?? [];
    const pastaDoCartao = pastas.find((item) => String(item.id) === chave);
    return (
      <div key={chave} className="relative">
      <button
        type="button"
        onClick={() => setAberta(chave)}
        className={cx(
          "flex h-full min-h-32 w-full flex-col rounded-xl border p-4 text-left transition-colors hover:border-bp-primary hover:shadow-sm",
          destaque ? "border-bp-primary/70 ring-1 ring-bp-primary/30" : "border-neutral-200 dark:border-neutral-800",
        )}
      >
        <span className="flex items-center gap-2">
          <Folder className={cx("size-5 shrink-0", cinza ? "text-neutral-400" : "text-bp-primary")} />
          <span className={cx("truncate font-semibold", cinza ? "text-neutral-500 dark:text-neutral-400" : "text-neutral-900 dark:text-neutral-100")}>{nome}</span>
          {destaque && <span className="ml-auto shrink-0 rounded bg-bp-primary-muted px-1.5 py-0.5 text-[10px] font-semibold text-bp-primary">atual</span>}
        </span>
        <span className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">{detalhe}</span>
        <span className="mt-3 space-y-1">
          {paineis.slice(0, 3).map((painel) => (
            <span key={painel.id} className="flex items-center gap-1.5 truncate text-xs text-neutral-600 dark:text-neutral-300">
              <LayoutDashboard className="size-3 shrink-0 text-neutral-400" />
              <span className="truncate">{painel.name}</span>
            </span>
          ))}
          {paineis.length > 3 && <span className="block text-[11px] text-neutral-400">+ {paineis.length - 3} outro(s)</span>}
        </span>
      </button>
      {pastaDoCartao && (
        <button
          type="button"
          onClick={() => confirmarExclusaoPasta(pastaDoCartao)}
          disabled={excluirPasta.isPending}
          title="Excluir pasta"
          aria-label={"Excluir a pasta " + pastaDoCartao.nome}
          className="absolute bottom-2 right-2 rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
        >
          <Trash2 className="size-4" />
        </button>
      )}
      </div>
    );
  };
  const contagem = (chave: string) => {
    const total = (porPasta.get(chave) ?? []).length;
    return total === 0 ? "Vazia — crie o primeiro painel" : total + " painel" + (total === 1 ? "" : "s");
  };

  return (
    <section className="rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center gap-3 border-b border-neutral-100 px-5 py-4 dark:border-neutral-800">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            <Folder className="size-5 text-bp-primary" /> Pastas
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            Escolha a pasta do painel — as mesmas de Painéis por setor, separadas por categoria.
          </p>
        </div>
        <label className="relative ml-auto block w-full max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
          <input
            value={busca}
            onChange={(event) => setBusca(event.target.value)}
            placeholder="Buscar pasta ou painel…"
            className="w-full rounded-lg border border-neutral-200 bg-white py-2 pl-8 pr-3 text-sm outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </label>
      </div>

      <div className="space-y-6 p-5">
        {/* As duas escolhas: pasta que já existe ou pasta nova criada aqui mesmo. */}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
            <span className="flex items-center gap-2 font-semibold text-neutral-900 dark:text-neutral-100">
              <FolderOpen className="size-5 text-bp-primary" /> Usar uma pasta existente
            </span>
            <span className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              As mesmas pastas de Painéis por setor. Escolha aqui ou clique em uma pasta da lista abaixo.
            </span>
            <select
              value=""
              onChange={(event) => {
                if (event.target.value) setAberta(event.target.value);
              }}
              disabled={carregando || (pastas.length === 0 && semPasta.length === 0)}
              className="mt-3 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            >
              <option value="" disabled>
                {carregando ? "Carregando pastas…" : pastas.length === 0 ? "Nenhuma pasta criada ainda" : "Selecione a pasta…"}
              </option>
              {ordenadas.map(([slug, categoria]) => (
                <optgroup key={slug} label={categoria.nome}>
                  {categoria.pastas.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nome} ({(porPasta.get(String(item.id)) ?? []).length})
                    </option>
                  ))}
                </optgroup>
              ))}
              {semPasta.length > 0 && <option value={SEM_PASTA}>Sem pasta ({semPasta.length})</option>}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setCriando(true)}
            className="flex flex-col items-start rounded-xl border-2 border-dashed border-bp-primary/50 p-4 text-left hover:border-bp-primary hover:bg-bp-primary-muted/30"
          >
            <span className="flex items-center gap-2 font-semibold text-bp-primary">
              <FolderPlus className="size-5" /> Criar uma pasta nova
            </span>
            <span className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              Nome e categoria aqui mesmo, sem sair do Studio. A pasta também aparece em Painéis por setor.
            </span>
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-bp-primary px-3 py-2 text-sm font-semibold text-white">
              <Plus className="size-4" /> Nova pasta
            </span>
          </button>
        </div>

        <h3 className="border-t border-neutral-100 pt-5 text-sm font-semibold text-neutral-700 dark:border-neutral-800 dark:text-neutral-200">Pastas existentes</h3>
        <div className="!mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 empty:hidden">
          {(!termo || normalizar("sem pasta").includes(termo) || semPasta.some((painel) => normalizar(painel.name).includes(termo))) &&
            semPasta.length > 0 &&
            cartaoPasta(SEM_PASTA, "Sem pasta", contagem(SEM_PASTA), false, true)}
        </div>

        {carregando && (
          <div className="grid place-items-center py-6">
            <LoaderCircle className="size-6 animate-spin text-bp-primary" />
          </div>
        )}

        {ordenadas.map(([slug, categoria]) => {
          const visiveis = categoria.pastas.filter(bate);
          if (visiveis.length === 0) return null;
          return (
            <div key={slug}>
              <div className="mb-2 flex items-center gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{categoria.nome}</h3>
                <button
                  type="button"
                  onClick={() => confirmarExclusaoCategoria(slug, categoria.nome)}
                  disabled={excluirCategoria.isPending}
                  title="Excluir categoria"
                  aria-label={"Excluir a categoria " + categoria.nome}
                  className="rounded p-0.5 text-neutral-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {visiveis.map((pasta) => cartaoPasta(String(pasta.id), pasta.nome, contagem(String(pasta.id)), pasta.id === pastaAtualId))}
              </div>
            </div>
          );
        })}
        {!carregando && pastas.length === 0 && (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhuma pasta criada ainda. Use “Criar uma pasta nova” — ela fica em Painéis por setor, dentro da categoria escolhida.</p>
        )}
      </div>

      {criando && (
        <FormularioPasta
          categorias={categoriasQuery.data ?? []}
          carregandoCategorias={categoriasQuery.isLoading}
          onFechar={() => setCriando(false)}
          onSalva={(pasta, montarPainel) => {
            setCriando(false);
            // "Criar e montar painel" já segue pro painel novo; "Criar pasta" abre a pasta.
            if (montarPainel) onNovoPainel(pasta.id);
            else setAberta(String(pasta.id));
          }}
        />
      )}
    </section>
  );
}

/** Caminho "Pastas › Pasta › Painel" acima dos passos de metadados e do painel. */
export function BarraPasta({ pasta, painel, onPastas }: { pasta: string; painel: string; onPastas: () => void }) {
  return (
    <nav className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400" aria-label="Pasta do painel">
      <button type="button" onClick={onPastas} className="flex items-center gap-1 rounded-md px-1.5 py-1 font-semibold text-bp-primary hover:bg-bp-primary-muted">
        <Folder className="size-3.5" /> Pastas
      </button>
      <ChevronRight className="size-3" />
      <button type="button" onClick={onPastas} className="flex items-center gap-1 rounded-md px-1.5 py-1 font-semibold text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800">
        <FolderOpen className="size-3.5" /> {pasta || "Sem pasta"}
      </button>
      <ChevronRight className="size-3" />
      <span className="flex items-center gap-1 px-1.5 py-1 text-neutral-700 dark:text-neutral-200">
        <LayoutDashboard className="size-3.5" /> {painel}
      </span>
    </nav>
  );
}
