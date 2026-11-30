import { useState, type CSSProperties } from "react";

import type { EstiloPlanilha, RegraCorPlanilha } from "./types";

/**
 * Visual "Planilha": grade com todas as linhas da consulta, no estilo da planilha do
 * weKnow — cabeçalho fixo em maiúsculas, linhas zebradas, texto grande que quebra e a
 * linha clicada destacada (amarelo por padrão). Fonte, tamanhos e cores vêm da aba
 * Formatar → "Planilha" (settings.planilha). Usado no Studio e nos painéis publicados.
 */

export const PLANILHA_PADRAO = {
  tamanhoFonte: 15,
  tamanhoCabecalho: 11,
  corDestaque: "#f0f000",
} as const;

export type ColunaPlanilha = { key: string; label: string };

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Cor que a regra dá ao valor (por texto exato ou por faixa numérica); sem correspondência, nenhuma. */
export function corDaRegra(regra: RegraCorPlanilha, bruto: unknown): string | undefined {
  if (bruto === null || bruto === undefined || bruto === "") return undefined;
  const exata = regra.valores?.[String(bruto)];
  if (exata) return exata;
  const numero = typeof bruto === "number" ? bruto : Number(bruto);
  if (regra.faixas?.length && Number.isFinite(numero)) return regra.faixas.find((faixa) => faixa.ate === undefined || faixa.ate === null || numero <= faixa.ate)?.cor;
  return undefined;
}

/** Texto preto sobre cor clara e branco sobre cor escura (contraste). */
function textoSobre(cor: string): string {
  if (!HEX.test(cor)) return "#ffffff";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#111111" : "#ffffff";
}

const ALINHAR: Record<string, CSSProperties["textAlign"]> = { esquerda: "left", centro: "center", direita: "right" };

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function PlanilhaVisual({
  colunas,
  linhas,
  formatar,
  estilo,
}: {
  colunas: ColunaPlanilha[];
  linhas: Record<string, unknown>[];
  formatar: (coluna: string, valor: unknown) => string;
  estilo?: EstiloPlanilha;
}) {
  const [selecionada, setSelecionada] = useState<number | null>(null);
  const e = estilo ?? {};
  const zebra = e.zebra !== false;
  const quebrar = e.quebrarTexto !== false;
  const bordas = e.bordas ?? "horizontal";
  const destacar = e.destacarAoClicar !== false;
  const corDestaque = e.corDestaque ?? PLANILHA_PADRAO.corDestaque;
  const alinhamento = ALINHAR[e.alinhamento ?? "esquerda"];
  const alinhamentoCabecalho = ALINHAR[e.alinhamentoCabecalho ?? "centro"];
  const fonte = e.fonte ? `"${e.fonte}", system-ui, sans-serif` : undefined;
  const regras = e.regrasCor ?? [];
  const borda = bordas === "grade" ? "border border-neutral-200 dark:border-neutral-700" : bordas === "horizontal" ? "border-b border-neutral-200 dark:border-neutral-800" : "";

  if (!colunas.length) {
    return <p className="grid h-full place-items-center text-sm text-neutral-400 dark:text-neutral-500">Sem colunas para mostrar.</p>;
  }

  return (
    <div className="h-full overflow-auto rounded-md border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900" style={{ fontFamily: fonte }}>
      <table className="w-full border-collapse" style={{ fontSize: e.tamanhoFonte ?? PLANILHA_PADRAO.tamanhoFonte }}>
        <thead className="sticky top-0 z-[1]">
          <tr>
            {colunas.map((coluna) => (
              <th
                key={coluna.key}
                style={{
                  fontSize: e.tamanhoCabecalho ?? PLANILHA_PADRAO.tamanhoCabecalho,
                  textAlign: alinhamentoCabecalho,
                  backgroundColor: e.corCabecalho,
                  color: e.corTextoCabecalho,
                }}
                className={cx(
                  "whitespace-nowrap border-b-2 border-neutral-300 px-2 py-1.5 font-semibold dark:border-neutral-600",
                  e.maiusculasCabecalho !== false && "uppercase tracking-wide",
                  !e.corCabecalho && "bg-white dark:bg-neutral-900",
                  !e.corTextoCabecalho && "text-neutral-700 dark:text-neutral-200",
                  bordas === "grade" && "border-x border-x-neutral-200 dark:border-x-neutral-700",
                )}
              >
                {coluna.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha, indice) => {
            const ativa = destacar && selecionada === indice;
            const alternada = zebra && indice % 2 === 1;
            const coresDaLinha = regras.map((regra) => corDaRegra(regra, linha[regra.coluna]));
            const tingirLinha = regras.findIndex((regra, i) => regra.aplicar !== "celula" && coresDaLinha[i]);
            const corLinha = tingirLinha >= 0 ? coresDaLinha[tingirLinha] : undefined;
            return (
              <tr
                key={indice}
                onClick={destacar ? () => setSelecionada(ativa ? null : indice) : undefined}
                aria-selected={destacar ? ativa : undefined}
                style={{
                  backgroundColor: ativa ? corDestaque : corLinha && HEX.test(corLinha) ? corLinha + "26" : alternada && e.corZebra ? e.corZebra : undefined,
                  color: ativa ? "#111111" : e.corTexto,
                  fontWeight: ativa ? 700 : undefined,
                }}
                className={cx(
                  destacar && "cursor-pointer",
                  !ativa && !corLinha && alternada && !e.corZebra && "bg-neutral-100/80 dark:bg-neutral-800/60",
                  !ativa && !e.corTexto && "text-neutral-800 dark:text-neutral-100",
                  !ativa && "hover:bg-bp-primary-muted/40",
                )}
              >
                {colunas.map((coluna) => {
                  const posRegra = regras.findIndex((regra) => regra.coluna === coluna.key);
                  const corCelula = posRegra >= 0 && !ativa ? coresDaLinha[posRegra] : undefined;
                  return (
                  <td
                    key={coluna.key}
                    style={corCelula ? { textAlign: "center", backgroundColor: corCelula, color: textoSobre(corCelula), fontWeight: 700 } : { textAlign: alinhamento }}
                    className={cx("px-2 py-1 align-middle leading-snug", quebrar ? "whitespace-normal break-words" : "whitespace-nowrap", borda)}
                  >
                    {formatar(coluna.key, linha[coluna.key])}
                  </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!linhas.length && <p className="p-4 text-center text-sm text-neutral-400 dark:text-neutral-500">Nenhuma linha no filtro atual.</p>}
    </div>
  );
}
