import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Filter, LoaderCircle, Lock, Plus, Redo2, RotateCcw, Search, Undo2, X } from "lucide-react";

import { EditorValorFiltro, type BuscarValores } from "./EditorValorFiltro";
import {
  ehCampoData,
  resumoDoValor,
  tipoDeFiltroDoCampo,
  valorInicial,
  type CampoExtra,
  type CruzadoAtivo,
  type FiltroDaBarra,
  type FiltroExtra,
  type ValorFiltro,
} from "./tipos";

type Historico = {
  podeDesfazer: boolean;
  podeRefazer: boolean;
  alterado: boolean;
  desfazer: () => void;
  refazer: () => void;
  limpar: () => void;
};

/**
 * Barra de filtros no topo do painel (estilo weKnow): um chip por filtro visível, com o
 * nome amigável e o valor atual resumido ("Todos", "SUS +2", "01/04/2026 – 23/10/2026").
 * Quem visualiza só escolhe valores: não apaga o filtro nem troca o campo; filtro travado
 * aparece com cadeado e não abre. Nada daqui é gravado no painel.
 */
export function BarraFiltros({
  filtros,
  onMudar,
  buscarValores,
  historico,
  extras = [],
  onExtras,
  camposExtras = [],
  permitirExtras = false,
  buscarValoresExtra,
  cruzado,
  onLimparCruzado,
  onReordenar,
  carregando,
  rotulo,
  vazio,
  onSelecionarChip,
  chipSelecionado,
}: {
  filtros: FiltroDaBarra[];
  onMudar: (id: string, valor: ValorFiltro) => void;
  buscarValores: (filtro: FiltroDaBarra) => BuscarValores | undefined;
  historico?: Historico;
  extras?: FiltroExtra[];
  onExtras?: (extras: FiltroExtra[]) => void;
  camposExtras?: CampoExtra[];
  permitirExtras?: boolean;
  buscarValoresExtra?: (extra: { dataset: string; campo: string }) => BuscarValores | undefined;
  cruzado?: CruzadoAtivo | null;
  onLimparCruzado?: () => void;
  /** Só no Studio (quem edita): arrastar os chips muda a ordem da barra. */
  onReordenar?: (ids: string[]) => void;
  carregando?: boolean;
  /** Texto à esquerda ("Filtros", "Padrões do painel"…). */
  rotulo?: ReactNode;
  /** Mostrar a barra mesmo sem nenhum filtro (com este aviso). */
  vazio?: ReactNode;
  /** "Editar interações" no Studio: clicar no chip escolhe a origem (não abre o valor). */
  onSelecionarChip?: (id: string) => void;
  chipSelecionado?: string | null;
}) {
  const [aberto, setAberto] = useState<string | null>(null);
  const [adicionando, setAdicionando] = useState(false);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const temAlgo = filtros.length > 0 || extras.length > 0 || Boolean(cruzado) || permitirExtras;
  if (!temAlgo && !vazio && !historico?.alterado) return null;

  function soltarSobre(alvo: string) {
    if (!onReordenar || !arrastando || arrastando === alvo) return;
    const ids = filtros.map((item) => item.id).filter((id) => id !== arrastando);
    ids.splice(ids.indexOf(alvo), 0, arrastando);
    onReordenar(ids);
    setArrastando(null);
  }

  return (
    <div className="print:hidden sticky top-0 z-20 flex flex-wrap items-center gap-1.5 border-b border-neutral-100 bg-white/95 px-4 py-2 text-xs backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/95">
      {historico && (
        <span className="mr-1 flex items-center gap-0.5">
          <BotaoIcone titulo="Desfazer" desativado={!historico.podeDesfazer} onClick={historico.desfazer}>
            <Undo2 className="size-3.5" />
          </BotaoIcone>
          <BotaoIcone titulo="Refazer" desativado={!historico.podeRefazer} onClick={historico.refazer}>
            <Redo2 className="size-3.5" />
          </BotaoIcone>
          <BotaoIcone titulo="Limpar (voltar ao padrão do painel)" desativado={!historico.alterado} onClick={historico.limpar}>
            <RotateCcw className="size-3.5" />
          </BotaoIcone>
        </span>
      )}
      <Filter className="size-3.5 text-bp-primary" />
      {rotulo && <span className="font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{rotulo}</span>}
      {!filtros.length && !extras.length && !cruzado && vazio && <span className="text-neutral-400">{vazio}</span>}
      {filtros.map((filtro) => (
        <Chip
          key={filtro.id}
          rotulo={filtro.rotulo}
          resumo={resumoDoValor(filtro.tipo, filtro.valor, filtro.tipo_campo)}
          travado={filtro.travado && !onSelecionarChip}
          ativo={onSelecionarChip ? chipSelecionado === filtro.id : aberto === filtro.id}
          onAbrir={onSelecionarChip ? () => onSelecionarChip(filtro.id) : () => setAberto(aberto === filtro.id ? null : filtro.id)}
          dica={filtro.aplicaA}
          arrastavel={Boolean(onReordenar)}
          onArrastar={() => setArrastando(filtro.id)}
          onSoltar={() => soltarSobre(filtro.id)}
        >
          {!onSelecionarChip && aberto === filtro.id && !filtro.travado && (
            <Popover onFechar={() => setAberto(null)}>
              <EditorComAplicar
                titulo={filtro.rotulo}
                tipo={filtro.tipo}
                tipoCampo={filtro.tipo_campo}
                valor={filtro.valor}
                padrao={filtro.padrao}
                buscarValores={buscarValores(filtro)}
                chave={"barra|" + filtro.id + "|" + (filtro.dataset ?? "") + "|" + filtro.campo}
                onAplicar={(valor) => {
                  onMudar(filtro.id, valor);
                  setAberto(null);
                }}
              />
            </Popover>
          )}
        </Chip>
      ))}
      {extras.map((extra) => (
        <Chip
          key={extra.id}
          rotulo={extra.rotulo}
          resumo={resumoDoValor(extra.tipo, extra.valor, extra.tipo_campo)}
          ativo={aberto === extra.id}
          onAbrir={() => setAberto(aberto === extra.id ? null : extra.id)}
          onRemover={onExtras ? () => onExtras(extras.filter((item) => item.id !== extra.id)) : undefined}
          extra
        >
          {aberto === extra.id && (
            <Popover onFechar={() => setAberto(null)}>
              <EditorComAplicar
                titulo={extra.rotulo}
                tipo={extra.tipo}
                tipoCampo={extra.tipo_campo}
                valor={extra.valor}
                buscarValores={buscarValoresExtra?.(extra)}
                chave={"extra|" + extra.dataset + "|" + extra.campo}
                onAplicar={(valor) => {
                  onExtras?.(extras.map((item) => (item.id === extra.id ? { ...item, valor } : item)));
                  setAberto(null);
                }}
              />
            </Popover>
          )}
        </Chip>
      ))}
      {cruzado && (
        <span className="flex items-center gap-1 rounded-full border border-bp-primary/40 bg-bp-primary-muted px-2.5 py-1 text-bp-primary">
          <span className="font-semibold">{cruzado.campoRotulo}</span>
          <span>{cruzado.excluir?.length ? `fora das ${cruzado.excluir.length} exibidas (${cruzado.rotulo})` : `= ${cruzado.rotulo}`}</span>
          {onLimparCruzado && (
            <button type="button" onClick={onLimparCruzado} title="Tirar o filtro cruzado" aria-label="Tirar o filtro cruzado" className="ml-0.5 rounded-full p-0.5 hover:bg-bp-primary/10">
              <X className="size-3" />
            </button>
          )}
        </span>
      )}
      {carregando && <LoaderCircle className="size-3.5 animate-spin text-bp-primary" />}
      {permitirExtras && onExtras && (
        <span className="relative ml-auto">
          <button
            type="button"
            onClick={() => setAdicionando((atual) => !atual)}
            title="Adicionar um filtro (só para você, não fica salvo no painel)"
            className="flex items-center gap-1 rounded-full border border-dashed border-bp-primary/50 px-2.5 py-1 font-semibold text-bp-primary hover:bg-bp-primary-muted"
          >
            <Plus className="size-3.5" /> Filtro
          </button>
          {adicionando && (
            <Popover onFechar={() => setAdicionando(false)} direita>
              <EscolherCampo
                campos={camposExtras.filter((campo) => !extras.some((extra) => extra.dataset === campo.dataset && extra.campo === campo.campo))}
                onEscolher={(campo) => {
                  const tipo = tipoDeFiltroDoCampo(campo.tipo_campo);
                  const novo: FiltroExtra = {
                    id: "extra_" + campo.dataset + "_" + campo.campo,
                    dataset: campo.dataset,
                    campo: campo.campo,
                    rotulo: campo.rotulo,
                    tipo,
                    tipo_campo: campo.tipo_campo,
                    valor: valorInicial(tipo, campo.tipo_campo),
                  };
                  onExtras([...extras, novo]);
                  setAdicionando(false);
                  setAberto(novo.id);
                }}
              />
            </Popover>
          )}
        </span>
      )}
    </div>
  );
}

function BotaoIcone({ titulo, desativado, onClick, children }: { titulo: string; desativado?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={titulo}
      aria-label={titulo}
      disabled={desativado}
      onClick={onClick}
      className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-bp-primary disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent dark:text-neutral-400 dark:hover:bg-neutral-800"
    >
      {children}
    </button>
  );
}

function Chip({
  rotulo,
  resumo,
  travado,
  ativo,
  onAbrir,
  onRemover,
  extra,
  arrastavel,
  onArrastar,
  onSoltar,
  dica,
  children,
}: {
  rotulo: string;
  resumo: string;
  travado?: boolean;
  ativo?: boolean;
  onAbrir: () => void;
  onRemover?: () => void;
  extra?: boolean;
  arrastavel?: boolean;
  onArrastar?: () => void;
  onSoltar?: () => void;
  /** "Aplica-se a: …" (aparece ao passar o mouse). */
  dica?: string;
  children?: ReactNode;
}) {
  return (
    <span
      className="relative"
      draggable={arrastavel}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", rotulo);
        onArrastar?.();
      }}
      onDragOver={(event) => {
        if (arrastavel) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onSoltar?.();
      }}
    >
      <span
        className={
          "flex items-center gap-1 rounded-full border px-2.5 py-1 " +
          (travado
            ? "border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-800/60 dark:text-neutral-400"
            : ativo
              ? "border-bp-primary bg-bp-primary-muted text-neutral-800 dark:text-neutral-100"
              : extra
                ? "border-dashed border-bp-primary/50 bg-white text-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                : "border-neutral-200 bg-white text-neutral-700 hover:border-bp-primary/50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200") +
          (arrastavel ? " cursor-grab" : "")
        }
      >
        <button
          type="button"
          onClick={travado ? undefined : onAbrir}
          disabled={travado}
          title={(travado ? "Filtro travado por quem editou o painel" : "Escolher " + rotulo) + (dica ? "\n" + dica : "")}
          className="flex items-center gap-1 disabled:cursor-not-allowed"
        >
          {travado && <Lock className="size-3" aria-label="Travado" />}
          <span className="font-semibold">{rotulo}</span>
          <span className="max-w-56 truncate">{resumo}</span>
          {!travado && <ChevronDown className="size-3 text-neutral-400" />}
        </button>
        {onRemover && (
          <button type="button" onClick={onRemover} title="Tirar este filtro" aria-label="Tirar este filtro" className="rounded-full p-0.5 text-neutral-400 hover:text-red-600">
            <X className="size-3" />
          </button>
        )}
      </span>
      {children}
    </span>
  );
}

