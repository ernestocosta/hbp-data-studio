import { useEffect, useRef, useState, type CSSProperties } from "react";

import type { DashboardTile, EstiloCard, EstiloTexto } from "./types";

/**
 * Como o card do painel aparece com a formatação da aba Formatar → Geral (estilo Power BI):
 * preenchimento, fundo, título, subtítulo, divisor e espaço até o gráfico.
 * As opções em si ficam em FormatarVisual.tsx. O título também pode ser renomeado direto
 * no card: dois cliques nele (ou o lápis do cabeçalho), Enter salva, Esc cancela.
 */

export const FONTES_CARTAO: { valor: string; rotulo: string }[] = [
  { valor: "", rotulo: "Padrão" },
  { valor: "Segoe UI", rotulo: "Segoe UI" },
  { valor: "Arial", rotulo: "Arial" },
  { valor: "Verdana", rotulo: "Verdana" },
  { valor: "Tahoma", rotulo: "Tahoma" },
  { valor: "Trebuchet MS", rotulo: "Trebuchet MS" },
  { valor: "Georgia", rotulo: "Georgia" },
  { valor: "Times New Roman", rotulo: "Times New Roman" },
  { valor: "Courier New", rotulo: "Courier New" },
];

export const PREENCHIMENTO_PADRAO = { topo: 16, direita: 16, base: 16, esquerda: 16 };
export const ESPACO_CONTEUDO_PADRAO = 12;

const LINHA: Record<string, string> = { solido: "solid", tracejado: "dashed", pontilhado: "dotted" };
const ALINHAR: Record<string, CSSProperties["textAlign"]> = { esquerda: "left", centro: "center", direita: "right" };

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

/** Estilo inline do card (sobrepõe o p-4 padrão só quando a pessoa mexeu). */
export function estiloDoCartao(tile: DashboardTile): CSSProperties {
  const estilo = tile.estilo;
  const css: CSSProperties = {};
  const p = estilo?.preenchimento;
  if (p) css.padding = p.topo + "px " + p.direita + "px " + p.base + "px " + p.esquerda + "px";
  if (estilo?.fundo) css.backgroundColor = estilo.fundo;
  return css;
}

export function espacoConteudo(tile: DashboardTile): number {
  return tile.estilo?.espacoConteudo ?? ESPACO_CONTEUDO_PADRAO;
}

/** Alinhamento do título quando ninguém escolheu: card de número (KPI) centralizado,
 * gráficos à esquerda. */
export function alinhamentoPadraoDoTitulo(visualizacao?: string): "esquerda" | "centro" | "direita" {
  return visualizacao === "kpi" ? "centro" : "esquerda";
}

function estiloTexto(texto: EstiloTexto | undefined): CSSProperties {
  if (!texto) return {};
  const css: CSSProperties = {};
  if (texto.fonte) css.fontFamily = texto.fonte + ", sans-serif";
  if (texto.tamanho) css.fontSize = texto.tamanho;
  if (texto.negrito !== undefined) css.fontWeight = texto.negrito ? 700 : 400;
  if (texto.italico) css.fontStyle = "italic";
  if (texto.sublinhado) css.textDecoration = "underline";
  if (texto.cor) css.color = texto.cor;
  if (texto.fundo) {
    css.backgroundColor = texto.fundo;
    css.padding = "2px 6px";
    css.borderRadius = 4;
  }
  if (texto.alinhamento) css.textAlign = ALINHAR[texto.alinhamento];
  return css;
}

/** Título + subtítulo + divisor do card do Studio, no lugar do h3 fixo de antes. */
export function CabecalhoCard({
  tile,
  onRenomear,
  renomeando,
  onRenomeando,
}: {
  tile: DashboardTile;
  onRenomear?: (titulo: string) => void;
  renomeando?: boolean;
  onRenomeando?: (renomeando: boolean) => void;
}) {
  return (
    <CabecalhoTexto
      titulo={tile.title}
      estilo={tile.estilo}
      visualizacao={tile.visualization}
      onRenomear={onRenomear}
      renomeando={renomeando}
      onRenomeando={onRenomeando}
    />
  );
}

