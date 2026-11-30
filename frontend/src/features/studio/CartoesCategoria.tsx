import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { compararIdentificadores, simNao } from "./campos";
import { familiaDoElemento, tamanhoQueCabe } from "./ajusteTexto";
import { ajustesDe, prepararDados } from "./grafico";
import type { EstiloKpi, VisualizationSettings } from "./types";

/**
 * Visual Cartão com campo em Eixo: um cartão por categoria (um por centro cirúrgico,
 * por convênio…), como os cartões do weKnow — nome da categoria em cima e o número
 * embaixo. Todos vêm da mesma consulta agregada (GROUP BY); nunca só a primeira linha.
 * O Medidor com Eixo usa a mesma ideia: um medidor por categoria.
 */

export type CartaoCategoria = {
  /** Chave estável (rótulo original da categoria). */
  chave: string;
  rotulo: string;
  valor: string;
  /** Valor numérico (medidor: % da meta). */
  numero?: number;
  /** Outras medidas do visual, em linha menor ("Soma de X: 1.234"). */
  extras?: { rotulo: string; valor: string }[];
  /** Cor de fundo do cartão (cor da categoria ou da paleta automática). */
  cor?: string;
  total?: boolean;
  outros?: boolean;
  /** Clique filtra os outros visuais do painel por esta categoria. */
  onClick?: () => void;
  /** Categoria escolhida no filtro cruzado saindo deste visual (fica em destaque). */
  selecionado?: boolean;
  /** Há uma categoria escolhida e não é esta: o cartão esmaece. */
  esmaecido?: boolean;
};

/** Paleta automática dos cartões (mesma família de cores das barras do Studio). */
export const PALETA_CARTOES = ["#1a707e", "#2a78d6", "#4a3aa7", "#eda100", "#e34948", "#e87ba4", "#2e9e6a", "#7a5c3e", "#0f4c81", "#b5179e"];

/** Texto branco ou preto, o que tiver mais contraste com o fundo (luminância WCAG). */
export function corDoTextoSobre(fundo: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(fundo.trim());
  if (!hex) return "#111827";
  const n = parseInt(hex[1], 16);
  const canal = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
  const contrasteBranco = 1.05 / (lum + 0.05);
  const contrastePreto = (lum + 0.05) / 0.05;
  return contrasteBranco >= contrastePreto ? "#ffffff" : "#111827";
}

/** Separador da lista de categorias publicada para a aba Formatar (cores e ordem manual). */
export const SEPARADOR_CATEGORIAS = String.fromCharCode(1);

/** Coluna da prévia como o backend manda (papel: dimensão do Eixo ou medida de Valores). */
export type ColunaPrevia = { key: string; label?: string; tipo?: string | null; papel?: "dimensao" | "medida" | null };

const TIPOS_SO_CATEGORIA = new Set(["identificador", "texto", "texto_longo", "booleano", "data", "data_hora"]);
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Nome legível de um valor de categoria: data ISO vira DD/MM/AAAA, "2026-08" vira
 * ago/26, mês numérico (campo *_month) vira "jan"…, Booleano vira Sim/Não. */
export function rotuloDeCategoria(chave: string, valor: unknown, tipo?: string | null): string {
  if (tipo === "booleano") {
    const sn = simNao(valor);
    if (sn) return sn;
  }
  if (valor === null || valor === undefined || valor === "") return "—";
  const texto = String(valor);
  if (/(_month|_mes)$/i.test(chave) && /^\d{1,2}$/.test(texto) && Number(texto) >= 1 && Number(texto) <= 12) return MESES[Number(texto) - 1];
  const anoMes = /^(\d{4})-(\d{2})$/.exec(texto);
  if (anoMes && Number(anoMes[2]) >= 1 && Number(anoMes[2]) <= 12) return MESES[Number(anoMes[2]) - 1] + "/" + anoMes[1].slice(2);
  const data = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]00:00(?::00(?:\.0+)?)?)?$/.exec(texto);
  if (data) return data[3] + "/" + data[2] + "/" + data[1];
  return texto;
}

export type CartoesDaPrevia = {
  cartoes: CartaoCategoria[];
  /** Rótulo original de cada categoria, na ordem exibida (sem "Outros" e sem "Total"). */
  categorias: string[];
  dimensoes: string[];
  medida: string;
  rodape?: string;
};

