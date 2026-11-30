import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity,
  Cable,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleX,
  Columns3,
  Eye,
  FileJson,
  FolderOpen,
  KeyRound,
  LoaderCircle,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  Table2,
  Trash2,
  Waypoints,
} from "lucide-react";

import { useAuth } from "@/app/useAuth";
import { IconeBanco, NovaConexaoDialog } from "./NovaConexaoDialog";
import { conexoesApi, corDoDriver, enderecoConexao, normalizar } from "./tipos";
import type { Conexao, Driver, ObjetoInfo, TesteResultado } from "./tipos";

type Selecao =
  | { tipo: "conexao"; conexao: Conexao }
  | { tipo: "objeto"; conexao: Conexao; schema: string; objeto: ObjetoInfo };

/** Administração › Conexões de dados — navegador estilo DBeaver: conexões ›
 *  schemas › tabelas/views, com colunas e amostra de dados à direita. */
export function ConexoesPage() {
  const { usuario } = useAuth();
  const podeEditar = usuario?.role === "admin" || Boolean(usuario?.roles?.includes("developer"));
  const queryClient = useQueryClient();
  const conexoes = useQuery({ queryKey: ["conexoes", "lista"], queryFn: conexoesApi.listar });
  const catalogo = useQuery({ queryKey: ["conexoes", "drivers"], queryFn: conexoesApi.drivers, staleTime: Infinity });

  const [filtro, setFiltro] = useState("");
  const [dialogo, setDialogo] = useState<{ aberto: boolean; editando: Conexao | null }>({ aberto: false, editando: null });
  const [selecao, setSelecao] = useState<Selecao | null>(null);
  const [mostrarSistema, setMostrarSistema] = useState(false);

  const visiveis = useMemo(() => {
    const termo = normalizar(filtro);
    return (conexoes.data ?? []).filter((c) => !termo || normalizar(`${c.name} ${c.host} ${c.db_type}`).includes(termo));
  }, [conexoes.data, filtro]);

  const excluir = useMutation({
    mutationFn: (conexao: Conexao) => conexoesApi.excluir(conexao.id),
    onSuccess: (_, conexao) => {
      toast.success(`Conexão "${conexao.name}" excluída.`);
      if (selecao?.conexao.id === conexao.id) setSelecao(null);
      void queryClient.invalidateQueries({ queryKey: ["conexoes"] });
    },
    onError: (erro: Error) => toast.error(erro.message),
  });

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-bp-primary">
            <Cable className="size-3.5" /> Administração
          </p>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Conexões de dados</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Conecte bancos de dados e navegue nos metadados (schemas, tabelas, colunas). Somente leitura.
          </p>
        </div>
        {podeEditar && (
          <button
            type="button"
            onClick={() => setDialogo({ aberto: true, editando: null })}
            className="flex items-center gap-2 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-bp-primary-hover"
          >
            <Plus className="size-4" /> Nova conexão
          </button>
        )}
      </header>

      <div className="grid min-h-[520px] flex-1 grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
        {/* Navegador */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center justify-between border-b border-neutral-100 px-3 py-2 dark:border-neutral-800">
            <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">Navegador de banco de dados</span>
            <button
              type="button"
              title="Recarregar"
              onClick={() => void queryClient.invalidateQueries({ queryKey: ["conexoes"] })}
              className="rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-bp-primary dark:hover:bg-neutral-800"
            >
              <RefreshCw className="size-3.5" />
            </button>
          </div>
          <div className="space-y-2 border-b border-neutral-100 px-3 py-2 dark:border-neutral-800">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
              <input
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Filtrar conexões por nome"
                className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-7 pr-2 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              <input type="checkbox" checked={mostrarSistema} onChange={() => setMostrarSistema((v) => !v)} /> Mostrar schemas do sistema
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto py-1 text-sm">
            {conexoes.isLoading && <Carregando texto="Carregando conexões…" />}
            {conexoes.isError && <Erro texto={(conexoes.error as Error).message} />}
            {visiveis.map((conexao) => (
              <NoConexao
                key={conexao.id}
                conexao={conexao}
                drivers={catalogo.data?.drivers}
                mostrarSistema={mostrarSistema}
                selecao={selecao}
                onSelecionar={setSelecao}
              />
            ))}
            {!conexoes.isLoading && visiveis.length === 0 && (
              <p className="px-4 py-6 text-center text-xs text-neutral-500">
                Nenhuma conexão. {podeEditar && "Clique em “Nova conexão” para cadastrar."}
              </p>
            )}
          </div>
        </section>

        {/* Detalhe */}
        <section className="min-h-0 min-w-0 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          {!selecao && (
            <div className="grid h-full place-items-center p-8 text-center">
              <div className="max-w-sm">
                <Cable className="mx-auto size-10 text-bp-primary/60" />
                <p className="mt-3 text-sm font-semibold text-neutral-800 dark:text-neutral-100">Escolha uma conexão no navegador</p>
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  Abra a conexão para ver os schemas e clique numa tabela ou view para ver as colunas e uma amostra dos dados.
                </p>
              </div>
            </div>
          )}
          {selecao?.tipo === "conexao" && (
            <DetalheConexao
              conexao={selecao.conexao}
              drivers={catalogo.data?.drivers}
              podeEditar={podeEditar}
              excluindo={excluir.isPending}
              onEditar={() => setDialogo({ aberto: true, editando: selecao.conexao })}
              onExcluir={() => {
                if (window.confirm(`Excluir a conexão "${selecao.conexao.name}"?`)) excluir.mutate(selecao.conexao);
              }}
            />
          )}
          {selecao?.tipo === "objeto" && (
            <DetalheObjeto key={`${selecao.conexao.id}|${selecao.schema}|${selecao.objeto.nome}`} conexao={selecao.conexao} schema={selecao.schema} objeto={selecao.objeto} />
          )}
        </section>
      </div>

      <NovaConexaoDialog
        aberto={dialogo.aberto}
        editando={dialogo.editando}
        onFechar={() => setDialogo({ aberto: false, editando: null })}
        onSalva={(conexao) => setSelecao({ tipo: "conexao", conexao })}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Árvore
