import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Eye, EyeOff, Folder, FolderOpen, LayoutDashboard, Search } from "lucide-react";

import type { ArvoreCategoria, ArvorePainel, Liberacoes } from "@/features/admin/usuarios/tipos";

/* ------------------------------------------------------------------------ */
/* Campos no estilo do weKnow: caixa cinza preenchida, rótulo em cima e      */
/* linha embaixo que fica azul no foco.                                      */
/* ------------------------------------------------------------------------ */

const CAIXA =
  "relative rounded-t-md border-b-2 border-neutral-300 bg-neutral-100 transition-colors focus-within:border-bp-primary dark:border-neutral-600 dark:bg-neutral-800";

export function Campo({
  rotulo,
  obrigatorio,
  className = "",
  sufixo,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { rotulo: string; obrigatorio?: boolean; sufixo?: ReactNode }) {
  return (
    <label className={`${CAIXA} block ${props.disabled ? "opacity-60" : ""} ${className}`}>
      <span className="block px-3 pt-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
        {rotulo}
        {obrigatorio && " *"}
      </span>
      <input
        {...props}
        className="w-full bg-transparent px-3 pb-2 pr-10 text-sm text-neutral-900 outline-none placeholder:text-neutral-400 disabled:cursor-not-allowed dark:text-neutral-100"
      />
      {sufixo && <span className="absolute right-2 top-1/2 -translate-y-1/2">{sufixo}</span>}
    </label>
  );
}

export function CampoSenha({
  rotulo,
  valor,
  onChange,
  placeholder,
  obrigatorio,
}: {
  rotulo: string;
  valor: string;
  onChange: (valor: string) => void;
  placeholder?: string;
  obrigatorio?: boolean;
}) {
  const [visivel, setVisivel] = useState(false);
  return (
    <Campo
      rotulo={rotulo}
      obrigatorio={obrigatorio}
      type={visivel ? "text" : "password"}
      autoComplete="new-password"
      value={valor}
      placeholder={placeholder}
      onChange={(evento) => onChange(evento.target.value)}
      sufixo={
        <button
          type="button"
          onClick={() => setVisivel((atual) => !atual)}
          className="rounded p-1 text-neutral-600 hover:bg-neutral-200 dark:text-neutral-300 dark:hover:bg-neutral-700"
          aria-label={visivel ? "Esconder senha" : "Mostrar senha"}
          title={visivel ? "Esconder senha" : "Mostrar senha"}
        >
          {visivel ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      }
    />
  );
}

export type OpcaoMulti = { valor: string; rotulo: string; dica?: string; travada?: boolean };

/** Lista suspensa com checkboxes (igual ao campo "Papéis" e "Grupos" do weKnow). */
export function MultiSelecao({
  rotulo,
  opcoes,
  valores,
  onChange,
  vazio = "Nenhum",
  className = "",
}: {
  rotulo: string;
  opcoes: OpcaoMulti[];
  valores: string[];
  onChange: (valores: string[]) => void;
  vazio?: string;
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fechar = (evento: MouseEvent) => {
      if (ref.current && !ref.current.contains(evento.target as Node)) setAberto(false);
    };
    const esc = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAberto(false);
    };
    document.addEventListener("mousedown", fechar);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fechar);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const selecionados = opcoes.filter((opcao) => valores.includes(opcao.valor));
  const texto = selecionados.map((opcao) => opcao.rotulo).join(", ");

  function alternar(opcao: OpcaoMulti) {
    if (opcao.travada) return;
    onChange(valores.includes(opcao.valor) ? valores.filter((v) => v !== opcao.valor) : [...valores, opcao.valor]);
  }

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setAberto((atual) => !atual)}
        className={`${CAIXA} flex w-full items-end justify-between gap-2 text-left`}
        aria-haspopup="listbox"
        aria-expanded={aberto}
      >
        <span className="min-w-0 flex-1">
          <span className="block px-3 pt-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">{rotulo}</span>
          <span className={`block truncate px-3 pb-2 text-sm ${texto ? "text-neutral-900 dark:text-neutral-100" : "text-neutral-400"}`}>
            {texto || vazio}
          </span>
        </span>
        <ChevronDown className={`mb-2.5 mr-2 size-4 shrink-0 text-neutral-500 transition-transform ${aberto ? "rotate-180" : ""}`} />
      </button>
      {aberto && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 right-0 z-30 mt-1 max-h-72 overflow-y-auto rounded-md border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
        >
          {opcoes.length === 0 && <p className="px-4 py-3 text-sm text-neutral-500">Nenhuma opção cadastrada.</p>}
          {opcoes.map((opcao) => {
            const marcado = valores.includes(opcao.valor);
            return (
              <label
                key={opcao.valor}
                title={opcao.dica}
                className={`flex items-center gap-3 px-4 py-2.5 text-sm odd:bg-white even:bg-neutral-50 dark:odd:bg-neutral-900 dark:even:bg-neutral-800/60 ${
                  opcao.travada ? "cursor-not-allowed text-neutral-400" : "cursor-pointer text-neutral-800 hover:bg-bp-primary-muted dark:text-neutral-100"
                }`}
              >
                <input
                  type="checkbox"
                  checked={marcado}
                  disabled={opcao.travada}
                  onChange={() => alternar(opcao)}
                  className="size-4 accent-[var(--color-bp-primary)]"
                />
                <span className="flex-1">
                  {opcao.rotulo}
                  {opcao.dica && <span className="block text-xs text-neutral-500 dark:text-neutral-400">{opcao.dica}</span>}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Caixa({ marcado, onChange, rotulo, dica, disabled }: {
  marcado: boolean;
  onChange: (valor: boolean) => void;
  rotulo: string;
  dica?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300 ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`} title={dica}>
      <input
        type="checkbox"
        checked={marcado}
        disabled={disabled}
        onChange={(evento) => onChange(evento.target.checked)}
        className="size-4 accent-[var(--color-bp-primary)]"
      />
      {rotulo}
      {dica && <span className="text-xs text-neutral-400">ⓘ</span>}
    </label>
  );
}

/* ------------------------------------------------------------------------ */
/* Árvore Categoria › Pasta › Painéis para marcar as liberações.             */
/* Marcar a pasta libera todos os painéis dela (inclusive os criados depois). */
/* ------------------------------------------------------------------------ */

function chaveCategoria(categoria: ArvoreCategoria) {
  return categoria.id === null ? "geral" : String(categoria.id);
}

function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function ArvoreLiberacoes({
  arvore,
  valor,
  onChange,
  herdadas,
  desabilitada,
  carregando,
}: {
  arvore: ArvoreCategoria[];
  valor: Liberacoes;
  onChange: (valor: Liberacoes) => void;
  /** Liberações que vêm dos grupos do usuário (aparecem marcadas e travadas). */
  herdadas?: Liberacoes;
  desabilitada?: boolean;
  carregando?: boolean;
}) {
  const [busca, setBusca] = useState("");
  const [fechadas, setFechadas] = useState<Set<string>>(new Set());
  const pastas = useMemo(() => new Set(valor.pastas), [valor.pastas]);
  const paineis = useMemo(() => new Set(valor.paineis), [valor.paineis]);
  const pastasHerdadas = useMemo(() => new Set(herdadas?.pastas ?? []), [herdadas?.pastas]);
  const paineisHerdados = useMemo(() => new Set(herdadas?.paineis ?? []), [herdadas?.paineis]);

  const termo = normalizar(busca.trim());
  const visiveis = useMemo(() => {
    if (!termo) return arvore;
    const casa = (texto: string) => normalizar(texto).includes(termo);
    return arvore
      .map((categoria) => {
        if (casa(categoria.nome)) return categoria;
        const pastasFiltradas = categoria.pastas
          .map((pasta) => (casa(pasta.nome) ? pasta : { ...pasta, paineis: pasta.paineis.filter((p) => casa(p.nome)) }))
          .filter((pasta) => casa(pasta.nome) || pasta.paineis.length > 0);
        return { ...categoria, pastas: pastasFiltradas, paineis: categoria.paineis.filter((p) => casa(p.nome)) };
      })
      .filter((categoria) => categoria.pastas.length > 0 || categoria.paineis.length > 0);
  }, [arvore, termo]);

  function atualizar(novasPastas: Set<number>, novosPaineis: Set<number>) {
    onChange({ pastas: [...novasPastas].sort((a, b) => a - b), paineis: [...novosPaineis].sort((a, b) => a - b) });
  }

  function alternarPasta(id: number, marcar: boolean) {
    const novas = new Set(pastas);
    if (marcar) novas.add(id);
    else novas.delete(id);
    atualizar(novas, paineis);
  }

  function alternarPainel(id: number, marcar: boolean) {
    const novos = new Set(paineis);
    if (marcar) novos.add(id);
    else novos.delete(id);
    atualizar(pastas, novos);
  }

  function estadoCategoria(categoria: ArvoreCategoria): "todos" | "alguns" | "nenhum" {
    const itens = [
      ...categoria.pastas.map((p) => pastas.has(p.id) || pastasHerdadas.has(p.id)),
      ...categoria.paineis.map((p) => paineis.has(p.id) || paineisHerdados.has(p.id)),
    ];
    const parciais = categoria.pastas.some((p) => p.paineis.some((x) => paineis.has(x.id) || paineisHerdados.has(x.id)));
    if (itens.length && itens.every(Boolean)) return "todos";
    return itens.some(Boolean) || parciais ? "alguns" : "nenhum";
  }

  function alternarCategoria(categoria: ArvoreCategoria, marcar: boolean) {
    const novas = new Set(pastas);
    const novos = new Set(paineis);
    for (const pasta of categoria.pastas) {
      if (marcar) novas.add(pasta.id);
      else novas.delete(pasta.id);
      if (!marcar) pasta.paineis.forEach((p) => novos.delete(p.id));
    }
    for (const painel of categoria.paineis) {
      if (marcar) novos.add(painel.id);
      else novos.delete(painel.id);
    }
    atualizar(novas, novos);
  }

  function alternarAberta(chave: string) {
    setFechadas((atual) => {
      const nova = new Set(atual);
      if (nova.has(chave)) nova.delete(chave);
      else nova.add(chave);
      return nova;
    });
  }

  const total = valor.pastas.length + valor.paineis.length;

  return (
    <div className={desabilitada ? "pointer-events-none opacity-50" : ""}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
          <input
            value={busca}
            onChange={(evento) => setBusca(evento.target.value)}
            placeholder="Buscar categoria, pasta ou painel…"
            className="w-full rounded-md border border-neutral-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/15 dark:border-neutral-700 dark:bg-neutral-900"
          />
        </div>
        <span className="text-xs text-neutral-500 dark:text-neutral-400">
          {total ? `${valor.pastas.length} pasta(s) e ${valor.paineis.length} painel(is) marcados` : "Nada marcado"}
        </span>
        {total > 0 && (
          <button type="button" onClick={() => onChange({ pastas: [], paineis: [] })} className="text-xs font-medium text-bp-primary hover:underline">
            Limpar
          </button>
        )}
      </div>

      <div className="max-h-[420px] overflow-y-auto rounded-md border border-neutral-200 dark:border-neutral-700">
        {carregando && <p className="px-4 py-6 text-sm text-neutral-500">Carregando pastas e painéis…</p>}
        {!carregando && visiveis.length === 0 && (
          <p className="px-4 py-6 text-sm text-neutral-500">{termo ? "Nada encontrado." : "Nenhuma pasta ou painel cadastrado ainda."}</p>
        )}
        {visiveis.map((categoria) => {
          const chave = chaveCategoria(categoria);
          const aberta = Boolean(termo) || !fechadas.has(chave);
          const estado = estadoCategoria(categoria);
          return (
            <div key={chave} className="border-b border-neutral-100 last:border-b-0 dark:border-neutral-800">
              <div className="flex items-center gap-2 bg-neutral-50 px-3 py-2 dark:bg-neutral-800/60">
                <button type="button" onClick={() => alternarAberta(chave)} className="rounded p-0.5 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-700" aria-label={aberta ? "Recolher" : "Expandir"}>
                  {aberta ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                </button>
                <input
                  type="checkbox"
                  checked={estado === "todos"}
                  ref={(el) => {
                    if (el) el.indeterminate = estado === "alguns";
                  }}
                  onChange={(evento) => alternarCategoria(categoria, evento.target.checked)}
                  className="size-4 accent-[var(--color-bp-primary)]"
                  aria-label={`Liberar tudo de ${categoria.nome}`}
                />
                <span className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">{categoria.nome}</span>
                <span className="text-xs text-neutral-400">
                  {categoria.pastas.length} pasta(s) · {categoria.paineis.length + categoria.pastas.reduce((t, p) => t + p.paineis.length, 0)} painel(is)
                </span>
              </div>
              {aberta && (
                <div className="py-1">
                  {categoria.pastas.map((pasta) => {
                    const herdada = pastasHerdadas.has(pasta.id);
                    const marcada = pastas.has(pasta.id) || herdada;
                    return (
                      <div key={`pasta-${pasta.id}`}>
                        <label className="flex cursor-pointer items-center gap-2 py-1.5 pl-10 pr-3 text-sm hover:bg-bp-primary-muted/60">
                          <input
                            type="checkbox"
                            checked={marcada}
                            disabled={herdada}
                            onChange={(evento) => alternarPasta(pasta.id, evento.target.checked)}
                            className="size-4 accent-[var(--color-bp-primary)]"
                          />
                          {marcada ? <FolderOpen className="size-4 text-amber-500" /> : <Folder className="size-4 text-amber-500" />}
                          <span className="font-medium text-neutral-800 dark:text-neutral-100">{pasta.nome}</span>
                          <span className="text-xs text-neutral-400">{pasta.paineis.length} painel(is)</span>
                          {herdada && <Selo>via grupo</Selo>}
                          {!herdada && marcada && <Selo cor="verde">pasta inteira</Selo>}
                        </label>
                        {pasta.paineis.map((painel) => (
                          <LinhaPainel
                            key={`painel-${painel.id}`}
                            painel={painel}
                            recuo="pl-[4.5rem]"
                            marcado={marcada || paineis.has(painel.id) || paineisHerdados.has(painel.id)}
                            travado={marcada ? "pela pasta" : paineisHerdados.has(painel.id) ? "via grupo" : undefined}
                            onChange={(marcar) => alternarPainel(painel.id, marcar)}
                          />
                        ))}
                      </div>
                    );
                  })}
                  {categoria.paineis.map((painel) => (
                    <LinhaPainel
                      key={`painel-${painel.id}`}
                      painel={painel}
                      recuo="pl-10"
                      marcado={paineis.has(painel.id) || paineisHerdados.has(painel.id)}
                      travado={paineisHerdados.has(painel.id) ? "via grupo" : undefined}
                      onChange={(marcar) => alternarPainel(painel.id, marcar)}
                    />
                  ))}
                  {categoria.pastas.length === 0 && categoria.paineis.length === 0 && (
                    <p className="py-2 pl-10 text-xs text-neutral-400">Sem pastas nem painéis.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
        Marcar a pasta libera todos os painéis dela, inclusive os que forem criados depois. Painel em rascunho só aparece pra quem visualiza depois de publicado.
      </p>
    </div>
  );
}

function Selo({ children, cor = "cinza" }: { children: ReactNode; cor?: "cinza" | "verde" | "ambar" }) {
  const classes = {
    cinza: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
    verde: "bg-bp-green-muted text-bp-green-dark",
    ambar: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  }[cor];
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${classes}`}>{children}</span>;
}

function LinhaPainel({ painel, recuo, marcado, travado, onChange }: {
  painel: ArvorePainel;
  recuo: string;
  marcado: boolean;
  travado?: string;
  onChange: (marcar: boolean) => void;
}) {
  return (
    <label className={`flex items-center gap-2 py-1 ${recuo} pr-3 text-sm ${travado ? "cursor-default" : "cursor-pointer hover:bg-bp-primary-muted/60"}`}>
      <input
        type="checkbox"
        checked={marcado}
        disabled={Boolean(travado)}
        onChange={(evento) => onChange(evento.target.checked)}
        className="size-4 accent-[var(--color-bp-primary)]"
      />
      <LayoutDashboard className="size-4 text-bp-primary" />
      <span className="text-neutral-700 dark:text-neutral-200">{painel.nome}</span>
      {!painel.publicado && <Selo cor="ambar">rascunho</Selo>}
      {travado && <span className="text-[11px] text-neutral-400">({travado})</span>}
    </label>
  );
}