/**
 * Cartão / Medidor com campo em Eixo: monta um cartão por linha do GROUP BY (todas as
 * categorias, nunca só a primeira), com a ordem, a quantidade, o "Outros", as cores e o
 * cartão "Total" escolhidos na aba Formatar. Sem dimensão na prévia devolve null — o
 * visual continua o número único de sempre.
 */
export function cartoesDaPrevia({
  colunas,
  linhas,
  total,
  totalLinhas,
  settings,
  formatar,
  onClicar,
  medidor = false,
  selecionada,
}: {
  colunas: ColunaPrevia[];
  linhas: Record<string, unknown>[];
  total?: Record<string, unknown> | null;
  totalLinhas?: number;
  settings: Partial<VisualizationSettings>;
  formatar: (valor: unknown) => string;
  onClicar?: (campo: string, valor: string | number | null, rotulo: string) => void;
  medidor?: boolean;
  /** Valor da categoria escolhida no filtro cruzado saindo deste visual. */
  selecionada?: string | number | null;
}): CartoesDaPrevia | null {
  const numericas = colunas.filter((c) => !TIPOS_SO_CATEGORIA.has(c.tipo ?? "") && linhas.some((linha) => typeof linha[c.key] === "number"));
  const comPapel = colunas.some((c) => c.papel === "dimensao" || c.papel === "medida");
  const dimensoes = (comPapel ? colunas.filter((c) => c.papel === "dimensao") : colunas.filter((c) => !numericas.includes(c))).map((c) => c.key);
  const medidas = comPapel ? colunas.filter((c) => c.papel === "medida") : numericas;
  if (!dimensoes.length || !medidas.length) return null;
  const medida = medidas[0].key;
  const tipoDe = (chave: string) => colunas.find((c) => c.key === chave)?.tipo ?? null;
  const rotuloDe = (chave: string) => colunas.find((c) => c.key === chave)?.label ?? chave;

  const primeira = dimensoes[0];
  const base = tipoDe(primeira) === "identificador" ? [...linhas].sort((a, b) => compararIdentificadores(a[primeira], b[primeira])) : linhas;
  const comCategoria = base.map((linha) => ({
    ...(linha as Record<string, string | number | null>),
    __cat: dimensoes.map((d) => rotuloDeCategoria(d, linha[d], tipoDe(d))).join(" · "),
  }));
  // Nomes como vieram (o "simplificar nomes" das barras cortaria "CENTRO CIRURGICO"
  // de todos os cartões) — só simplifica se a pessoa ligar a opção.
  const ajustes = { ...ajustesDe(settings), simplificarNomes: settings.simplificarNomes === true };
  const dados = prepararDados(comCategoria, "__cat", medidas.map((m) => m.key), "bar", ajustes, (_, valor) => String(valor ?? "—"), settings.ordemManual);

  const kpi = settings.kpi ?? {};
  const automatica = kpi.paletaCartoes === "automatica";
  const temSelecao = selecionada !== undefined && selecionada !== null;
  const cartoes: CartaoCategoria[] = dados.linhas.map((linha, indice) => {
    const original = String(linha.__original);
    const bruto = linha[primeira];
    const valorCategoria = typeof bruto === "number" || typeof bruto === "string" ? bruto : bruto == null ? null : String(bruto);
    return {
      chave: original + "#" + indice,
      rotulo: linha.__rotulo,
      valor: formatar(linha[medida]),
      numero: typeof linha[medida] === "number" ? (linha[medida] as number) : undefined,
      extras: medidas.slice(1).map((m) => ({ rotulo: rotuloDe(m.key), valor: formatar(linha[m.key]) })),
      cor: settings.coresCategorias?.[original] ?? (automatica && !linha.__outros ? PALETA_CARTOES[indice % PALETA_CARTOES.length] : undefined),
      outros: Boolean(linha.__outros),
      selecionado: temSelecao && valorCategoria !== null && String(valorCategoria) === String(selecionada),
      esmaecido: temSelecao && (valorCategoria === null || String(valorCategoria) !== String(selecionada)),
      onClick: onClicar && !linha.__outros && dimensoes.length > 0 ? () => onClicar(primeira, valorCategoria, original) : undefined,
    };
  });
  if (!medidor && kpi.mostrarTotal && total && total[medida] !== undefined) {
    cartoes.unshift({
      chave: "__total",
      rotulo: kpi.rotuloTotal?.trim() || "Total",
      valor: formatar(total[medida]),
      numero: typeof total[medida] === "number" ? (total[medida] as number) : undefined,
      extras: medidas.slice(1).map((m) => ({ rotulo: rotuloDe(m.key), valor: formatar(total[m.key]) })),
      total: true,
    });
  }
  const partes: string[] = [];
  if (totalLinhas && totalLinhas > linhas.length) partes.push("A consulta trouxe " + linhas.length + " de " + totalLinhas + " categorias.");
  else if (dados.omitidas && !dados.linhas.some((l) => l.__outros)) partes.push("Exibindo " + dados.linhas.length + " de " + dados.totalCategorias + " categorias.");
  return {
    cartoes,
    // Todas as categorias (também as que ficaram em "Outros"): a aba Formatar usa para
    // as cores e para a ordem manual.
    categorias: [...new Set(comCategoria.map((linha) => linha.__cat))],
    dimensoes,
    medida,
    rodape: partes.join(" ") || undefined,
  };
}

