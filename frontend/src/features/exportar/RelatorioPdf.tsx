import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FileDown, LoaderCircle, X } from "lucide-react";

import { apiFetch } from "@/lib/api";
import { ThemeContext } from "@/app/useTheme";
import { formatarDataCurta, formatarNumero, formatoDaColuna } from "@/lib/formatoNumero";
import { PublicTileBody, type ControlePainel, type PublicTile } from "@/features/public/PublicDashboardPage";
import type { RegraCorPlanilha } from "@/features/studio/types";
import { textoDosFiltros } from "@/features/exportar/filtrosTexto";

/**
 * Relatório do painel em PDF: todas as abas, com os gráficos reais e os filtros da tela, em
 * páginas A4 paisagem. Abre uma pré-visualização e imprime com "Salvar como PDF" — o PDF sai
 * vetorial (texto selecionável, gráficos nítidos) e sem dependência nova no servidor.
 *
 * A página tem a largura útil do A4 paisagem (281 mm ≈ 1062 px a 96 dpi), assim o que se vê
 * na prévia é exatamente o que sai no papel. Cards de gráfico não quebram entre páginas;
 * tabelas saem com todas as linhas e repetem o cabeçalho a cada página.
 */
const LARGURA = 1062;
const MARGEM = 28; // px-7 de cada lado
const CONTEUDO = LARGURA - 2 * MARGEM;
const ESPACO = 10;
const TEAL = "#1a707e";
const LIMITE_LINHAS = 300;
const KPI_POR_LINHA = 6;
const ALTURA_KPI = 70;
const ALTURA_GRAFICO = 220;
const ALTURA_MAXIMA = 600;

/** Diagramação própria do papel (não copia a grade da tela, que é para monitor): números numa
 * faixa de cartões iguais, gráficos dois a dois com a mesma altura, gráfico largo (linha do tempo)
 * e tabela na largura toda. A ordem é a do painel (de cima para baixo, da esquerda para a direita). */
type Bloco = { tipo: "kpis" | "graficos" | "tabela"; tiles: PublicTile[] };

const ehTabela = (tile: PublicTile) => tile.visualization?.type === "planilha" || tile.visualization?.type === "table";
const ehNumero = (tile: PublicTile) => ["kpi", "gauge", "progress"].includes(tile.visualization?.type ?? "");
/** Gráfico que precisa da largura toda: linha do tempo larga no painel ou colunas com muitas categorias. */
function ehLargo(tile: PublicTile): boolean {
  const v = tile.visualization;
  if (v?.type === "line") return (tile.w ?? 12) >= 9;
  if (v?.type === "bar" && v.orientation !== "horizontal") return (tile.preview?.rows.length ?? 0) > 12;
  return false;
}

/** Cada aba no papel: primeiro os números (faixas equilibradas: 8 viram 4 + 4, não 6 + 2), depois os
 * gráficos dois a dois (os largos sozinhos, na ordem em que aparecem), por fim as tabelas. */
function blocosDaSecao(tiles: PublicTile[]): Bloco[] {
  const ordenados = [...tiles].sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0));
  const blocos: Bloco[] = [];
  const kpis = ordenados.filter(ehNumero);
  const linhas = Math.ceil(kpis.length / KPI_POR_LINHA);
  const porLinha = Math.ceil(kpis.length / Math.max(1, linhas));
  for (let i = 0; i < kpis.length; i += porLinha) blocos.push({ tipo: "kpis", tiles: kpis.slice(i, i + porLinha) });
  let par: PublicTile[] = [];
  for (const tile of ordenados.filter((item) => !ehNumero(item) && !ehTabela(item))) {
    if (ehLargo(tile)) {
      blocos.push({ tipo: "graficos", tiles: [tile] });
      continue;
    }
    par.push(tile);
    if (par.length === 2) {
      blocos.push({ tipo: "graficos", tiles: par });
      par = [];
    }
  }
  if (par.length) blocos.push({ tipo: "graficos", tiles: par });
  for (const tile of ordenados.filter(ehTabela)) blocos.push({ tipo: "tabela", tiles: [tile] });
  return blocos;
}

