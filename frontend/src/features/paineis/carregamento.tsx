import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Download, RefreshCw } from "lucide-react";
import { useApresentacao } from "@/features/studio/apresentacao/contexto";

/**
 * Carregamento por visual (aba "Dados" do visual no Studio, como no weKnow):
 *
 * - quando carregar: imediato (padrão), ao ficar visível na tela (IntersectionObserver)
 *   ou só ao clicar em "Carregar";
 * - recarga periódica (mínimo 30 s ou o mínimo da fonte), pausada com a aba do
 *   navegador oculta ou o visual fora da tela;
 * - cache do resultado no backend (ligado/desligado, validade em minutos; 0 = padrão
 *   da fonte) e "Atualizado há X min" com botão que ignora o cache.
 *
 * Tudo isso fica no layout do painel (PostgreSQL da ferramenta). Os visuais pedem os
 * dados numa fila do navegador: primeiro os visíveis, de cima para baixo.
 */

export type ModoCarregamento = "imediato" | "visivel" | "clique";

export type OpcoesDados = {
  carregamento?: ModoCarregamento;
  recarga?: { ligada: boolean; segundos: number };
  cache?: { ligado: boolean; minutos: number };
};

export const RECARGA_MINIMA_S = 30;
/** Atalhos da recarga: 1, 5, 15, 30 e 60 min. */
export const ATALHOS_RECARGA_S = [60, 300, 900, 1800, 3600];

function inteiro(valor: unknown, padrao: number, minimo: number, maximo: number): number {
  const numero = typeof valor === "number" ? valor : Number(valor);
  if (!Number.isFinite(numero)) return padrao;
  return Math.max(minimo, Math.min(Math.round(numero), maximo));
}

/** Layout salvo (ou vindo do backend) -> OpcoesDados válidas; vazio = padrão. */
export function normalizarDados(bruto: unknown): OpcoesDados | undefined {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return undefined;
  const origem = bruto as Record<string, unknown>;
  const saida: OpcoesDados = {};
  if (origem.carregamento === "imediato" || origem.carregamento === "visivel" || origem.carregamento === "clique") {
    saida.carregamento = origem.carregamento;
  }
  const recarga = origem.recarga as Record<string, unknown> | undefined;
  if (recarga && typeof recarga === "object") {
    saida.recarga = { ligada: recarga.ligada === true, segundos: inteiro(recarga.segundos, 300, RECARGA_MINIMA_S, 86_400) };
  }
  const cache = origem.cache as Record<string, unknown> | undefined;
  if (cache && typeof cache === "object") {
    saida.cache = { ligado: cache.ligado !== false, minutos: inteiro(cache.minutos, 0, 0, 1440) };
  }
  return Object.keys(saida).length ? saida : undefined;
}

/** Intervalo efetivo da recarga (s), respeitando o mínimo da fonte; null = desligada. */
export function intervaloDeRecarga(dados: OpcoesDados | undefined, minimoDaFonte = RECARGA_MINIMA_S): number | null {
  if (!dados?.recarga?.ligada) return null;
  return Math.max(dados.recarga.segundos, minimoDaFonte, RECARGA_MINIMA_S);
}

export function textoDoIntervalo(segundos: number): string {
  if (segundos < 60) return segundos + " s";
  if (segundos % 3600 === 0) return segundos / 3600 + " h";
  if (segundos % 60 === 0) return segundos / 60 + " min";
  return Math.floor(segundos / 60) + " min " + (segundos % 60) + " s";
}

// ---------------------------------------------------------------------------
// Fila do navegador: no máximo 4 visuais pedindo ao mesmo tempo, os visíveis do topo
// primeiro. (O backend ainda tem a fila por conexão: 4 no TOTVS, 4 no MV.)

const MAX_SIMULTANEOS = 4;
type Pedido = { prioridade: number; ordem: number; iniciar: () => void };
const fila: Pedido[] = [];
let emAndamento = 0;
let sequencia = 0;

function proximo() {
  while (emAndamento < MAX_SIMULTANEOS && fila.length) {
    fila.sort((a, b) => a.prioridade - b.prioridade || a.ordem - b.ordem);
    const pedido = fila.shift();
    if (!pedido) return;
    emAndamento += 1;
    pedido.iniciar();
  }
}

export function naFila<T>(prioridade: number, tarefa: () => Promise<T>, sinal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const pedido: Pedido = {
      prioridade,
      ordem: sequencia++,
      iniciar: () => {
        tarefa()
          .then(resolve, reject)
          .finally(() => {
            emAndamento -= 1;
            proximo();
          });
      },
    };
    sinal?.addEventListener(
      "abort",
      () => {
        const indice = fila.indexOf(pedido);
        if (indice >= 0) {
          fila.splice(indice, 1);
          reject(new DOMException("Cancelado", "AbortError"));
        }
      },
      { once: true },
    );
    fila.push(pedido);
    proximo();
  });
}

