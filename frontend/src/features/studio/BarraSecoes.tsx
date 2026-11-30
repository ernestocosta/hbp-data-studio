import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Copy, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { erroDoNome, MSG_MINIMO } from "./secoes";

/**
 * Barra de seções (abas) no rodapé do editor de painel: pílulas com o nome, contador de
 * cards e menu "⋯" (renomear, duplicar, mover, excluir). Tudo só no estado da tela — vai
 * para o servidor no "Salvar painel" (ver secoes.ts).
 */
export function BarraSecoes({
  secoes,
  ativa,
  contagem,
  editavel,
  publicado,
  onAtivar,
  onCriar,
  onRenomear,
  onDuplicar,
  onMover,
  onExcluir,
}: {
  secoes: string[];
  ativa: string;
  contagem: Record<string, number>;
  /** false na Apresentação: só troca de aba. */
  editavel: boolean;
  publicado: boolean;
  onAtivar: (nome: string) => void;
  onCriar: (nome: string) => void;
  onRenomear: (de: string, para: string) => void;
  onDuplicar: (nome: string) => void;
  /** Leva a seção para a posição `destino` (índice na lista final). */
  onMover: (nome: string, destino: number) => void;
  onExcluir: (nome: string) => void;
}) {
  const [menuAberto, setMenu] = useState<string | null>(null);
  const [editandoNome, setEditando] = useState<string | null>(null);
  const [criandoSecao, setCriando] = useState(false);
  const [confirmarNome, setConfirmar] = useState<string | null>(null);
  const [avisoAtual, setAviso] = useState<string | null>(null);
  // Na Apresentação nada de menu/edição/confirmação; e uma confirmação de seção que já
  // não existe (ex.: trocou de painel) some sozinha.
  const menu = editavel && menuAberto && secoes.includes(menuAberto) ? menuAberto : null;
  const editando = editavel ? editandoNome : null;
  const criando = editavel && criandoSecao;
  const confirmar = editavel && confirmarNome && secoes.includes(confirmarNome) ? confirmarNome : null;
  const aviso = editavel ? avisoAtual : null;
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<number | null>(null);

  // Menu aberto: fecha com clique fora ou Esc.
  useEffect(() => {
    if (!menu) return;
    const fora = (evento: MouseEvent) => {
      if (!(evento.target as HTMLElement).closest("[data-menu-secao]")) setMenu(null);
    };
    const esc = (evento: globalThis.KeyboardEvent) => {
      if (evento.key === "Escape") setMenu(null);
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  function pedirExclusao(nome: string) {
    setMenu(null);
    setAviso(null);
    if (secoes.length <= 1) {
      setConfirmar(null);
      setAviso(MSG_MINIMO);
      return;
    }
    setConfirmar(nome);
  }

  function soltar(destino: number) {
    if (arrastando == null) return;
    const origem = secoes.indexOf(arrastando);
    // Soltar à direita da própria posição conta uma casa a menos depois de tirá-la.
    const final = destino > origem ? destino - 1 : destino;
    if (final !== origem) onMover(arrastando, final);
    setArrastando(null);
    setAlvo(null);
  }

  const quantidade = confirmar ? contagem[confirmar] ?? 0 : 0;

  return (
    <div className="print:hidden border-t border-neutral-100 bg-neutral-50/60 px-4 py-2 dark:border-neutral-800 dark:bg-neutral-900/40">
      <div
        role="tablist"
        aria-label="Seções do painel"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-neutral-200 bg-white p-2 dark:border-neutral-800 dark:bg-neutral-900"
        onDragOver={(evento) => {
          if (arrastando) evento.preventDefault();
        }}
        onDrop={(evento) => {
          evento.preventDefault();
          if (alvo != null) soltar(alvo);
        }}
      >
        {secoes.map((nome, indice) => {
          const ehAtiva = nome === ativa;
          const emEdicao = editando === nome;
          return (
            <div
              key={nome}
              data-menu-secao
              draggable={editavel && !emEdicao}
              onDragStart={(evento) => {
                setArrastando(nome);
                evento.dataTransfer.effectAllowed = "move";
                evento.dataTransfer.setData("text/plain", nome);
              }}
              onDragEnd={() => {
                setArrastando(null);
                setAlvo(null);
              }}
              onDragOver={(evento) => {
                if (!arrastando) return;
                evento.preventDefault();
                const caixa = evento.currentTarget.getBoundingClientRect();
                setAlvo(evento.clientX < caixa.left + caixa.width / 2 ? indice : indice + 1);
              }}
              className={
                "group relative flex items-center gap-1 rounded-lg border py-1 pl-3 pr-1 text-xs font-semibold transition-colors " +
                (ehAtiva
                  ? "border-bp-primary bg-bp-primary-muted text-bp-primary"
                  : "border-transparent text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100") +
                (arrastando === nome ? " opacity-50" : "")
              }
            >
              {/* Linha azul de destino do arraste, no vão antes (ou depois, na última) da pílula. */}
              {arrastando && arrastando !== nome && alvo === indice && <span data-destino-arraste aria-hidden className="pointer-events-none absolute -left-1 top-0 bottom-0 w-0.5 -translate-x-1/2 rounded-full bg-bp-primary" />}
              {arrastando && alvo === indice + 1 && indice === secoes.length - 1 && <span data-destino-arraste aria-hidden className="pointer-events-none absolute -right-1 top-0 bottom-0 w-0.5 translate-x-1/2 rounded-full bg-bp-primary" />}
              {emEdicao ? (
                <CampoNome
                  inicial={nome}
                  validar={(valor) => erroDoNome(valor, secoes, nome)}
                  onErro={setAviso}
                  onConfirmar={(valor) => {
                    setEditando(null);
                    if (valor !== nome) onRenomear(nome, valor);
                  }}
                  onCancelar={(erro) => {
                    setEditando(null);
                    setAviso(erro);
                  }}
                />
              ) : (
                <button
                  type="button"
                  role="tab"
                  aria-selected={ehAtiva}
                  onClick={() => onAtivar(nome)}
                  onDoubleClick={() => {
                    if (!editavel) return;
                    setAviso(null);
                    setEditando(nome);
                  }}
                  title={editavel ? "Duplo clique para renomear · arraste para reordenar" : undefined}
                  className="max-w-56 truncate py-0.5"
                >
                  {nome}
                </button>
              )}
              <span
                className={
                  "rounded-full px-1.5 text-[10px] font-semibold tabular-nums " +
                  (ehAtiva ? "bg-white/80 text-bp-primary dark:bg-neutral-900/60" : "bg-neutral-100 text-neutral-500 dark:bg-neutral-700 dark:text-neutral-100")
                }
                title={`${contagem[nome] ?? 0} card(s) nesta seção`}
              >
                {contagem[nome] ?? 0}
              </span>
              {editavel ? (
                <button
                  type="button"
                  aria-label={`Opções da seção ${nome}`}
                  aria-haspopup="menu"
                  aria-expanded={menu === nome}
                  onClick={() => setMenu(menu === nome ? null : nome)}
                  className={
                    "rounded-md p-0.5 transition-opacity hover:bg-black/5 dark:hover:bg-white/10 " +
                    (ehAtiva || menu === nome ? "opacity-100" : "opacity-80 group-hover:opacity-100 focus-visible:opacity-100")
                  }
                >
                  <MoreHorizontal className="size-3.5" />
                </button>
              ) : (
                <span className="w-1" />
              )}
              {menu === nome && (
                <div role="menu" className="absolute bottom-full left-0 z-40 mb-1.5 w-52 rounded-lg border border-neutral-200 bg-white py-1 text-xs font-medium text-neutral-700 shadow-lg dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200">
                  <ItemMenu icone={<Pencil className="size-3.5" />} onClick={() => { setMenu(null); setAviso(null); setEditando(nome); }}>Renomear</ItemMenu>
                  <ItemMenu icone={<Copy className="size-3.5" />} onClick={() => { setMenu(null); onDuplicar(nome); }}>Duplicar</ItemMenu>
                  <ItemMenu icone={<ArrowLeft className="size-3.5" />} disabled={indice === 0} onClick={() => { setMenu(null); onMover(nome, indice - 1); }}>Mover para esquerda</ItemMenu>
                  <ItemMenu icone={<ArrowRight className="size-3.5" />} disabled={indice === secoes.length - 1} onClick={() => { setMenu(null); onMover(nome, indice + 1); }}>Mover para direita</ItemMenu>
                  <div className="my-1 border-t border-neutral-100 dark:border-neutral-800" role="separator" />
                  <ItemMenu icone={<Trash2 className="size-3.5" />} perigo onClick={() => pedirExclusao(nome)}>Excluir seção</ItemMenu>
                </div>
              )}
            </div>
          );
        })}
        {editavel &&
          (criando ? (
            <div className="flex items-center rounded-lg border border-bp-primary px-2 py-1">
              <CampoNome
                inicial=""
                placeholder="Nome da seção"
                validar={(valor) => erroDoNome(valor, secoes)}
                onErro={setAviso}
                onConfirmar={(valor) => {
                  setCriando(false);
                  onCriar(valor);
                }}
                onCancelar={(erro) => {
                  setCriando(false);
                  setAviso(erro);
                }}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAviso(null);
                setCriando(true);
              }}
              className="ml-0.5 flex items-center gap-1 rounded-lg border border-dashed border-bp-primary/50 px-2.5 py-1.5 text-xs font-semibold text-bp-primary hover:border-bp-primary hover:bg-bp-primary-muted"
            >
              <Plus className="size-3.5" /> Seção
            </button>
          ))}
      </div>

      {confirmar && (
        <div role="alertdialog" aria-label={`Excluir a seção ${confirmar}`} className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          <div className="min-w-0 flex-1">
            <p>
              <strong>Excluir "{confirmar}"?</strong>{" "}
              {quantidade === 0
                ? "A seção está vazia."
                : quantidade === 1
                  ? "1 indicador sai do painel (continua em Meus indicadores)."
                  : `${quantidade} indicadores saem do painel (continuam em Meus indicadores).`}
            </p>
            {publicado && <p className="mt-0.5 font-medium">Painel publicado: a exclusão vale para quem visualiza depois que você salvar.</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirmar(null)} className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 font-semibold text-neutral-700 hover:border-neutral-300 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200">
              Cancelar
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => {
                const nome = confirmar;
                setConfirmar(null);
                onExcluir(nome);
              }}
              className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700"
            >
              Excluir
            </button>
          </div>
        </div>
      )}
      {aviso && !confirmar && (
        <div role="status" className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <span>{aviso}</span>
          <button type="button" onClick={() => setAviso(null)} className="font-semibold hover:underline">
            Ok
          </button>
        </div>
      )}
    </div>
  );
}