function Popover({ onFechar, children, direita }: { onFechar: () => void; children: ReactNode; direita?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function fora(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) onFechar();
    }
    function esc(event: KeyboardEvent) {
      if (event.key === "Escape") onFechar();
    }
    // Espera o clique que abriu terminar antes de ouvir "clique fora".
    const t = window.setTimeout(() => document.addEventListener("mousedown", fora), 0);
    document.addEventListener("keydown", esc);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [onFechar]);
  return (
    <div
      ref={ref}
      className={
        "no-drag absolute top-full z-40 mt-1.5 w-80 max-w-[90vw] cursor-default rounded-lg border border-neutral-200 bg-white p-3 text-left shadow-lg dark:border-neutral-700 dark:bg-neutral-900 " +
        (direita ? "right-0" : "left-0")
      }
    >
      {children}
    </div>
  );
}

function EditorComAplicar({
  titulo,
  tipo,
  tipoCampo,
  valor,
  padrao,
  buscarValores,
  chave,
  onAplicar,
}: {
  titulo: string;
  tipo: FiltroDaBarra["tipo"];
  tipoCampo?: string | null;
  valor: ValorFiltro;
  padrao?: ValorFiltro;
  buscarValores?: BuscarValores;
  chave: string;
  onAplicar: (valor: ValorFiltro) => void;
}) {
  const [rascunho, setRascunho] = useState<ValorFiltro>(valor);
  return (
    <div className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{titulo}</p>
      <EditorValorFiltro tipo={tipo} tipoCampo={tipoCampo} valor={rascunho} onChange={setRascunho} buscarValores={buscarValores} chave={chave} />
      <div className="flex items-center justify-between gap-2 border-t border-neutral-100 pt-2 dark:border-neutral-800">
        {padrao ? (
          <button type="button" onClick={() => onAplicar(padrao)} className="text-[11px] text-neutral-500 underline hover:text-neutral-800 dark:text-neutral-400">
            Padrão do painel
          </button>
        ) : (
          <span />
        )}
        <button type="button" onClick={() => onAplicar(rascunho)} className="rounded-md bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-bp-primary-hover">
          Aplicar
        </button>
      </div>
      {ehCampoData(tipoCampo) && tipo !== "data" && <p className="text-[10px] text-neutral-400">Datas no formato do calendário (dd/mm/aaaa).</p>}
    </div>
  );
}

