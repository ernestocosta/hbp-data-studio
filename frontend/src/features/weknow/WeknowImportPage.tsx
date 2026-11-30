import { useMemo, useRef, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { PLSQL, sql as sqlLang } from "@codemirror/lang-sql";
import { oneDark } from "@codemirror/theme-one-dark";
import { AlertTriangle, CheckCircle2, Copy, Download, File as FileIcon, FileArchive, Loader2, Search, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/app/useAuth";
import { copiarTexto } from "@/lib/clipboard";
import { DataTable } from "@/lib/DataTable";
import { normalizarBusca } from "@/lib/format";
import {
  lerArquivoWeknow,
  mascararSensiveis,
  tipoLabel,
  type WkComponente,
  type WkEntradaZip,
  type WkMetadado,
  type WkPacote,
  type WkRecord,
  type WkUsuario,
} from "@/features/weknow/parseWkdata";
import { MigrarStudioView } from "@/features/weknow/MigrarStudioView";

type Aba = "geral" | "metadados" | "componentes" | "usuarios" | "variaveis" | "objetos" | "migrar";

const ABAS: { id: Aba; label: string }[] = [
  { id: "geral", label: "Visão geral" },
  { id: "metadados", label: "Metadados (SQL)" },
  { id: "componentes", label: "Componentes" },
  { id: "usuarios", label: "Usuários e grupos" },
  { id: "variaveis", label: "Variáveis e funções" },
  { id: "objetos", label: "Todos os objetos" },
  { id: "migrar", label: "Migrar para o Studio" },
];

type ZipCarregado = { arquivo: string; entradas: WkEntradaZip[]; pacotes: WkPacote[] };

const CARD = "rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900";

function formatarBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} KB`;
  return `${(n / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

function baixarTexto(nomeArquivo: string, conteudo: string | Uint8Array, tipo = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([conteudo as BlobPart], { type: tipo }));
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  link.click();
  URL.revokeObjectURL(url);
}

export function WeknowImportPage() {
  const [pacotes, setPacotes] = useState<WkPacote[]>([]);
  const [zips, setZips] = useState<ZipCarregado[]>([]);
  const [ativo, setAtivo] = useState(0);
  const [aba, setAba] = useState<Aba>("geral");
  const [lendo, setLendo] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function carregar(arquivos: FileList | File[]) {
    const lista = [...arquivos];
    if (lista.length === 0) return;
    setLendo(true);
    const novos: WkPacote[] = [];
    const novosZips: ZipCarregado[] = [];
    for (const arquivo of lista) {
      try {
        const { pacotes: lidos, entradas } = await lerArquivoWeknow(arquivo);
        novos.push(...lidos);
        if (entradas.length > 0) novosZips.push({ arquivo: arquivo.name, entradas, pacotes: lidos });
        if (entradas.length > 0 && lidos.length === 0) {
          toast.warning(`${arquivo.name}: nenhum export do weKnow dentro do zip — veja a lista de arquivos abaixo.`);
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : `Falha ao ler ${arquivo.name}.`);
      }
    }
    setLendo(false);
    if (novosZips.length > 0) setZips((atuais) => [...atuais, ...novosZips]);
    if (novos.length === 0) return;
    setAtivo(pacotes.length);
    setPacotes((atuais) => [...atuais, ...novos]);
    setAba("geral");
    toast.success(`${novos.length} export(s) do weKnow carregado(s).`);
  }

  function remover(indice: number) {
    setPacotes((atuais) => atuais.filter((_, i) => i !== indice));
    setAtivo(0);
  }

  /** Fecha a lista de um zip e as abas dos exports que vieram dele. */
  function fecharZip(indice: number) {
    const doZip = new Set(zips[indice]?.pacotes ?? []);
    setZips((atuais) => atuais.filter((_, j) => j !== indice));
    setPacotes((atuais) => atuais.filter((p) => !doZip.has(p)));
    setAtivo(0);
  }

  function limparTudo() {
    setPacotes([]);
    setZips([]);
    setAtivo(0);
    setAba("geral");
  }

  const pacote = pacotes[ativo];
  const { usuario } = useAuth();
  // Migrar cria fonte e indicador no Studio: mesmos papéis que podem criá-los lá.
  const podeMigrar = usuario?.role === "admin" || Boolean(usuario?.roles?.some((r) => r === "creator" || r === "governance"));
  const abas = ABAS.filter((a) => a.id !== "migrar" || podeMigrar);

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <div>
        <div className="mb-1 flex items-center gap-2 text-bp-primary">
          <FileArchive className="size-5" />
          <span className="text-xs font-semibold uppercase tracking-[0.14em]">Administração</span>
        </div>
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Importar weKnow</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          Arraste um export do weKnow BI (<span className="font-mono">.wkdata</span>) ou um{" "}
          <span className="font-mono">.zip</span> com um ou mais exports dentro (inclusive em subpastas ou zip dentro de zip) para ver metadados, SQL, componentes, usuários e demais objetos.
          A leitura acontece só no seu navegador — nada é enviado ao servidor.
        </p>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastando(false);
          void carregar(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 text-center transition-colors ${
          pacote ? "py-5" : "py-14"
        } ${
          arrastando
            ? "border-bp-primary bg-bp-primary-muted"
            : "border-neutral-300 bg-white hover:border-bp-primary dark:border-neutral-700 dark:bg-neutral-900"
        }`}
      >
        {lendo ? <Loader2 className="size-7 animate-spin text-bp-primary" /> : <Upload className="size-7 text-bp-primary" />}
        <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
          {lendo ? "Lendo arquivo…" : "Solte aqui o arquivo .wkdata / .zip ou clique para escolher"}
        </div>
        <div className="text-xs text-neutral-500 dark:text-neutral-400">Aceita .wkdata, .json, .zip e .gz — vários de uma vez.</div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".wkdata,.json,.zip,.gz"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void carregar(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {pacotes.length + zips.length > 1 && (
        <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
          <span>
            {pacotes.length} export(s) carregado(s){zips.length > 0 && ` · ${zips.length} zip(s)`}
          </span>
          <button type="button" onClick={limparTudo} className="flex items-center gap-1 hover:text-red-600">
            <X className="size-3" /> Limpar tudo
          </button>
        </div>
      )}

      {zips.map((z, i) => (
        <ConteudoZip
          key={`${z.arquivo}-${i}`}
          arquivo={z.arquivo}
          entradas={z.entradas}
          onAbrir={(caminho) => {
            const indice = pacotes.findIndex((p) => p.arquivo === caminho);
            if (indice >= 0) setAtivo(indice);
          }}
          onFechar={() => fecharZip(i)}
        />
      ))}

      {pacotes.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {pacotes.map((p, i) => (
            <span
              key={`${p.arquivo}-${i}`}
              className={`flex items-center gap-1 rounded-full border px-3 py-1 text-xs ${
                i === ativo
                  ? "border-bp-primary bg-bp-primary-muted text-bp-primary"
                  : "border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
              }`}
            >
              <button type="button" onClick={() => setAtivo(i)}>{p.arquivo}</button>
              <button type="button" aria-label="Remover" onClick={() => remover(i)}><X className="size-3" /></button>
            </span>
          ))}
        </div>
      )}

      {pacote && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm text-neutral-600 dark:text-neutral-300">
              <span className="font-medium">{pacote.arquivo}</span> · {formatarBytes(pacote.tamanhoBytes)} · weKnow{" "}
              {pacote.versaoServidor || "?"} · {pacote.registros.length.toLocaleString("pt-BR")} objetos
            </div>
            {pacotes.length === 1 && (
              <button type="button" onClick={() => remover(0)} className="text-xs text-neutral-500 hover:text-red-600">
                Fechar arquivo
              </button>
            )}
          </div>

          <div className="flex gap-1 overflow-x-auto border-b border-neutral-200 dark:border-neutral-800">
            {abas.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setAba(id)}
                className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                  aba === id
                    ? "border-bp-primary text-bp-primary"
                    : "border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {aba === "geral" && <VisaoGeral pacote={pacote} onAbrir={setAba} />}
          {aba === "metadados" && <MetadadosView key={pacote.arquivo} pacote={pacote} />}
          {aba === "componentes" && <ComponentesView pacote={pacote} />}
          {aba === "usuarios" && <UsuariosView pacote={pacote} />}
          {aba === "variaveis" && <VariaveisView pacote={pacote} />}
          {aba === "objetos" && <ObjetosView key={pacote.arquivo} pacote={pacote} />}
          {aba === "migrar" && podeMigrar && <MigrarStudioView key={pacote.arquivo} pacote={pacote} />}
        </>
      )}
    </div>
  );
}

function ConteudoZip({
  arquivo,
  entradas,
  onAbrir,
  onFechar,
}: {
  arquivo: string;
  entradas: WkEntradaZip[];
  onAbrir: (caminho: string) => void;
  onFechar: () => void;
}) {
  const reconhecidos = entradas.filter((e) => e.status === "weknow").length;
  return (
    <details open={reconhecidos === 0} className={`${CARD} p-3 text-sm`}>
      <summary className="flex cursor-pointer items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <FileArchive className="size-4 text-bp-primary" />
          <span className="font-medium">{arquivo}</span>
          <span className="text-xs text-neutral-500">
            {entradas.length} arquivo(s) · {reconhecidos} export(s) do weKnow
          </span>
        </span>
        <button
          type="button"
          aria-label="Fechar zip e seus exports"
          title="Fechar este zip e as abas dos exports que vieram dele"
          onClick={(e) => {
            e.preventDefault();
            onFechar();
          }}
          className="text-neutral-400 hover:text-red-600"
        >
          <X className="size-4" />
        </button>
      </summary>
      <ul className="mt-2 max-h-72 overflow-y-auto">
        {entradas.map((e, i) => (
          <li key={`${e.caminho}-${i}`} className="flex items-center gap-2 border-t border-neutral-100 py-1.5 dark:border-neutral-800">
            {e.status === "weknow" ? (
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
            ) : e.status === "erro" ? (
              <AlertTriangle className="size-4 shrink-0 text-amber-500" />
            ) : (
              <FileIcon className="size-4 shrink-0 text-neutral-400" />
            )}
            <span className="min-w-0 flex-1 truncate font-mono text-xs" title={e.caminho}>
              {e.caminho.split(" › ").slice(1).join(" › ")}
            </span>
            <span className="hidden text-xs text-neutral-500 sm:inline">{e.detalhe}</span>
            <span className="w-16 text-right text-xs tabular-nums text-neutral-400">{e.tamanhoBytes ? formatarBytes(e.tamanhoBytes) : ""}</span>
            {e.status === "weknow" && (
              <button type="button" onClick={() => onAbrir(e.caminho)} className="text-xs text-bp-primary hover:underline">
                Abrir
              </button>
            )}
            {e.status === "outro" && e.bytes && (
              <button
                type="button"
                onClick={() => baixarTexto(e.caminho.split(" › ").pop()?.split("/").pop() || "arquivo", e.bytes!, "application/octet-stream")}
                className="text-xs text-bp-primary hover:underline"
              >
                Baixar
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function VisaoGeral({ pacote, onAbrir }: { pacote: WkPacote; onAbrir: (aba: Aba) => void }) {
  const destaques: { label: string; valor: number; aba: Aba }[] = [
    { label: "Metadados", valor: pacote.metadados.length, aba: "metadados" },
    { label: "Com SQL", valor: pacote.metadados.filter((m) => m.sql.trim()).length, aba: "metadados" },
    { label: "Componentes", valor: pacote.componentes.length, aba: "componentes" },
    { label: "Usuários", valor: pacote.usuarios.length, aba: "usuarios" },
    { label: "Variáveis", valor: pacote.variaveis.length, aba: "variaveis" },
    { label: "Funções SQL", valor: pacote.funcoes.length, aba: "variaveis" },
  ];
  const porTipoComponente = useMemo(() => {
    const m = new Map<string, number>();
    pacote.componentes.forEach((c) => m.set(c.tipoLabel, (m.get(c.tipoLabel) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [pacote]);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {destaques.map((d) => (
          <button key={d.label} type="button" onClick={() => onAbrir(d.aba)} className={`${CARD} p-4 text-left hover:border-bp-primary`}>
            <div className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">{d.valor.toLocaleString("pt-BR")}</div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">{d.label}</div>
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${CARD} p-4`}>
          <h2 className="mb-3 text-sm font-semibold">Objetos por tipo</h2>
          <ul className="space-y-1 text-sm">
            {pacote.contagemPorTipo.map((t) => (
              <li key={t.tipo} className="flex justify-between border-b border-neutral-100 py-1 last:border-0 dark:border-neutral-800">
                <span>{t.label} <span className="text-xs text-neutral-400">(tipo {t.tipo})</span></span>
                <span className="font-mono tabular-nums">{t.total.toLocaleString("pt-BR")}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className={`${CARD} p-4`}>
          <h2 className="mb-3 text-sm font-semibold">Componentes por tipo</h2>
          <ul className="space-y-1 text-sm">
            {porTipoComponente.map(([label, total]) => (
              <li key={label} className="flex justify-between border-b border-neutral-100 py-1 last:border-0 dark:border-neutral-800">
                <span>{label}</span>
                <span className="font-mono tabular-nums">{total.toLocaleString("pt-BR")}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function MetadadosView({ pacote }: { pacote: WkPacote }) {
  const [busca, setBusca] = useState("");
  const [selecionado, setSelecionado] = useState<WkMetadado | null>(pacote.metadados[0] ?? null);

  const filtrados = useMemo(() => {
    const termo = normalizarBusca(busca);
    const base = [...pacote.metadados].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    if (!termo) return base;
    // Busca também dentro do SQL: útil pra achar "quem usa a tabela X".
    return base.filter((m) => normalizarBusca(m.nome).includes(termo) || normalizarBusca(m.sql).includes(termo));
  }, [pacote, busca]);

  function baixarTodos() {
    const conteudo = pacote.metadados
      .filter((m) => m.sql.trim())
      .map((m) => `-- ============================================================\n-- [${m.oid}] ${m.nome}\n-- ============================================================\n${m.sql.trim()}\n;\n`)
      .join("\n");
    baixarTexto(`${pacote.arquivo.replace(/\.[^.]+$/, "")}-sql.sql`, conteudo);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <aside className={`${CARD} flex max-h-[75vh] flex-col overflow-hidden`}>
        <div className="space-y-2 border-b border-neutral-100 p-3 dark:border-neutral-800">
          <div className="flex items-center gap-2 rounded-lg border border-neutral-200 px-2 py-1.5 dark:border-neutral-700">
            <Search className="size-3.5 text-neutral-400" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome ou trecho do SQL…"
              className="w-full bg-transparent text-sm outline-none placeholder:text-neutral-400"
            />
          </div>
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <span>{filtrados.length.toLocaleString("pt-BR")} metadados</span>
            <button type="button" onClick={baixarTodos} className="flex items-center gap-1 text-bp-primary hover:underline">
              <Download className="size-3" /> Baixar todos os SQL
            </button>
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto text-sm">
          {filtrados.map((m) => (
            <li key={m.oid}>
              <button
                type="button"
                onClick={() => setSelecionado(m)}
                className={`w-full border-b border-neutral-100 px-3 py-2 text-left dark:border-neutral-800 ${
                  selecionado?.oid === m.oid ? "bg-bp-primary-muted text-bp-primary" : "hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                <div className="line-clamp-2">{m.nome}</div>
                <div className="text-[11px] text-neutral-400">
                  {m.oid} · {m.campos.length} campos · {m.componentes.length} componentes{m.sql.trim() ? "" : " · sem SQL"}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {selecionado ? <MetadadoDetalhe metadado={selecionado} /> : <div className={`${CARD} p-6 text-sm text-neutral-500`}>Nenhum metadado.</div>}
    </div>
  );
}

function MetadadoDetalhe({ metadado }: { metadado: WkMetadado }) {
  const [somenteCalculados, setSomenteCalculados] = useState(false);
  const campos = somenteCalculados ? metadado.campos.filter((c) => c.calculado) : metadado.campos;

  return (
    <section className={`${CARD} flex min-w-0 flex-col gap-4 p-4`}>
      <div>
        <div className="text-xs text-neutral-400">{metadado.oid}{metadado.area && ` · ${metadado.area}`}</div>
        <h2 className="text-lg font-semibold">{metadado.nome}</h2>
        {metadado.documentacao && <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-600 dark:text-neutral-300">{metadado.documentacao}</p>}
      </div>

      {metadado.sql.trim() && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-sm font-semibold">SQL</h3>
            <button
              type="button"
              onClick={() =>
                void copiarTexto(metadado.sql).then((ok) =>
                  ok ? toast.success("SQL copiado.") : toast.error("Não foi possível copiar — selecione o SQL e use Ctrl+C."),
                )
              }
              className="flex items-center gap-1 text-xs text-bp-primary hover:underline"
            >
              <Copy className="size-3" /> Copiar
            </button>
          </div>
          <CodeMirror
            value={metadado.sql}
            editable={false}
            theme={oneDark}
            maxHeight="420px"
            extensions={[sqlLang({ dialect: PLSQL, upperCaseKeywords: true })]}
            basicSetup={{ foldGutter: false }}
            className="overflow-x-auto rounded-lg border border-neutral-200 text-xs dark:border-neutral-800"
          />
        </div>
      )}

      {metadado.filtros.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold">Filtros do metadado</h3>
          <ul className="space-y-1 text-xs">
            {metadado.filtros.map((f, i) => (
              <li key={`${f.nome}-${i}`} className="font-mono">
                <span className="font-semibold">{f.nome}</span> {f.valor && <span className="text-neutral-500">= {f.valor}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-sm font-semibold">
            Campos ({somenteCalculados ? `${campos.length} de ${metadado.campos.length}` : metadado.campos.length})
          </h3>
          <label className="flex items-center gap-1 text-xs text-neutral-500">
            <input type="checkbox" checked={somenteCalculados} onChange={(e) => setSomenteCalculados(e.target.checked)} />
            só calculados
          </label>
        </div>
        <div className="max-h-80 overflow-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-neutral-50 text-left dark:bg-neutral-800">
              <tr>
                <th className="px-2 py-1.5">Nome</th>
                <th className="px-2 py-1.5">Título</th>
                <th className="px-2 py-1.5">Categoria</th>
                <th className="px-2 py-1.5">Fórmula</th>
              </tr>
            </thead>
            <tbody>
              {campos.map((c, i) => (
                <tr key={`${c.nome}-${i}`} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td className="px-2 py-1 font-mono">{c.nome}</td>
                  <td className="px-2 py-1">{c.titulo}</td>
                  <td className="px-2 py-1 text-neutral-500">{c.categoria}</td>
                  <td className="px-2 py-1 font-mono text-neutral-500">{c.formula ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {metadado.componentes.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold">Usado pelos componentes ({metadado.componentes.length})</h3>
          <div className="flex flex-wrap gap-1">
            {metadado.componentes.map((c, i) => (
              <span key={`${c}-${i}`} className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs dark:bg-neutral-800">{c}</span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function ComponentesView({ pacote }: { pacote: WkPacote }) {
  const nomeMetadado = useMemo(() => new Map(pacote.metadados.map((m) => [m.oid, m.nome])), [pacote]);
  const metadadoDe = (c: WkComponente) => (c.metadadoOid ? (nomeMetadado.get(c.metadadoOid) ?? c.metadadoOid) : "");
  return (
    <DataTable<WkComponente>
      itemLabelPlural="componentes"
      rows={pacote.componentes}
      rowKey={(c) => c.oid}
      searchFields={(c) => [c.titulo, c.tipoLabel, metadadoDe(c)]}
      searchPlaceholder="Buscar componente, tipo ou metadado…"
      exportFilename="weknow-componentes.csv"
      columns={[
        { key: "oid", label: "OID", render: (c) => <span className="font-mono text-xs">{c.oid}</span>, sortValue: (c) => Number(c.id) || 0, exportValue: (c) => c.oid },
        { key: "titulo", label: "Título", render: (c) => c.titulo, sortValue: (c) => c.titulo },
        { key: "tipo", label: "Tipo", render: (c) => c.tipoLabel, sortValue: (c) => c.tipoLabel },
        { key: "metadado", label: "Metadado", render: (c) => <span className="text-xs">{metadadoDe(c)}</span>, sortValue: metadadoDe },
        {
          key: "colunas",
          label: "Colunas",
          render: (c) => <span className="line-clamp-2 text-xs text-neutral-500">{c.colunas.join(", ")}</span>,
          exportValue: (c) => c.colunas.join(" | "),
        },
      ]}
    />
  );
}

function UsuariosView({ pacote }: { pacote: WkPacote }) {
  return (
    <div className="flex flex-col gap-4">
      <DataTable<WkUsuario>
        itemLabelPlural="usuários"
        rows={pacote.usuarios}
        rowKey={(u) => u.oid}
        searchFields={(u) => [u.nome, u.login, ...u.grupos]}
        exportFilename="weknow-usuarios.csv"
        columns={[
          { key: "nome", label: "Nome", render: (u) => u.nome, sortValue: (u) => u.nome },
          { key: "login", label: "Login", render: (u) => <span className="font-mono text-xs">{u.login}</span>, sortValue: (u) => u.login },
          { key: "ativo", label: "Ativo", render: (u) => (u.ativo === null ? "—" : u.ativo ? "Sim" : "Não"), sortValue: (u) => (u.ativo ? 1 : 0), exportValue: (u) => (u.ativo === null ? "" : u.ativo ? "Sim" : "Não") },
          { key: "grupos", label: "Grupos", render: (u) => u.grupos.join(", "), sortValue: (u) => u.grupos.join(", ") },
        ]}
      />
      {pacote.grupos.length > 0 && (
        <section className={`${CARD} p-4`}>
          <h2 className="mb-2 text-sm font-semibold">Grupos</h2>
          <div className="flex flex-wrap gap-1">
            {pacote.grupos.map((g) => (
              <span key={g.oid} className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs dark:bg-neutral-800">{g.nome}</span>
            ))}
          </div>
        </section>
      )}
      <p className="text-xs text-neutral-400">Hash e salt de senha presentes no arquivo são ocultados.</p>
    </div>
  );
}

function VariaveisView({ pacote }: { pacote: WkPacote }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={`${CARD} p-4`}>
        <h2 className="mb-2 text-sm font-semibold">Variáveis ({pacote.variaveis.length})</h2>
        <ul className="space-y-1 text-xs">
          {pacote.variaveis.map((v, i) => (
            <li key={`${v.nome}-${i}`} className="flex justify-between gap-4 border-b border-neutral-100 py-1 font-mono last:border-0 dark:border-neutral-800">
              <span className="font-semibold">{v.nome}</span>
              <span className="text-neutral-500">
                {v.data ? <>{v.data} <span className="text-neutral-400">({v.valor})</span></> : v.valor}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className={`${CARD} p-4`}>
        <h2 className="mb-2 text-sm font-semibold">Funções SQL ({pacote.funcoes.length})</h2>
        <ul className="space-y-2 text-xs">
          {pacote.funcoes.map((f) => (
            <li key={f.oid} className="border-b border-neutral-100 pb-2 last:border-0 dark:border-neutral-800">
              <div className="font-medium">{f.nome}</div>
              <code className="break-all text-neutral-500">{f.sintaxe}</code>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Explorador genérico: qualquer tipo de objeto do arquivo, inclusive os que não têm tela própria. */
function ObjetosView({ pacote }: { pacote: WkPacote }) {
  const [tipo, setTipo] = useState(pacote.contagemPorTipo[0]?.tipo ?? "");
  const [busca, setBusca] = useState("");
  const [oid, setOid] = useState<string | null>(null);

  const lista = useMemo(() => {
    const termo = normalizarBusca(busca);
    return pacote.registros.filter(
      (r) => r.tipo === tipo && (!termo || r.oid.toLowerCase().includes(termo) || normalizarBusca(r.descricao).includes(termo)),
    );
  }, [pacote, tipo, busca]);
  const registro = oid ? pacote.porOid.get(oid) : undefined;
  const json = useMemo(
    () => (registro ? JSON.stringify(mascararSensiveis(registro), null, 2) : ""),
    [registro],
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <aside className={`${CARD} flex max-h-[75vh] flex-col overflow-hidden`}>
        <div className="space-y-2 border-b border-neutral-100 p-3 dark:border-neutral-800">
          <select
            value={tipo}
            onChange={(e) => {
              setTipo(e.target.value);
              setOid(null);
            }}
            className="w-full rounded-lg border border-neutral-200 bg-transparent px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          >
            {pacote.contagemPorTipo.map((t) => (
              <option key={t.tipo} value={t.tipo}>{t.label} ({t.total})</option>
            ))}
          </select>
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Filtrar por OID ou descrição…"
            className="w-full rounded-lg border border-neutral-200 bg-transparent px-2 py-1.5 text-sm outline-none dark:border-neutral-700"
          />
          {pacote.meta[tipo] && (
            <div className="text-[11px] text-neutral-400">Colunas: {pacote.meta[tipo].join(", ")}</div>
          )}
        </div>
        <ul className="flex-1 overflow-y-auto text-sm">
          {lista.slice(0, 500).map((r) => (
            <li key={r.oid}>
              <button
                type="button"
                onClick={() => setOid(r.oid)}
                className={`w-full border-b border-neutral-100 px-3 py-1.5 text-left dark:border-neutral-800 ${
                  oid === r.oid ? "bg-bp-primary-muted text-bp-primary" : "hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                <span className="font-mono text-xs text-neutral-400">{r.oid}</span> {r.descricao}
              </button>
            </li>
          ))}
          {lista.length > 500 && <li className="px-3 py-2 text-xs text-neutral-400">Mostrando 500 de {lista.length} — use o filtro.</li>}
        </ul>
      </aside>
      <section className={`${CARD} min-w-0 p-4`}>
        {registro ? (
          <>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs text-neutral-400">{tipoLabel(registro.tipo)} · {registro.oid}</div>
                <h2 className="font-semibold">{registro.descricao}</h2>
              </div>
              <button
                type="button"
                onClick={() => baixarTexto(`${registro.oid}.json`, json, "application/json;charset=utf-8")}
                className="flex items-center gap-1 text-xs text-bp-primary hover:underline"
              >
                <Download className="size-3" /> Baixar JSON
              </button>
            </div>
            <Dependencias
              key={registro.oid}
              registro={registro}
              pacote={pacote}
              onIr={(alvo) => {
                setTipo(alvo.tipo);
                setBusca("");
                setOid(alvo.oid);
              }}
            />
            <pre className="max-h-[65vh] overflow-auto rounded-lg bg-neutral-50 p-3 text-xs dark:bg-neutral-950">{json.length > 400_000 ? `${json.slice(0, 400_000)}\n… (truncado — use "Baixar JSON")` : json}</pre>
          </>
        ) : (
          <div className="text-sm text-neutral-500">Selecione um objeto para ver o conteúdo completo.</div>
        )}
      </section>
    </div>
  );
}

const CHIPS_POR_GRUPO = 12;

/**
 * Dependências agrupadas por direção e tipo. Um objeto pode ter milhares (o usuário Admin é
 * dono de ~3.400 permissões), então cada grupo mostra poucos chips e expande sob demanda.
 */
function Dependencias({ registro, pacote, onIr }: { registro: WkRecord; pacote: WkPacote; onIr: (alvo: WkRecord) => void }) {
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const direcoes = [
    { seta: "→", titulo: "Depende de", oids: registro.dependencias },
    { seta: "←", titulo: "Usado por", oids: registro.dependentes },
  ].filter((d) => d.oids.length > 0);
  if (direcoes.length === 0) return null;

  return (
    <div className="mb-3 space-y-2 text-xs">
      {direcoes.map(({ seta, titulo, oids }) => {
        const grupos = new Map<string, string[]>();
        oids.forEach((o) => {
          const tipo = o.split("-")[0];
          grupos.set(tipo, [...(grupos.get(tipo) ?? []), o]);
        });
        return (
          <div key={seta}>
            <div className="mb-1 font-semibold text-neutral-500">
              {seta} {titulo} ({oids.length.toLocaleString("pt-BR")})
            </div>
            <div className="space-y-1">
              {[...grupos.entries()].map(([tipo, lista]) => {
                const chave = `${seta}${tipo}`;
                const visiveis = abertos.has(chave) ? lista : lista.slice(0, CHIPS_POR_GRUPO);
                return (
                  <div key={tipo} className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-neutral-400">
                      {tipoLabel(tipo)}: {lista.length.toLocaleString("pt-BR")}
                    </span>
                    {visiveis.map((o) => {
                      const alvo = pacote.porOid.get(o);
                      return (
                        <button
                          key={o}
                          type="button"
                          disabled={!alvo}
                          title={alvo?.descricao || "Não está neste arquivo"}
                          onClick={() => alvo && onIr(alvo)}
                          className="rounded-full bg-neutral-100 px-2 py-0.5 font-mono hover:bg-bp-primary-muted disabled:opacity-50 dark:bg-neutral-800"
                        >
                          {o}
                        </button>
                      );
                    })}
                    {lista.length > CHIPS_POR_GRUPO && (
                      <button
                        type="button"
                        onClick={() =>
                          setAbertos((atual) => {
                            const novo = new Set(atual);
                            if (novo.has(chave)) novo.delete(chave);
                            else novo.add(chave);
                            return novo;
                          })
                        }
                        className="px-1 text-bp-primary hover:underline"
                      >
                        {abertos.has(chave) ? "mostrar menos" : `+ ${(lista.length - CHIPS_POR_GRUPO).toLocaleString("pt-BR")} mais`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