/** Menor = antes. Visível na tela vem antes; depois de cima para baixo, esquerda para a direita. */
export function prioridadeDoVisual(y: number | null | undefined, x: number | null | undefined, visivel: boolean): number {
  const linha = typeof y === "number" && Number.isFinite(y) ? y : 9999;
  const coluna = typeof x === "number" && Number.isFinite(x) ? x : 0;
  return (visivel ? 0 : 1_000_000) + linha * 100 + coluna;
}

// ---------------------------------------------------------------------------
// "Atualizar tudo" (painel) -> cada visual ignora o cache e consulta de novo.

const EVENTO_ATUALIZAR = "hbp:atualizar-visuais";

export function atualizarTodosOsVisuais(escopo: string) {
  window.dispatchEvent(new CustomEvent(EVENTO_ATUALIZAR, { detail: { escopo } }));
}

export function useAoAtualizarTudo(escopo: string | null | undefined, aoAtualizar: () => void) {
  const funcao = useRef(aoAtualizar);
  funcao.current = aoAtualizar;
  useEffect(() => {
    if (!escopo) return;
    const ouvir = (evento: Event) => {
      const detalhe = (evento as CustomEvent<{ escopo?: string }>).detail;
      if (!detalhe?.escopo || detalhe.escopo === escopo) funcao.current();
    };
    window.addEventListener(EVENTO_ATUALIZAR, ouvir);
    return () => window.removeEventListener(EVENTO_ATUALIZAR, ouvir);
  }, [escopo]);
}

/** Marca o próximo pedido do visual como "forçado" (botão atualizar). */
export function useForcar() {
  const marcado = useRef(false);
  return {
    marcar: () => {
      marcado.current = true;
    },
    consumir: () => {
      const valor = marcado.current;
      marcado.current = false;
      return valor;
    },
  };
}

// ---------------------------------------------------------------------------
// Visibilidade (visual na tela e aba do navegador)

export function useVisivelNaTela(ref: RefObject<Element | null>, margem = "200px") {
  const [visivel, setVisivel] = useState(false);
  const [jaFoiVisivel, setJaFoiVisivel] = useState(false);
  useEffect(() => {
    const elemento = ref.current;
    if (!elemento) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisivel(true);
      setJaFoiVisivel(true);
      return;
    }
    const observador = new IntersectionObserver(
      (entradas) => {
        const agora = entradas.some((entrada) => entrada.isIntersecting);
        setVisivel(agora);
        if (agora) setJaFoiVisivel(true);
      },
      { rootMargin: margem },
    );
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [ref, margem]);
  return { visivel, jaFoiVisivel };
}

export function useAbaVisivel(): boolean {
  const [visivel, setVisivel] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    const mudar = () => setVisivel(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", mudar);
    return () => document.removeEventListener("visibilitychange", mudar);
  }, []);
  return visivel;
}

/** Junta o modo de carregamento, a visibilidade e a recarga de um visual. */
export function useCarregamentoVisual({
  dados,
  recargaMinimaS = RECARGA_MINIMA_S,
  ref,
}: {
  dados: OpcoesDados | undefined;
  recargaMinimaS?: number;
  ref: RefObject<Element | null>;
}) {
  const modo: ModoCarregamento = dados?.carregamento ?? "imediato";
  const { visivel, jaFoiVisivel } = useVisivelNaTela(ref);
  const abaVisivel = useAbaVisivel();
  const [pediu, setPediu] = useState(false);
  const habilitado = modo === "imediato" || (modo === "visivel" && jaFoiVisivel) || pediu;
  const intervalo = intervaloDeRecarga(dados, recargaMinimaS);
  // Recarga pausada com a aba oculta ou o visual fora da tela.
  const refetchInterval: number | false = habilitado && intervalo && abaVisivel && visivel ? intervalo * 1000 : false;
  return {
    modo,
    habilitado,
    visivel,
    intervalo,
    refetchInterval,
    recargaPausada: Boolean(intervalo) && habilitado && (!abaVisivel || !visivel),
    aguardandoClique: modo === "clique" && !pediu,
    carregar: () => setPediu(true),
  };
}

// ---------------------------------------------------------------------------
// Peças de tela

export type MetaDoVisual = { dados_de?: string | null; executed_at?: string | null; cache_status?: string | null; recarga_minima_s?: number | null };

export function metaDaResposta(bruto: unknown): MetaDoVisual {
  if (!bruto || typeof bruto !== "object") return {};
  const origem = bruto as Record<string, unknown>;
  const texto = (valor: unknown) => (typeof valor === "string" ? valor : null);
  return {
    dados_de: texto(origem.dados_de),
    executed_at: texto(origem.executed_at),
    cache_status: texto(origem.cache_status),
    recarga_minima_s: typeof origem.recarga_minima_s === "number" ? origem.recarga_minima_s : null,
  };
}

export function textoAtualizado(quando: Date, agora: number): string {
  const segundos = Math.max(0, Math.round((agora - quando.getTime()) / 1000));
  if (segundos < 60) return "Atualizado agora";
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return "Atualizado há " + minutos + " min";
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return "Atualizado há " + horas + " h";
  return "Atualizado em " + quando.toLocaleDateString("pt-BR");
}