function EscolherCampo({ campos, onEscolher }: { campos: CampoExtra[]; onEscolher: (campo: CampoExtra) => void }) {
  const [busca, setBusca] = useState("");
  const termo = busca.trim().toLowerCase();
  const lista = campos.filter((campo) => !termo || campo.rotulo.toLowerCase().includes(termo) || campo.campo.toLowerCase().includes(termo));
  const fontes = [...new Set(lista.map((campo) => campo.fonte))];
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Adicionar filtro</p>
      <label className="flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-900">
        <Search className="size-3.5 text-neutral-400" />
        <input autoFocus value={busca} onChange={(event) => setBusca(event.target.value)} placeholder="Buscar campo…" className="w-full bg-transparent text-xs outline-none dark:text-neutral-100" />
      </label>
      <div className="max-h-64 overflow-y-auto text-xs">
        {fontes.map((fonte) => (
          <div key={fonte} className="mb-1.5">
            {fontes.length > 1 && <p className="px-1 py-0.5 text-[10px] font-semibold uppercase text-neutral-400">{fonte}</p>}
            {lista
              .filter((campo) => campo.fonte === fonte)
              .map((campo) => (
                <button key={campo.dataset + "|" + campo.campo} type="button" onClick={() => onEscolher(campo)} className="block w-full truncate rounded px-1.5 py-1 text-left text-neutral-700 hover:bg-bp-primary-muted hover:text-bp-primary dark:text-neutral-200">
                  {campo.rotulo}
                </button>
              ))}
          </div>
        ))}
        {!lista.length && <p className="px-1 py-1 text-neutral-400">Nenhum campo.</p>}
      </div>
      <p className="text-[10px] text-neutral-400">Só para você: não fica salvo no painel.</p>
    </div>
  );
}
