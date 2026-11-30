import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CircleCheck,
  CircleX,
  Database,
  Eraser,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileUp,
  Layers,
  LoaderCircle,
  PlugZap,
  Search,
  Star,
  X,
} from "lucide-react";

import { LOGOS_BANCOS, SIGLAS_ARQUIVO_GENERICO } from "./logosBancos";
import { conexoesApi, normalizar, opcoesPadrao } from "./tipos";
import type { CampoExtra, Conexao, ConexaoForm, Driver, TesteResultado } from "./tipos";

type Etapa = "driver" | "config";
type Ordem = "titulo" | "pontuacao";

/** Assistente "Conectar a um banco de dados" no mesmo layout do DBeaver:
 *  1) grade de bancos com categorias à esquerda, busca e ordenação;
 *  2) parâmetros da conexão (campos conforme o banco, ou envio do arquivo) +
 *     "Testar conexão". Concluir salva. */
export function NovaConexaoDialog({
  aberto,
  editando,
  onFechar,
  onSalva,
}: {
  aberto: boolean;
  editando?: Conexao | null;
  onFechar: () => void;
  onSalva?: (conexao: Conexao) => void;
}) {
  const queryClient = useQueryClient();
  const catalogo = useQuery({ queryKey: ["conexoes", "drivers"], queryFn: conexoesApi.drivers, staleTime: Infinity, enabled: aberto });
  const drivers = catalogo.data?.drivers ?? [];

  const [etapa, setEtapa] = useState<Etapa>("driver");
  const [categoria, setCategoria] = useState("todos");
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("pontuacao");
  const [driverId, setDriverId] = useState<string | null>(null);
  const [form, setForm] = useState<ConexaoForm>(formVazio());
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [teste, setTeste] = useState<TesteResultado | null>(null);
  const [enviando, setEnviando] = useState(false);
  const entradaArquivo = useRef<HTMLInputElement>(null);

  // Abrir: do zero (etapa 1) ou editando (direto na etapa 2).
  useEffect(() => {
    if (!aberto) return;
    setBusca("");
    setCategoria("todos");
    setTeste(null);
    setMostrarSenha(false);
    setEnviando(false);
    if (editando) {
      setDriverId(editando.db_type);
      setForm({
        name: editando.name,
        db_type: editando.db_type,
        host: editando.host,
        port: editando.port,
        database: editando.database,
        username: editando.username,
        password: "",
        options: editando.options ?? {},
        description: editando.description,
      });
      setEtapa("config");
    } else {
      setDriverId(null);
      setForm(formVazio());
      setEtapa("driver");
    }
  }, [aberto, editando]);

  // Fecha com Esc.
  useEffect(() => {
    if (!aberto) return;
    const aoTeclar = (event: KeyboardEvent) => {
      if (event.key === "Escape") onFechar();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [aberto, onFechar]);

  const driver = drivers.find((item) => item.id === driverId) ?? null;

  const lista = useMemo(() => {
    const termo = normalizar(busca);
    return drivers
      .filter((item) => categoria === "todos" || item.categorias.includes(categoria))
      .filter((item) => !termo || normalizar(`${item.nome} ${item.id} ${item.sigla}`).includes(termo))
      .sort((a, b) =>
        ordem === "titulo" ? a.nome.localeCompare(b.nome, "pt-BR") : b.pontuacao - a.pontuacao || a.nome.localeCompare(b.nome, "pt-BR"),
      );
  }, [drivers, categoria, busca, ordem]);

  function escolherDriver(item: Driver) {
    if (!item.habilitado) return;
    setDriverId(item.id);
    if (form.db_type !== item.id) {
      setForm({
        ...formVazio(),
        db_type: item.id,
        name: item.nome,
        port: item.porta_padrao ?? 0,
        database: item.banco_padrao,
        username: item.usuario_padrao,
        options: opcoesPadrao(item),
      });
      setTeste(null);
    }
  }

  function avancar() {
    if (etapa === "driver" && driver?.habilitado) setEtapa("config");
  }

  const testar = useMutation({
    mutationFn: () => conexoesApi.testarParametros(form, editando?.id),
    onSuccess: setTeste,
    onError: (erro: Error) => setTeste({ ok: false, mensagem: erro.message, duracao_ms: 0 }),
  });

  const salvar = useMutation({
    mutationFn: () => (editando ? conexoesApi.atualizar(editando.id, form) : conexoesApi.criar(form)),
    onSuccess: (conexao) => {
      toast.success(editando ? "Conexão atualizada." : "Conexão criada.");
      void queryClient.invalidateQueries({ queryKey: ["conexoes"] });
      onSalva?.(conexao);
      onFechar();
    },
    onError: (erro: Error) => toast.error(erro.message),
  });

  if (!aberto) return null;

  const modoArquivo = driver?.modo === "arquivo";
  const usaUri = form.db_type === "mongodb" && String(form.options?.uri ?? "").trim() !== "";
  const temArquivo = Boolean(form.options?.arquivo_id);
  const senhaSalva = Boolean(editando?.tem_senha);
  const formValido =
    Boolean(driver?.habilitado) &&
    form.name.trim() !== "" &&
    (modoArquivo
      ? temArquivo
      : usaUri ||
        (form.host.trim() !== "" &&
          (!driver?.usa_porta || form.port > 0) &&
          (!driver?.usa_banco || !driver.banco_obrigatorio || form.database.trim() !== "") &&
          (!driver?.usa_usuario || !driver.usuario_obrigatorio || form.username.trim() !== "") &&
          (!driver?.usa_senha || !driver.senha_obrigatoria || form.password !== "" || senhaSalva)));
  const podeTestar = modoArquivo ? temArquivo : usaUri || form.host.trim() !== "";

  const atualizar = <K extends keyof ConexaoForm>(campo: K, valor: ConexaoForm[K]) => {
    setForm((atual) => ({ ...atual, [campo]: valor }));
    setTeste(null);
  };
  const setOpcao = (chave: string, valor: unknown) => {
    setForm((atual) => ({ ...atual, options: { ...atual.options, [chave]: valor } }));
    setTeste(null);
  };

  async function enviarArquivo(arquivo: File) {
    setEnviando(true);
    try {
      const enviado = await conexoesApi.enviarArquivo(arquivo);
      setForm((atual) => ({
        ...atual,
        name: !atual.name || atual.name === driver?.nome ? enviado.nome_original : atual.name,
        options: { ...atual.options, arquivo_id: enviado.arquivo_id, nome_original: enviado.nome_original },
      }));
      setTeste(null);
      toast.success(`Arquivo enviado (${formatarTamanho(enviado.tamanho)}).`);
    } catch (erro) {
      toast.error((erro as Error).message);
    } finally {
      setEnviando(false);
      if (entradaArquivo.current) entradaArquivo.current.value = "";
    }
  }

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-3" role="dialog" aria-modal="true" aria-label="Conectar a um banco de dados">
      <div className="flex h-[min(680px,calc(100vh-1.5rem))] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-neutral-300 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-900">
        {/* Barra de título */}
        <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 px-4 py-2 dark:border-neutral-800 dark:bg-neutral-950">
          <span className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
            <PlugZap className="size-4 text-bp-primary" /> Conectar a um banco de dados
          </span>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded p-1 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800">
            <X className="size-4" />
          </button>
        </div>

        {/* Cabeçalho da etapa */}
        <div className="border-b border-neutral-200 bg-white px-5 py-3 dark:border-neutral-800 dark:bg-neutral-900">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            {etapa === "driver" ? "Selecione seu banco de dados" : `Configurações de conexão — ${driver?.nome ?? ""}`}
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            {etapa === "driver"
              ? "Criar nova conexão de banco de dados. Procure o driver para seu banco de dados abaixo."
              : modoArquivo
                ? "Envie o arquivo: ele fica guardado no servidor e é aberto só para leitura."
                : "Informe os parâmetros de acesso. A conexão é só leitura e a senha fica criptografada no servidor."}
          </p>
        </div>

        {/* Corpo */}
        {etapa === "driver" ? (
          <div className="flex min-h-0 flex-1 flex-col bg-neutral-50 px-5 py-3 dark:bg-neutral-950/40">
            <div className="mb-3 flex flex-wrap items-center justify-end gap-3">
              <label className="relative w-64">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
                <input
                  autoFocus
                  value={busca}
                  onChange={(event) => setBusca(event.target.value)}
                  placeholder="Digite parte do banco de dados"
                  className="w-full rounded border border-neutral-300 bg-white py-1.5 pl-7 pr-2 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
              </label>
              <button type="button" onClick={() => setBusca("")} title="Limpar busca" className="rounded p-1 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800">
                <Eraser className="size-4" />
              </button>
              <span className="flex items-center gap-3 text-xs text-neutral-700 dark:text-neutral-300">
                Ordenar por:
                <label className="flex cursor-pointer items-center gap-1">
                  <input type="radio" name="ordem-driver" checked={ordem === "titulo"} onChange={() => setOrdem("titulo")} /> Título
                </label>
                <label className="flex cursor-pointer items-center gap-1">
                  <input type="radio" name="ordem-driver" checked={ordem === "pontuacao"} onChange={() => setOrdem("pontuacao")} /> Pontuação
                </label>
              </span>
            </div>

            <div className="flex min-h-0 flex-1 gap-3">
              <ul className="w-48 shrink-0 self-start overflow-hidden rounded border border-neutral-300 bg-white text-xs dark:border-neutral-700 dark:bg-neutral-900">
                {(catalogo.data?.categorias ?? []).map((item) => {
                  const Icone = item.id === "todos" ? Layers : item.id === "popular" ? Star : Database;
                  const ativo = item.id === categoria;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setCategoria(item.id)}
                        className={`flex w-full items-center gap-2 border-b border-neutral-200 px-2.5 py-1.5 text-left last:border-b-0 dark:border-neutral-800 ${
                          ativo
                            ? "bg-bp-primary-muted font-semibold text-bp-primary"
                            : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                        }`}
                      >
                        <Icone className="size-3.5 shrink-0" /> {item.nome}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="min-h-0 flex-1 overflow-y-auto rounded border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
                {catalogo.isLoading && (
                  <p className="flex items-center gap-2 p-4 text-sm text-neutral-500"><LoaderCircle className="size-4 animate-spin" /> Carregando drivers…</p>
                )}
                {catalogo.isError && <p className="p-4 text-sm text-red-600">Não foi possível carregar os drivers: {(catalogo.error as Error).message}</p>}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                  {lista.map((item) => {
                    const ativo = item.id === driverId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => escolherDriver(item)}
                        onDoubleClick={() => {
                          escolherDriver(item);
                          if (item.habilitado) setEtapa("config");
                        }}
                        disabled={!item.habilitado}
                        title={item.habilitado ? item.descricao || item.nome : `${item.nome} — em breve`}
                        className={`relative flex flex-col items-center gap-2 rounded-md border px-2 pb-3 pt-4 text-center transition-colors ${
                          ativo
                            ? "border-bp-primary bg-bp-primary-muted ring-2 ring-bp-primary/30"
                            : "border-transparent hover:border-neutral-300 hover:bg-neutral-50 dark:hover:border-neutral-700 dark:hover:bg-neutral-800"
                        } ${item.habilitado ? "cursor-pointer" : "cursor-not-allowed opacity-45"}`}
                      >
                        <IconeBanco sigla={item.sigla} cor={item.cor} tamanho="lg" />
                        <span className="text-xs text-neutral-800 dark:text-neutral-200">{item.nome}</span>
                        {!item.habilitado && (
                          <span className="absolute right-1.5 top-1.5 rounded bg-neutral-200 px-1 py-0.5 text-[9px] font-semibold uppercase text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                            em breve
                          </span>
                        )}
                        {item.modo === "arquivo" && (
                          <span className="absolute right-1.5 top-1.5 rounded bg-neutral-100 px-1 py-0.5 text-[9px] font-semibold uppercase text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                            arquivo
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {!catalogo.isLoading && lista.length === 0 && (
                  <p className="p-6 text-center text-sm text-neutral-500">Nenhum banco encontrado.</p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-50 px-5 py-4 dark:bg-neutral-950/40">
            <div className="mx-auto grid max-w-3xl gap-4 md:grid-cols-[180px_1fr]">
              <div className="flex flex-col items-center gap-2 self-start rounded-md border border-neutral-200 bg-white p-4 text-center dark:border-neutral-800 dark:bg-neutral-900">
                {driver && <IconeBanco sigla={driver.sigla} cor={driver.cor} tamanho="lg" />}
                <span className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">{driver?.nome}</span>
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400">{driver?.descricao}</span>
              </div>

              <div className="grid gap-3 rounded-md border border-neutral-200 bg-white p-4 text-sm dark:border-neutral-800 dark:bg-neutral-900">
                <Campo rotulo="Nome da conexão">
                  <input value={form.name} onChange={(e) => atualizar("name", e.target.value)} className={inputCls} placeholder="Ex.: Postgres do GesConsult" />
                </Campo>

                {driver && modoArquivo && (
                  <div className="grid gap-2">
                    <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">Arquivo ({driver.extensoes.join(", ")})</span>
                    <div className="flex flex-wrap items-center gap-3 rounded border border-dashed border-neutral-300 p-3 dark:border-neutral-700">
                      <button
                        type="button"
                        onClick={() => entradaArquivo.current?.click()}
                        disabled={enviando}
                        className="flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-bp-primary hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                      >
                        {enviando ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileUp className="size-3.5" />}
                        {temArquivo ? "Trocar arquivo…" : "Escolher arquivo…"}
                      </button>
                      <span className="min-w-0 flex-1 truncate text-xs text-neutral-600 dark:text-neutral-300">
                        {temArquivo ? String(form.options.nome_original ?? form.options.arquivo_id) : "Nenhum arquivo enviado (até 200 MB)."}
                      </span>
                      <input
                        ref={entradaArquivo}
                        type="file"
                        accept={driver.extensoes.join(",")}
                        className="hidden"
                        onChange={(e) => {
                          const arquivo = e.target.files?.[0];
                          if (arquivo) void enviarArquivo(arquivo);
                        }}
                      />
                    </div>
                  </div>
                )}

                {driver && !modoArquivo && (
                  <>
                    <div className={`grid gap-3 ${driver.usa_porta ? "grid-cols-[1fr_110px]" : "grid-cols-1"}`}>
                      <Campo rotulo={driver.rotulo_host}>
                        <input
                          value={form.host}
                          onChange={(e) => atualizar("host", e.target.value)}
                          className={inputCls}
                          placeholder={driver.placeholder_host}
                          disabled={usaUri}
                        />
                      </Campo>
                      {driver.usa_porta && (
                        <Campo rotulo="Porta">
                          <input
                            type="number"
                            min={1}
                            max={65535}
                            value={form.port || ""}
                            onChange={(e) => atualizar("port", Number(e.target.value) || 0)}
                            className={inputCls}
                            disabled={usaUri}
                          />
                        </Campo>
                      )}
                    </div>
                    {driver.usa_banco && (
                      <Campo rotulo={`${driver.rotulo_banco}${driver.banco_obrigatorio ? "" : " (opcional)"}`}>
                        <input value={form.database} onChange={(e) => atualizar("database", e.target.value)} className={inputCls} disabled={usaUri} />
                      </Campo>
                    )}
                    {(driver.usa_usuario || driver.usa_senha) && (
                      <div className={`grid gap-3 ${driver.usa_usuario && driver.usa_senha && !driver.senha_multilinha ? "sm:grid-cols-2" : ""}`}>
                        {driver.usa_usuario && (
                          <Campo rotulo={`Usuário${driver.usuario_obrigatorio ? "" : " (opcional)"}`}>
                            <input value={form.username} onChange={(e) => atualizar("username", e.target.value)} className={inputCls} autoComplete="off" disabled={usaUri} />
                          </Campo>
                        )}
                        {driver.usa_senha && (
                          <Campo rotulo={`${driver.rotulo_senha}${driver.senha_obrigatoria ? "" : " (opcional)"}`}>
                            {driver.senha_multilinha ? (
                              <textarea
                                value={form.password}
                                onChange={(e) => atualizar("password", e.target.value)}
                                className={`${inputCls} h-28 font-mono text-xs`}
                                spellCheck={false}
                                placeholder={senhaSalva ? "(mantém o salvo — cole um novo para trocar)" : '{ "type": "service_account", ... }'}
                              />
                            ) : (
                              <span className="relative block">
                                <input
                                  type={mostrarSenha ? "text" : "password"}
                                  value={form.password}
                                  onChange={(e) => atualizar("password", e.target.value)}
                                  className={`${inputCls} pr-8`}
                                  autoComplete="new-password"
                                  placeholder={senhaSalva ? "•••••• (mantém a salva)" : ""}
                                  disabled={usaUri}
                                />
                                <button
                                  type="button"
                                  onClick={() => setMostrarSenha((atual) => !atual)}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                                  aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
                                >
                                  {mostrarSenha ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                                </button>
                              </span>
                            )}
                          </Campo>
                        )}
                      </div>
                    )}
                    {driver.extras.length > 0 && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {driver.extras.map((extra) => (
                          <CampoOpcao key={extra.chave} extra={extra} valor={form.options?.[extra.chave]} onChange={(valor) => setOpcao(extra.chave, valor)} />
                        ))}
                      </div>
                    )}
                  </>
                )}

                {/* Carregamento dos visuais: fila e timeout desta conexão (vazio = padrão: 4 e 60 s). */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Campo rotulo="Consultas simultâneas (máx.)">
                    <input
                      type="number"
                      min={1}
                      max={32}
                      placeholder="padrão: 4"
                      value={form.options?.max_consultas == null ? "" : String(form.options.max_consultas)}
                      onChange={(e) => setOpcao("max_consultas", e.target.value === "" ? null : Number(e.target.value))}
                      className={inputCls}
                    />
                  </Campo>
                  <Campo rotulo="Timeout por consulta (s)">
                    <input
                      type="number"
                      min={5}
                      max={600}
                      placeholder="padrão: 60"
                      value={form.options?.timeout_s == null ? "" : String(form.options.timeout_s)}
                      onChange={(e) => setOpcao("timeout_s", e.target.value === "" ? null : Number(e.target.value))}
                      className={inputCls}
                    />
                  </Campo>
                </div>

                <Campo rotulo="Descrição (opcional)">
                  <input value={form.description ?? ""} onChange={(e) => atualizar("description", e.target.value || null)} className={inputCls} />
                </Campo>

                <div className="flex flex-wrap items-center gap-3 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => testar.mutate()}
                    disabled={testar.isPending || !podeTestar}
                    className="flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-bp-primary hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                  >
                    {testar.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />} Testar conexão…
                  </button>
                  {teste && (
                    <span className={`flex min-w-0 flex-1 items-start gap-1.5 text-xs ${teste.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                      {teste.ok ? <CircleCheck className="mt-0.5 size-3.5 shrink-0" /> : <CircleX className="mt-0.5 size-3.5 shrink-0" />}
                      <span className="break-words">
                        {teste.ok ? "Conectado" : "Falhou"}
                        {teste.duracao_ms ? ` (${teste.duracao_ms} ms)` : ""}: {teste.mensagem}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Rodapé estilo DBeaver */}
        <div className="flex items-center justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950">
          <button type="button" onClick={() => setEtapa("driver")} disabled={etapa === "driver"} className={botaoCls}>
            &lt; Voltar
          </button>
          <button type="button" onClick={avancar} disabled={etapa !== "driver" || !driver?.habilitado} className={botaoCls}>
            Avançar &gt;
          </button>
          <button
            type="button"
            onClick={() => salvar.mutate()}
            disabled={etapa !== "config" || !formValido || salvar.isPending || enviando}
            className={`${botaoCls} flex items-center gap-1.5`}
          >
            {salvar.isPending && <LoaderCircle className="size-3.5 animate-spin" />} Concluir
          </button>
          <button type="button" onClick={onFechar} className={`${botaoCls} border-bp-primary`}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}

function CampoOpcao({ extra, valor, onChange }: { extra: CampoExtra; valor: unknown; onChange: (valor: unknown) => void }) {
  const atual = valor ?? extra.padrao;
  if (extra.tipo === "booleano") {
    return (
      <label className="flex items-center gap-2 self-end pb-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400" title={extra.ajuda || undefined}>
        <input type="checkbox" checked={Boolean(atual)} onChange={(e) => onChange(e.target.checked)} />
        {extra.rotulo}
      </label>
    );
  }
  if (extra.tipo === "selecao") {
    return (
      <Campo rotulo={extra.rotulo} ajuda={extra.ajuda}>
        <select value={String(atual ?? "")} onChange={(e) => onChange(e.target.value)} className={inputCls}>
          {extra.opcoes.map(([valorOpcao, rotulo]) => (
            <option key={valorOpcao} value={valorOpcao}>
              {rotulo}
            </option>
          ))}
        </select>
      </Campo>
    );
  }
  return (
    <Campo rotulo={extra.rotulo} ajuda={extra.ajuda}>
      <input value={String(atual ?? "")} onChange={(e) => onChange(e.target.value)} className={inputCls} placeholder={extra.placeholder || undefined} />
    </Campo>
  );
}

export function IconeBanco({ sigla, cor, tamanho = "sm" }: { sigla: string; cor: string; tamanho?: "sm" | "md" | "lg" }) {
  const logo = LOGOS_BANCOS[sigla];
  if (logo || SIGLAS_ARQUIVO_GENERICO.has(sigla)) {
    // Logo da marca num bloco claro, como no DBeaver.
    const caixa = tamanho === "lg" ? "size-14 rounded-lg p-2.5" : tamanho === "md" ? "size-8 rounded-md p-1.5" : "size-5 rounded p-[3px]";
    return (
      <span
        aria-hidden
        className={`grid shrink-0 place-items-center border border-neutral-200 shadow-sm dark:border-neutral-700 ${caixa}`}
        style={{ background: logo?.fundo ?? "#ffffff" }}
      >
        {logo ? (
          <svg viewBox="0 0 24 24" className="size-full" fill={logo.cor} xmlns="http://www.w3.org/2000/svg">
            <path d={logo.path} />
          </svg>
        ) : (
          <FileSpreadsheet className="size-full" style={{ color: cor }} strokeWidth={1.75} />
        )}
      </span>
    );
  }
  const classe =
    tamanho === "lg" ? "size-14 rounded-lg text-sm" : tamanho === "md" ? "size-8 rounded-md text-[10px]" : "size-5 rounded text-[7px]";
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center font-black tracking-tight text-white shadow-sm ${classe}`}
      style={{ background: `linear-gradient(135deg, ${cor}, ${cor}cc)` }}
    >
      {sigla}
    </span>
  );
}

function Campo({ rotulo, ajuda, children }: { rotulo: string; ajuda?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-xs font-medium text-neutral-600 dark:text-neutral-400">
      {rotulo}
      {children}
      {ajuda && <span className="text-[10px] font-normal text-neutral-400">{ajuda}</span>}
    </label>
  );
}

function formVazio(): ConexaoForm {
  return { name: "", db_type: "", host: "", port: 0, database: "", username: "", password: "", options: {}, description: null };
}

function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const inputCls =
  "w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-sm font-normal text-neutral-900 outline-none focus:border-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100";
const botaoCls =
  "min-w-24 rounded border border-neutral-300 bg-white px-4 py-1.5 text-sm text-neutral-800 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700";
