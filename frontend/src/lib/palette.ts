// Tipagem explícita (em vez de só `as const`) pra CORES e CORES_ESCURO poderem
// compartilhar o mesmo formato com valores `string` — ver useChartColors.ts, que
// mescla as duas num objeto só e precisa que os campos não fiquem presos ao
// literal exato de cada tema.
export type PaletaCores = {
  status: { good: string; warning: string; serious: string; critical: string };
  sequencial1: string;
  categorica: readonly string[];
  ink: { primary: string; secondary: string; muted: string };
  gridline: string;
  baseline: string;
  surface: string;
  cursorTint: string;
};

// Paleta validada da skill dataviz — ver docs/ARQUITETURA.md sobre design system.
export const CORES: PaletaCores = {
  status: {
    good: "#0ca30c",
    warning: "#fab219",
    serious: "#ec835a",
    critical: "#d03b3b",
  },
  sequencial1: "#1a707e",
  // Paleta categórica — cada cor identifica uma série/dimensão (convênio, setor...),
  // nunca reaproveitada com o sentido de status. Máx. 6-7 cores carregando significado
  // ao mesmo tempo (recomendação da auditoria de dashboards, set/2026) — acima disso,
  // agrupar em "Outros" ou usar small multiples em vez de espremer mais cores aqui.
  // O primeiro tom é o teal de marca já usado em --color-bp-primary (index.css); os
  // demais seguem a paleta sugerida na auditoria.
  categorica: [
    "#1a707e", // 1 · Teal BP (marca)
    "#2a78d6", // 2 · Azul
    "#eb6834", // 3 · Laranja
    "#eda100", // 4 · Âmbar
    "#4a3aa7", // 5 · Violeta
    "#e87ba4", // 6 · Magenta
    "#008300", // 7 · Verde vivo
    "#e34948", // 8 · Vermelho
  ],
  ink: {
    primary: "#0b0b0b",
    secondary: "#2b2a27",
    muted: "#5a5955",
  },
  gridline: "#e1e0d9",
  baseline: "#c3c2b7",
  surface: "#fcfcfb",
  // Tingimento do cursor do Tooltip do Recharts ao passar o mouse/clicar numa
  // barra — precisa ser claro sobre fundo escuro, não o mesmo tom escuro usado
  // no claro (ver useChartColors.ts).
  cursorTint: "rgba(11, 11, 11, 0.04)",
};

/** Contraparte de CORES.ink/gridline/baseline/surface/cursorTint pro modo escuro —
 * só os tons "neutros" (moldura do gráfico) mudam entre temas; as cores de status e
 * a paleta categórica (dado em si) ficam as mesmas nos dois temas, já que foram
 * auditadas pra contraste e permanecem legíveis em fundo escuro (ver auditoria de
 * dashboards, set/2026). Usar via useChartColors.ts, nunca direto. */
export const CORES_ESCURO: Pick<PaletaCores, "ink" | "gridline" | "baseline" | "surface" | "cursorTint"> = {
  ink: {
    primary: "#f0efe9",
    secondary: "#c9c7c0",
    muted: "#8f8d86",
  },
  gridline: "#33383d",
  baseline: "#4a4f54",
  surface: "#1a1d21",
  cursorTint: "rgba(255, 255, 255, 0.06)",
};

// Faixas de dias são escala ordinal de severidade, não dimensão categórica: cada bucket
// usa a cor de status correspondente (ver CORES.status), então "quanto mais vermelho,
// pior" vale igual no gráfico, no chip da tabela e no filtro. As chaves vêm do backend
// (bucket_de / bucket_tramite_de) — mudar lá exige mudar aqui.

/** Faixa de dias de conta retida (faturamento) → cor de status. */
export const BUCKET_COR: Record<string, string> = {
  "0-30": CORES.status.good,
  "31-60": CORES.status.warning,
  "61-90": CORES.status.serious,
  "90+": CORES.status.critical,
};

/** Faixa de dias de prontuário parado (trâmites) → cor de status. São 3 faixas, não 4:
 * o backend junta 31-90 num bucket só, que fica no amarelo de atenção. */
export const BUCKET_TRAMITE_COR: Record<string, string> = {
  "0-30": CORES.status.good,
  "31-90": CORES.status.warning,
  "90+": CORES.status.critical,
};

/** Cor categórica cíclica pelo índice — usar para identificar itens de uma mesma
 * dimensão de forma consistente DENTRO de um mesmo gráfico (posições vizinhas nunca
 * repetem cor). Não é estável entre gráficos/telas — pra isso, ver `corPorIdentidade`. */
export function corCategorica(indice: number): string {
  const paleta = CORES.categorica;
  return paleta[indice % paleta.length];
}

/** Cor estável por identidade, não por posição num ranking — o mesmo convênio cai
 * sempre na mesma cor em qualquer gráfico/tela, mesmo que o "top 8" mude com o filtro
 * ou o tempo (ver auditoria de dashboards: reconhecer pela cor sem ler o rótulo). */
export function corPorIdentidade(id: string | number): string {
  const texto = String(id);
  let hash = 0;
  for (let i = 0; i < texto.length; i++) {
    hash = (hash * 31 + texto.charCodeAt(i)) | 0;
  }
  return corCategorica(Math.abs(hash));
}

/** Opacidade de uma barra/fatia quando existe uma seleção de cross-filter ativa no
 * painel: o item selecionado fica 100%, os demais ficam esmaecidos (nunca escondidos —
 * ver seção 4.1/3 da auditoria: "destacar, não sumir"). */
export function opacidadeCrossFilter(valor: string | number, selecionado: string | number | null): number {
  if (selecionado === null) return 1;
  return String(valor) === String(selecionado) ? 1 : 0.35;
}

/** Contorno pra destacar uma barra clicável no hover — sozinho, o cursor:pointer do
 * Recharts não é visível o bastante, e o cursor cinza do Tooltip ilumina a faixa
 * inteira da categoria, não a barra individual (ver auditoria de dashboards). */
export function contornoHover(ativo: boolean): { stroke: string; strokeWidth: number } {
  return ativo ? { stroke: CORES.ink.primary, strokeWidth: 1.5 } : { stroke: "none", strokeWidth: 0 };
}