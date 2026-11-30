import { ApiError, apiFetch } from "@/lib/api";
import { invalidarSessao, lerSessao } from "@/lib/auth";

export type Categoria = { id: string; nome: string };

export type CampoExtra = {
  chave: string;
  rotulo: string;
  tipo: "texto" | "selecao" | "booleano";
  opcoes: [string, string][];
  padrao: string | boolean;
  ajuda: string;
  placeholder?: string;
};

export type Driver = {
  id: string;
  nome: string;
  categorias: string[];
  sigla: string;
  cor: string;
  pontuacao: number;
  porta_padrao: number | null;
  habilitado: boolean;
  descricao: string;
  /** "servidor" (host/porta/usuário) ou "arquivo" (envio de arquivo para o servidor). */
  modo: "servidor" | "arquivo";
  rotulo_host: string;
  placeholder_host: string;
  usa_porta: boolean;
  usa_banco: boolean;
  rotulo_banco: string;
  banco_obrigatorio: boolean;
  banco_padrao: string;
  usa_usuario: boolean;
  usuario_obrigatorio: boolean;
  usuario_padrao: string;
  usa_senha: boolean;
  senha_obrigatoria: boolean;
  rotulo_senha: string;
  senha_multilinha: boolean;
  extensoes: string[];
  extras: CampoExtra[];
};

export type CatalogoDrivers = { categorias: Categoria[]; drivers: Driver[] };

export type Conexao = {
  id: number;
  name: string;
  db_type: string;
  host: string;
  port: number;
  database: string;
  username: string;
  options: Record<string, unknown>;
  description: string | null;
  is_active: boolean;
  embutida: boolean;
  tem_senha: boolean;
  last_test_ok: boolean | null;
  last_test_at: string | null;
  last_test_message: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type ConexaoForm = {
  name: string;
  db_type: string;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  options: Record<string, unknown>;
  description: string | null;
};

export type TesteResultado = { ok: boolean; mensagem: string; duracao_ms: number };
export type SchemaInfo = { nome: string; sistema: boolean };
export type ObjetoInfo = { nome: string; tipo: string; linhas_estimadas: number | string | null; comentario: string | null };
export type ColunaInfo = {
  nome: string;
  tipo: string;
  tipo_base: string;
  anulavel: boolean;
  chave_primaria: boolean;
  comentario: string | null;
  posicao: number | string | null;
};
export type Amostra = { colunas: string[]; linhas: unknown[][] };
export type ArquivoEnviado = { arquivo_id: string; nome_original: string; tamanho: number };

const BASE = "/admin/conexoes";

export const conexoesApi = {
  drivers: () => apiFetch<CatalogoDrivers>(`${BASE}/drivers`),
  listar: () => apiFetch<Conexao[]>(BASE),
  criar: (form: ConexaoForm) => apiFetch<Conexao>(BASE, { method: "POST", body: JSON.stringify(form) }),
  atualizar: (id: number, form: ConexaoForm) =>
    apiFetch<Conexao>(`${BASE}/${id}`, {
      method: "PUT",
      body: JSON.stringify({ ...form, password: form.password || null }),
    }),
  excluir: (id: number) => apiFetch<void>(`${BASE}/${id}`, { method: "DELETE" }),
  testarParametros: (form: ConexaoForm, id?: number) =>
    apiFetch<TesteResultado>(`${BASE}/testar`, {
      method: "POST",
      body: JSON.stringify({ ...form, id: id ?? null, password: form.password || null }),
    }),
  testar: (id: number) => apiFetch<TesteResultado>(`${BASE}/${id}/testar`, { method: "POST" }),
  schemas: (id: number) => apiFetch<SchemaInfo[]>(`${BASE}/${id}/schemas`),
  objetos: (id: number, schema: string) =>
    apiFetch<ObjetoInfo[]>(`${BASE}/${id}/objetos?${new URLSearchParams({ schema })}`),
  colunas: (id: number, schema: string, tabela: string) =>
    apiFetch<ColunaInfo[]>(`${BASE}/${id}/colunas?${new URLSearchParams({ schema, tabela })}`),
  amostra: (id: number, schema: string, tabela: string, limite: number) =>
    apiFetch<Amostra>(`${BASE}/${id}/amostra?${new URLSearchParams({ schema, tabela, limite: String(limite) })}`),
  /** Envia o arquivo (SQLite, DuckDB, CSV, Excel) — multipart, sem o Content-Type JSON do apiFetch. */
  enviarArquivo: async (arquivo: File): Promise<ArquivoEnviado> => {
    const sessao = lerSessao();
    const dados = new FormData();
    dados.append("arquivo", arquivo);
    const resposta = await fetch(`/api/v1${BASE}/arquivos`, {
      method: "POST",
      body: dados,
      headers: sessao ? { Authorization: `Bearer ${sessao.token}` } : {},
    });
    if (!resposta.ok) {
      let mensagem = resposta.statusText;
      try {
        const corpo = (await resposta.json()) as { detail?: unknown };
        if (typeof corpo.detail === "string") mensagem = corpo.detail;
      } catch {
        if (resposta.status === 413) mensagem = "Arquivo grande demais para o servidor.";
      }
      if (resposta.status === 401) invalidarSessao();
      throw new ApiError(resposta.status, mensagem);
    }
    return (await resposta.json()) as ArquivoEnviado;
  },
};

/** Valores iniciais das opções extras do driver (SSL, modo Oracle, HTTPS…). */
export function opcoesPadrao(driver: Driver): Record<string, unknown> {
  return Object.fromEntries(driver.extras.map((extra) => [extra.chave, extra.padrao]));
}

/** "host:porta/banco" ou o nome do arquivo, para listas e detalhes. */
export function enderecoConexao(conexao: Conexao, drivers?: Driver[]): string {
  const driver = drivers?.find((item) => item.id === conexao.db_type);
  if (driver?.modo === "arquivo" || conexao.options?.arquivo_id) {
    return `Arquivo: ${String(conexao.options?.nome_original ?? conexao.options?.arquivo_id ?? "")}`;
  }
  if (conexao.db_type === "mongodb" && conexao.options?.uri) return "URI de conexão";
  const porta = conexao.port ? `:${conexao.port}` : "";
  const banco = conexao.database ? `/${conexao.database}` : "";
  return `${conexao.host}${porta}${banco}`;
}

/** Ícone do banco: quadrado colorido com a sigla (sem logotipos de marca). */
export function corDoDriver(drivers: Driver[] | undefined, dbType: string): { sigla: string; cor: string; nome: string } {
  const driver = drivers?.find((item) => item.id === dbType);
  return driver
    ? { sigla: driver.sigla, cor: driver.cor, nome: driver.nome }
    : { sigla: dbType.slice(0, 3).toUpperCase(), cor: "#64748b", nome: dbType };
}

export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
