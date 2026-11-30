import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MSSQL, MySQL, PLSQL, PostgreSQL, SQLite, StandardSQL, type SQLDialect } from "@codemirror/lang-sql";
import { ChevronRight, CircleCheck, CircleX, LoaderCircle, Search } from "lucide-react";

import { IconeBanco } from "./NovaConexaoDialog";
import { conexoesApi, corDoDriver, enderecoConexao, normalizar, type CatalogoDrivers, type Conexao, type Driver } from "./tipos";

/** Bancos com SQL de verdade no SQL Lab (o backend também manda `suporta_sql` no catálogo). */
const DRIVERS_SQL = new Set([
  "oracle", "postgresql", "timescaledb", "redshift", "mysql", "mariadb", "sqlserver", "snowflake",
  "db2", "firebird", "hive", "spark", "h2", "clickhouse", "sqlite", "duckdb", "csv",
]);

export const ID_ORACLE_PADRAO = 0;

/** Banco escolhido no SQL Lab: id 0 = Oracle MV padrão (.env), demais = Conexões de dados. */
export type BancoEscolhido = { id: number; nome: string; db_type: string; sigla: string; cor: string; endereco: string };

export function suportaSql(driver: Driver | undefined, dbType: string): boolean {
  const flag = (driver as (Driver & { suporta_sql?: boolean }) | undefined)?.suporta_sql;
  return flag ?? DRIVERS_SQL.has(dbType);
}

/** Dialeto do editor (palavras-chave, aspas e autocomplete) pelo tipo do banco. */
export function dialetoDoBanco(dbType: string): SQLDialect {
  if (dbType === "oracle") return PLSQL;
  if (["postgresql", "timescaledb", "redshift", "h2"].includes(dbType)) return PostgreSQL;
  if (["mysql", "mariadb"].includes(dbType)) return MySQL;
  if (dbType === "sqlserver") return MSSQL;
  if (dbType === "sqlite") return SQLite;
  return StandardSQL;
}

/** Oracle MV padrão, para quando a lista de conexões não carrega (sem permissão, API fora). */
export const ORACLE_PADRAO: BancoEscolhido = {
  id: ID_ORACLE_PADRAO,
  nome: "Oracle MV (padrão)",
  db_type: "oracle",
  sigla: "ORA",
  cor: "#c74634",
  endereco: "Soul MV — conexão institucional",
};

function useCatalogoDrivers() {
  return useQuery({
    queryKey: ["conexoes", "drivers"],
    queryFn: conexoesApi.drivers,
    staleTime: 30 * 60 * 1000,
    retry: false,
  });
}

function paraBanco(conexao: Conexao, catalogo: CatalogoDrivers | undefined): BancoEscolhido {
  const { sigla, cor } = corDoDriver(catalogo?.drivers, conexao.db_type);
  if (conexao.id === ID_ORACLE_PADRAO) return { ...ORACLE_PADRAO, sigla, cor };
  return { id: conexao.id, nome: conexao.name, db_type: conexao.db_type, sigla, cor, endereco: enderecoConexao(conexao, catalogo?.drivers) };
}

/** Passo 1 do SQL Lab: em qual banco o SELECT vai rodar. Uma fonte = um banco, para
 * não misturar metadados de origens diferentes. */