type Layout = "coluna" | "linha" | "grade";

/** Mede a área do visual (ResizeObserver; o CentBrowser do hospital não tem container queries). */
function useArea() {
  const ref = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ largura: 0, altura: 0 });
  useLayoutEffect(() => {
    const caixa = ref.current;
    if (!caixa) return;
    const medir = () => {
      const { width, height } = caixa.getBoundingClientRect();
      setArea((atual) => (Math.abs(atual.largura - width) < 1 && Math.abs(atual.altura - height) < 1 ? atual : { largura: width, altura: height }));
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(medir);
    observador.observe(caixa);
    return () => observador.disconnect();
  }, []);
  return { ref, ...area };
}

/** Layout automático: coluna em área alta, linha em área larga, grade no resto. */
function layoutAutomatico(largura: number, altura: number, quantidade: number): Layout {
  if (!largura || !altura) return "grade";
  if (largura >= altura * 2.2 && quantidade <= 8) return "linha";
  if (altura >= largura * 1.15) return "coluna";
  return "grade";
}

function colunasDaGrade(largura: number, altura: number, quantidade: number): number {
  if (quantidade <= 1 || !largura) return 1;
  // Procura o número de colunas que deixa os cartões mais "quadrados" (≈ 2:1).
  let melhor = 1;
  let menorErro = Infinity;
  for (let colunas = 1; colunas <= Math.min(quantidade, 8); colunas += 1) {
    const linhas = Math.ceil(quantidade / colunas);
    const proporcao = largura / colunas / Math.max(1, altura / linhas);
    const erro = Math.abs(Math.log(proporcao / 2.2));
    if (erro < menorErro) {
      menorErro = erro;
      melhor = colunas;
    }
  }
  return melhor;
}

