import { Clock, Database, Eye, Info, MousePointerClick, RefreshCw, Zap } from "lucide-react";
import type { ReactNode } from "react";

import {
  ATALHOS_RECARGA_S,
  RECARGA_MINIMA_S,
  textoDoIntervalo,
  type ModoCarregamento,
  type OpcoesDados,
} from "@/features/paineis/carregamento";

import type { DashboardTile } from "./types";

/**
 * Aba "Dados" do Formatar (card selecionado no canvas), como a aba "Dados" do
 * componente no weKnow: quando carregar, recarga periódica e cache do resultado.
 * Grava em tile.dados (layout do painel, PostgreSQL da ferramenta).
 */

const MODOS: { id: ModoCarregamento; titulo: string; descricao: string; icone: ReactNode }[] = [
  { id: "imediato", titulo: "Imediato", descricao: "Carrega ao abrir o painel (padrão).", icone: <Zap className="size-3.5" /> },
  { id: "visivel", titulo: "Quando ficar visível", descricao: "Só consulta quando o visual aparece na tela.", icone: <Eye className="size-3.5" /> },
  { id: "clique", titulo: "Só ao clicar", descricao: "Mostra o botão “Carregar”.", icone: <MousePointerClick className="size-3.5" /> },
];

const INPUT =
  "w-full rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100";

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

function Chave({ ligada, onChange, rotulo }: { ligada: boolean; onChange: (ligada: boolean) => void; rotulo: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligada}
      aria-label={rotulo}
      onClick={() => onChange(!ligada)}
      className={cx("relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors", ligada ? "bg-bp-primary" : "bg-neutral-300 dark:bg-neutral-600")}
    >
      <span className={cx("inline-block size-3 rounded-full bg-white shadow transition-transform", ligada ? "translate-x-3.5" : "translate-x-0.5")} />
    </button>
  );
}

function Secao({ titulo, icone, chave, children }: { titulo: string; icone: ReactNode; chave?: ReactNode; children?: ReactNode }) {
  return (
    <div className="border-b border-neutral-100 px-3 py-3 last:border-b-0 dark:border-neutral-800">
      <div className="flex items-center gap-2">
        <span className="text-neutral-400">{icone}</span>
        <p className="flex-1 text-xs font-semibold text-neutral-700 dark:text-neutral-200">{titulo}</p>
        {chave}
      </div>
      {children && <div className="mt-2.5 space-y-2">{children}</div>}
    </div>
  );
}

export function DadosVisual({
  tile,
  onChange,
  onAplicarATodos,
  totalVisuais,
}: {
  tile: DashboardTile;
  onChange: (patch: Partial<DashboardTile>) => void;
  onAplicarATodos?: (dados: OpcoesDados) => void;
  totalVisuais?: number;
}) {
  const dados: OpcoesDados = tile.dados ?? {};
  const modo = dados.carregamento ?? "imediato";
  const recarga = dados.recarga ?? { ligada: false, segundos: 300 };
  const cache = dados.cache ?? { ligado: true, minutos: 0 };
  const mudar = (patch: Partial<OpcoesDados>) => onChange({ dados: { ...dados, ...patch } });
  const segundosDoCache = cache.minutos * 60;
  const avisoCache = recarga.ligada && cache.ligado && cache.minutos > 0 && segundosDoCache > recarga.segundos;

  return (
    <div className="-mx-3 -my-3">
      <Secao titulo="Carregamento" icone={<Clock className="size-3.5" />}>
        <div className="grid gap-1.5">
          {MODOS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => mudar({ carregamento: item.id })}
              aria-pressed={modo === item.id}
              className={cx(
                "flex items-start gap-2 rounded-md border px-2.5 py-2 text-left",
                modo === item.id
                  ? "border-bp-primary bg-bp-primary-muted text-bp-primary dark:bg-bp-primary/20"
                  : "border-neutral-200 text-neutral-600 hover:border-bp-primary/40 dark:border-neutral-700 dark:text-neutral-300",
              )}
            >
              <span className="mt-0.5">{item.icone}</span>
              <span>
                <span className="block text-xs font-semibold">{item.titulo}</span>
                <span className="block text-[11px] text-neutral-500 dark:text-neutral-400">{item.descricao}</span>
              </span>
            </button>
          ))}
        </div>
      </Secao>

      <Secao
        titulo="Recarregar periodicamente"
        icone={<RefreshCw className="size-3.5" />}
        chave={<Chave rotulo="Recarregar periodicamente" ligada={recarga.ligada} onChange={(ligada) => mudar({ recarga: { ...recarga, ligada } })} />}
      >
        {recarga.ligada && (
          <>
            <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Intervalo (segundos, mínimo {RECARGA_MINIMA_S})
              <input
                type="number"
                min={RECARGA_MINIMA_S}
                step={30}
                value={recarga.segundos}
                onChange={(evento) => {
                  const valor = Number(evento.target.value);
                  if (Number.isFinite(valor)) mudar({ recarga: { ...recarga, segundos: Math.max(RECARGA_MINIMA_S, Math.round(valor)) } });
                }}
                className={cx(INPUT, "mt-1")}
              />
            </label>
            <div className="flex flex-wrap gap-1">
              {ATALHOS_RECARGA_S.map((segundos) => (
                <button
                  key={segundos}
                  type="button"
                  onClick={() => mudar({ recarga: { ...recarga, segundos } })}
                  className={cx(
                    "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                    recarga.segundos === segundos
                      ? "border-bp-primary bg-bp-primary-muted text-bp-primary dark:bg-bp-primary/20"
                      : "border-neutral-200 text-neutral-600 hover:border-bp-primary/40 dark:border-neutral-700 dark:text-neutral-300",
                  )}
                >
                  {textoDoIntervalo(segundos)}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Pausa com a aba do navegador oculta ou o visual fora da tela. A fonte pode exigir um intervalo mínimo maior.
            </p>
          </>
        )}
      </Secao>

      <Secao
        titulo="Cache de dados"
        icone={<Database className="size-3.5" />}
        chave={<Chave rotulo="Cache de dados" ligada={cache.ligado} onChange={(ligado) => mudar({ cache: { ...cache, ligado } })} />}
      >
        {cache.ligado ? (
          <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
            Expiração (minutos; 0 = padrão da fonte)
            <input
              type="number"
              min={0}
              max={1440}
              value={cache.minutos}
              onChange={(evento) => {
                const valor = Number(evento.target.value);
                if (Number.isFinite(valor)) mudar({ cache: { ...cache, minutos: Math.max(0, Math.min(1440, Math.round(valor))) } });
              }}
              className={cx(INPUT, "mt-1")}
            />
          </label>
        ) : (
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Sem cache: toda abertura e toda recarga consultam o banco de origem.</p>
        )}
        {avisoCache && (
          <p className="flex gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            <Info className="mt-0.5 size-3 shrink-0" />
            O cache ({cache.minutos} min) dura mais que o intervalo da recarga ({textoDoIntervalo(recarga.segundos)}): a recarga só traz dado novo quando o cache vence.
          </p>
        )}
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          O botão <RefreshCw className="inline size-3" /> no canto do visual sempre ignora o cache.
        </p>
      </Secao>

      {onAplicarATodos && (
        <div className="px-3 py-3">
          <button
            type="button"
            onClick={() => onAplicarATodos(dados)}
            className="w-full rounded-md border border-dashed border-neutral-300 px-2 py-1.5 text-[11px] font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
          >
            Aplicar esta configuração a todos os visuais{typeof totalVisuais === "number" ? " (" + totalVisuais + ")" : ""}
          </button>
        </div>
      )}
    </div>
  );
}
