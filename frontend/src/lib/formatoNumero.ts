/**
 * Formatação dos números dos visuais (aba Formatar → Valores), igual no Studio e nos
 * painéis publicados: formato (número, R$, %), casas decimais fixas e sufixo.
 *
 * - casasDecimais definido: sempre essa quantidade de casas (1,40 e não 1,4) e nunca
 *   a forma compacta ("1,2 mil") — o número aparece exato, como no weKnow.
 * - sufixo: texto colado depois do número ("%" em taxa já multiplicada por 100).
 */
export type FormatoNumero = "number" | "currency" | "percent";

export type OpcoesNumero = {
  numberFormat?: FormatoNumero;
  casasDecimais?: number | null;
  sufixo?: string | null;
};

function casasValidas(casas: number | null | undefined): number | undefined {
  return typeof casas === "number" && Number.isFinite(casas) ? Math.max(0, Math.min(6, Math.round(casas))) : undefined;
}

export function opcoesDe(formato: FormatoNumero | OpcoesNumero | null | undefined): OpcoesNumero {
  if (!formato) return {};
  return typeof formato === "string" ? { numberFormat: formato } : formato;
}

export function formatarNumero(valor: unknown, formato?: FormatoNumero | OpcoesNumero | null, compacto = false): string {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return valor == null ? "—" : String(valor);
  const { numberFormat = "number", casasDecimais, sufixo } = opcoesDe(formato);
  const casas = casasValidas(casasDecimais);
  const fixas = casas !== undefined ? { minimumFractionDigits: casas, maximumFractionDigits: casas } : null;
  let texto: string;
  if (numberFormat === "currency") {
    texto = new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      ...(compacto && !fixas ? { notation: "compact", maximumFractionDigits: 1 } : {}),
      ...(fixas ?? {}),
    }).format(valor);
  } else if (numberFormat === "percent") {
    texto = valor.toLocaleString("pt-BR", { style: "percent", ...(fixas ?? { maximumFractionDigits: compacto ? 1 : 2 }) });
  } else if (fixas) {
    texto = valor.toLocaleString("pt-BR", fixas);
  } else if (compacto) {
    texto = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(valor);
  } else {
    texto = valor.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  }
  return sufixo ? texto + sufixo : texto;
}

/** Data ISO ("2026-10-28", "2026-10-28T00:00:00") no formato escolhido; outro texto volta igual. */
export function formatarDataCurta(valor: unknown, formato: "dd/mm" | "dd/mm/aaaa" = "dd/mm/aaaa"): string | null {
  if (typeof valor !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(valor);
  if (!m) return null;
  return formato === "dd/mm" ? `${m[3]}/${m[2]}` : `${m[3]}/${m[2]}/${m[1]}`;
}

/** Formato de uma coluna de Tabela/Planilha (aba Formatar → Valores → "Casas decimais por
 * coluna"). Chave = coluna da prévia. */
export type FormatoColuna = {
  casasDecimais?: number | null;
  sufixo?: string | null;
};

/**
 * Opções de número de uma coluna de Tabela/Planilha. Coluna sem configuração devolve
 * undefined e a tabela formata como antes (até 2 casas, sem completar zeros) — visuais
 * que já existem não mudam. Coluna configurada: formato número pt-BR (vírgula decimal,
 * ponto de milhar), casas fixas e sufixo opcional, nunca compacto.
 */
export function formatoDaColuna(
  formatoColunas: Record<string, FormatoColuna> | null | undefined,
  coluna: string,
): OpcoesNumero | undefined {
  const formato = formatoColunas?.[coluna];
  if (!formato) return undefined;
  const casas = casasValidas(formato.casasDecimais);
  const sufixo = typeof formato.sufixo === "string" && formato.sufixo.trim() ? formato.sufixo : undefined;
  if (casas === undefined && !sufixo) return undefined;
  return { numberFormat: "number", casasDecimais: casas, sufixo };
}