export function CartoesPorCategoria({ cartoes, estilo, compacto = false, rodape }: { cartoes: CartaoCategoria[]; estilo?: EstiloKpi; compacto?: boolean; rodape?: string }) {
  const e = estilo ?? {};
  const { ref, largura, altura } = useArea();
  const escolhido = e.layoutCartoes && e.layoutCartoes !== "auto" ? e.layoutCartoes : layoutAutomatico(largura, altura, cartoes.length);
  const gap = 8;
  const colunas = escolhido === "coluna" ? 1 : escolhido === "linha" ? Math.max(1, cartoes.length) : colunasDaGrade(largura, altura, cartoes.length);
  const linhas = Math.max(1, Math.ceil(cartoes.length / colunas));
  // Altura mínima do cartão: abaixo disso aparece rolagem em vez de espremer.
  const alturaMinima = compacto ? 52 : 64;
  const larguraMinima = 110;
  const alturaCartao = Math.max(alturaMinima, altura ? (altura - gap * (linhas - 1)) / linhas : alturaMinima);
  const larguraCartao = Math.max(larguraMinima, largura ? (largura - gap * (colunas - 1)) / colunas : larguraMinima);
  // Valor medido de verdade (não por caractere): "3.116,18" cabe sem corte. A fonte
  // definida à mão em "Formatar visual" é o teto, mas ainda encolhe se não couber.
  const pesoValor = e.negritoValor === false ? 400 : 700;
  const cabe = tamanhoQueCabe({
    textos: cartoes.map((c) => c.valor),
    largura: larguraCartao - 24,
    altura: alturaCartao - 16,
    peso: pesoValor,
    familia: familiaDoElemento(ref.current),
    maximo: e.tamanhoValor && e.tamanhoValor > 0 ? e.tamanhoValor : 64,
    minimo: 10,
    alturaLinha: 1.25,
  });
  const automatico = Math.max(10, Math.min(cabe, Math.round(alturaCartao * 0.42)));
  const tamanhoValor = e.tamanhoValor && e.tamanhoValor > 0 ? cabe : automatico;
  const tamanhoRotulo = e.tamanhoRotulo && e.tamanhoRotulo > 0 ? e.tamanhoRotulo : Math.max(10, Math.min(14, Math.round(tamanhoValor * 0.36)));
  const alinhamento = e.alinhamento ?? "centro";
  const maiusculas = e.maiusculas === true;
  const rotuloAbaixo = e.posicaoRotulo === "abaixo";
  const mostrarRotulo = e.mostrarRotulo !== false;

  const grade: CSSProperties =
    escolhido === "linha"
      ? { display: "grid", gap, gridAutoFlow: "column", gridAutoColumns: "minmax(" + larguraMinima + "px, 1fr)", gridTemplateRows: "minmax(" + alturaMinima + "px, 1fr)" }
      : { display: "grid", gap, gridTemplateColumns: "repeat(" + colunas + ", minmax(0, 1fr))", gridAutoRows: "minmax(" + alturaMinima + "px, 1fr)" };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={ref} className={"min-h-0 flex-1 " + (escolhido === "linha" ? "overflow-x-auto overflow-y-hidden" : "overflow-y-auto overflow-x-hidden")} style={{ ...grade, alignContent: "stretch" }}>
        {cartoes.map((cartao) => {
          const fundo = cartao.cor;
          const texto = fundo ? corDoTextoSobre(fundo) : undefined;
          const corRotulo = e.corRotulo ?? texto;
          const corValor = e.corValor ?? texto;
          const conteudo = (
            <>
              {mostrarRotulo && !rotuloAbaixo && <Rotulo texto={cartao.rotulo} tamanho={tamanhoRotulo} cor={corRotulo} maiusculas={maiusculas} destaque={cartao.total} />}
              <p
                className={"max-w-full overflow-hidden whitespace-nowrap leading-tight tracking-tight tabular-nums " + (corValor ? "" : "text-neutral-900 dark:text-neutral-100")}
                style={{ fontSize: tamanhoValor, color: corValor, fontWeight: pesoValor }}
                title={cartao.valor}
              >
                {cartao.valor}
              </p>
              {mostrarRotulo && rotuloAbaixo && <Rotulo texto={cartao.rotulo} tamanho={tamanhoRotulo} cor={corRotulo} maiusculas={maiusculas} destaque={cartao.total} />}
              {cartao.extras?.map((extra) => (
                <p key={extra.rotulo} className={"max-w-full truncate text-[11px] " + (texto ? "" : "text-neutral-500 dark:text-neutral-400")} style={{ color: texto, opacity: texto ? 0.85 : undefined }} title={extra.rotulo + ": " + extra.valor}>
                  {extra.rotulo}: <b className="tabular-nums">{extra.valor}</b>
                </p>
              ))}
            </>
          );
          const classe =
            "flex min-h-0 min-w-0 flex-col justify-center gap-0.5 overflow-hidden rounded-lg px-3 py-2 " +
            (fundo ? "" : cartao.total ? "border-2 border-bp-primary/50 bg-bp-primary-muted" : "border border-neutral-200 bg-gradient-to-br from-bp-primary-muted to-white dark:border-neutral-700 dark:to-neutral-900") +
            (cartao.onClick ? " cursor-pointer transition hover:ring-2 hover:ring-bp-primary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-bp-primary" : "") +
            (cartao.selecionado ? " ring-2 ring-bp-primary ring-offset-2 shadow-md dark:ring-offset-neutral-900" : "");
          const estiloCartao: CSSProperties = {
            backgroundColor: fundo,
            opacity: cartao.esmaecido ? 0.35 : 1,
            transition: "opacity 150ms ease",
            alignItems: alinhamento === "esquerda" ? "flex-start" : alinhamento === "direita" ? "flex-end" : "center",
            textAlign: alinhamento === "esquerda" ? "left" : alinhamento === "direita" ? "right" : "center",
          };
          return cartao.onClick ? (
            <button key={cartao.chave} type="button" onClick={cartao.onClick} className={classe} style={estiloCartao} title={"Filtrar o painel por " + cartao.rotulo}>
              {conteudo}
            </button>
          ) : (
            <div key={cartao.chave} className={classe} style={estiloCartao}>
              {conteudo}
            </div>
          );
        })}
      </div>
      {rodape && <p className="shrink-0 pt-1 text-center text-[10px] text-neutral-500 dark:text-neutral-400">{rodape}</p>}
    </div>
  );
}

