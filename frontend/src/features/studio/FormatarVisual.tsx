import { useEffect, useState, type ReactNode } from "react";
import { HexColorInput, HexColorPicker } from "react-colorful";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BarChart3,
  Bold,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Hash,
  Italic,
  LayoutGrid,
  LayoutPanelLeft,
  ListFilter,
  ListOrdered,
  Minus,
  Move,
  MoveVertical,
  Palette,
  RotateCcw,
  Sigma,
  Sparkles,
  Tag,
  Target,
  Type,
  Underline,
  X,
} from "lucide-react";

import type { OpcoesDados } from "@/features/paineis/carregamento";

import type { FormatoColuna } from "@/lib/formatoNumero";

import { useCategorias, useColunas, useEixoData } from "./categoriasStore";
import { DadosVisual } from "./DadosVisual";
import { ESPACO_CONTEUDO_PADRAO, FONTES_CARTAO, PREENCHIMENTO_PADRAO, alinhamentoPadraoDoTitulo } from "./EstiloCard";
import { ajustesDe, limiteEfetivo } from "./grafico";
import { AvisoCorRotuloAjustada, ROTULO_KPI_PADRAO } from "./KpiVisual";
import { PLANILHA_PADRAO } from "./PlanilhaVisual";
import type { DashboardTile, EstiloCard, EstiloEixoCategorias, EstiloEixoValores, EstiloKpi, EstiloPlanilha, EstiloTexto, TituloEixo, VisualizationSettings, VisualizationType } from "./types";

/**
 * Formatação dos gráficos no estilo do painel de propriedades do weKnow (e do Power BI):
 * seções por assunto (Geral, Cores, Dados exibidos, Layout, Rótulos de dados, Legenda),
 * com botões visuais, chaves liga/desliga e seletor de cor livre no lugar das listas de texto.
 *
 * - FormatarVisual: aba "Formatar" da coluna Visualizações (card selecionado no canvas).
 * - SecoesAjustes: as mesmas seções, usadas pelo AjustesGraficoPanel (prévia do Novo
 *   indicador e "Ajustes deste card").
 * Tudo grava nos campos de VisualizationSettings (corPrincipal e coresCategorias são novos,
 * mas o backend guarda o JSON de visualização como veio — nada muda lá).
 */

const PADRAO: VisualizationSettings = { showDataLabels: true, numberFormat: "number", orientation: "vertical" };
const COR_PADRAO = "#1a707e";
/** Limite de itens (como o "-1" do weKnow): -1 = sem limite. */
const QUANTIDADES = [-1, 3, 5, 10, 15, 20];

type SecaoId =
  | "valores"
  | "kpi"
  | "cartoes"
  | "cores"
  | "dados"
  | "layout"
  | "rotulos"
  | "legenda"
  | "propriedades"
  | "fundo"
  | "titulo"
  | "subtitulo"
  | "divisor"
  | "espacamento"
  | "planilha"
  | "eixoCategorias"
  | "eixoValores";
type DefSecao = {
  id: SecaoId;
  titulo: string;
  icone: ReactNode;
  resumo?: string;
  /** Liga/desliga no cabeçalho da seção (ex.: Subtítulo, Divisor), como no Power BI. */
  chave?: { ligada: boolean; onChange: (ligada: boolean) => void };
  conteudo: ReactNode;
};

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

/** Aplica um patch nos ajustes, mantendo o campo antigo showDataLabels em sincronia. */
function aplicar(settings: VisualizationSettings, patch: Partial<VisualizationSettings>): VisualizationSettings {
  const proximo = { ...settings, ...patch };
  if (patch.rotulos) proximo.showDataLabels = patch.rotulos !== "nunca";
  return proximo;
}

// ---------------------------------------------------------------------------
// Aba "Formatar" (card do painel)