/** Período, filtros da barra e regra fixa do indicador, em texto — o que está sendo contado. */
function parametrosDoCard(tile: PublicTile): { periodo: string | null; filtros: string[]; regras: string[]; ignora: string[] } {
  return { periodo: tile.periodo_aplicado ?? null, filtros: tile.filtros_aplicados ?? [], regras: tile.regras_indicador ?? [], ignora: tile.ignora ?? [] };
}

const chaveParametros = (tile: PublicTile) => JSON.stringify(parametrosDoCard(tile));

function Parametros({ tile, centro = false }: { tile: PublicTile; centro?: boolean }) {
  const { periodo, filtros, regras, ignora } = parametrosDoCard(tile);
  const partes: ReactNode[] = [];
  partes.push(
    <span key="p">
      <b className="font-semibold text-neutral-600">Período:</b> {periodo ?? "sem filtro de data do painel"}
    </span>,
  );
  if (filtros.length)
    partes.push(
      <span key="f">
        <b className="font-semibold text-neutral-600">Filtros:</b> {filtros.join(" · ")}
      </span>,
    );
  if (regras.length)
    partes.push(
      <span key="r">
        <b className="font-semibold text-neutral-600">Regra do indicador:</b> {regras.join(" · ")}
      </span>,
    );
  if (ignora.length)
    partes.push(
      <span key="i">
        <b className="font-semibold text-neutral-600">Não usa:</b> {ignora.join(", ")}
      </span>,
    );
  return <p className={`flex flex-wrap gap-x-2.5 gap-y-0.5 text-[8.5px] leading-snug text-neutral-500 ${centro ? "justify-center text-center" : ""}`}>{partes}</p>;
}

function corDaRegra(regras: RegraCorPlanilha[] | undefined, chave: string, valor: unknown): { cor: string; linha: boolean } | null {
  for (const regra of regras ?? []) {
    if (regra.coluna !== chave) continue;
    const linha = regra.aplicar !== "celula";
    if (regra.valores && valor != null && regra.valores[String(valor)]) return { cor: regra.valores[String(valor)], linha };
    if (regra.faixas && typeof valor === "number") {
      const faixa = regra.faixas.find((item) => item.ate === undefined || item.ate === null || valor <= item.ate);
      if (faixa) return { cor: faixa.cor, linha };
    }
  }
  return null;
}