function ItemMenu({ icone, children, onClick, disabled, perigo }: { icone: ReactNode; children: ReactNode; onClick: () => void; disabled?: boolean; perigo?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={
        "flex w-full items-center gap-2 px-3 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-40 " +
        (perigo ? "text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40" : "hover:bg-neutral-50 dark:hover:bg-neutral-800")
      }
    >
      {icone}
      {children}
    </button>
  );
}

/** Edição inline do nome: Enter confirma, Esc cancela, sair do campo confirma se válido. */
function CampoNome({ inicial, placeholder, validar, onErro, onConfirmar, onCancelar }: { inicial: string; placeholder?: string; validar: (valor: string) => string | null; onErro: (erro: string | null) => void; onConfirmar: (valor: string) => void; onCancelar: (erro: string | null) => void }) {
  const [valor, setValor] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const feito = useRef(false);
  function confirmar(saindo: boolean) {
    if (feito.current) return;
    const limpo = valor.trim();
    // Saiu do campo sem digitar nada (seção nova) ou sem mudar o nome: só cancela.
    if (limpo === inicial.trim() || (saindo && !limpo)) {
      feito.current = true;
      onCancelar(null);
      return;
    }
    const problema = validar(limpo);
    if (problema) {
      if (saindo) {
        feito.current = true;
        onCancelar(problema);
      } else {
        setErro(problema);
        onErro(problema);
      }
      return;
    }
    feito.current = true;
    onConfirmar(limpo);
  }
  function teclas(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "Enter") {
      evento.preventDefault();
      confirmar(false);
    } else if (evento.key === "Escape") {
      feito.current = true;
      onCancelar(null);
    }
  }
  return (
    <input
      autoFocus
      onFocus={(evento) => evento.currentTarget.select()}
      value={valor}
      maxLength={120}
      placeholder={placeholder}
      aria-label="Nome da seção"
      aria-invalid={erro != null}
      title={erro ?? undefined}
      onChange={(evento) => {
        setValor(evento.target.value);
        if (erro) onErro(null);
        setErro(null);
      }}
      onKeyDown={teclas}
      onBlur={() => confirmar(true)}
      className={"w-36 rounded border bg-white px-1.5 py-0.5 text-xs font-semibold text-neutral-800 outline-none dark:bg-neutral-800 dark:text-neutral-100 " + (erro ? "border-red-400" : "border-bp-primary/50 focus:border-bp-primary")}
    />
  );
}
