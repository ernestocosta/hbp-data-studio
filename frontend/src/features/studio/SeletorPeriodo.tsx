import { Calendar } from "lucide-react";

import { ATALHOS_PERIODO, UNIDADES_RELATIVAS, ehPeriodoRelativo, mesmoRelativo, type PeriodoRelativo, type UnidadeRelativa } from "./periodos";

/**
 * Período do painel: atalhos (Hoje, Últimos 7 dias, Este mês…), data relativa como no
 * Power BI ("Últimos / Este" + número + unidade, com ou sem o período atual) ou entre
 * datas. Usado por quem edita (Filtro do painel no Studio, salvo com o painel) e por quem
 * só visualiza o painel publicado (vale só para a consulta, nada é gravado).
 */
export type ValorPeriodo = { tipo: "nenhum" } | { tipo: "absoluto"; de: string; ate: string } | { tipo: "relativo"; relativo: PeriodoRelativo };

const CAMPO = "rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs dark:border-neutral-800 dark:bg-neutral-900";

export function SeletorPeriodo({ valor, onChange }: { valor: ValorPeriodo; onChange: (valor: ValorPeriodo) => void }) {
  const atalho =
    valor.tipo === "relativo"
      ? (ATALHOS_PERIODO.find((item) => mesmoRelativo(item.relativo, valor.relativo))?.id ?? "relativo")
      : valor.tipo === "absoluto"
        ? "datas"
        : "nenhum";
  const relativo = valor.tipo === "relativo" ? valor.relativo : null;
  const este = relativo !== null && relativo.n === 1 && relativo.incluir_atual;
  const mudarRelativo = (patch: Partial<PeriodoRelativo>) => {
    if (!relativo) return;
    onChange({ tipo: "relativo", relativo: { ...relativo, ...patch } });
  };
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Calendar className="size-3.5 text-neutral-400" aria-hidden />
      <select
        value={atalho}
        aria-label="Período"
        onChange={(event) => {
          const escolhido = event.target.value;
          if (escolhido === "nenhum") onChange({ tipo: "nenhum" });
          else if (escolhido === "datas") onChange({ tipo: "absoluto", de: "", ate: "" });
          else if (escolhido === "relativo") onChange({ tipo: "relativo", relativo: relativo ?? { n: 3, unidade: "month", incluir_atual: true } });
          else {
            const item = ATALHOS_PERIODO.find((opcao) => opcao.id === escolhido);
            if (item) onChange({ tipo: "relativo", relativo: item.relativo });
          }
        }}
        className={CAMPO}
      >
        <option value="nenhum">Todo o período</option>
        <optgroup label="Atalhos">
          {ATALHOS_PERIODO.map((item) => (
            <option key={item.id} value={item.id}>
              {item.rotulo}
            </option>
          ))}
        </optgroup>
        <option value="relativo">Data relativa…</option>
        <option value="datas">Entre datas…</option>
      </select>
      {atalho === "relativo" && relativo && (
        <>
          <select
            value={este ? "este" : "ultimos"}
            aria-label="Últimos ou este"
            onChange={(event) => mudarRelativo(event.target.value === "este" ? { n: 1, incluir_atual: true } : { n: Math.max(2, relativo.n) })}
            className={CAMPO}
          >
            <option value="ultimos">Últimos</option>
            <option value="este">Este</option>
          </select>
          {!este && (
            <input
              type="number"
              min={1}
              max={1000}
              value={relativo.n}
              aria-label="Quantidade"
              onChange={(event) => {
                const n = Math.floor(Number(event.target.value));
                if (Number.isFinite(n) && n >= 1 && n <= 1000) mudarRelativo({ n });
              }}
              className={CAMPO + " w-16"}
            />
          )}
          <select value={relativo.unidade} aria-label="Unidade" onChange={(event) => mudarRelativo({ unidade: event.target.value as UnidadeRelativa })} className={CAMPO}>
            {UNIDADES_RELATIVAS.map((item) => (
              <option key={item.value} value={item.value}>
                {este ? item.singular : item.plural}
              </option>
            ))}
          </select>
          {!este && (
            <label className="flex items-center gap-1 text-[11px] text-neutral-600 dark:text-neutral-300">
              <input type="checkbox" checked={relativo.incluir_atual} onChange={(event) => mudarRelativo({ incluir_atual: event.target.checked })} />
              incluir o período atual
            </label>
          )}
        </>
      )}
      {valor.tipo === "absoluto" && (
        <>
          <input type="date" value={valor.de} aria-label="De" onChange={(event) => onChange({ ...valor, de: event.target.value })} className={CAMPO} />
          <span className="text-neutral-400 dark:text-neutral-500">até</span>
          <input type="date" value={valor.ate} aria-label="Até" onChange={(event) => onChange({ ...valor, ate: event.target.value })} className={CAMPO} />
        </>
      )}
    </span>
  );
}

/** Período salvo no painel (resposta do backend: {relativo, de, ate}) -> valor do seletor. */
export function valorDoPeriodo(periodo: { relativo?: unknown; de?: string | null; ate?: string | null } | null | undefined): ValorPeriodo {
  if (periodo && ehPeriodoRelativo(periodo.relativo)) return { tipo: "relativo", relativo: periodo.relativo };
  if (periodo && (periodo.de || periodo.ate)) return { tipo: "absoluto", de: periodo.de ?? "", ate: periodo.ate ?? "" };
  return { tipo: "nenhum" };
}

/** Parâmetros do período escolhido por quem visualiza (lista fechada, validada no backend). */
export function parametrosDoPeriodo(valor: ValorPeriodo): string {
  const parametros = new URLSearchParams();
  if (valor.tipo === "nenhum") parametros.set("periodo_tipo", "nenhum");
  else if (valor.tipo === "absoluto") {
    parametros.set("periodo_tipo", "absoluto");
    if (valor.de) parametros.set("de", valor.de);
    if (valor.ate) parametros.set("ate", valor.ate);
  } else {
    parametros.set("periodo_tipo", "relativo");
    parametros.set("n", String(valor.relativo.n));
    parametros.set("unidade", valor.relativo.unidade);
    parametros.set("incluir_atual", String(valor.relativo.incluir_atual));
  }
  return parametros.toString();
}