/** O cabeçalho em si — também usado pelos painéis publicados (só leitura, sem onRenomear). */
export function CabecalhoTexto({
  titulo,
  estilo,
  visualizacao,
  onRenomear,
  renomeando,
  onRenomeando,
}: {
  titulo: string;
  estilo?: EstiloCard;
  visualizacao?: string;
  onRenomear?: (titulo: string) => void;
  renomeando?: boolean;
  onRenomeando?: (renomeando: boolean) => void;
}) {
  const [editandoInterno, setEditandoInterno] = useState(false);
  const editando = Boolean(onRenomear) && (renomeando ?? editandoInterno);
  const setEditando = onRenomeando ?? setEditandoInterno;
  const [rascunho, setRascunho] = useState(titulo);
  const cancelou = useRef(false);
  useEffect(() => {
    if (editando) setRascunho(titulo);
  }, [editando]);

  const estiloTitulo = estilo?.titulo;
  const subtitulo = estilo?.subtitulo;
  const divisor = estilo?.divisor;
  const semQuebra = (texto?: EstiloTexto) => texto?.quebra === false;
  const cssTitulo: CSSProperties = { textAlign: ALINHAR[alinhamentoPadraoDoTitulo(visualizacao)], ...estiloTexto(estiloTitulo) };

  function concluir() {
    if (cancelou.current) {
      cancelou.current = false;
      return;
    }
    const limpo = rascunho.trim();
    if (limpo && limpo !== titulo) onRenomear?.(limpo);
    setEditando(false);
  }

  return (
    <div className="min-w-0 flex-1">
      {estiloTitulo?.visivel !== false &&
        (editando ? (
          <input
            autoFocus
            value={rascunho}
            onChange={(event) => setRascunho(event.target.value)}
            onBlur={concluir}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                concluir();
              }
              if (event.key === "Escape") {
                cancelou.current = true;
                setEditando(false);
              }
            }}
            onClick={(event) => event.stopPropagation()}
            onFocus={(event) => event.target.select()}
            maxLength={160}
            aria-label="Nome do card"
            style={{ ...cssTitulo, backgroundColor: undefined, padding: undefined }}
            className="w-full rounded-md border border-bp-primary bg-white px-1.5 py-0.5 text-sm font-semibold leading-tight text-neutral-900 outline-none ring-2 ring-bp-primary/20 dark:bg-neutral-800 dark:text-neutral-100"
          />
        ) : (
          <h3
            title={onRenomear ? titulo + " — dois cliques para renomear" : titulo}
            style={cssTitulo}
            onDoubleClick={
              onRenomear
                ? (event) => {
                    event.stopPropagation();
                    setEditando(true);
                  }
                : undefined
            }
            className={cx(
              "text-sm font-semibold leading-tight text-neutral-900 dark:text-neutral-100",
              semQuebra(estiloTitulo) ? "truncate" : "line-clamp-2",
              onRenomear && "cursor-text",
            )}
          >
            {titulo}
          </h3>
        ))}
      {subtitulo?.visivel && subtitulo.texto && (
        <p
          title={subtitulo.texto}
          style={estiloTexto(subtitulo)}
          className={cx("mt-0.5 text-xs leading-snug text-neutral-500 dark:text-neutral-400", semQuebra(subtitulo) ? "truncate" : "line-clamp-2")}
        >
          {subtitulo.texto}
        </p>
      )}
      {divisor?.visivel && (
        <div
          className="mt-1.5"
          style={{ borderTop: (divisor.largura ?? 1) + "px " + LINHA[divisor.estilo ?? "solido"] + " " + (divisor.cor ?? "#a3a3a3") }}
        />
      )}
    </div>
  );
}