const STATUS_DO_CACHE: Record<string, string> = {
  HIT: "do cache",
  JUNTOU: "consulta compartilhada",
  MISS: "consultado agora",
  FORCADO: "consultado agora (sem cache)",
  SEM_CACHE: "consultado agora (cache desligado)",
};

/** "Atualizado há X min" + botão atualizar (ignora o cache). */
export function AtualizadoHa({
  meta,
  carregando,
  onAtualizar,
  intervalo,
  pausado,
}: {
  meta: MetaDoVisual | null | undefined;
  carregando?: boolean;
  onAtualizar?: () => void;
  intervalo?: number | null;
  pausado?: boolean;
}) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const relogio = window.setInterval(() => setAgora(Date.now()), 30_000);
    return () => window.clearInterval(relogio);
  }, []);
  const { ativo: emApresentacao } = useApresentacao();
  const bruto = meta?.dados_de || meta?.executed_at;
  const lida = bruto ? new Date(bruto) : null;
  const quando = lida && !Number.isNaN(lida.getTime()) ? lida : null;
  if (emApresentacao || (!quando && !onAtualizar)) return null;
  const detalhes = [
    quando ? quando.toLocaleString("pt-BR") : null,
    meta?.cache_status ? STATUS_DO_CACHE[meta.cache_status] ?? meta.cache_status : null,
    intervalo ? "recarrega a cada " + textoDoIntervalo(intervalo) + (pausado ? " (pausado)" : "") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span
      title={detalhes}
      className="no-drag pointer-events-auto absolute bottom-0 right-0 z-10 flex items-center gap-1 rounded-tl-md bg-white/90 py-0.5 pl-1.5 pr-0.5 text-[10px] text-neutral-400 opacity-80 transition-opacity hover:opacity-100 print:hidden dark:bg-neutral-900/90 dark:text-neutral-500"
    >
      {quando && <span>{textoAtualizado(quando, agora)}</span>}
      {onAtualizar && (
        <button
          type="button"
          onClick={(evento) => {
            evento.stopPropagation();
            onAtualizar();
          }}
          disabled={carregando}
          title="Atualizar este visual (ignora o cache)"
          aria-label="Atualizar este visual"
          className="rounded p-0.5 hover:bg-neutral-100 hover:text-bp-primary disabled:opacity-50 dark:hover:bg-neutral-800"
        >
          <RefreshCw className={carregando ? "size-3 animate-spin" : "size-3"} />
        </button>
      )}
    </span>
  );
}

/** Esqueleto do visual enquanto carrega (ou espera a vez na fila). */
export function SkeletonVisual({ tipo }: { tipo?: string }) {
  if (tipo === "kpi" || tipo === "gauge") {
    return (
      <div className="flex h-full animate-pulse flex-col items-center justify-center gap-2" aria-hidden="true">
        <div className="h-3 w-24 rounded bg-neutral-200 dark:bg-neutral-700" />
        <div className="h-7 w-20 rounded bg-neutral-200 dark:bg-neutral-700" />
      </div>
    );
  }
  if (tipo === "table" || tipo === "planilha") {
    return (
      <div className="flex h-full animate-pulse flex-col gap-1.5" aria-hidden="true">
        <div className="h-5 rounded bg-neutral-200 dark:bg-neutral-700" />
        {Array.from({ length: 6 }).map((_, indice) => (
          <div key={indice} className="h-4 rounded bg-neutral-100 dark:bg-neutral-800" />
        ))}
      </div>
    );
  }
  const alturas = ["h-[45%]", "h-[70%]", "h-[55%]", "h-[85%]", "h-[35%]", "h-[60%]"];
  return (
    <div className="flex h-full min-h-20 animate-pulse items-end gap-2 px-2 pb-2" aria-hidden="true">
      {alturas.map((altura, indice) => (
        <div key={indice} className={"flex-1 rounded-t bg-neutral-200 dark:bg-neutral-700 " + altura} />
      ))}
    </div>
  );
}

/** Visual com carregamento "Só ao clicar". */
export function CarregarVisual({ onCarregar, children }: { onCarregar: () => void; children?: ReactNode }) {
  return (
    <div className="grid h-full place-items-center rounded-lg border border-dashed border-neutral-200 text-center dark:border-neutral-700">
      <div>
        {children}
        <button
          type="button"
          onClick={(evento) => {
            evento.stopPropagation();
            onCarregar();
          }}
          className="no-drag inline-flex items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
        >
          <Download className="size-3.5" /> Carregar
        </button>
      </div>
    </div>
  );
}

/** Erro só neste visual, com "Tentar de novo" (os outros continuam). */
export function ErroVisual({ mensagem, onTentar }: { mensagem: string; onTentar: () => void }) {
  return (
    <div className="grid h-full place-items-center rounded-lg bg-red-50 px-3 text-center dark:bg-red-950/40">
      <div>
        <p className="text-xs font-medium text-red-700 dark:text-red-400">{mensagem}</p>
        <button
          type="button"
          onClick={(evento) => {
            evento.stopPropagation();
            onTentar();
          }}
          className="no-drag mt-2 inline-flex items-center gap-1 rounded-full border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
        >
          <RefreshCw className="size-3" /> Tentar de novo
        </button>
      </div>
    </div>
  );
}