export function SeletorBanco({ selecionado, onEscolher }: { selecionado?: number; onEscolher: (banco: BancoEscolhido) => void }) {
  const [busca, setBusca] = useState("");
  const catalogo = useCatalogoDrivers();
  const conexoes = useQuery({ queryKey: ["conexoes", "lista"], queryFn: conexoesApi.listar, retry: false });

  const lista = conexoes.isError
    ? [{ banco: ORACLE_PADRAO, conexao: undefined as Conexao | undefined }]
    : (conexoes.data ?? [])
        .filter((c) => c.is_active && suportaSql(catalogo.data?.drivers.find((d) => d.id === c.db_type), c.db_type))
        .map((c) => ({ banco: paraBanco(c, catalogo.data), conexao: c as Conexao | undefined }));
  const filtro = normalizar(busca);
  const visiveis = filtro
    ? lista.filter(({ banco }) => normalizar(`${banco.nome} ${banco.db_type} ${banco.endereco}`).includes(filtro))
    : lista;
  const semSql = (conexoes.data ?? []).filter(
    (c) => c.is_active && !suportaSql(catalogo.data?.drivers.find((d) => d.id === c.db_type), c.db_type),
  ).length;

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">Em qual banco essa fonte vai buscar os dados?</p>
        <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
          Cada metadado fica ligado a um banco só — o SQL roda nele e a lista de metadados mostra de onde ele vem.
          Novas conexões são cadastradas em Administração › Conexões de dados.
        </p>
      </div>
      {lista.length > 4 && (
        <label className="flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-1.5 dark:border-neutral-800">
          <Search className="size-3.5 text-neutral-400" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar conexão…"
            className="w-full bg-transparent text-xs outline-none"
          />
        </label>
      )}
      {conexoes.isLoading ? (
        <p className="flex items-center gap-2 p-4 text-xs text-neutral-400">
          <LoaderCircle className="size-4 animate-spin" /> Carregando conexões…
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {visiveis.map(({ banco, conexao }) => {
            const ativo = selecionado === banco.id;
            return (
              <button
                key={banco.id}
                type="button"
                onClick={() => onEscolher(banco)}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left transition hover:border-bp-primary hover:shadow-sm ${
                  ativo
                    ? "border-bp-primary bg-bp-primary-muted"
                    : "border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
                }`}
              >
                <IconeBanco sigla={banco.sigla} cor={banco.cor} tamanho="md" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-neutral-800 dark:text-neutral-100">{banco.nome}</span>
                    {banco.id === ID_ORACLE_PADRAO && (
                      <span className="shrink-0 rounded bg-neutral-100 px-1 text-[9px] font-bold uppercase text-neutral-500 dark:bg-neutral-800">
                        padrão
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                    {corDoDriver(catalogo.data?.drivers, banco.db_type).nome} · {banco.endereco}
                  </span>
                  {conexao && conexao.last_test_ok !== null && conexao.id !== ID_ORACLE_PADRAO && (
                    <span
                      className={`mt-1 flex items-center gap-1 text-[10px] ${
                        conexao.last_test_ok ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {conexao.last_test_ok ? <CircleCheck className="size-3" /> : <CircleX className="size-3" />}
                      {conexao.last_test_ok ? "Último teste ok" : "Último teste falhou"}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          {!visiveis.length && <p className="p-3 text-xs text-neutral-400">Nenhuma conexão encontrada.</p>}
        </div>
      )}
      {semSql > 0 && (
        <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
          {semSql} conexão(ões) NoSQL/planilha não aparecem aqui: elas não aceitam SELECT (dá para navegar nelas em Conexões de dados).
        </p>
      )}
    </div>
  );
}

/** Painel lateral do SQL Lab para bancos fora do Oracle MV: schemas › tabelas › colunas
 * pela API de Conexões. "usar" insere schema.tabela; coluna insere só o nome. */
export function SchemaConexaoPanel({ banco, onInsert }: { banco: BancoEscolhido; onInsert: (texto: string) => void }) {
  const [schema, setSchema] = useState<string>();
  const [aberta, setAberta] = useState<string>();
  const schemas = useQuery({ queryKey: ["conexoes", banco.id, "schemas"], queryFn: () => conexoesApi.schemas(banco.id), retry: false, staleTime: 5 * 60 * 1000 });
  const atual = schema ?? schemas.data?.find((s) => !s.sistema)?.nome ?? schemas.data?.[0]?.nome;
  const objetos = useQuery({
    queryKey: ["conexoes", banco.id, "objetos", atual],
    queryFn: () => conexoesApi.objetos(banco.id, atual ?? ""),
    enabled: !!atual,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const colunas = useQuery({
    queryKey: ["conexoes", banco.id, "colunas", atual, aberta],
    queryFn: () => conexoesApi.colunas(banco.id, atual ?? "", aberta ?? ""),
    enabled: !!atual && !!aberta,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  // CSV vira uma tabela com o nome do arquivo (sem schema) dentro do SQL Lab.
  const nomeTabela = (tabela: string) => (banco.db_type === "csv" ? `"${tabela}"` : `${atual}.${tabela}`);

  return (
    <aside className="hidden w-56 shrink-0 overflow-y-auto rounded-lg border border-neutral-200 bg-neutral-50/60 dark:border-neutral-800 dark:bg-neutral-900/40 md:block">
      <div className="space-y-1.5 border-b border-neutral-200 bg-neutral-50 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-800">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Tabelas</p>
        {(schemas.data?.length ?? 0) > 1 && (
          <select
            value={atual}
            onChange={(e) => {
              setSchema(e.target.value);
              setAberta(undefined);
            }}
            className="w-full rounded border border-neutral-200 bg-white px-1.5 py-1 text-[11px] dark:border-neutral-700 dark:bg-neutral-900"
          >
            {schemas.data?.map((s) => (
              <option key={s.nome} value={s.nome}>
                {s.nome}
                {s.sistema ? " (sistema)" : ""}
              </option>
            ))}
          </select>
        )}
      </div>
      {(schemas.isLoading || objetos.isLoading) && <p className="p-3 text-xs text-neutral-400">Carregando…</p>}
      {(schemas.isError || objetos.isError) && (
        <p className="p-3 text-xs text-amber-700">Catálogo indisponível agora — você ainda pode escrever o SQL manualmente.</p>
      )}
      <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
        {(objetos.data ?? []).map((objeto) => {
          const estaAberta = aberta === objeto.nome;
          return (
            <div key={objeto.nome}>
              <div className="flex items-center gap-1 px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => setAberta(estaAberta ? undefined : objeto.nome)}
                  title={objeto.comentario ?? objeto.tipo}
                  className="flex min-w-0 flex-1 items-center gap-1 text-left text-xs font-semibold text-neutral-700 hover:text-bp-primary dark:text-neutral-300"
                >
                  <ChevronRight className={`size-3 shrink-0 transition-transform ${estaAberta ? "rotate-90" : ""}`} />
                  <span className="truncate">{objeto.nome}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onInsert(nomeTabela(objeto.nome))}
                  title={`Inserir ${nomeTabela(objeto.nome)} no editor`}
                  className="shrink-0 rounded px-1 text-[10px] font-bold text-bp-primary hover:bg-bp-primary-muted"
                >
                  usar
                </button>
              </div>
              {estaAberta && (
                <div className="space-y-0.5 pb-2 pl-6">
                  {colunas.isLoading && <p className="text-[11px] text-neutral-400">Carregando…</p>}
                  {(colunas.data ?? []).map((coluna) => (
                    <button
                      key={coluna.nome}
                      type="button"
                      onClick={() => onInsert(coluna.nome)}
                      title={`${coluna.tipo}${coluna.anulavel ? "" : " · obrigatório"}`}
                      className="block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] text-neutral-600 hover:bg-bp-primary-muted hover:text-bp-primary dark:text-neutral-400"
                    >
                      {coluna.nome}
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

/** Selo "de qual banco" do metadado (lista de Metadados, Studio). Sem conexão = Oracle MV padrão. */
export function BadgeBanco({ nome, tipo, compacto = false }: { nome?: string | null; tipo?: string | null; compacto?: boolean }) {
  const catalogo = useCatalogoDrivers();
  const dbType = tipo || "oracle";
  const { sigla, cor, nome: nomeDriver } = corDoDriver(catalogo.data?.drivers, dbType);
  const rotulo = nome || ORACLE_PADRAO.nome;
  return (
    <span
      title={`Banco: ${rotulo} (${nomeDriver})`}
      className="inline-flex max-w-full items-center gap-1 rounded-full border border-neutral-200 bg-white py-0.5 pl-0.5 pr-2 text-[10px] font-semibold text-neutral-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
    >
      <IconeBanco sigla={sigla} cor={cor} />
      {!compacto && <span className="truncate">{rotulo}</span>}
    </span>
  );
}

/** Chave para agrupar/filtrar metadados por banco (sem conexão = Oracle MV padrão). */
export function chaveBanco(conexaoId?: number | null): string {
  return conexaoId ? String(conexaoId) : String(ID_ORACLE_PADRAO);
}