function textoSobre(cor: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(cor.trim());
  if (!m) return "#111";
  const [r, g, b] = [m[1], m[2], m[3]].map((parte) => parseInt(parte, 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "#111" : "#fff";
}

/** Tabela completa (todas as linhas), com as cores da planilha e cabeçalho que se repete por página. */
function TabelaDoRelatorio({ tile }: { tile: PublicTile }) {
  const preview = tile.preview;
  if (tile.preview_error) return <p className="text-xs text-red-600">{tile.preview_error}</p>;
  if (!preview || !preview.rows.length) return <p className="text-xs text-neutral-500">Sem dados para os filtros escolhidos.</p>;
  const regras = tile.visualization.planilha?.regrasCor;
  // PDF é para ler: até LIMITE_LINHAS por tabela; a lista completa sai no Excel do visual.
  const linhas = preview.rows.slice(0, LIMITE_LINHAS);
  const totalLinhas = Math.max(preview.rows.length, preview.total_rows ?? 0);
  const formatar = (chave: string, valor: unknown) => {
    const coluna = preview.columns.find((c) => c.key === chave);
    if (valor === null || valor === undefined || valor === "") return "—";
    if (coluna?.tipo === "texto" || coluna?.tipo === "texto_longo" || coluna?.tipo === "identificador") return String(valor);
    if (typeof valor === "number") return formatarNumero(valor, formatoDaColuna(tile.visualization.formatoColunas, chave) ?? tile.visualization);
    return formatarDataCurta(valor, tile.visualization.planilha?.formatoData) ?? String(valor);
  };
  // Mais de 14 colunas não cabem legíveis num A4: a tabela sai em blocos de colunas de tamanho
  // parecido, cada um repetindo a 1ª coluna (quem é a linha). O Excel continua com tudo numa planilha só.
  const [chave, ...resto] = preview.columns;
  const quantos = preview.columns.length > 14 ? Math.ceil(resto.length / 11) : 1;
  const POR_BLOCO = Math.ceil(resto.length / quantos);
  const blocos = quantos > 1 ? Array.from({ length: quantos }, (_, i) => [chave, ...resto.slice(i * POR_BLOCO, (i + 1) * POR_BLOCO)]) : [preview.columns];
  return (
    <div className="flex flex-col gap-4">
      {blocos.map((colunas, indiceBloco) => (
        <div key={indiceBloco}>
          {blocos.length > 1 && (
            <p className="mb-1 text-[9px] font-semibold text-neutral-500" style={{ breakAfter: "avoid" }}>
              Colunas {indiceBloco === 0 ? 1 : indiceBloco * POR_BLOCO + 2}–{Math.min(preview.columns.length, (indiceBloco + 1) * POR_BLOCO + 1)} de {preview.columns.length}
              {indiceBloco > 0 && ` (repete “${chave.label}”)`}
            </p>
          )}
          <AjustarLargura>
            <table className="w-full border-collapse text-[9px] leading-tight" style={{ tableLayout: "auto" }}>
              <thead style={{ display: "table-header-group" }}>
                <tr>
                  {colunas.map((coluna) => (
                    <th key={coluna.key} className="border-b-2 px-1.5 py-1 text-left font-bold text-white" style={{ background: TEAL, borderColor: "#33b24a" }}>
                      {coluna.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((linha, indice) => {
                  const deLinha = preview.columns.map((c) => corDaRegra(regras, c.key, linha[c.key])).find((item) => item?.linha);
                  return (
                    <tr key={indice} style={{ breakInside: "avoid", background: deLinha ? deLinha.cor + "22" : indice % 2 ? "#f6f8f8" : "#fff" }}>
                      {colunas.map((coluna) => {
                        const regra = corDaRegra(regras, coluna.key, linha[coluna.key]);
                        const estilo: CSSProperties = regra && !regra.linha ? { background: regra.cor, color: textoSobre(regra.cor), fontWeight: 700, textAlign: "center" } : {};
                        const texto = formatar(coluna.key, linha[coluna.key]);
                        return (
                          <td key={coluna.key} className="border-b border-neutral-200 px-1.5 py-[3px] align-top text-neutral-800" style={estilo}>
                            {/* Texto longo (OPME, exames, diagnóstico) cresce para baixo, não para o lado. */}
                            {texto.length > 32 ? <div style={{ maxWidth: 230, minWidth: 110 }}>{texto}</div> : texto}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </AjustarLargura>
        </div>
      ))}
      {totalLinhas > linhas.length && (
        <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[9px] text-amber-800">
          Mostrando as primeiras {linhas.length} de {totalLinhas.toLocaleString("pt-BR")} linhas. A lista completa está no botão “Excel” deste visual, no painel.
        </p>
      )}
    </div>
  );
}

/** Tabela mais larga que a página (muitas colunas): reduz proporcionalmente com `zoom`, que
 * (ao contrário de transform) muda o layout — a tabela cabe sem cortar palavras e o Chrome
 * não precisa encolher o relatório inteiro. */
function AjustarLargura({ children }: { children: ReactNode }) {
  const caixa = useRef<HTMLDivElement>(null);
  const interno = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    const tabela = interno.current?.querySelector("table");
    if (!caixa.current || !tabela) return;
    // Medidas na tela (já com o zoom): se a tabela passa da caixa, reduz na proporção; repete até estabilizar.
    const disponivel = caixa.current.getBoundingClientRect().width;
    const ocupado = tabela.getBoundingClientRect().width;
    if (ocupado > disponivel + 1 && zoom > 0.5) setZoom(Math.max(0.5, zoom * (disponivel / ocupado)));
  }, [zoom, children]);
  return (
    <div ref={caixa} className="w-full overflow-hidden">
      <div ref={interno} style={{ zoom, width: `${100 / zoom}%` } as CSSProperties}>
        {children}
      </div>
    </div>
  );
}

/** Card de número no PDF: o título completo vai em cima (quebrando linha) e o rótulo interno, que
 * cortaria no card estreito, sai — o número ganha o espaço. */
function paraPdf(tile: PublicTile): PublicTile {
  if (tile.visualization?.type !== "kpi") return tile;
  return { ...tile, visualization: { ...tile.visualization, kpi: { ...(tile.visualization.kpi ?? {}), mostrarRotulo: false } } };
}

/** Altura do gráfico no papel. Barras deitadas crescem com o número de categorias e com o tamanho
 * dos nomes (nome longo quebra em 2-3 linhas e precisa de mais espaço por barra para não encavalar). */
function alturaDoGrafico(tile: PublicTile, largo: boolean): number {
  const v = tile.visualization;
  const base = largo ? 220 : ALTURA_GRAFICO;
  if (v?.type !== "bar" || v.orientation !== "horizontal" || !tile.preview?.rows.length) return base;
  const chave = tile.preview.columns[0]?.key;
  const categorias = Math.min(tile.preview.rows.length, v.limite && v.limite > 0 ? v.limite + 1 : tile.preview.rows.length);
  const maior = Math.max(...tile.preview.rows.slice(0, categorias).map((linha) => String(chave ? linha[chave] ?? "" : "").length));
  const porBarra = maior <= 22 ? 30 : maior <= 44 ? 44 : 58;
  // Nunca mais alto que a área útil do A4 deitado (≈ 700 px): senão o Chrome corta o gráfico entre páginas.
  return Math.min(ALTURA_MAXIMA, Math.max(120, categorias * porBarra + 50));
}

function Cartao({ tile, children, alturaCorpo, numero = false }: { tile: PublicTile; children: ReactNode; alturaCorpo: number; numero?: boolean }) {
  // Título oculto no Studio: não repete no PDF — exceto no card de número, em que o título substitui o rótulo interno.
  const titulo = numero || (tile.estilo as { titulo?: { visivel?: boolean } } | undefined)?.titulo?.visivel !== false;
  return (
    <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white p-2.5">
      {titulo && <h3 className={`shrink-0 font-semibold text-neutral-900 ${numero ? "min-h-[26px] text-center text-[10.5px] leading-tight" : "text-[11px]"}`}>{tile.title}</h3>}
      {!numero && (
        <div className="mb-1 mt-0.5 shrink-0">
          <Parametros tile={tile} />
        </div>
      )}
      <div className="min-h-0 shrink-0" style={{ height: alturaCorpo }}>
        {children}
      </div>
    </article>
  );
}

export function RelatorioPdf({ controle, codigo, onFechar }: { controle: ControlePainel; codigo?: string; onFechar: () => void }) {
  const dashboard = controle.query.data;
  const [tiles, setTiles] = useState<Record<string, PublicTile>>({});
  const [erros, setErros] = useState(0);
  const total = dashboard?.tiles.length ?? 0;
  const prontos = Object.keys(tiles).length;
  const carregado = total > 0 && prontos + erros >= total;
  const geradoEm = useMemo(() => new Date(), []);

  // Relatório sempre claro (impressão), mesmo com o tema escuro ligado.
  useEffect(() => {
    const raiz = document.documentElement;
    const estavaEscuro = raiz.classList.contains("dark");
    raiz.classList.remove("dark");
    raiz.classList.add("imprimindo-relatorio");
    const tituloAntes = document.title;
    if (dashboard) document.title = `${dashboard.name}${codigo ? " #" + codigo : ""} - ${geradoEm.toLocaleDateString("pt-BR").replace(/\//g, "-")}`;
    return () => {
      raiz.classList.remove("imprimindo-relatorio");
      if (estavaEscuro) raiz.classList.add("dark");
      document.title = tituloAntes;
    };
  }, [dashboard, codigo, geradoEm]);

  // Busca os dados de todos os visuais (todas as abas), 4 de cada vez.
  useEffect(() => {
    if (!dashboard || !controle.base) return;
    let cancelado = false;
    const fila = [...dashboard.tiles];
    const trabalhar = async () => {
      while (fila.length && !cancelado) {
        const tile = fila.shift()!;
        try {
          const dados = tile.pendente
            ? await apiFetch<PublicTile>(`${controle.base}/visual/${encodeURIComponent(tile.id)}`, { method: "POST", body: JSON.stringify({ ...controle.corpo, forcar: false }) })
            : tile;
          if (!cancelado) setTiles((atual) => ({ ...atual, [tile.id]: { ...tile, ...dados, pendente: false } }));
        } catch {
          if (!cancelado) setErros((n) => n + 1);
        }
      }
    };
    void Promise.all([trabalhar(), trabalhar(), trabalhar(), trabalhar()]);
    return () => {
      cancelado = true;
    };
    // corpo muda de identidade a cada render; a chave real são as escolhas
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboard, controle.base, JSON.stringify(controle.corpo)]);

  useEffect(() => {
    const aoTecla = (evento: KeyboardEvent) => evento.key === "Escape" && onFechar();
    window.addEventListener("keydown", aoTecla);
    return () => window.removeEventListener("keydown", aoTecla);
  }, [onFechar]);

  if (!dashboard) return null;
  const secoes = dashboard.secoes?.length ? dashboard.secoes : ["Geral"];
  const filtros = textoDosFiltros(dashboard.filtros, controle.historico.extras, controle.cruzado);
  const temaClaro = { theme: "light" as const, resolvedTheme: "light" as const, definirTema: () => undefined };

  const conteudo = (
    <div id="relatorio-pdf-raiz" className="fixed inset-0 z-[300] overflow-auto bg-neutral-300/80 backdrop-blur-sm print:static print:overflow-visible print:bg-white">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-neutral-200 bg-white px-5 py-3 shadow-sm print:hidden">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-neutral-900">Exportar PDF · {dashboard.name}</p>
          <p className="text-xs text-neutral-500">
            {carregado ? "Pronto. Na janela de impressão, escolha “Salvar como PDF”, papel A4 e orientação paisagem." : `Carregando os visuais… ${prontos} de ${total}`}
            {erros > 0 && ` · ${erros} visual(is) não carregaram`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => window.print()} disabled={!carregado} className="flex items-center gap-2 rounded-lg bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50">
            {carregado ? <FileDown className="size-4" /> : <LoaderCircle className="size-4 animate-spin" />}
            Salvar PDF
          </button>
          <button type="button" onClick={onFechar} className="flex items-center gap-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm font-semibold text-neutral-700 hover:border-neutral-400">
            <X className="size-4" /> Fechar
          </button>
        </div>
      </div>

      <ThemeContext.Provider value={temaClaro}>
        <div id="relatorio-pdf" className="mx-auto my-6 bg-white p-0 text-neutral-900 shadow-xl print:my-0 print:shadow-none" style={{ width: LARGURA }}>
          {/* Capa/cabeçalho */}
          <header className="relative overflow-hidden rounded-b-xl px-7 pb-5 pt-6 text-white" style={{ background: `linear-gradient(120deg, ${TEAL} 0%, #145c68 62%, #237a34 100%)` }}>
            <div className="flex items-start justify-between gap-6">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/75">BP Data Studio · Relatório do painel</p>
                <h1 className="mt-1 text-[26px] font-bold leading-tight">{dashboard.name}</h1>
                {codigo && <p className="mt-0.5 font-mono text-xs text-white/70">Painel #{codigo}</p>}
              </div>
              <div className="shrink-0 rounded-lg bg-white px-3 py-2">
                <img src="/bp-logo.png" alt="BP" className="h-9 w-auto" />
              </div>
            </div>
            {dashboard.description && <p className="mt-3 max-w-[900px] text-[10.5px] leading-snug text-white/85">{dashboard.description.length > 700 ? dashboard.description.slice(0, 700) + "…" : dashboard.description}</p>}
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-[10px] text-white/90">
              <span>
                <b>Gerado em:</b> {geradoEm.toLocaleDateString("pt-BR")} às {geradoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
              </span>
              <span>
                <b>Abas:</b> {secoes.join(" · ")}
              </span>
            </div>
          </header>
          <section className="mx-7 mt-4 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Filtros aplicados</p>
            {filtros.length ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {filtros.map((texto) => (
                  <span key={texto} className="rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[10px] font-medium text-teal-900">
                    {texto}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-[10px] text-neutral-600">Nenhum filtro além do padrão do painel.</p>
            )}
          </section>

          {secoes.map((secao, indiceSecao) => {
            const daSecao = dashboard.tiles.filter((tile) => (tile.section || "Geral") === secao).map((tile) => tiles[tile.id] ?? tile);
            if (!daSecao.length) return null;
            return (
              <section key={secao} className="px-7 pb-4" style={indiceSecao > 0 ? { breakBefore: "page" } : undefined}>
                <div className="mb-3 mt-5 flex items-center gap-3 print:mt-2">
                  <span className="h-6 w-1.5 rounded-full" style={{ background: "#33b24a" }} />
                  <h2 className="text-lg font-bold" style={{ color: TEAL }}>
                    {secao}
                  </h2>
                  <span className="h-px flex-1 bg-neutral-200" />
                </div>
                <div className="flow-root [&>*+*]:mt-[10px]">
                  {blocosDaSecao(daSecao).map((bloco, indice) => {
                    if (bloco.tipo === "tabela") {
                      const tile = bloco.tiles[0];
                      return (
                        <article key={indice} className="block rounded-lg border border-neutral-200 bg-white p-2.5" style={{ breakInside: "auto", width: CONTEUDO }}>
                          <div style={{ breakAfter: "avoid" }}>
                            <h3 className="text-[11px] font-semibold text-neutral-900">{tile.title}</h3>
                            <div className="mb-1.5 mt-0.5">
                              <Parametros tile={tile} />
                            </div>
                          </div>
                          {tiles[tile.id] ? <TabelaDoRelatorio tile={tile} /> : <Carregando />}
                        </article>
                      );
                    }
                    if (bloco.tipo === "kpis") {
                      // Mesmos parâmetros em todos os números da faixa: aparece uma vez, embaixo; senão, em cada cartão.
                      const iguais = bloco.tiles.every((tile) => chaveParametros(tile) === chaveParametros(bloco.tiles[0]));
                      return (
                        <div key={indice} style={{ display: "block", breakInside: "avoid", pageBreakInside: "avoid" }}>
                          <div className="grid" style={{ gridTemplateColumns: `repeat(${bloco.tiles.length}, minmax(0, 1fr))`, gap: ESPACO, width: CONTEUDO }}>
                            {bloco.tiles.map((tile) => (
                              <div key={tile.id} className="flex min-w-0 flex-col">
                                <Cartao tile={tile} alturaCorpo={ALTURA_KPI} numero>
                                  {tiles[tile.id] ? <PublicTileBody tile={paraPdf(tile)} fill /> : <Carregando />}
                                </Cartao>
                                {!iguais && (
                                  <div className="mt-1 px-1">
                                    <Parametros tile={tile} centro />
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                          {iguais && (
                            <div className="mt-1 px-1">
                              <Parametros tile={bloco.tiles[0]} />
                            </div>
                          )}
                        </div>
                      );
                    }
                    const largo = bloco.tiles.length === 1;
                    const altura = Math.max(...bloco.tiles.map((tile) => alturaDoGrafico(tile, largo)));
                    // Bloco comum (não grid) com break-inside: o Chrome nem sempre respeita "avoid" num container grid.
                    return (
                      <div key={indice} style={{ display: "block", breakInside: "avoid", pageBreakInside: "avoid" }}>
                        <div className="grid" style={{ gridTemplateColumns: largo ? "minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))", gap: ESPACO, width: CONTEUDO }}>
                          {bloco.tiles.map((tile) => (
                            <Cartao key={tile.id} tile={tile} alturaCorpo={altura}>
                              {tiles[tile.id] ? <PublicTileBody tile={paraPdf(tile)} fill /> : <Carregando />}
                            </Cartao>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
          <footer className="mx-7 mt-2 border-t border-neutral-200 py-3 text-[9px] text-neutral-500">
            BP Data Studio · Beneficente Portuguesa do Pará · dados do momento da geração, conforme os filtros acima. Pode conter dados sensíveis: uso restrito.
          </footer>
        </div>
      </ThemeContext.Provider>
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 8mm 8mm 11mm 8mm;
            @bottom-left { content: "BP Data Studio · ${dashboard.name.replace(/["\\]/g, "")}"; font-size: 8pt; color: #6b7280; }
            @bottom-right { content: "Página " counter(page) " de " counter(pages); font-size: 8pt; color: #6b7280; } }
          html.imprimindo-relatorio, html.imprimindo-relatorio body { background: #fff !important; }
          html.imprimindo-relatorio body > *:not(#relatorio-pdf-portal) { display: none !important; }
          #relatorio-pdf { width: ${LARGURA}px !important; margin: 0 !important; }
          #relatorio-pdf, #relatorio-pdf * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
    </div>
  );
  return createPortal(<div id="relatorio-pdf-portal">{conteudo}</div>, document.body);
}

function Carregando() {
  return (
    <div className="grid h-full min-h-10 place-items-center">
      <LoaderCircle className="size-4 animate-spin text-bp-primary" />
    </div>
  );
}