function Rotulo({ texto, tamanho, cor, maiusculas, destaque }: { texto: string; tamanho: number; cor?: string; maiusculas: boolean; destaque?: boolean }) {
  return (
    <p
      className={"max-w-full truncate leading-tight " + (cor ? "" : destaque ? "text-bp-primary" : "text-neutral-600 dark:text-neutral-300")}
      style={{ fontSize: tamanho, color: cor, fontWeight: destaque ? 700 : 600, textTransform: maiusculas ? "uppercase" : "none", letterSpacing: maiusculas ? "0.08em" : undefined }}
      title={texto}
    >
      {texto}
    </p>
  );
}

/** Medidor com Eixo: um medidor (meia-lua) por categoria, com o % da meta. */
export function MedidoresPorCategoria({
  cartoes,
  meta,
  corPadrao,
  corTrilha,
  compacto = false,
  rodape,
}: {
  cartoes: CartaoCategoria[];
  meta?: number;
  corPadrao: string;
  corTrilha: string;
  compacto?: boolean;
  rodape?: string;
}) {
  const { ref, largura, altura } = useArea();
  const colunas = colunasDaGrade(largura, altura, cartoes.length);
  const circunferencia = 251.2; // π × 80
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={ref}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
        style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(" + colunas + ", minmax(0, 1fr))", gridAutoRows: "minmax(" + (compacto ? 84 : 110) + "px, 1fr)" }}
      >
        {cartoes.map((cartao) => {
          const pct = meta && typeof cartao.numero === "number" ? Math.max(0, Math.min(1, cartao.numero / meta)) : null;
          const conteudo = (
            <>
              <p className="max-w-full truncate text-[11px] font-semibold text-neutral-600 dark:text-neutral-300" title={cartao.rotulo}>
                {cartao.rotulo}
              </p>
              <svg viewBox="0 0 200 110" className="min-h-0 w-full max-w-[160px] flex-1">
                <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke={corTrilha} strokeWidth={14} strokeLinecap="round" />
                {pct !== null && (
                  <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke={cartao.cor ?? corPadrao} strokeWidth={14} strokeLinecap="round" strokeDasharray={pct * circunferencia + " " + circunferencia} />
                )}
              </svg>
              <p className="-mt-1 text-sm font-bold tabular-nums text-neutral-900 dark:text-neutral-100" title={cartao.valor}>
                {pct !== null ? Math.round(pct * 100) + "% · " + cartao.valor : cartao.valor}
              </p>
            </>
          );
          const classe = "flex min-h-0 min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg border border-neutral-200 p-1.5 dark:border-neutral-700" + (cartao.onClick ? " cursor-pointer hover:ring-2 hover:ring-bp-primary/50" : "");
          return cartao.onClick ? (
            <button key={cartao.chave} type="button" onClick={cartao.onClick} className={classe} title={"Filtrar o painel por " + cartao.rotulo}>
              {conteudo}
            </button>
          ) : (
            <div key={cartao.chave} className={classe}>
              {conteudo}
            </div>
          );
        })}
      </div>
      {rodape && <p className="shrink-0 pt-1 text-center text-[10px] text-neutral-500 dark:text-neutral-400">{rodape}</p>}
    </div>
  );
}