// ---------------------------------------------------------------------------

function NoConexao({
  conexao,
  drivers,
  mostrarSistema,
  selecao,
  onSelecionar,
}: {
  conexao: Conexao;
  drivers: Driver[] | undefined;
  mostrarSistema: boolean;
  selecao: Selecao | null;
  onSelecionar: (selecao: Selecao) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const schemas = useQuery({
    queryKey: ["conexoes", conexao.id, "schemas"],
    queryFn: () => conexoesApi.schemas(conexao.id),
    enabled: aberto,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const icone = corDoDriver(drivers, conexao.db_type);
  const ativo = selecao?.tipo === "conexao" && selecao.conexao.id === conexao.id;
  const lista = (schemas.data ?? []).filter((s) => mostrarSistema || !s.sistema);

  return (
    <div>
      <div
        className={`group flex cursor-pointer items-center gap-1.5 px-2 py-1.5 ${ativo ? "bg-bp-primary-muted" : "hover:bg-neutral-50 dark:hover:bg-neutral-800/60"}`}
        onClick={() => {
          onSelecionar({ tipo: "conexao", conexao });
          setAberto(true);
        }}
      >
        <BotaoExpandir aberto={aberto} onClick={() => setAberto((v) => !v)} />
        <IconeBanco sigla={icone.sigla} cor={icone.cor} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-neutral-800 dark:text-neutral-100">{conexao.name}</span>
          <span className="block truncate text-[10px] text-neutral-400">{enderecoConexao(conexao, drivers)}</span>
        </span>
        <StatusPonto ok={conexao.last_test_ok} />
      </div>
      {aberto && (
        <div className="ml-5 border-l border-neutral-100 pl-1 dark:border-neutral-800">
          {schemas.isLoading && <Carregando texto="Lendo schemas…" pequeno />}
          {schemas.isError && <Erro texto={(schemas.error as Error).message} pequeno />}
          {lista.map((schema) => (
            <NoSchema key={schema.nome} conexao={conexao} schema={schema.nome} selecao={selecao} onSelecionar={onSelecionar} />
          ))}
          {schemas.isSuccess && lista.length === 0 && <p className="px-2 py-1 text-[11px] text-neutral-400">Nenhum schema visível.</p>}
        </div>
      )}
    </div>
  );
}

function NoSchema({
  conexao,
  schema,
  selecao,
  onSelecionar,
}: {
  conexao: Conexao;
  schema: string;
  selecao: Selecao | null;
  onSelecionar: (selecao: Selecao) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [filtro, setFiltro] = useState("");
  const objetos = useQuery({
    queryKey: ["conexoes", conexao.id, "objetos", schema],
    queryFn: () => conexoesApi.objetos(conexao.id, schema),
    enabled: aberto,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const termo = normalizar(filtro);
  const filtrados = (objetos.data ?? []).filter((o) => !termo || normalizar(o.nome).includes(termo));
  const grupos = agruparObjetos(filtrados);
  const LIMITE = 500;

  return (
    <div>
      <div className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-neutral-50 dark:hover:bg-neutral-800/60" onClick={() => setAberto((v) => !v)}>
        <BotaoExpandir aberto={aberto} onClick={() => setAberto((v) => !v)} />
        <FolderOpen className="size-3.5 shrink-0 text-amber-500" />
        <span className="truncate text-xs text-neutral-700 dark:text-neutral-200">{schema}</span>
        {objetos.data && <span className="ml-auto text-[10px] text-neutral-400">{objetos.data.length}</span>}
      </div>
      {aberto && (
        <div className="ml-4 border-l border-neutral-100 pl-1 dark:border-neutral-800">
          {objetos.isLoading && <Carregando texto="Lendo objetos…" pequeno />}
          {objetos.isError && <Erro texto={(objetos.error as Error).message} pequeno />}
          {(objetos.data?.length ?? 0) > 20 && (
            <input
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              placeholder={`Filtrar em ${schema}…`}
              className="my-1 w-full rounded border border-neutral-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />
          )}
          {objetos.isSuccess &&
            grupos.map(
              (grupo) =>
                grupo.itens.length > 0 && (
                  <div key={grupo.titulo}>
                    <p className="px-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                      {grupo.titulo} ({grupo.itens.length})
                    </p>
                    {grupo.itens.slice(0, LIMITE).map((objeto) => {
                      const ativo =
                        selecao?.tipo === "objeto" &&
                        selecao.conexao.id === conexao.id &&
                        selecao.schema === schema &&
                        selecao.objeto.nome === objeto.nome;
                      return (
                        <button
                          key={`${objeto.tipo}-${objeto.nome}`}
                          type="button"
                          title={objeto.comentario ?? objeto.nome}
                          onClick={() => onSelecionar({ tipo: "objeto", conexao, schema, objeto })}
                          className={`flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[11px] ${
                            ativo ? "bg-bp-primary-muted font-semibold text-bp-primary" : "text-neutral-600 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800/60"
                          }`}
                        >
                          <IconeObjeto tipo={objeto.tipo} className="size-3 shrink-0" />
                          <span className="truncate">{objeto.nome}</span>
                        </button>
                      );
                    })}
                    {grupo.itens.length > LIMITE && (
                      <p className="px-1.5 py-1 text-[10px] text-neutral-400">… mais {grupo.itens.length - LIMITE}. Use o filtro.</p>
                    )}
                  </div>
                ),
            )}
          {objetos.isSuccess && filtrados.length === 0 && <p className="px-2 py-1 text-[11px] text-neutral-400">Nenhuma tabela ou view.</p>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Painéis de detalhe
// ---------------------------------------------------------------------------

function DetalheConexao({
  conexao,
  drivers,
  podeEditar,
  excluindo,
  onEditar,
  onExcluir,
}: {
  conexao: Conexao;
  drivers: Driver[] | undefined;
  podeEditar: boolean;
  excluindo: boolean;
  onEditar: () => void;
  onExcluir: () => void;
}) {
  const queryClient = useQueryClient();
  const [teste, setTeste] = useState<TesteResultado | null>(null);
  const testar = useMutation({
    mutationFn: () => conexoesApi.testar(conexao.id),
    onSuccess: (resultado) => {
      setTeste(resultado);
      void queryClient.invalidateQueries({ queryKey: ["conexoes", "lista"] });
    },
    onError: (erro: Error) => setTeste({ ok: false, mensagem: erro.message, duracao_ms: 0 }),
  });
  const icone = corDoDriver(drivers, conexao.db_type);
  const driver = drivers?.find((item) => item.id === conexao.db_type);
  const linhas: [string, string][] = [["Banco", icone.nome]];
  if (driver?.modo === "arquivo") {
    linhas.push(["Arquivo", String(conexao.options?.nome_original ?? conexao.options?.arquivo_id ?? "—")]);
  } else {
    linhas.push([driver?.rotulo_host ?? "Host", enderecoConexao(conexao, drivers)]);
    if (driver?.usa_banco ?? true) {
      const rotuloBanco =
        conexao.db_type === "oracle" ? (conexao.options?.oracle_modo === "sid" ? "SID" : "Service name") : (driver?.rotulo_banco ?? "Banco de dados");
      linhas.push([rotuloBanco, conexao.database || "—"]);
    }
    if (driver?.usa_usuario ?? true) linhas.push(["Usuário", conexao.username || "—"]);
  }
  linhas.push(
    ["Criada por", conexao.created_by ?? (conexao.embutida ? ".env do servidor" : "—")],
    ["Último teste", conexao.last_test_at ? new Date(conexao.last_test_at).toLocaleString("pt-BR") : "—"],
  );

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="flex flex-wrap items-start gap-3">
        <IconeBanco sigla={icone.sigla} cor={icone.cor} tamanho="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">{conexao.name}</h2>
          {conexao.description && <p className="text-sm text-neutral-500 dark:text-neutral-400">{conexao.description}</p>}
          {conexao.embutida && (
            <span className="mt-1 inline-block rounded bg-bp-primary-muted px-2 py-0.5 text-[10px] font-semibold uppercase text-bp-primary">Embutida (.env)</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => testar.mutate()}
            disabled={testar.isPending}
            className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-bp-primary hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200"
          >
            {testar.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />} Testar conexão
          </button>
          {podeEditar && !conexao.embutida && (
            <>
              <button
                type="button"
                onClick={onEditar}
                className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-200"
              >
                <Pencil className="size-3.5" /> Editar
              </button>
              <button
                type="button"
                onClick={onExcluir}
                disabled={excluindo}
                className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-red-300 hover:text-red-600 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200"
              >
                <Trash2 className="size-3.5" /> Excluir
              </button>
            </>
          )}
        </div>
      </div>

      {(teste || conexao.last_test_message) && (
        <ResultadoTeste
          ok={teste ? teste.ok : Boolean(conexao.last_test_ok)}
          mensagem={teste ? teste.mensagem : (conexao.last_test_message ?? "")}
          duracao={teste?.duracao_ms}
        />
      )}

      <dl className="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="rounded-lg border border-neutral-100 px-3 py-2 dark:border-neutral-800">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">{rotulo}</dt>
            <dd className="mt-0.5 break-all text-sm text-neutral-800 dark:text-neutral-100">{valor}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-5 text-xs text-neutral-500 dark:text-neutral-400">
        Expanda a conexão no navegador à esquerda para ver os schemas, tabelas e views.
      </p>
    </div>
  );
}

function DetalheObjeto({ conexao, schema, objeto }: { conexao: Conexao; schema: string; objeto: ObjetoInfo }) {
  const [aba, setAba] = useState<"colunas" | "dados">("colunas");
  const [limite, setLimite] = useState(50);
  const colunas = useQuery({
    queryKey: ["conexoes", conexao.id, "colunas", schema, objeto.nome],
    queryFn: () => conexoesApi.colunas(conexao.id, schema, objeto.nome),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const amostra = useQuery({
    queryKey: ["conexoes", conexao.id, "amostra", schema, objeto.nome, limite],
    queryFn: () => conexoesApi.amostra(conexao.id, schema, objeto.nome, limite),
    enabled: aba === "dados",
    staleTime: 60_000,
    retry: false,
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-neutral-100 px-5 pt-4 dark:border-neutral-800">
        <p className="text-[11px] text-neutral-400">
          {conexao.name} › {schema}
        </p>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          <IconeObjeto tipo={objeto.tipo} className="size-4" />
          {objeto.nome}
          <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-neutral-500 dark:bg-neutral-800">{objeto.tipo}</span>
        </h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          {objeto.comentario ?? "Sem comentário."}
          {objeto.linhas_estimadas != null && ` · ~${Number(objeto.linhas_estimadas).toLocaleString("pt-BR")} linhas (estatística)`}
        </p>
        <div className="mt-3 flex gap-1 text-xs">
          <Aba ativa={aba === "colunas"} onClick={() => setAba("colunas")} icone={<Columns3 className="size-3.5" />}>
            Colunas {colunas.data ? `(${colunas.data.length})` : ""}
          </Aba>
          <Aba ativa={aba === "dados"} onClick={() => setAba("dados")} icone={<Rows3 className="size-3.5" />}>
            Dados
          </Aba>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {aba === "colunas" && (
          <>
            {colunas.isLoading && <Carregando texto="Lendo colunas…" />}
            {colunas.isError && <Erro texto={(colunas.error as Error).message} />}
            {colunas.data && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-neutral-50 text-[10px] uppercase tracking-wide text-neutral-500 dark:bg-neutral-950">
                  <tr>
                    <th className="px-4 py-2">#</th>
                    <th className="px-4 py-2">Coluna</th>
                    <th className="px-4 py-2">Tipo</th>
                    <th className="px-4 py-2">Nulo</th>
                    <th className="px-4 py-2">Comentário</th>
                  </tr>
                </thead>
                <tbody>
                  {colunas.data.map((coluna) => (
                    <tr key={coluna.nome} className="border-t border-neutral-100 dark:border-neutral-800">
                      <td className="px-4 py-1.5 text-neutral-400">{coluna.posicao}</td>
                      <td className="px-4 py-1.5 font-mono text-neutral-800 dark:text-neutral-100">
                        <span className="flex items-center gap-1.5">
                          {coluna.chave_primaria && <KeyRound className="size-3 text-amber-500" aria-label="Chave primária" />}
                          {coluna.nome}
                        </span>
                      </td>
                      <td className="px-4 py-1.5 font-mono text-sky-700 dark:text-sky-400">{coluna.tipo}</td>
                      <td className="px-4 py-1.5 text-neutral-500">{coluna.anulavel ? "sim" : "não"}</td>
                      <td className="px-4 py-1.5 text-neutral-500">{coluna.comentario ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        {aba === "dados" && (
          <>
            <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-2 text-xs text-neutral-500 dark:border-neutral-800">
              Primeiras
              <select
                value={limite}
                onChange={(e) => setLimite(Number(e.target.value))}
                className="rounded border border-neutral-200 bg-white px-1.5 py-0.5 dark:border-neutral-700 dark:bg-neutral-800"
              >
                {[50, 100, 200].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              linhas · somente leitura
              <button
                type="button"
                onClick={() => void amostra.refetch()}
                className="ml-auto flex items-center gap-1 rounded px-2 py-1 hover:bg-neutral-100 hover:text-bp-primary dark:hover:bg-neutral-800"
              >
                <RefreshCw className={`size-3.5 ${amostra.isFetching ? "animate-spin" : ""}`} /> Atualizar
              </button>
            </div>
            {amostra.isLoading && <Carregando texto="Buscando amostra…" />}
            {amostra.isError && <Erro texto={(amostra.error as Error).message} />}
            {amostra.data && (
              <table className="min-w-full text-left text-xs">
                <thead className="sticky top-0 bg-neutral-50 text-[10px] uppercase tracking-wide text-neutral-500 dark:bg-neutral-950">
                  <tr>
                    {amostra.data.colunas.map((nome) => (
                      <th key={nome} className="whitespace-nowrap px-3 py-2 font-mono">
                        {nome}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {amostra.data.linhas.map((linha, i) => (
                    <tr key={i} className="border-t border-neutral-100 dark:border-neutral-800">
                      {linha.map((valor, j) => (
                        <td key={j} className="max-w-72 truncate whitespace-nowrap px-3 py-1 text-neutral-700 dark:text-neutral-200" title={valor == null ? "" : String(valor)}>
                          {valor == null ? <span className="italic text-neutral-300 dark:text-neutral-600">[NULL]</span> : String(valor)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {amostra.data && amostra.data.linhas.length === 0 && <p className="p-6 text-center text-xs text-neutral-500">Sem linhas.</p>}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Peças pequenas
// ---------------------------------------------------------------------------

const TITULOS_GRUPO: Record<string, string> = {
  TABLE: "Tabelas",
  "FOREIGN TABLE": "Tabelas externas",
  VIEW: "Views",
  "MATERIALIZED VIEW": "Views materializadas",
  COLLECTION: "Coleções",
  INDEX: "Índices",
  CORE: "Cores",
  MEASUREMENT: "Measurements",
  NODE: "Rótulos de nó",
  RELATIONSHIP: "Relacionamentos",
};

/** Agrupa por tipo na ordem acima; tipos desconhecidos (ex.: chaves do Redis) no fim. */
function agruparObjetos(objetos: ObjetoInfo[]): { titulo: string; itens: ObjetoInfo[] }[] {
  const mapa = new Map<string, ObjetoInfo[]>();
  for (const item of objetos) {
    const lista = mapa.get(item.tipo) ?? [];
    lista.push(item);
    mapa.set(item.tipo, lista);
  }
  const ordem = Object.keys(TITULOS_GRUPO);
  return [...mapa.entries()]
    .sort(([a], [b]) => (ordem.indexOf(a) === -1 ? 99 : ordem.indexOf(a)) - (ordem.indexOf(b) === -1 ? 99 : ordem.indexOf(b)) || a.localeCompare(b))
    .map(([tipo, itens]) => ({ titulo: TITULOS_GRUPO[tipo] ?? tipo, itens }));
}

function IconeObjeto({ tipo, className }: { tipo: string; className: string }) {
  if (tipo.includes("VIEW")) return <Eye className={`${className} text-violet-500`} />;
  if (tipo === "RELATIONSHIP") return <Waypoints className={`${className} text-pink-500`} />;
  if (tipo === "NODE") return <Circle className={`${className} text-emerald-500`} />;
  if (tipo === "COLLECTION" || tipo === "INDEX" || tipo === "CORE") return <FileJson className={`${className} text-amber-500`} />;
  if (tipo === "MEASUREMENT") return <Activity className={`${className} text-indigo-500`} />;
  if (tipo.includes("TABLE")) return <Table2 className={`${className} text-sky-600`} />;
  return <KeyRound className={`${className} text-red-500`} />;
}

function BotaoExpandir({ aberto, onClick }: { aberto: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="rounded p-0.5 text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700 dark:hover:bg-neutral-700"
      aria-label={aberto ? "Recolher" : "Expandir"}
    >
      {aberto ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
    </button>
  );
}

function StatusPonto({ ok }: { ok: boolean | null }) {
  if (ok == null) return null;
  return (
    <span
      title={ok ? "Último teste: conectou" : "Último teste: falhou"}
      className={`size-2 shrink-0 rounded-full ${ok ? "bg-emerald-500" : "bg-red-500"}`}
    />
  );
}

function ResultadoTeste({ ok, mensagem, duracao }: { ok: boolean; mensagem: string; duracao?: number }) {
  return (
    <div
      className={`mt-4 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
        ok
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
          : "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
      }`}
    >
      {ok ? <CircleCheck className="mt-0.5 size-3.5 shrink-0" /> : <CircleX className="mt-0.5 size-3.5 shrink-0" />}
      <span className="break-words">
        {ok ? "Conectado" : "Falhou"}
        {duracao ? ` (${duracao} ms)` : ""}: {mensagem}
      </span>
    </div>
  );
}

function Aba({ ativa, onClick, icone, children }: { ativa: boolean; onClick: () => void; icone: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 font-semibold ${
        ativa ? "border-bp-primary text-bp-primary" : "border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
      }`}
    >
      {icone}
      {children}
    </button>
  );
}

function Carregando({ texto, pequeno }: { texto: string; pequeno?: boolean }) {
  return (
    <p className={`flex items-center gap-2 text-neutral-500 ${pequeno ? "px-2 py-1 text-[11px]" : "p-4 text-sm"}`}>
      <LoaderCircle className="size-3.5 animate-spin" /> {texto}
    </p>
  );
}

function Erro({ texto, pequeno }: { texto: string; pequeno?: boolean }) {
  return <p className={`break-words text-red-600 dark:text-red-400 ${pequeno ? "px-2 py-1 text-[11px]" : "p-4 text-sm"}`}>{texto}</p>;
}