export function FormatarVisual({
  tile,
  onChange,
  onAplicarDadosATodos,
  totalVisuais,
}: {
  tile: DashboardTile;
  onChange: (patch: Partial<DashboardTile>) => void;
  onAplicarDadosATodos?: (dados: OpcoesDados) => void;
  totalVisuais?: number;
}) {
  // Como no Power BI: "Visual" (o gráfico em si) e "Geral" (o card: tamanho, título…);
  // "Dados" como no weKnow: quando carregar, recarga periódica e cache.
  const [aba, setAba] = useState<"visual" | "geral" | "dados">("visual");
  const settings = tile.visualizationSettings ?? PADRAO;
  const categorias = useCategorias(tile.id);
  const eixoData = useEixoData(tile.id);
  const mudar = (patch: Partial<VisualizationSettings>) => onChange({ visualizationSettings: aplicar(settings, patch) });
  // Tabela e Planilha: casas decimais/sufixo por coluna (o "Casas decimais" único não vale
  // nelas; o valor já salvo nesse campo não é mexido).
  const ehTabela = tile.visualization === "planilha" || tile.visualization === "table";
  const colunasNumericas = useColunas(tile.id);
  const mudarColuna = (chave: string, patch: FormatoColuna) => {
    const colunas = { ...(settings.formatoColunas ?? {}) };
    const proximo: FormatoColuna = { ...colunas[chave], ...patch };
    if (proximo.casasDecimais == null && !proximo.sufixo) delete colunas[chave];
    else colunas[chave] = proximo;
    mudar({ formatoColunas: Object.keys(colunas).length ? colunas : undefined });
  };

  const valores: DefSecao = {
    id: "valores",
    titulo: "Valores",
    icone: <Hash className="size-3.5" />,
    resumo: settings.numberFormat === "currency" ? "R$" : settings.numberFormat === "percent" ? "%" : "Número",
    conteudo: (
      <>
        <Rotulo texto="Formato dos números">
          <SeletorFormato valor={settings.numberFormat} onChange={(numberFormat) => mudar({ numberFormat })} />
        </Rotulo>
        {ehTabela ? (
          <Rotulo texto="Casas decimais por coluna">
            <p className="mb-1.5 text-[10px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              Em Tabela e Planilha, use Casas decimais por coluna. Coluna em “Automático” e sem sufixo fica como antes.
            </p>
            {colunasNumericas.length === 0 ? (
              <p className="text-[10px] text-neutral-500 dark:text-neutral-400">As colunas aparecem aqui quando o visual carregar.</p>
            ) : (
              <div className="space-y-1.5">
                {colunasNumericas.map((coluna) => {
                  const atual = settings.formatoColunas?.[coluna.key];
                  return (
                    <div key={coluna.key} className="space-y-1">
                      <span className="block truncate text-[11px] text-neutral-700 dark:text-neutral-300" title={coluna.label}>
                        {coluna.label}
                      </span>
                      <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-1.5">
                      <select
                        value={atual?.casasDecimais ?? ""}
                        onChange={(event) => mudarColuna(coluna.key, { casasDecimais: event.target.value === "" ? undefined : Number(event.target.value) })}
                        className={INPUT}
                        aria-label={`Casas decimais de ${coluna.label}`}
                      >
                        <option value="">Automático</option>
                        {[0, 1, 2, 3, 4].map((casas) => (
                          <option key={casas} value={casas}>
                            {casas === 0 ? "0 (inteiro)" : casas === 1 ? "1 (0,0)" : `${casas} (0,${"0".repeat(casas)})`}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={atual?.sufixo ?? ""}
                        maxLength={8}
                        placeholder="sufixo"
                        onChange={(event) => mudarColuna(coluna.key, { sufixo: event.target.value || undefined })}
                        className={INPUT}
                        aria-label={`Sufixo de ${coluna.label}`}
                      />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Rotulo>
        ) : (
          <Rotulo texto="Casas decimais">
            <select
              value={settings.casasDecimais ?? ""}
              onChange={(event) => mudar({ casasDecimais: event.target.value === "" ? undefined : Number(event.target.value) })}
              className={INPUT}
            >
              <option value="">Automático</option>
              {[0, 1, 2, 3, 4].map((casas) => (
                <option key={casas} value={casas}>
                  {casas === 0 ? "Sem casas (inteiro)" : casas === 1 ? "1 casa (0,0)" : `${casas} casas (0,${"0".repeat(casas)})`}
                </option>
              ))}
            </select>
          </Rotulo>
        )}
        <Rotulo texto="Sufixo">
          <input
            type="text"
            value={settings.sufixo ?? ""}
            maxLength={12}
            onChange={(event) => mudar({ sufixo: event.target.value || undefined })}
            placeholder="ex.: %  ou  dias"
            className={INPUT}
          />
        </Rotulo>
        <Rotulo texto="Meta">
          <div className="relative">
            <Target className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
            <input
              type="number"
              value={settings.goal ?? ""}
              onChange={(event) => mudar({ goal: event.target.value === "" ? undefined : Number(event.target.value) })}
              placeholder="opcional"
              className={cx(INPUT, "pl-7")}
            />
          </div>
        </Rotulo>
      </>
    ),
  };

  const secoesVisual = [
    valores,
    ...secoesDoGrafico({
      tipo: tile.visualization,
      settings,
      mudar,
      // Cor principal do card = a mesma do botão "Cor" do card (borda e barras).
      cor: tile.color,
      onCor: (hex) => onChange({ color: hex }),
      // Alinhar o número do KPI leva o título do card junto (uma ação só, um onChange só).
      alinharTitulo: (kpi, alinhamento) =>
        onChange({
          visualizationSettings: aplicar(settings, { kpi }),
          estilo: { ...(tile.estilo ?? {}), titulo: { ...(tile.estilo?.titulo ?? {}), alinhamento } },
        }),
      categorias,
      eixoData,
    }),
  ];

  return (
    <div className="-mx-3 -my-3">
      <div className="flex gap-4 border-b border-neutral-100 px-3 pt-1 dark:border-neutral-800">
        {(
          [
            { id: "visual", rotulo: "Visual" },
            { id: "geral", rotulo: "Geral" },
            { id: "dados", rotulo: "Dados" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setAba(item.id)}
            className={cx(
              "-mb-px border-b-2 px-0.5 pb-1.5 pt-1 text-xs font-semibold",
              aba === item.id ? "border-bp-primary text-bp-primary" : "border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100",
            )}
          >
            {item.rotulo}
          </button>
        ))}
      </div>
      {aba === "visual" ? (
        <ListaSecoes key="visual" secoes={secoesVisual} modo="coluna" abertasIniciais={tile.visualization === "kpi" || tile.visualization === "gauge" ? ["cartoes", "kpi", "valores"] : ["planilha", "valores", "cores", "dados"]} />
      ) : aba === "geral" ? (
        <ListaSecoes key="geral" secoes={secoesDoCartao(tile, onChange)} modo="coluna" abertasIniciais={["propriedades", "titulo"]} />
      ) : (
        <div className="px-3 py-3">
          <DadosVisual tile={tile} onChange={onChange} onAplicarATodos={onAplicarDadosATodos} totalVisuais={totalVisuais} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aba "Formatar" → Geral: o card (tamanho, posição, preenchimento, fundo, título,
// subtítulo, divisor e espaçamento), como o "Geral" do Power BI. A aparência fica em
// EstiloCard.tsx.

function secoesDoCartao(tile: DashboardTile, onChange: (patch: Partial<DashboardTile>) => void): DefSecao[] {
  const estilo = tile.estilo ?? {};
  const mudarEstilo = (patch: Partial<EstiloCard>) => onChange({ estilo: { ...estilo, ...patch } });
  const titulo = estilo.titulo ?? {};
  const subtitulo = estilo.subtitulo ?? {};
  const divisor = estilo.divisor ?? {};
  const preenchimento = estilo.preenchimento ?? PREENCHIMENTO_PADRAO;
  const mudarPreenchimento = (lado: keyof typeof PREENCHIMENTO_PADRAO, valor: number) =>
    mudarEstilo({ preenchimento: { ...preenchimento, [lado]: valor } });

  return [
    {
      id: "propriedades",
      titulo: "Propriedades",
      icone: <Move className="size-3.5" />,
      resumo: tile.w + " × " + tile.h,
      conteudo: (
        <>
          <Rotulo texto="Tamanho">
            <div className="grid grid-cols-2 gap-2">
              <Numero rotulo="Largura (de 12 col.)" valor={tile.w} min={2} max={12} onChange={(w) => onChange({ w, x: Math.min(tile.x, 12 - w) })} />
              <Numero rotulo="Altura (linhas)" valor={tile.h} min={2} max={40} onChange={(h) => onChange({ h })} />
            </div>
          </Rotulo>
          <Rotulo texto="Posição">
            <div className="grid grid-cols-2 gap-2">
              <Numero rotulo="Horizontal (coluna)" valor={tile.x} min={0} max={12 - tile.w} onChange={(x) => onChange({ x })} />
              <Numero rotulo="Vertical (linha)" valor={Number.isFinite(tile.y) ? tile.y : 0} min={0} max={500} onChange={(y) => onChange({ y })} />
            </div>
          </Rotulo>
          <Rotulo texto="Preenchimento (px)">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
              <span />
              <Numero valor={preenchimento.topo} min={0} max={64} onChange={(v) => mudarPreenchimento("topo", v)} rotuloAria="Preenchimento em cima" estreito />
              <span />
              <Numero valor={preenchimento.esquerda} min={0} max={64} onChange={(v) => mudarPreenchimento("esquerda", v)} rotuloAria="Preenchimento à esquerda" estreito />
              <span className="mx-auto block size-7 rounded border-2 border-neutral-300 dark:border-neutral-600" />
              <Numero valor={preenchimento.direita} min={0} max={64} onChange={(v) => mudarPreenchimento("direita", v)} rotuloAria="Preenchimento à direita" estreito />
              <span />
              <Numero valor={preenchimento.base} min={0} max={64} onChange={(v) => mudarPreenchimento("base", v)} rotuloAria="Preenchimento embaixo" estreito />
              <span />
            </div>
          </Rotulo>
          {estilo.preenchimento && (
            <button type="button" onClick={() => mudarEstilo({ preenchimento: undefined })} className="text-[10px] font-semibold text-neutral-400 hover:text-bp-primary">
              Voltar ao preenchimento padrão
            </button>
          )}
        </>
      ),
    },
    {
      id: "fundo",
      titulo: "Plano de fundo",
      icone: <Palette className="size-3.5" />,
      resumo: estilo.fundo ? estilo.fundo.toUpperCase() : "Padrão",
      chave: { ligada: Boolean(estilo.fundo), onChange: (v) => mudarEstilo({ fundo: v ? "#f5f5f5" : undefined }) },
      conteudo: <CorCompacta rotulo="Cor do fundo do card" cor={estilo.fundo} onChange={(fundo) => mudarEstilo({ fundo })} />,
    },
    {
      id: "titulo",
      titulo: "Título",
      icone: <Type className="size-3.5" />,
      chave: { ligada: titulo.visivel !== false, onChange: (visivel) => mudarEstilo({ titulo: { ...titulo, visivel } }) },
      conteudo: (
        <>
          <Rotulo texto="Texto">
            <input value={tile.title} onChange={(event) => onChange({ title: event.target.value })} className={INPUT} />
            <p className="mt-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">Dica: dois cliques no título do card também renomeiam.</p>
          </Rotulo>
          <EditorTexto
            estilo={titulo}
            negritoPadrao
            tamanhoPadrao={14}
            alinhamentoPadrao={alinhamentoPadraoDoTitulo(tile.visualization)}
            onChange={(patch) => mudarEstilo({ titulo: { ...titulo, ...patch } })}
          />
        </>
      ),
    },
    {
      id: "subtitulo",
      titulo: "Subtítulo",
      icone: <Type className="size-3" />,
      chave: { ligada: Boolean(subtitulo.visivel), onChange: (visivel) => mudarEstilo({ subtitulo: { ...subtitulo, visivel } }) },
      conteudo: (
        <div className={cx("space-y-2.5", !subtitulo.visivel && "pointer-events-none opacity-50")}>
          <Rotulo texto="Texto">
            <input
              value={subtitulo.texto ?? ""}
              onChange={(event) => mudarEstilo({ subtitulo: { ...subtitulo, texto: event.target.value } })}
              placeholder="Ex.: Fonte: Soul MV — atualizado diariamente"
              className={INPUT}
            />
          </Rotulo>
          <EditorTexto estilo={subtitulo} tamanhoPadrao={12} onChange={(patch) => mudarEstilo({ subtitulo: { ...subtitulo, ...patch } })} />
        </div>
      ),
    },
    {
      id: "divisor",
      titulo: "Divisor",
      icone: <Minus className="size-3.5" />,
      chave: { ligada: Boolean(divisor.visivel), onChange: (visivel) => mudarEstilo({ divisor: { ...divisor, visivel } }) },
      conteudo: (
        <div className={cx("space-y-2.5", !divisor.visivel && "pointer-events-none opacity-50")}>
          <CorCompacta rotulo="Cor" cor={divisor.cor ?? "#a3a3a3"} onChange={(cor) => mudarEstilo({ divisor: { ...divisor, cor } })} semNenhuma />
          <Rotulo texto="Estilo da linha">
            <Segmentado
              valor={divisor.estilo ?? "solido"}
              onChange={(v) => mudarEstilo({ divisor: { ...divisor, estilo: v } })}
              opcoes={[
                { valor: "solido", rotulo: "Sólido" },
                { valor: "tracejado", rotulo: "Tracejado" },
                { valor: "pontilhado", rotulo: "Pontos" },
              ]}
            />
          </Rotulo>
          <Numero rotulo="Largura (px)" valor={divisor.largura ?? 1} min={1} max={8} onChange={(largura) => mudarEstilo({ divisor: { ...divisor, largura } })} />
        </div>
      ),
    },
    {
      id: "espacamento",
      titulo: "Espaçamento",
      icone: <MoveVertical className="size-3.5" />,
      resumo: (estilo.espacoConteudo ?? ESPACO_CONTEUDO_PADRAO) + " px",
      conteudo: (
        <Numero
          rotulo="Espaço acima da área do gráfico (px)"
          valor={estilo.espacoConteudo ?? ESPACO_CONTEUDO_PADRAO}
          min={0}
          max={64}
          onChange={(espacoConteudo) => mudarEstilo({ espacoConteudo })}
        />
      ),
    },
  ];
}

/** Fonte, tamanho, B/I/U, cores, alinhamento e quebra de um texto do card. */
function EditorTexto({
  estilo,
  onChange,
  tamanhoPadrao,
  negritoPadrao = false,
  alinhamentoPadrao = "esquerda",
}: {
  estilo: EstiloTexto;
  onChange: (patch: Partial<EstiloTexto>) => void;
  tamanhoPadrao: number;
  negritoPadrao?: boolean;
  alinhamentoPadrao?: "esquerda" | "centro" | "direita";
}) {
  const negrito = estilo.negrito ?? negritoPadrao;
  return (
    <>
      <Rotulo texto="Fonte">
        <div className="flex gap-1.5">
          <select value={estilo.fonte ?? ""} onChange={(event) => onChange({ fonte: event.target.value || undefined })} className={cx(INPUT, "mt-0 min-w-0 flex-1 py-1")}>
            {FONTES_CARTAO.map((fonte) => (
              <option key={fonte.valor} value={fonte.valor}>
                {fonte.rotulo}
              </option>
            ))}
          </select>
          <Numero valor={estilo.tamanho ?? tamanhoPadrao} min={8} max={40} onChange={(tamanho) => onChange({ tamanho })} rotuloAria="Tamanho da fonte" estreito />
        </div>
        <div className="mt-1.5 flex gap-1">
          <BotaoAlternar ativo={negrito} onClick={() => onChange({ negrito: !negrito })} rotulo="Negrito">
            <Bold className="size-3.5" />
          </BotaoAlternar>
          <BotaoAlternar ativo={Boolean(estilo.italico)} onClick={() => onChange({ italico: !estilo.italico })} rotulo="Itálico">
            <Italic className="size-3.5" />
          </BotaoAlternar>
          <BotaoAlternar ativo={Boolean(estilo.sublinhado)} onClick={() => onChange({ sublinhado: !estilo.sublinhado })} rotulo="Sublinhado">
            <Underline className="size-3.5" />
          </BotaoAlternar>
        </div>
      </Rotulo>
      <CorCompacta rotulo="Cor do texto" cor={estilo.cor} onChange={(cor) => onChange({ cor })} textoNenhuma="Automática" />
      <CorCompacta rotulo="Cor da tela de fundo" cor={estilo.fundo} onChange={(fundo) => onChange({ fundo })} />
      <Rotulo texto="Alinhamento horizontal">
        <Segmentado
          valor={estilo.alinhamento ?? alinhamentoPadrao}
          onChange={(alinhamento) => onChange({ alinhamento })}
          somenteIcone
          opcoes={[
            { valor: "esquerda", rotulo: "À esquerda", icone: <AlignLeft className="size-3.5" /> },
            { valor: "centro", rotulo: "Centralizado", icone: <AlignCenter className="size-3.5" /> },
            { valor: "direita", rotulo: "À direita", icone: <AlignRight className="size-3.5" /> },
          ]}
        />
      </Rotulo>
      <Chave ligada={estilo.quebra !== false} onChange={(quebra) => onChange({ quebra })}>
        Quebra de texto
      </Chave>
    </>
  );
}

/** Caixa de número com setas (− / +), como o "spin box" do Power BI. */
function Numero({
  rotulo,
  rotuloAria,
  valor,
  min,
  max,
  onChange,
  estreito = false,
}: {
  rotulo?: string;
  rotuloAria?: string;
  valor: number;
  min: number;
  max: number;
  onChange: (valor: number) => void;
  estreito?: boolean;
}) {
  const limitar = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  const campo = (
    <div className={cx("flex items-stretch overflow-hidden rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800", estreito ? "w-[4.5rem]" : "w-full")}>
      <input
        type="number"
        value={valor}
        min={min}
        max={max}
        aria-label={rotuloAria ?? rotulo}
        onChange={(event) => {
          if (event.target.value === "") return;
          onChange(limitar(Number(event.target.value)));
        }}
        className="w-0 min-w-0 flex-1 bg-transparent px-1.5 py-1 text-xs text-neutral-800 outline-none [appearance:textfield] dark:text-neutral-100 [&::-webkit-inner-spin-button]:appearance-none"
      />
      <div className="flex flex-col border-l border-neutral-200 dark:border-neutral-700">
        <button type="button" tabIndex={-1} onClick={() => onChange(limitar(valor + 1))} aria-label="Aumentar" className="flex flex-1 items-center px-1 text-neutral-400 hover:text-bp-primary">
          <ChevronUp className="size-2.5" />
        </button>
        <button type="button" tabIndex={-1} onClick={() => onChange(limitar(valor - 1))} aria-label="Diminuir" className="flex flex-1 items-center px-1 text-neutral-400 hover:text-bp-primary">
          <ChevronDown className="size-2.5" />
        </button>
      </div>
    </div>
  );
  if (!rotulo) return campo;
  return (
    <label className="block text-[10px] text-neutral-500 dark:text-neutral-400">
      <span className="mb-1 block truncate">{rotulo}</span>
      {campo}
    </label>
  );
}

function BotaoAlternar({ ativo, onClick, rotulo, children }: { ativo: boolean; onClick: () => void; rotulo: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={rotulo}
      aria-label={rotulo}
      aria-pressed={ativo}
      className={cx(
        "grid size-7 place-items-center rounded-md border",
        ativo ? "border-bp-primary bg-bp-primary-muted text-bp-primary" : "border-neutral-200 text-neutral-500 hover:border-bp-primary/40 dark:border-neutral-700 dark:text-neutral-400",
      )}
    >
      {children}
    </button>
  );
}

/** Amostra de cor + código; clicar abre o "quadrado de cores". Sem cor = automática/nenhuma. */
function CorCompacta({
  rotulo,
  cor,
  onChange,
  semNenhuma = false,
  textoNenhuma = "Nenhuma",
}: {
  rotulo: string;
  cor?: string;
  onChange: (cor: string | undefined) => void;
  semNenhuma?: boolean;
  textoNenhuma?: string;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <Rotulo texto={rotulo}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setAberto((atual) => !atual)}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-neutral-200 px-1.5 py-1 text-left text-[11px] text-neutral-700 hover:border-bp-primary/50 dark:border-neutral-700 dark:text-neutral-200"
        >
          <span
            className={cx("size-4 shrink-0 rounded border", cor ? "border-black/10" : "border-dashed border-neutral-400")}
            style={cor ? { background: cor } : undefined}
          />
          <span className="truncate font-mono uppercase">{cor ?? textoNenhuma}</span>
          <ChevronDown className={cx("ml-auto size-3 shrink-0 text-neutral-400 transition-transform", aberto && "rotate-180")} />
        </button>
        {cor && !semNenhuma && (
          <button type="button" onClick={() => onChange(undefined)} title={textoNenhuma} aria-label={textoNenhuma} className="shrink-0 rounded p-1 text-neutral-400 hover:text-red-600">
            <X className="size-3" />
          </button>
        )}
      </div>
      {aberto && (
        <div className="mt-1.5">
          <SeletorCor cor={cor ?? "#404040"} onChange={(hex) => onChange(hex)} />
        </div>
      )}
    </Rotulo>
  );
}

// ---------------------------------------------------------------------------
// Seções compartilhadas com o AjustesGraficoPanel

export function SecoesAjustes({
  tipo,
  settings,
  onChange,
  modo,
  chaveCategorias,
  semCorBase = false,
}: {
  tipo: VisualizationType;
  settings: VisualizationSettings;
  onChange: (settings: VisualizationSettings) => void;
  modo: "coluna" | "grade";
  chaveCategorias?: string;
  /** Esconde a cor principal (quando ela é escolhida em outro lugar, ex.: botão "Cor" do card). */
  semCorBase?: boolean;
}) {
  const categorias = useCategorias(chaveCategorias);
  const eixoData = useEixoData(chaveCategorias);
  const mudar = (patch: Partial<VisualizationSettings>) => onChange(aplicar(settings, patch));
  const secoes = secoesDoGrafico({
    tipo,
    settings,
    mudar,
    cor: settings.corPrincipal,
    // Na rosca cada fatia já tem a sua cor; a cor principal só vale pra barras e linha.
    onCor: semCorBase || tipo === "donut" ? undefined : (hex) => mudar({ corPrincipal: hex }),
    categorias,
    eixoData,
  });
  if (!secoes.length) return null;
  return <ListaSecoes secoes={secoes} modo={modo} abertasIniciais={["kpi", "cartoes", "planilha", "cores", "dados"]} />;
}

function secoesDoGrafico({
  tipo,
  settings,
  mudar,
  cor,
  onCor,
  categorias,
  alinharTitulo,
  eixoData = false,
}: {
  tipo: VisualizationType;
  settings: VisualizationSettings;
  mudar: (patch: Partial<VisualizationSettings>) => void;
  cor?: string;
  onCor?: (hex: string | undefined) => void;
  categorias: string[];
  /** Só no card do painel: alinhar o número do KPI alinha o título do card junto. */
  alinharTitulo?: (kpi: EstiloKpi, alinhamento: Alinhamento) => void;
  /** Eixo é data (período): "Outros" não se aplica; o limite mantém os mais recentes. */
  eixoData?: boolean;
}): DefSecao[] {
  const ajustes = ajustesDe(settings);
  const barra = tipo === "bar";
  const linha = tipo === "line";
  const rosca = tipo === "donut";
  const temAjustes = barra || linha || rosca;
  const semRotulos = ajustes.rotulos === "nunca";
  const limite = limiteEfetivo(ajustes);
  const porItem = Boolean(settings.coresCategorias);
  const rd = settings.rotulosDados ?? {};
  const secoes: DefSecao[] = [];

  if (tipo === "planilha") secoes.push(secaoPlanilha(settings.planilha ?? {}, (planilha) => mudar({ planilha })));
  if (tipo === "kpi") secoes.push(secaoKpi(settings.kpi ?? {}, (kpi) => mudar({ kpi }), alinharTitulo));
  // Cartão / Medidor com campo em Eixo: um por categoria (layout, ordem, Top N, Total).
  if (tipo === "kpi" || tipo === "gauge") secoes.push(secaoCartoes(tipo, settings, mudar, categorias));

  if (onCor || barra || rosca) {
    secoes.push({
      id: "cores",
      titulo: "Cores",
      icone: <Palette className="size-3.5" />,
      resumo: porItem ? "Por " + (rosca ? "fatia" : "barra") : cor ? cor.toUpperCase() : "Padrão",
      conteudo: (
        <EditorCores
          cor={cor}
          onCor={onCor}
          tipo={tipo}
          coresCategorias={settings.coresCategorias}
          onCoresCategorias={(coresCategorias) => mudar({ coresCategorias })}
          categorias={categorias}
        />
      ),
    });
  }

  if (!temAjustes) return secoes;

  secoes.push({
    id: "dados",
    titulo: "Limite de itens",
    icone: <ListFilter className="size-3.5" />,
    resumo: limite ? "Máx. " + limite : "Sem limite",
    conteudo: (
      <>
        <Rotulo texto={linha ? "Pontos no máximo" : "Itens no máximo"}>
          <LimiteDeItens limite={ajustes.limite} onChange={(novoLimite) => mudar({ limite: novoLimite })} />
          <p className="mt-1 text-[10px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {eixoData
              ? "O filtro do painel define os períodos; o limite só corta o excesso, mantendo os mais recentes (ou os de maior valor, com a ordem por valor)."
              : "O filtro do painel define o que aparece; o limite só corta o excesso, mantendo os de maior valor."}
          </p>
        </Rotulo>
        {barra && (
          <Rotulo texto="Ordem">
            <Segmentado
              valor={ajustes.ordem}
              onChange={(v) => mudar({ ordem: v })}
              somenteIcone
              opcoes={[
                { valor: "auto", rotulo: eixoData ? "Automática (cronológica)" : "Automática", icone: <Sparkles className="size-3.5" /> },
                { valor: "maior", rotulo: "Maior primeiro", icone: <ArrowDownWideNarrow className="size-3.5" /> },
                { valor: "menor", rotulo: "Menor primeiro", icone: <ArrowUpNarrowWide className="size-3.5" /> },
                { valor: "nome", rotulo: "Por nome (A–Z)", icone: <ArrowDownAZ className="size-3.5" /> },
                { valor: "original", rotulo: "Como veio da consulta", icone: <ListOrdered className="size-3.5" /> },
              ]}
            />
          </Rotulo>
        )}
        {!linha && (
          <Chave
            ligada={!eixoData && (ajustes.agruparOutros || rosca)}
            desabilitada={eixoData || rosca || !limite}
            onChange={(v) => mudar({ agruparOutros: v })}
            dica={
              eixoData
                ? "Não se aplica a datas: períodos nunca viram “Outros”."
                : rosca
                  ? "Na rosca o resto sempre vira “Outros”."
                  : !limite
                    ? "Defina um limite para juntar o resto."
                    : "Calculado no banco: total geral menos os itens exibidos."
            }
          >
            Juntar o resto em “Outros”
          </Chave>
        )}
        {!barra && (
          <Chave ligada={ajustes.simplificarNomes} onChange={(v) => mudar({ simplificarNomes: v })} dica="Tira o prefixo repetido e passa CAIXA ALTA para Iniciais.">
            Simplificar nomes
          </Chave>
        )}
      </>
    ),
  });

  if (barra || linha) {
    secoes.push({
      id: "layout",
      titulo: "Layout",
      icone: <LayoutPanelLeft className="size-3.5" />,
      resumo: barra ? (settings.orientation === "horizontal" ? "Barras" : "Colunas") : undefined,
      conteudo: (
        <>
          {barra && (
            <Rotulo texto="Orientação">
              <Segmentado
                valor={settings.orientation}
                onChange={(v) => mudar({ orientation: v })}
                opcoes={[
                  { valor: "vertical", rotulo: "Colunas", icone: <BarChart3 className="size-4" /> },
                  { valor: "horizontal", rotulo: "Barras", icone: <BarChart3 className="size-4 rotate-90" /> },
                ]}
              />
            </Rotulo>
          )}
          <Chave ligada={ajustes.rolagem} onChange={(v) => mudar({ rolagem: v })} dica="Todas as categorias com espaço fixo e barra de rolagem, em vez de espremer.">
            Barra de rolagem
          </Chave>
          <Chave ligada={ajustes.linhaMedia} onChange={(v) => mudar({ linhaMedia: v })}>
            Linha da média
          </Chave>
          {barra && (
            <Chave ligada={ajustes.efeito3d} onChange={(v) => mudar({ efeito3d: v })} dica="Profundidade só de aparência: o tamanho de cada barra continua proporcional ao valor.">
              Efeito 3D
            </Chave>
          )}
        </>
      ),
    });
  }

  if (barra) {

    const horizontal = settings.orientation === "horizontal";

    secoes.push(secaoEixoCategorias(settings, mudar, horizontal), secaoEixoValores(settings, mudar, horizontal));

  }

  secoes.push({
    id: "rotulos",
    titulo: "Rótulos de dados",
    icone: <Tag className="size-3.5" />,
    resumo: semRotulos ? "Ocultos" : ajustes.rotulos === "sempre" ? "Sempre" : "Se couber",
    conteudo: (
      <>
        <Chave ligada={!semRotulos} onChange={(v) => mudar({ rotulos: v ? "auto" : "nunca" })}>
          Mostrar números no gráfico
        </Chave>
        {!semRotulos && (
          <>
            <Rotulo texto="Quando mostrar">
              <Segmentado
                valor={ajustes.rotulos === "sempre" ? "sempre" : "auto"}
                onChange={(v) => mudar({ rotulos: v })}
                opcoes={[
                  { valor: "auto", rotulo: "Se couber" },
                  { valor: "sempre", rotulo: "Sempre" },
                ]}
              />
            </Rotulo>
            {!linha && (
              <Rotulo texto="Conteúdo">
                <Segmentado
                  valor={ajustes.conteudoRotulo}
                  onChange={(v) => mudar({ conteudoRotulo: v })}
                  opcoes={[
                    { valor: "valor", rotulo: "Valor" },
                    { valor: "percentual", rotulo: "%" },
                    { valor: "ambos", rotulo: "Ambos" },
                  ]}
                />
              </Rotulo>
            )}
            {barra && (
              <Rotulo texto="Posição">
                <div className="grid grid-cols-3 gap-1">
                  <OpcaoDesenho ativo={ajustes.posicaoRotulo === "fora"} onClick={() => mudar({ posicaoRotulo: "fora" })} rotulo="Na ponta">
                    <MiniBarra rotuloDentro={false} />
                  </OpcaoDesenho>
                  <OpcaoDesenho ativo={ajustes.posicaoRotulo === "dentro"} onClick={() => mudar({ posicaoRotulo: "dentro" })} rotulo="Dentro, no fim">
                    <MiniBarra rotuloDentro />
                  </OpcaoDesenho>
                  <OpcaoDesenho ativo={ajustes.posicaoRotulo === "centro"} onClick={() => mudar({ posicaoRotulo: "centro" })} rotulo="No centro">
                    <MiniBarra rotuloDentro />
                  </OpcaoDesenho>
                </div>
              </Rotulo>
            )}
            {barra && (
              <>
                <FonteDoGrafico fonte={rd.fonte} tamanho={rd.tamanho} tamanhoPadrao={10} negrito={rd.negrito} italico={rd.italico} cor={rd.cor} onChange={(patch) => mudar({ rotulosDados: { ...rd, ...patch } })} />
                <CorCompacta rotulo="Fundo do rótulo" cor={rd.fundo} onChange={(fundo) => mudar({ rotulosDados: { ...rd, fundo } })} />
              </>
            )}
          </>
        )}
      </>
    ),
  });

  secoes.push({
    id: "legenda",
    titulo: "Legenda",
    icone: <ListOrdered className="size-3.5" />,
    resumo: NOMES_LEGENDA[ajustes.legenda],
    conteudo: (
      <div className="grid grid-cols-3 gap-1">
        {(
          [
            { valor: "auto", rotulo: "Auto" },
            { valor: "topo", rotulo: "Em cima" },
            { valor: "base", rotulo: "Embaixo" },
            { valor: "direita", rotulo: "À direita" },
            { valor: "oculta", rotulo: "Ocultar" },
          ] as const
        ).map((opcao) => (
          <OpcaoDesenho key={opcao.valor} ativo={ajustes.legenda === opcao.valor} onClick={() => mudar({ legenda: opcao.valor })} rotulo={opcao.rotulo}>
            <MiniLegenda posicao={opcao.valor} />
          </OpcaoDesenho>
        ))}
      </div>
    ),
  });

  return secoes;
}

type Alinhamento = "esquerda" | "centro" | "direita";

/** Fonte, tamanho, negrito/itálico e cor de um texto do gráfico (eixos, títulos, rótulos de dados). */
function FonteDoGrafico({
  fonte,
  tamanho,
  tamanhoPadrao,
  negrito,
  italico,
  cor,
  onChange,
  semEstilo = false,
}: {
  fonte?: string;
  tamanho?: number;
  tamanhoPadrao: number;
  negrito?: boolean;
  italico?: boolean;
  cor?: string;
  onChange: (patch: { fonte?: string; tamanho?: number; negrito?: boolean; italico?: boolean; cor?: string }) => void;
  semEstilo?: boolean;
}) {
  return (
    <>
      <Rotulo texto="Fonte e tamanho">
        <div className="flex gap-1.5">
          <select value={fonte ?? ""} onChange={(event) => onChange({ fonte: event.target.value || undefined })} className={cx(INPUT, "mt-0 min-w-0 flex-1 py-1")}>
            {FONTES_CARTAO.map((opcao) => (
              <option key={opcao.valor} value={opcao.valor}>
                {opcao.rotulo}
              </option>
            ))}
          </select>
          <Numero valor={tamanho ?? tamanhoPadrao} min={7} max={32} onChange={(valor) => onChange({ tamanho: valor })} rotuloAria="Tamanho da fonte" estreito />
        </div>
        {!semEstilo && (
          <div className="mt-1.5 flex gap-1">
            <BotaoAlternar ativo={Boolean(negrito)} onClick={() => onChange({ negrito: !negrito })} rotulo="Negrito">
              <Bold className="size-3.5" />
            </BotaoAlternar>
            <BotaoAlternar ativo={Boolean(italico)} onClick={() => onChange({ italico: !italico })} rotulo="Itálico">
              <Italic className="size-3.5" />
            </BotaoAlternar>
          </div>
        )}
      </Rotulo>
      <CorCompacta rotulo="Cor" cor={cor} onChange={(valor) => onChange({ cor: valor })} textoNenhuma="Automática" />
    </>
  );
}

/** Seção "Eixo Y (categorias)" nas barras horizontais / "Eixo X (categorias)" nas colunas:
 * nomes das categorias (fonte, largura, quebra/encurtar/completo, alinhamento, título) e o
 * "Simplificar nomes". Grava em settings.eixoCategorias (ver eixos.tsx). */
function secaoEixoCategorias(settings: VisualizationSettings, mudar: (patch: Partial<VisualizationSettings>) => void, horizontal: boolean): DefSecao {
  const eixo = settings.eixoCategorias ?? {};
  const muda = (patch: Partial<EstiloEixoCategorias>) => mudar({ eixoCategorias: { ...eixo, ...patch } });
  const titulo: TituloEixo = eixo.titulo ?? {};
  const mudaTitulo = (patch: Partial<TituloEixo>) => muda({ titulo: { ...titulo, ...patch } });
  const modo = eixo.quandoNaoCouber ?? "quebrar";
  const fixa = typeof eixo.largura === "number";
  const porcento = eixo.larguraUnidade === "%";
  return {
    id: "eixoCategorias",
    titulo: horizontal ? "Eixo Y (categorias)" : "Eixo X (categorias)",
    icone: <AlignLeft className="size-3.5" />,
    resumo: eixo.mostrar === false ? "Oculto" : modo === "quebrar" ? "Quebrar em " + (eixo.maxLinhas ?? 2) + " linhas" : modo === "encurtar" ? "Encurtar" : "Completo",
    chave: { ligada: eixo.mostrar !== false, onChange: (mostrar) => muda({ mostrar }) },
    conteudo: (
      <>
        <div className={cx("space-y-2.5", eixo.mostrar === false && "pointer-events-none opacity-50")}>
          <FonteDoGrafico fonte={eixo.fonte} tamanho={eixo.tamanho} tamanhoPadrao={11} negrito={eixo.negrito} italico={eixo.italico} cor={eixo.cor} onChange={muda} />
          <Rotulo texto="Quando o nome não couber">
            <Segmentado
              valor={modo}
              onChange={(quandoNaoCouber) => muda({ quandoNaoCouber })}
              opcoes={[
                { valor: "quebrar", rotulo: "Quebrar" },
                { valor: "encurtar", rotulo: "Encurtar …" },
                { valor: "completo", rotulo: "Completo" },
              ]}
            />
          </Rotulo>
          {modo === "quebrar" && (
            <Rotulo texto="Linhas no máximo">
              <Segmentado
                valor={String(eixo.maxLinhas ?? 2) as "2" | "3"}
                onChange={(valor) => muda({ maxLinhas: valor === "3" ? 3 : 2 })}
                opcoes={[
                  { valor: "2", rotulo: "2 linhas" },
                  { valor: "3", rotulo: "3 linhas" },
                ]}
              />
            </Rotulo>
          )}
          {horizontal && (
            <Rotulo texto="Largura dos rótulos">
              <div className="flex items-center gap-1.5">
                <Chip ativo={!fixa} onClick={() => muda(fixa ? { largura: undefined, larguraUnidade: undefined } : { largura: 160, larguraUnidade: "px" })}>
                  Automática
                </Chip>
                {fixa && (
                  <>
                    <Numero valor={eixo.largura ?? 160} min={porcento ? 5 : 30} max={porcento ? 80 : 600} onChange={(largura) => muda({ largura })} rotuloAria="Largura dos rótulos" estreito />
                    <div className="w-20">
                      <Segmentado
                        valor={porcento ? "%" : "px"}
                        onChange={(unidade) => muda({ larguraUnidade: unidade, largura: unidade === "%" ? 30 : 160 })}
                        opcoes={[
                          { valor: "px", rotulo: "px" },
                          { valor: "%", rotulo: "%" },
                        ]}
                      />
                    </div>
                  </>
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">Automática: acompanha o nome mais longo, até 40% da largura do visual.</p>
            </Rotulo>
          )}
          {horizontal && (
            <Rotulo texto="Alinhamento do texto">
              <Segmentado
                valor={eixo.alinhamento ?? "direita"}
                onChange={(alinhamento) => muda({ alinhamento })}
                somenteIcone
                opcoes={[
              { valor: "esquerda", rotulo: "À esquerda", icone: <AlignLeft className="size-3.5" /> },
              { valor: "direita", rotulo: "À direita", icone: <AlignRight className="size-3.5" /> },
            ]}
              />
            </Rotulo>
          )}
        </div>
        <Chave ligada={ajustesDe(settings).simplificarNomes} onChange={(v) => mudar({ simplificarNomes: v })} dica="Tira o prefixo repetido e passa CAIXA ALTA para Iniciais. Desligado: nome completo, como veio da consulta.">
          Simplificar nomes
        </Chave>
        <Chave ligada={Boolean(titulo.mostrar)} onChange={(mostrar) => mudaTitulo({ mostrar })}>
          Título do eixo
        </Chave>
        {titulo.mostrar && (
          <div className="space-y-2.5 border-l-2 border-neutral-200 pl-2 dark:border-neutral-700">
            <Rotulo texto="Texto do título">
              <input value={titulo.texto ?? ""} onChange={(event) => mudaTitulo({ texto: event.target.value || undefined })} placeholder="Nome do campo" maxLength={80} className={INPUT} />
            </Rotulo>
            <FonteDoGrafico fonte={titulo.fonte} tamanho={titulo.tamanho} tamanhoPadrao={11} cor={titulo.cor} onChange={mudaTitulo} semEstilo />
          </div>
        )}
      </>
    ),
  };
}

/** Seção "Eixo X (valores)" nas barras horizontais / "Eixo Y (valores)" nas colunas:
 * números do eixo, mínimo/máximo e linhas de grade. Grava em settings.eixoValores. */
function secaoEixoValores(settings: VisualizationSettings, mudar: (patch: Partial<VisualizationSettings>) => void, horizontal: boolean): DefSecao {
  const eixo = settings.eixoValores ?? {};
  const muda = (patch: Partial<EstiloEixoValores>) => mudar({ eixoValores: { ...eixo, ...patch } });
  const titulo: TituloEixo = eixo.titulo ?? {};
  const mudaTitulo = (patch: Partial<TituloEixo>) => muda({ titulo: { ...titulo, ...patch } });
  const numero = (texto: string) => (texto.trim() === "" || Number.isNaN(Number(texto)) ? undefined : Number(texto));
  return {
    id: "eixoValores",
    titulo: horizontal ? "Eixo X (valores)" : "Eixo Y (valores)",
    icone: <Hash className="size-3.5" />,
    resumo: eixo.mostrar === false ? "Oculto" : typeof eixo.minimo === "number" || typeof eixo.maximo === "number" ? "Intervalo fixo" : "Automático",
    chave: { ligada: eixo.mostrar !== false, onChange: (mostrar) => muda({ mostrar }) },
    conteudo: (
      <>
        <div className={cx("space-y-2.5", eixo.mostrar === false && "pointer-events-none opacity-50")}>
          <FonteDoGrafico fonte={eixo.fonte} tamanho={eixo.tamanho} tamanhoPadrao={11} cor={eixo.cor} onChange={muda} semEstilo />
        </div>
        <Rotulo texto="Intervalo">
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[10px] text-neutral-500 dark:text-neutral-400">
              Mínimo
              <input type="number" value={eixo.minimo ?? ""} placeholder="Auto" onChange={(event) => muda({ minimo: numero(event.target.value) })} className={INPUT} />
            </label>
            <label className="block text-[10px] text-neutral-500 dark:text-neutral-400">
              Máximo
              <input type="number" value={eixo.maximo ?? ""} placeholder="Auto" onChange={(event) => muda({ maximo: numero(event.target.value) })} className={INPUT} />
            </label>
          </div>
        </Rotulo>
        <Chave ligada={eixo.grade !== false} onChange={(grade) => muda({ grade })}>
          Linhas de grade
        </Chave>
        {eixo.grade !== false && (
          <>
            <CorCompacta rotulo="Cor da grade" cor={eixo.corGrade} onChange={(corGrade) => muda({ corGrade })} textoNenhuma="Automática" />
            <Rotulo texto="Estilo da grade">
              <Segmentado
                valor={eixo.estiloGrade ?? "solido"}
                onChange={(estiloGrade) => muda({ estiloGrade })}
                opcoes={[
                  { valor: "solido", rotulo: "Sólido" },
                  { valor: "tracejado", rotulo: "Tracejado" },
                  { valor: "pontilhado", rotulo: "Pontos" },
                ]}
              />
            </Rotulo>
          </>
        )}
        <Chave ligada={Boolean(titulo.mostrar)} onChange={(mostrar) => mudaTitulo({ mostrar })}>
          Título do eixo
        </Chave>
        {titulo.mostrar && (
          <div className="space-y-2.5 border-l-2 border-neutral-200 pl-2 dark:border-neutral-700">
            <Rotulo texto="Texto do título">
              <input value={titulo.texto ?? ""} onChange={(event) => mudaTitulo({ texto: event.target.value || undefined })} placeholder="Nome do campo" maxLength={80} className={INPUT} />
            </Rotulo>
            <FonteDoGrafico fonte={titulo.fonte} tamanho={titulo.tamanho} tamanhoPadrao={11} cor={titulo.cor} onChange={mudaTitulo} semEstilo />
          </div>
        )}
      </>
    ),
  };
}

/** Seção "Planilha": fonte e tamanho do texto, cabeçalho, linhas zebradas, bordas, quebra
 * de texto e destaque da linha clicada (como a grade do weKnow). Grava em settings.planilha
 * (ver PlanilhaVisual.tsx). */
function secaoPlanilha(planilha: EstiloPlanilha, mudarPlanilha: (planilha: EstiloPlanilha | undefined) => void): DefSecao {
  const muda = (patch: Partial<EstiloPlanilha>) => mudarPlanilha({ ...planilha, ...patch });
  const zebra = planilha.zebra !== false;
  const destacar = planilha.destacarAoClicar !== false;
  return {
    id: "planilha",
    titulo: "Planilha",
    icone: <FileSpreadsheet className="size-3.5" />,
    resumo: (planilha.fonte || "Padrão") + " · " + (planilha.tamanhoFonte ?? PLANILHA_PADRAO.tamanhoFonte) + " px",
    conteudo: (
      <>
        <Rotulo texto="Fonte e tamanho do texto">
          <div className="flex gap-1.5">
            <select value={planilha.fonte ?? ""} onChange={(event) => muda({ fonte: event.target.value || undefined })} className={cx(INPUT, "mt-0 min-w-0 flex-1 py-1")}>
              {FONTES_CARTAO.map((fonte) => (
                <option key={fonte.valor} value={fonte.valor}>
                  {fonte.rotulo}
                </option>
              ))}
            </select>
            <Numero
              valor={planilha.tamanhoFonte ?? PLANILHA_PADRAO.tamanhoFonte}
              min={8}
              max={48}
              onChange={(tamanhoFonte) => muda({ tamanhoFonte })}
              rotuloAria="Tamanho do texto das linhas"
              estreito
            />
          </div>
        </Rotulo>
        <CorCompacta rotulo="Cor do texto" cor={planilha.corTexto} onChange={(corTexto) => muda({ corTexto })} textoNenhuma="Automática" />
        <Rotulo texto="Alinhamento do texto">
          <Segmentado
            valor={planilha.alinhamento ?? "esquerda"}
            onChange={(alinhamento) => muda({ alinhamento })}
            somenteIcone
            opcoes={[
              { valor: "esquerda", rotulo: "À esquerda", icone: <AlignLeft className="size-3.5" /> },
              { valor: "centro", rotulo: "Centralizado", icone: <AlignCenter className="size-3.5" /> },
              { valor: "direita", rotulo: "À direita", icone: <AlignRight className="size-3.5" /> },
            ]}
          />
        </Rotulo>
        <Chave ligada={planilha.quebrarTexto !== false} onChange={(quebrarTexto) => muda({ quebrarTexto })} dica="Nomes longos quebram em mais de uma linha em vez de esticar a coluna.">
          Quebra de texto
        </Chave>

        <p className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400 dark:text-neutral-500">Cabeçalho</p>
        <Numero
          rotulo="Tamanho do cabeçalho (px)"
          valor={planilha.tamanhoCabecalho ?? PLANILHA_PADRAO.tamanhoCabecalho}
          min={8}
          max={40}
          onChange={(tamanhoCabecalho) => muda({ tamanhoCabecalho })}
        />
        <Chave ligada={planilha.maiusculasCabecalho !== false} onChange={(maiusculasCabecalho) => muda({ maiusculasCabecalho })}>
          Cabeçalho em MAIÚSCULAS
        </Chave>
        <CorCompacta rotulo="Fundo do cabeçalho" cor={planilha.corCabecalho} onChange={(corCabecalho) => muda({ corCabecalho })} textoNenhuma="Automática" />
        <CorCompacta rotulo="Texto do cabeçalho" cor={planilha.corTextoCabecalho} onChange={(corTextoCabecalho) => muda({ corTextoCabecalho })} textoNenhuma="Automática" />
        <Rotulo texto="Alinhamento do cabeçalho">
          <Segmentado
            valor={planilha.alinhamentoCabecalho ?? "centro"}
            onChange={(alinhamentoCabecalho) => muda({ alinhamentoCabecalho })}
            somenteIcone
            opcoes={[
              { valor: "esquerda", rotulo: "À esquerda", icone: <AlignLeft className="size-3.5" /> },
              { valor: "centro", rotulo: "Centralizado", icone: <AlignCenter className="size-3.5" /> },
              { valor: "direita", rotulo: "À direita", icone: <AlignRight className="size-3.5" /> },
            ]}
          />
        </Rotulo>

        <Rotulo texto="Datas">
          <Segmentado
            valor={planilha.formatoData ?? "dd/mm/aaaa"}
            onChange={(formatoData) => muda({ formatoData })}
            opcoes={[
              { valor: "dd/mm/aaaa", rotulo: "dd/mm/aaaa" },
              { valor: "dd/mm", rotulo: "dd/mm" },
            ]}
          />
        </Rotulo>

        <p className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400 dark:text-neutral-500">Linhas</p>
        <Chave ligada={zebra} onChange={(v) => muda({ zebra: v })}>
          Linhas zebradas
        </Chave>
        {zebra && <CorCompacta rotulo="Cor das linhas alternadas" cor={planilha.corZebra} onChange={(corZebra) => muda({ corZebra })} textoNenhuma="Automática" />}
        <Rotulo texto="Bordas">
          <Segmentado
            valor={planilha.bordas ?? "horizontal"}
            onChange={(bordas) => muda({ bordas })}
            opcoes={[
              { valor: "horizontal", rotulo: "Linhas" },
              { valor: "grade", rotulo: "Grade" },
              { valor: "nenhuma", rotulo: "Nenhuma" },
            ]}
          />
        </Rotulo>
        <Chave ligada={destacar} onChange={(v) => muda({ destacarAoClicar: v })} dica="Clicar numa linha pinta ela, como a linha amarela do weKnow.">
          Destacar a linha clicada
        </Chave>
        {destacar && (
          <CorCompacta rotulo="Cor do destaque" cor={planilha.corDestaque ?? PLANILHA_PADRAO.corDestaque} onChange={(corDestaque) => muda({ corDestaque })} semNenhuma />
        )}
        <button type="button" onClick={() => mudarPlanilha(undefined)} className="text-[10px] font-semibold text-neutral-400 hover:text-bp-primary">
          Voltar ao visual padrão da planilha
        </button>
      </>
    ),
  };
}

/** Seção "Número (KPI)": o rótulo junto do número ("Resultado"), tamanhos, cores,
 * alinhamento e fundo do card de número. Grava em settings.kpi (ver KpiVisual.tsx). */
function secaoKpi(
  kpi: EstiloKpi,
  mudarKpi: (kpi: EstiloKpi | undefined) => void,
  alinharTitulo?: (kpi: EstiloKpi, alinhamento: Alinhamento) => void,
): DefSecao {
  const muda = (patch: Partial<EstiloKpi>) => mudarKpi({ ...kpi, ...patch });
  const comRotulo = kpi.mostrarRotulo !== false;
  const tipoFundo = !kpi.fundo || kpi.fundo === "gradiente" ? "gradiente" : kpi.fundo === "nenhum" ? "nenhum" : "cor";
  const alinhar = (alinhamento: Alinhamento) => (alinharTitulo ? alinharTitulo({ ...kpi, alinhamento }, alinhamento) : muda({ alinhamento }));
  return {
    id: "kpi",
    titulo: "Número (KPI)",
    icone: <Sigma className="size-3.5" />,
    resumo: kpi.tamanhoValor ? kpi.tamanhoValor + " px" : "Automático",
    conteudo: (
      <>
        <Chave ligada={comRotulo} onChange={(mostrarRotulo) => muda({ mostrarRotulo })}>
          Mostrar rótulo junto do número
        </Chave>
        <div className={cx("space-y-2.5", !comRotulo && "pointer-events-none opacity-50")}>
          <Rotulo texto="Texto do rótulo">
            <input
              value={kpi.rotulo ?? ""}
              onChange={(event) => muda({ rotulo: event.target.value || undefined })}
              placeholder={ROTULO_KPI_PADRAO}
              maxLength={60}
              className={INPUT}
            />
          </Rotulo>
          <Rotulo texto="Posição do rótulo">
            <Segmentado
              valor={kpi.posicaoRotulo ?? "acima"}
              onChange={(posicaoRotulo) => muda({ posicaoRotulo })}
              opcoes={[
                { valor: "acima", rotulo: "Acima do número" },
                { valor: "abaixo", rotulo: "Abaixo" },
              ]}
            />
          </Rotulo>
          <TamanhoAutomatico rotulo="Tamanho do rótulo (px)" valor={kpi.tamanhoRotulo} padrao={12} min={8} max={40} onChange={(tamanhoRotulo) => muda({ tamanhoRotulo })} />
          <Chave ligada={kpi.maiusculas !== false} onChange={(maiusculas) => muda({ maiusculas })}>
            Rótulo em MAIÚSCULAS
          </Chave>
          <CorCompacta rotulo="Cor do rótulo" cor={kpi.corRotulo} onChange={(corRotulo) => muda({ corRotulo })} textoNenhuma="Automática" />
          <AvisoCorRotuloAjustada estilo={kpi} />
        </div>
        <TamanhoAutomatico
          rotulo="Tamanho do número (px)"
          valor={kpi.tamanhoValor}
          padrao={36}
          min={10}
          max={160}
          onChange={(tamanhoValor) => muda({ tamanhoValor })}
          dica="Automático: o número cresce e encolhe junto com o card."
        />
        <Chave ligada={kpi.negritoValor !== false} onChange={(negritoValor) => muda({ negritoValor })}>
          Número em negrito
        </Chave>
        <CorCompacta rotulo="Cor do número" cor={kpi.corValor} onChange={(corValor) => muda({ corValor })} textoNenhuma="Automática" />
        <Rotulo texto="Alinhamento horizontal">
          <Segmentado
            valor={kpi.alinhamento ?? "centro"}
            onChange={alinhar}
            somenteIcone
            opcoes={[
              { valor: "esquerda", rotulo: "À esquerda", icone: <AlignLeft className="size-3.5" /> },
              { valor: "centro", rotulo: "Centralizado", icone: <AlignCenter className="size-3.5" /> },
              { valor: "direita", rotulo: "À direita", icone: <AlignRight className="size-3.5" /> },
            ]}
          />
          {alinharTitulo && <p className="mt-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">O título do card acompanha.</p>}
        </Rotulo>
        <Rotulo texto="Alinhamento vertical">
          <Segmentado
            valor={kpi.vertical ?? "centro"}
            onChange={(vertical) => muda({ vertical })}
            opcoes={[
              { valor: "topo", rotulo: "Topo" },
              { valor: "centro", rotulo: "Meio" },
              { valor: "base", rotulo: "Base" },
            ]}
          />
        </Rotulo>
        <Rotulo texto="Fundo do número">
          <Segmentado
            valor={tipoFundo}
            onChange={(v) => muda({ fundo: v === "gradiente" ? undefined : v === "nenhum" ? "nenhum" : "#f5f5f5" })}
            opcoes={[
              { valor: "gradiente", rotulo: "Degradê" },
              { valor: "nenhum", rotulo: "Nenhum" },
              { valor: "cor", rotulo: "Cor" },
            ]}
          />
        </Rotulo>
        {tipoFundo === "cor" && <CorCompacta rotulo="Cor do fundo" cor={kpi.fundo} onChange={(fundo) => muda({ fundo: fundo ?? "nenhum" })} semNenhuma />}
        <button type="button" onClick={() => mudarKpi(undefined)} className="text-[10px] font-semibold text-neutral-400 hover:text-bp-primary">
          Voltar ao visual padrão do número
        </button>
      </>
    ),
  };
}

/** Seção "Cartões por categoria" (Cartão e Medidor com campo em Eixo): um cartão por
 * categoria, como no weKnow — layout, cores, ordem, quantidade, "Outros" e cartão Total. */
function secaoCartoes(tipo: VisualizationType, settings: VisualizationSettings, mudar: (patch: Partial<VisualizationSettings>) => void, categorias: string[]): DefSecao {
  const ajustes = ajustesDe(settings);
  const kpi = settings.kpi ?? {};
  const mudarKpi = (patch: Partial<EstiloKpi>) => mudar({ kpi: { ...kpi, ...patch } });
  const cartao = tipo === "kpi";
  const nome = cartao ? "cartão" : "medidor";
  const ordemManual = settings.ordemManual?.length ? [...settings.ordemManual, ...categorias.filter((c) => !settings.ordemManual?.includes(c))] : categorias;
  function mover(indice: number, passo: number) {
    const lista = [...ordemManual];
    const destino = indice + passo;
    if (destino < 0 || destino >= lista.length) return;
    [lista[indice], lista[destino]] = [lista[destino], lista[indice]];
    mudar({ ordem: "manual", ordemManual: lista });
  }
  return {
    id: "cartoes",
    titulo: cartao ? "Cartões por categoria" : "Medidores por categoria",
    icone: <LayoutGrid className="size-3.5" />,
    resumo: cartao ? NOMES_LAYOUT[kpi.layoutCartoes ?? "auto"] : undefined,
    conteudo: (
      <>
        <p className="text-[10px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          Com um campo em Eixo, o visual mostra um {nome} para cada categoria (todas da mesma consulta). Sem Eixo, continua um número só.
        </p>
        {cartao && (
          <Rotulo texto="Layout">
            <Segmentado
              valor={kpi.layoutCartoes ?? "auto"}
              onChange={(layoutCartoes) => mudarKpi({ layoutCartoes })}
              opcoes={[
                { valor: "auto", rotulo: "Auto" },
                { valor: "coluna", rotulo: "Coluna" },
                { valor: "linha", rotulo: "Linha" },
                { valor: "grade", rotulo: "Grade" },
              ]}
            />
            <p className="mt-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">Auto: coluna em card alto, linha em card largo, grade no resto.</p>
          </Rotulo>
        )}
        <Chave
          ligada={kpi.paletaCartoes === "automatica"}
          onChange={(ligada) => mudarKpi({ paletaCartoes: ligada ? "automatica" : undefined })}
          dica="Uma cor por categoria; o texto fica branco ou preto conforme o contraste. Para escolher a cor de cada um, use Cores → Uma cor para cada."
        >
          Paleta automática (uma cor por {nome})
        </Chave>
        <Rotulo texto="Ordenação">
          <Segmentado
            valor={ajustes.ordem === "auto" || ajustes.ordem === "original" ? "maior" : ajustes.ordem}
            onChange={(ordem) => mudar(ordem === "manual" ? { ordem, ordemManual: ordemManual } : { ordem })}
            opcoes={[
              { valor: "maior", rotulo: "Maior→menor" },
              { valor: "menor", rotulo: "Menor→maior" },
              { valor: "nome", rotulo: "Nome" },
              { valor: "manual", rotulo: "Manual" },
            ]}
          />
        </Rotulo>
        {ajustes.ordem === "manual" && (
          <div className="rounded-md border border-neutral-200 dark:border-neutral-700">
            {ordemManual.length === 0 ? (
              <p className="px-2 py-2 text-[11px] text-neutral-500 dark:text-neutral-400">As categorias aparecem aqui quando o visual carregar.</p>
            ) : (
              <ul className="max-h-60 divide-y divide-neutral-100 overflow-y-auto dark:divide-neutral-800">
                {ordemManual.map((categoria, indice) => (
                  <li key={categoria} className="flex items-center gap-1 px-2 py-1 text-[11px] text-neutral-700 dark:text-neutral-200">
                    <span className="w-4 shrink-0 text-right tabular-nums text-neutral-400">{indice + 1}</span>
                    <span className="min-w-0 flex-1 truncate" title={categoria}>
                      {categoria}
                    </span>
                    <button type="button" onClick={() => mover(indice, -1)} disabled={indice === 0} aria-label={"Subir " + categoria} className="rounded p-0.5 text-neutral-400 hover:text-bp-primary disabled:opacity-30">
                      <ChevronUp className="size-3" />
                    </button>
                    <button type="button" onClick={() => mover(indice, 1)} disabled={indice === ordemManual.length - 1} aria-label={"Descer " + categoria} className="rounded p-0.5 text-neutral-400 hover:text-bp-primary disabled:opacity-30">
                      <ChevronDown className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <Rotulo texto="Limite de itens">
          <LimiteDeItens limite={ajustes.limite} onChange={(novoLimite) => mudar({ limite: novoLimite })} />
        </Rotulo>
        <Chave
          ligada={ajustes.agruparOutros}
          desabilitada={!limiteEfetivo(ajustes)}
          onChange={(agruparOutros) => mudar({ agruparOutros })}
          dica={!limiteEfetivo(ajustes) ? "Defina um limite para juntar o resto." : "As categorias que sobraram viram um " + nome + " “Outros”."}
        >
          Agrupar o resto em “Outros”
        </Chave>
        {cartao && (
          <>
            <Chave ligada={Boolean(kpi.mostrarTotal)} onChange={(mostrarTotal) => mudarKpi({ mostrarTotal })} dica="Total geral calculado no banco, na mesma consulta — certo também para Contagem distinta e Média.">
              Cartão “Total” no início
            </Chave>
            {kpi.mostrarTotal && (
              <Rotulo texto="Nome do cartão Total">
                <input value={kpi.rotuloTotal ?? ""} onChange={(event) => mudarKpi({ rotuloTotal: event.target.value || undefined })} placeholder="Total" maxLength={40} className={INPUT} />
              </Rotulo>
            )}
          </>
        )}
      </>
    ),
  };
}

const NOMES_LAYOUT: Record<string, string> = { auto: "Auto", coluna: "Coluna", linha: "Linha", grade: "Grade" };

/** Tamanho em px com a opção "Automático" (sem valor fixo). */
function TamanhoAutomatico({
  rotulo,
  valor,
  padrao,
  min,
  max,
  onChange,
  dica,
}: {
  rotulo: string;
  valor?: number;
  padrao: number;
  min: number;
  max: number;
  onChange: (valor: number | undefined) => void;
  dica?: string;
}) {
  const automatico = !valor;
  return (
    <Rotulo texto={rotulo}>
      <div className="flex items-center gap-1.5">
        <Chip ativo={automatico} onClick={() => onChange(automatico ? padrao : undefined)}>
          Automático
        </Chip>
        <div className={cx(automatico && "opacity-50")}>
          <Numero valor={valor ?? padrao} min={min} max={max} onChange={(v) => onChange(v)} rotuloAria={rotulo} estreito />
        </div>
      </div>
      {dica && <p className="mt-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">{dica}</p>}
    </Rotulo>
  );
}

const NOMES_LEGENDA: Record<string, string> = { auto: "Auto", topo: "Em cima", base: "Embaixo", direita: "À direita", oculta: "Oculta" };

const INPUT =
  "mt-1 w-full rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-xs text-neutral-800 outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100";

// ---------------------------------------------------------------------------
// Cores: seletor livre (o "quadrado de cores") e, se quiser, uma cor por barra/fatia

function EditorCores({
  cor,
  onCor,
  tipo,
  coresCategorias,
  onCoresCategorias,
  categorias,
}: {
  cor?: string;
  onCor?: (hex: string | undefined) => void;
  tipo: VisualizationType;
  coresCategorias?: Record<string, string>;
  onCoresCategorias: (cores: Record<string, string> | undefined) => void;
  categorias: string[];
}) {
  const [editando, setEditando] = useState<string | null>(null);
  const rosca = tipo === "donut";
  const cartoes = tipo === "kpi" || tipo === "gauge";
  const permitePorItem = tipo === "bar" || rosca || cartoes;
  const porItem = Boolean(coresCategorias);
  const nomeItem = rosca ? "fatia" : tipo === "kpi" ? "cartão" : tipo === "gauge" ? "medidor" : "barra";
  const nomeItens = rosca ? "fatias" : tipo === "kpi" ? "cartões" : tipo === "gauge" ? "medidores" : "barras";
  // Na rosca as fatias já vêm com cores diferentes; nas barras, a cor principal.
  const corDoItem = (categoria: string) => coresCategorias?.[categoria] ?? (rosca || cartoes ? undefined : (cor ?? COR_PADRAO));

  function pintar(categoria: string, hex: string) {
    onCoresCategorias({ ...(coresCategorias ?? {}), [categoria]: hex });
  }

  function voltarPadrao(categoria: string) {
    const proximo = { ...(coresCategorias ?? {}) };
    delete proximo[categoria];
    onCoresCategorias(proximo);
  }

  return (
    <>
      {onCor && (
        <Rotulo texto={porItem ? "Cor principal (barras sem cor própria)" : "Cor principal"}>
          <SeletorCor cor={cor ?? COR_PADRAO} onChange={(hex) => onCor(hex)} onPadrao={cor ? () => onCor(undefined) : undefined} />
        </Rotulo>
      )}

      {permitePorItem && (
        <>
          <Chave
            ligada={porItem}
            onChange={(v) => {
              onCoresCategorias(v ? {} : undefined);
              setEditando(null);
            }}
            dica={rosca ? "Escolha a cor de cada fatia." : cartoes ? "Escolha a cor de cada " + nomeItem + " (o texto fica branco ou preto conforme o contraste)." : "Escolha a cor de cada barra (gráfico com uma métrica)."}
          >
            Uma cor para cada {nomeItem}
          </Chave>

          {porItem && (
            <div className="rounded-md border border-neutral-200 dark:border-neutral-700">
              {categorias.length === 0 ? (
                <p className="px-2 py-2 text-[11px] text-neutral-500 dark:text-neutral-400">As {nomeItens} aparecem aqui quando o gráfico carregar.</p>
              ) : (
                <ul className="max-h-72 divide-y divide-neutral-100 overflow-y-auto dark:divide-neutral-800">
                  {categorias.map((categoria) => {
                    const corItem = corDoItem(categoria);
                    const propria = Boolean(coresCategorias?.[categoria]);
                    const aberto = editando === categoria;
                    return (
                      <li key={categoria}>
                        <div className="flex items-center gap-1.5 px-2 py-1">
                          <button
                            type="button"
                            onClick={() => setEditando(aberto ? null : categoria)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] text-neutral-700 hover:text-bp-primary dark:text-neutral-200"
                            title={"Mudar a cor de " + categoria}
                          >
                            <span
                              className={cx(
                                "size-4 shrink-0 rounded border",
                                corItem ? "border-black/10" : "border-dashed border-neutral-400",
                                aberto && "ring-2 ring-bp-primary ring-offset-1 dark:ring-offset-neutral-900",
                              )}
                              style={corItem ? { background: corItem } : undefined}
                            />
                            <span className="truncate">{categoria}</span>
                          </button>
                          {propria && (
                            <button
                              type="button"
                              onClick={() => voltarPadrao(categoria)}
                              title="Voltar à cor padrão"
                              aria-label={"Voltar à cor padrão de " + categoria}
                              className="shrink-0 rounded p-0.5 text-neutral-400 hover:text-bp-primary"
                            >
                              <RotateCcw className="size-3" />
                            </button>
                          )}
                        </div>
                        {aberto && (
                          <div className="px-2 pb-2">
                            <SeletorCor cor={corItem ?? COR_PADRAO} onChange={(hex) => pintar(categoria, hex)} />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {coresCategorias && Object.keys(coresCategorias).length > 0 && (
                <button
                  type="button"
                  onClick={() => onCoresCategorias({})}
                  className="w-full border-t border-neutral-100 px-2 py-1 text-left text-[10px] font-semibold text-neutral-400 hover:text-bp-primary dark:border-neutral-800"
                >
                  Limpar cores das {nomeItens}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

/** O "quadrado de cores" (escolha livre) + o código hex. */
function SeletorCor({ cor, onChange, onPadrao }: { cor: string; onChange: (hex: string) => void; onPadrao?: () => void }) {
  return (
    <div className="space-y-1.5">
      <HexColorPicker color={cor} onChange={onChange} style={{ width: "100%", height: 110 }} />
      <div className="flex items-center gap-1.5">
        <span className="size-6 shrink-0 rounded border border-black/10" style={{ background: cor }} />
        <HexColorInput color={cor} onChange={onChange} prefixed className={cx(INPUT, "mt-0 py-1 font-mono uppercase")} />
        {onPadrao && (
          <button type="button" onClick={onPadrao} title="Voltar à cor padrão" className="shrink-0 rounded px-1 py-1 text-[10px] font-semibold text-neutral-400 hover:text-bp-primary">
            Padrão
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Blocos de interface

function ListaSecoes({ secoes, modo, abertasIniciais }: { secoes: DefSecao[]; modo: "coluna" | "grade"; abertasIniciais: SecaoId[] }) {
  const [abertas, setAbertas] = useState<Set<SecaoId>>(() => new Set(abertasIniciais));
  const alternar = (id: SecaoId) =>
    setAbertas((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(id)) proximo.delete(id);
      else proximo.add(id);
      return proximo;
    });

  if (modo === "grade") {
    // Prévia do indicador (área larga): cartões lado a lado, todos abertos.
    return (
      <div className="grid items-start gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {secoes.map((secao) => (
          <div key={secao.id} className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
            <p className="flex items-center gap-2 border-b border-neutral-100 px-3 py-2 text-xs font-semibold text-neutral-800 dark:border-neutral-800 dark:text-neutral-100">
              <span className="grid size-5 place-items-center rounded bg-bp-primary-muted text-bp-primary">{secao.icone}</span>
              <span className="flex-1">{secao.titulo}</span>
              {secao.chave && <Interruptor ligado={secao.chave.ligada} onChange={secao.chave.onChange} rotulo={secao.titulo} />}
            </p>
            <div className="space-y-2.5 p-3">{secao.conteudo}</div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
      {secoes.map((secao) => {
        const aberta = abertas.has(secao.id);
        return (
          <div key={secao.id}>
            <div className="flex items-center hover:bg-neutral-50 dark:hover:bg-neutral-800/60">
              <button
                type="button"
                onClick={() => alternar(secao.id)}
                aria-expanded={aberta}
                className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-3 pr-2 text-left"
              >
                <ChevronDown className={cx("size-3.5 shrink-0 text-neutral-400 transition-transform", !aberta && "-rotate-90")} />
                <span className={cx("grid size-5 shrink-0 place-items-center rounded", aberta ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-400")}>{secao.icone}</span>
                <span className="flex-1 truncate text-xs font-semibold text-neutral-800 dark:text-neutral-100">{secao.titulo}</span>
                {!aberta && secao.resumo && <span className="max-w-[45%] truncate text-[10px] text-neutral-400">{secao.resumo}</span>}
              </button>
              {secao.chave && (
                <span className="shrink-0 pr-3">
                  <Interruptor ligado={secao.chave.ligada} onChange={secao.chave.onChange} rotulo={(secao.chave.ligada ? "Desligar " : "Ligar ") + secao.titulo} />
                </span>
              )}
            </div>
            {aberta && <div className="space-y-2.5 px-3 pb-3 pt-0.5">{secao.conteudo}</div>}
          </div>
        );
      })}
    </div>
  );
}

function Rotulo({ texto, children }: { texto: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{texto}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

/** Número / R$ / % em botões (usado na aba Formatar e na "Aparência" do editor). */
export function SeletorFormato({ valor, onChange }: { valor: VisualizationSettings["numberFormat"]; onChange: (valor: VisualizationSettings["numberFormat"]) => void }) {
  return (
    <Segmentado
      valor={valor}
      onChange={onChange}
      opcoes={[
        { valor: "number", rotulo: "Número" },
        { valor: "currency", rotulo: "R$" },
        { valor: "percent", rotulo: "%" },
      ]}
    />
  );
}

type OpcaoSegmentada<T extends string> = { valor: T; rotulo: string; icone?: ReactNode };

/** Botões lado a lado (um só ativo). "somenteIcone" mostra só o ícone e o nome da opção ativa embaixo. */
function Segmentado<T extends string>({
  valor,
  opcoes,
  onChange,
  somenteIcone = false,
}: {
  valor: T;
  opcoes: OpcaoSegmentada<T>[];
  onChange: (valor: T) => void;
  somenteIcone?: boolean;
}) {
  const ativa = opcoes.find((o) => o.valor === valor);
  return (
    <div>
      <div
        className="grid gap-0.5 rounded-md border border-neutral-200 bg-neutral-50 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/60"
        style={{ gridTemplateColumns: "repeat(" + opcoes.length + ", minmax(0, 1fr))" }}
        role="radiogroup"
      >
        {opcoes.map((opcao) => {
          const marcado = opcao.valor === valor;
          return (
            <button
              key={opcao.valor}
              type="button"
              role="radio"
              aria-checked={marcado}
              title={opcao.rotulo}
              aria-label={opcao.rotulo}
              onClick={() => onChange(opcao.valor)}
              className={cx(
                "flex min-w-0 items-center justify-center gap-1 rounded px-1 py-1 text-[11px] font-medium transition-colors",
                marcado
                  ? "bg-white text-bp-primary shadow-sm ring-1 ring-bp-primary/40 dark:bg-neutral-900"
                  : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100",
              )}
            >
              {opcao.icone}
              {!somenteIcone && <span className="truncate">{opcao.rotulo}</span>}
            </button>
          );
        })}
      </div>
      {somenteIcone && ativa && <p className="mt-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">{ativa.rotulo}</p>}
    </div>
  );
}

/** Limite de itens do visual: botões (Sem limite (-1), 3, 5, 10, 15, 20) e o campo "Outro"
 * (-1 ou 1 a 500), aplicado ao digitar com debounce. Clicar num botão põe o número no
 * campo; enquanto se digita, nenhum botão fica marcado. Só quem edita vê isto. */
function LimiteDeItens({ limite, onChange }: { limite: number | undefined; onChange: (limite: number) => void }) {
  const atual = limite && limite > 0 ? limite : -1;
  const [texto, setTexto] = useState(String(atual));
  const [digitado, setDigitado] = useState(false);
  const numero = Number(texto);
  const valido = texto.trim() !== "" && Number.isInteger(numero) && (numero === -1 || (numero >= 1 && numero <= 500));
  // Valor mudou por fora (outro card, desfazer…): o campo acompanha, se não está sendo editado.
  useEffect(() => {
    if (!digitado) setTexto(String(atual));
  }, [atual, digitado]);
  useEffect(() => {
    if (!digitado || !valido || numero === atual) return;
    const espera = setTimeout(() => onChange(numero), 500);
    return () => clearTimeout(espera);
  }, [texto, digitado, valido, numero, atual, onChange]);
  return (
    <>
      <div className="grid grid-cols-3 gap-1">
        {QUANTIDADES.map((q) => (
          <Chip
            key={q}
            ativo={!digitado && atual === q}
            onClick={() => {
              setDigitado(false);
              setTexto(String(q));
              onChange(q);
            }}
          >
            {q === -1 ? "Sem limite (-1)" : String(q)}
          </Chip>
        ))}
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        <span className="text-[10px] text-neutral-500 dark:text-neutral-400">Outro:</span>
        <input
          type="number"
          min={-1}
          max={500}
          step={1}
          value={texto}
          onChange={(event) => {
            setDigitado(true);
            setTexto(event.target.value);
          }}
          className={cx(INPUT, "mt-0 w-20 py-1", valido ? "" : "border-red-400 focus:border-red-500")}
          aria-label="Limite de itens (-1 = sem limite)"
          aria-invalid={!valido}
        />
        {!valido && <span className="text-[10px] text-red-600 dark:text-red-400">Use -1 ou 1 a 500</span>}
      </div>
    </>
  );
}

function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={cx(
        "truncate rounded-md border px-1 py-1 text-[11px] font-medium transition-colors",
        ativo
          ? "border-bp-primary bg-bp-primary-muted text-bp-primary"
          : "border-neutral-200 text-neutral-600 hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300",
      )}
    >
      {children}
    </button>
  );
}

/** Chave liga/desliga (switch) com o texto à esquerda. */
function Chave({
  ligada,
  onChange,
  desabilitada = false,
  dica,
  children,
}: {
  ligada: boolean;
  onChange: (ligada: boolean) => void;
  desabilitada?: boolean;
  dica?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligada}
      disabled={desabilitada}
      title={dica}
      onClick={() => onChange(!ligada)}
      className="flex w-full items-center justify-between gap-2 text-left text-xs text-neutral-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-neutral-300"
    >
      <span className="min-w-0">{children}</span>
      <Bolinha ligada={ligada} />
    </button>
  );
}

function Bolinha({ ligada }: { ligada: boolean }) {
  return (
    <span className={cx("relative block h-4 w-7 shrink-0 rounded-full transition-colors", ligada ? "bg-bp-primary" : "bg-neutral-300 dark:bg-neutral-600")}>
      <span className={cx("absolute top-0.5 size-3 rounded-full bg-white shadow transition-all", ligada ? "left-3.5" : "left-0.5")} />
    </span>
  );
}

/** Só o liga/desliga (sem texto), pro cabeçalho das seções. */
function Interruptor({ ligado, onChange, rotulo }: { ligado: boolean; onChange: (ligado: boolean) => void; rotulo: string }) {
  return (
    <button type="button" role="switch" aria-checked={ligado} aria-label={rotulo} title={rotulo} onClick={() => onChange(!ligado)} className="block">
      <Bolinha ligada={ligado} />
    </button>
  );
}

/** Opção com um desenho em miniatura (posição da legenda, do número na barra…). */
function OpcaoDesenho({ ativo, onClick, rotulo, children }: { ativo: boolean; onClick: () => void; rotulo: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      title={rotulo}
      className={cx(
        "flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-[10px] font-medium transition-colors",
        ativo
          ? "border-bp-primary bg-bp-primary-muted text-bp-primary"
          : "border-neutral-200 text-neutral-500 hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-400",
      )}
    >
      {children}
      <span className="w-full truncate text-center">{rotulo}</span>
    </button>
  );
}

/** Desenho de um gráfico com a legenda na posição escolhida. */
function MiniLegenda({ posicao }: { posicao: "auto" | "topo" | "base" | "direita" | "oculta" }) {
  const legenda = <span className="block h-[3px] w-3 rounded-full bg-current opacity-80" />;
  const barras = (
    <span className="flex flex-1 items-end justify-center gap-[2px]">
      <span className="block h-2 w-[3px] rounded-sm bg-current opacity-50" />
      <span className="block h-3 w-[3px] rounded-sm bg-current opacity-50" />
      <span className="block h-1.5 w-[3px] rounded-sm bg-current opacity-50" />
    </span>
  );
  return (
    <span className={cx("flex h-6 w-9 gap-[2px] rounded-sm border border-current/40 p-[3px]", posicao === "direita" ? "flex-row items-center" : "flex-col items-center")}>
      {posicao === "topo" && legenda}
      {posicao === "auto" && <Sparkles className="m-auto size-3 opacity-80" />}
      {posicao !== "auto" && barras}
      {(posicao === "base" || posicao === "direita") && legenda}
    </span>
  );
}

/** Desenho de uma barra com o número na ponta ou dentro. */
function MiniBarra({ rotuloDentro }: { rotuloDentro: boolean }) {
  return (
    <span className="flex h-6 w-9 items-end justify-center gap-[3px] rounded-sm border border-current/40 p-[3px]">
      <span className="relative block h-full w-2.5">
        <span className="absolute bottom-0 block h-3 w-full rounded-sm bg-current opacity-50" />
        <span className={cx("absolute left-1/2 block h-[2px] w-1.5 -translate-x-1/2 rounded-full bg-current", rotuloDentro ? "bottom-1.5" : "bottom-[14px]")} />
      </span>
      <span className="relative block h-full w-2.5">
        <span className="absolute bottom-0 block h-2 w-full rounded-sm bg-current opacity-50" />
        <span className={cx("absolute left-1/2 block h-[2px] w-1.5 -translate-x-1/2 rounded-full bg-current", rotuloDentro ? "bottom-0.5" : "bottom-[10px]")} />
      </span>
    </span>
  );
}
