import { useState, type ReactNode } from "react";
import { HexColorInput, HexColorPicker } from "react-colorful";
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  Database,
  Gauge,
  LineChart,
  Paintbrush,
  Palette,
  Pencil,
  PieChart,
  Plus,
  Search,
  Sigma,
  SlidersHorizontal,
  Table2,
  FileSpreadsheet,
  X,
} from "lucide-react";

import { AjustesGraficoPanel } from "./AjustesGraficoPanel";
import { FormatarVisual } from "./FormatarVisual";
import type { OpcoesDados } from "@/features/paineis/carregamento";
import { ItemDeMenu, MenuFlutuante, TIPO_ARRASTO } from "./ConstrucaoVisual";
import { IconeTipoCampo } from "./IconeTipoCampo";
import { CONTAGEM_DE_REGISTROS, OPCOES_DE_TIPO, campoContagemDeRegistros, rotuloDoTipo, tipoDoCampo } from "./campos";
import type { CatalogDataset, CatalogField, DashboardTile, TipoCampo, VisualizationSettings, VisualizationType } from "./types";

const TIPOS: { type: VisualizationType; label: string; icon: typeof Sigma }[] = [
  { type: "kpi", label: "Indicador", icon: Sigma },
  { type: "bar", label: "Barras", icon: BarChart3 },
  { type: "line", label: "Linha", icon: LineChart },
  { type: "table", label: "Tabela", icon: Table2 },
  { type: "planilha", label: "Planilha", icon: FileSpreadsheet },
  { type: "donut", label: "Rosca", icon: PieChart },
  { type: "gauge", label: "Meta (gauge)", icon: Gauge },
  { type: "progress", label: "Barra de progresso", icon: SlidersHorizontal },
];

/** Visual em construção (fluxo Power BI): o tipo escolhido, os poços (Valores/Eixo) e a
 * formatação vêm do StudioPage — ver ConstrucaoVisual.tsx. */
export type ConstrucaoVisual = {
  tipo: VisualizationType;
  orientation?: VisualizationSettings["orientation"];
  onTipo: (type: VisualizationType, orientation?: VisualizationSettings["orientation"]) => void;
  pocos: ReactNode;
  formatar: ReactNode;
};

/** Galeria de visuais (estilo "Visualizações" do Power BI). Barras e colunas são o
 * mesmo tipo "bar" com orientação diferente. */
export type VisualGaleria = {
  id: string;
  type: VisualizationType;
  label: string;
  icon: typeof Sigma;
  orientation?: VisualizationSettings["orientation"];
  iconClass?: string;
};

export const GALERIA_VISUAIS: VisualGaleria[] = [
  { id: "kpi", type: "kpi", label: "Cartão (KPI)", icon: Sigma },
  { id: "colunas", type: "bar", label: "Colunas", icon: BarChart3, orientation: "vertical" },
  { id: "barras", type: "bar", label: "Barras horizontais", icon: BarChart3, orientation: "horizontal", iconClass: "rotate-90" },
  { id: "linha", type: "line", label: "Linha", icon: LineChart },
  { id: "rosca", type: "donut", label: "Rosca", icon: PieChart },
  { id: "gauge", type: "gauge", label: "Medidor (meta)", icon: Gauge },
  { id: "progresso", type: "progress", label: "Barra de progresso (meta)", icon: SlidersHorizontal },
  { id: "tabela", type: "table", label: "Tabela", icon: Table2 },
  { id: "planilha", type: "planilha", label: "Planilha", icon: FileSpreadsheet },
];

const CORES = ["#1a707e", "#2a78d6", "#4a3aa7", "#eda100", "#e34948", "#e87ba4"];

const PADRAO: VisualizationSettings = { showDataLabels: true, numberFormat: "number", orientation: "vertical" };

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

function visualAtivo(visual: VisualGaleria, tile?: DashboardTile): boolean {
  if (!tile || tile.visualization !== visual.type) return false;
  if (visual.type !== "bar") return true;
  return (tile.visualizationSettings?.orientation ?? "vertical") === visual.orientation;
}

export type ValorDoVisual = { key: string; label: string; papel: "eixo" | "valor"; tipo?: TipoCampo };

/** Coluna "Visualizações" (estilo Power BI): galeria de tipos de visual, os campos
 * (eixo/valores) do card selecionado e a aba "Formatar" com o "Personalizar gráfico".
 * Sem card selecionado, clicar num visual abre o "Novo indicador" já com esse tipo. */
export function PainelVisualizacoes({
  tile,
  fonte,
  valores,
  onChange,
  onLimparSelecao,
  onNovoVisual,
  onEditarIndicador,
  construcao,
  onAplicarDadosATodos,
  totalVisuais,
}: {
  tile?: DashboardTile;
  fonte?: string;
  valores: ValorDoVisual[];
  onChange: (patch: Partial<DashboardTile>) => void;
  onAplicarDadosATodos?: (dados: OpcoesDados) => void;
  totalVisuais?: number;
  onLimparSelecao: () => void;
  onNovoVisual: (type: VisualizationType, orientation?: VisualizationSettings["orientation"]) => void;
  onEditarIndicador?: () => void;
  construcao?: ConstrucaoVisual;
}) {
  const [aba, setAba] = useState<"criar" | "formatar">("criar");
  const abaAtual = tile || construcao ? aba : "criar";
  const eixo = valores.filter((valor) => valor.papel === "eixo");
  const medidas = valores.filter((valor) => valor.papel === "valor");

  function escolher(visual: VisualGaleria) {
    if (construcao) {
      construcao.onTipo(visual.type, visual.orientation);
      return;
    }
    if (!tile) {
      onNovoVisual(visual.type, visual.orientation);
      return;
    }
    const settings = tile.visualizationSettings ?? PADRAO;
    onChange({
      visualization: visual.type,
      visualizationSettings: visual.orientation ? { ...settings, orientation: visual.orientation } : settings,
    });
  }

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="border-b border-neutral-100 px-3 pb-2 pt-3 dark:border-neutral-800">
        <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Visualizações</h2>
        <div className="mt-2 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAba("criar")}
            title="Criar visual"
            className={cx(
              "flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold",
              abaAtual === "criar" ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-500 hover:text-bp-primary dark:text-neutral-400",
            )}
          >
            <BarChart3 className="size-3.5" /> Criar visual
          </button>
          <button
            type="button"
            disabled={!tile && !construcao}
            onClick={() => setAba("formatar")}
            title={tile ? "Formatar o visual selecionado" : "Selecione um card no canvas para formatar"}
            className={cx(
              "flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-40",
              abaAtual === "formatar" ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-500 hover:text-bp-primary dark:text-neutral-400",
            )}
          >
            <Paintbrush className="size-3.5" /> Formatar
          </button>
          <button
            type="button"
            onClick={() => {
              if (construcao && !window.confirm("Começar um visual novo? Alterações não salvas do visual em construção serão descartadas.")) return;
              setAba("criar");
              onLimparSelecao();
              onNovoVisual("kpi");
            }}
            title="Criar um visual novo no painel (sem alterar o selecionado)"
            className="ml-auto flex items-center gap-1 rounded-md bg-bp-primary px-2 py-1 text-[11px] font-semibold text-white hover:bg-bp-primary-hover"
          >
            <Plus className="size-3.5" /> Novo visual
          </button>
        </div>
      </div>

      {abaAtual === "criar" ? (
        <div className="p-3">
          <div className="grid grid-cols-4 gap-1">
            {GALERIA_VISUAIS.map((visual) => {
              const Icone = visual.icon;
              const ativo = construcao
              ? construcao.tipo === visual.type && (visual.type !== "bar" || (construcao.orientation ?? "vertical") === visual.orientation)
              : visualAtivo(visual, tile);
              return (
                <button
                  key={visual.id}
                  type="button"
                  title={tile ? visual.label : visual.label + " — novo indicador"}
                  onClick={() => escolher(visual)}
                  className={cx(
                    "grid aspect-square place-items-center rounded-md border",
                    ativo
                      ? "border-bp-primary bg-bp-primary-muted text-bp-primary"
                      : "border-transparent text-neutral-500 hover:border-bp-primary/40 hover:bg-neutral-50 hover:text-bp-primary dark:text-neutral-400 dark:hover:bg-neutral-800",
                  )}
                >
                  <Icone className={cx("size-5", visual.iconClass)} />
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-neutral-100 pt-3 dark:border-neutral-800">
            {construcao ? (
              construcao.pocos
            ) : !tile ? (
              <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                Clique num card do canvas para ver e trocar o visual dele — ou escolha um visual acima para criar um indicador novo.
              </p>
            ) : (
              <>
                <div className="flex items-start justify-between gap-1">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-neutral-800 dark:text-neutral-100" title={tile.title}>
                      {tile.title}
                    </p>
                    {fonte && (
                      <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-neutral-500 dark:text-neutral-400" title={fonte}>
                        <Database className="size-3 shrink-0" /> {fonte}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onLimparSelecao}
                    title="Desmarcar card"
                    className="shrink-0 rounded p-0.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
                <PocoDeCampos titulo="Eixo / Categoria" itens={eixo} vazio="Sem categoria" />
                <PocoDeCampos titulo="Valores" itens={medidas} vazio="Sem valores" />
                {onEditarIndicador && (
                  <button
                    type="button"
                    onClick={onEditarIndicador}
                    className="mt-3 flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-neutral-300 px-2 py-1.5 text-[11px] font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
                  >
                    <Pencil className="size-3" /> Editar campos do indicador
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      ) : construcao ? (
        <div className="p-3">{construcao.formatar}</div>
      ) : tile ? (
        <div className="p-3">
          <FormatarVisual tile={tile} onChange={onChange} onAplicarDadosATodos={onAplicarDadosATodos} totalVisuais={totalVisuais} />
        </div>
      ) : null}
    </section>
  );
}

function PocoDeCampos({ titulo, itens, vazio }: { titulo: string; itens: ValorDoVisual[]; vazio: string }) {
  return (
    <div className="mt-3">
      <p className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">{titulo}</p>
      <div className="mt-1 space-y-1">
        {itens.length === 0 ? (
          <p className="rounded-md border border-dashed border-neutral-200 px-2 py-1.5 text-[11px] text-neutral-400 dark:border-neutral-700">{vazio}</p>
        ) : (
          itens.map((item) => (
            <p
              key={item.key}
              title={item.key}
              className="flex items-center gap-1 truncate rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 text-[11px] text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
            >
              {item.papel === "valor" ? <Sigma className="size-3 shrink-0 text-neutral-400" /> : <IconeTipoCampo tipo={item.tipo} className="size-3 shrink-0 text-neutral-400" />}
              <span className="truncate">{item.label}</span>
            </p>
          ))
        )}
      </div>
    </div>
  );
}

/** Coluna "Dados" (estilo Power BI): os metadados escolhidos para o painel, como
 * tabelas expansíveis com os campos, busca, botão de editar cada metadado e atalho
 * pra criar um indicador já com a fonte selecionada. */
export function PainelDados({
  datasets,
  metadados,
  onEditar,
  onEditarMetadado,
  onNovoIndicador,
  marcados,
  onMarcar,
  onAlterarCampo,
  }: {
  datasets: CatalogDataset[];
  metadados: string[];
  onEditar: () => void;
  onEditarMetadado?: (datasetId: string) => void;
  onNovoIndicador: (datasetId: string) => void;
  /** Campos usados no visual em construção ("idDoMetadado:campo") — viram checkbox marcado. */
  marcados?: string[];
  /** Marcar/desmarcar um campo pro visual em construção (fluxo Power BI). */
  onMarcar?: (datasetId: string, campo: CatalogField) => void;
  /** Trocar o tipo ou o nome amigável de um campo (grava no metadado, como manual). */
  onAlterarCampo?: (datasetId: string, campo: CatalogField, patch: { tipo?: TipoCampo; label?: string }) => void;
  }) {
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set(metadados.slice(0, 1)));
  const [menuCampo, setMenuCampo] = useState<{ datasetId: string; campo: CatalogField; x: number; y: number } | null>(null);
  const tipoDoMenu = menuCampo ? tipoDoCampo(menuCampo.campo) : null;

  function renomearCampo(datasetId: string, campo: CatalogField) {
    setMenuCampo(null);
    if (!onAlterarCampo) return;
    const nome = window.prompt("Nome amigável de " + campo.key + " (vale para todos os visuais desta fonte):", campo.label);
    if (nome !== null && nome.trim() !== campo.label) onAlterarCampo(datasetId, campo, { label: nome.trim() });
  }
  const [busca, setBusca] = useState("");
  const termo = normalizar(busca);
  const fontes = metadados.map((id) => ({ id, dataset: datasets.find((item) => item.id === id) }));

  function alternar(id: string) {
    setAbertos((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(id)) proximo.delete(id);
      else proximo.add(id);
      return proximo;
    });
  }

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="border-b border-neutral-100 px-3 pb-2 pt-3 dark:border-neutral-800">
        <div className="flex items-center justify-between gap-1">
          <h2 className="flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
            Dados
            <span className="rounded-full bg-bp-primary-muted px-1.5 text-[10px] font-semibold text-bp-primary">{metadados.length}</span>
          </h2>
          <button
            type="button"
            onClick={onEditar}
            title="Adicionar ou tirar metadados deste painel"
            className="flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] font-semibold text-bp-primary hover:bg-bp-primary-muted"
          >
            <Plus className="size-3" /> Metadados
          </button>
        </div>
        <label className="relative mt-2 block">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
          <input
            value={busca}
            onChange={(event) => setBusca(event.target.value)}
            placeholder="Pesquisar"
            className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-7 pr-2 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </label>
      </div>

      <div className="p-2">
        {fontes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-neutral-200 p-3 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            Este painel ainda não tem metadados.
            <button type="button" onClick={onEditar} className="mt-2 block w-full font-semibold text-bp-primary hover:underline">
              Escolher metadados
            </button>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {fontes.map(({ id, dataset }) => {
              if (!dataset) {
                return (
                  <li key={id} className="rounded-md border border-dashed border-neutral-200 p-2 text-[11px] text-neutral-500 dark:border-neutral-800">
                    Fonte {id} não está mais no catálogo.
                  </li>
                );
              }
              const campos = [...dataset.metrics, ...dataset.fields.filter((campo) => !dataset.metrics.some((m) => m.key === campo.key))];
              const nomeBate = !termo || normalizar(dataset.name).includes(termo);
              const camposVisiveis = termo && !nomeBate ? campos.filter((campo) => normalizar(campo.label + " " + campo.key).includes(termo)) : campos;
              if (termo && !nomeBate && camposVisiveis.length === 0) return null;
              const aberto = abertos.has(id) || (termo !== "" && !nomeBate);
              return (
                <li key={id}>
                  <div className="group flex items-center gap-0.5 rounded-md px-1 py-1 hover:bg-neutral-50 dark:hover:bg-neutral-800">
                    <button
                      type="button"
                      onClick={() => alternar(id)}
                      className="flex min-w-0 flex-1 items-center gap-1 text-left text-xs text-neutral-800 hover:text-bp-primary dark:text-neutral-100"
                      title={dataset.description ?? dataset.name}
                    >
                      <ChevronRight className={cx("size-3 shrink-0 transition-transform", aberto && "rotate-90")} />
                      <Table2 className="size-3.5 shrink-0 text-neutral-400" />
                      <span className="truncate">{dataset.name}</span>
                    </button>
                    {onEditarMetadado && (
                      <button
                        type="button"
                        onClick={() => onEditarMetadado(dataset.id)}
                        title={"Editar o metadado " + dataset.name}
                        aria-label={"Editar o metadado " + dataset.name}
                        className="shrink-0 rounded p-0.5 text-neutral-400 hover:bg-bp-primary-muted hover:text-bp-primary"
                      >
                        <Pencil className="size-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNovoIndicador(dataset.id)}
                      title={"Novo indicador com " + dataset.name}
                      aria-label={"Novo indicador com " + dataset.name}
                      className="shrink-0 rounded p-0.5 text-bp-primary hover:bg-bp-primary-muted"
                    >
                      <Plus className="size-3" />
                    </button>
                  </div>
                  {aberto && (
                    <ul className="ml-4 max-h-64 overflow-y-auto border-l border-neutral-100 py-0.5 pl-1.5 dark:border-neutral-800">
                      {onMarcar && (!termo || nomeBate || normalizar("contagem de registros").includes(termo)) && (
                        <LinhaCampo
                          datasetId={id}
                          campo={campoContagemDeRegistros()}
                          marcado={marcados?.includes(id + ":" + CONTAGEM_DE_REGISTROS) ?? false}
                          onMarcar={onMarcar}
                        />
                      )}
                      {camposVisiveis.map((campo) => (
                        <LinhaCampo
                          key={campo.key}
                          datasetId={id}
                          campo={campo}
                          marcado={marcados?.includes(id + ":" + campo.key) ?? false}
                          onMarcar={onMarcar}
                          onMenu={
                            onAlterarCampo
                              ? (x, y) => setMenuCampo((atual) => (atual && atual.datasetId === id && atual.campo.key === campo.key ? null : { datasetId: id, campo, x, y }))
                              : undefined
                          }
                        />
                      ))}
                      {camposVisiveis.length === 0 && <li className="px-1 py-0.5 text-[11px] text-neutral-400">Nenhum campo.</li>}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        </div>
        {menuCampo && tipoDoMenu && onAlterarCampo && (
          <MenuFlutuante x={menuCampo.x} y={menuCampo.y} onFechar={() => setMenuCampo(null)}>
            <p className="truncate px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400" title={menuCampo.campo.key}>
              Tipo de {menuCampo.campo.key}
            </p>
            {OPCOES_DE_TIPO.map((opcao) => (
              <ItemDeMenu
                key={opcao.value}
                ativo={opcao.value === tipoDoMenu}
                onClick={() => {
                  const alvo = menuCampo;
                  setMenuCampo(null);
                  if (opcao.value !== tipoDoMenu) onAlterarCampo(alvo.datasetId, alvo.campo, { tipo: opcao.value });
                }}
              >
                {opcao.label}
              </ItemDeMenu>
            ))}
            <div className="my-1 border-t border-neutral-100 dark:border-neutral-800" />
            <ItemDeMenu icone={<Pencil className="size-3" />} onClick={() => renomearCampo(menuCampo.datasetId, menuCampo.campo)}>
              Renomear campo…
            </ItemDeMenu>
            {menuCampo.campo.tipo_manual && (
              <p className="px-3 pb-1 pt-1 text-[10px] text-neutral-400">Tipo escolhido à mão — a redetecção não muda.</p>
            )}
          </MenuFlutuante>
        )}
        </section>
        );
        }

        /** Uma linha de campo na coluna Dados: checkbox (fluxo Power BI), ícone do tipo, nome,
         * arrastável para Valores/Eixo, e o ▾ com tipo e nome amigável. */
        function LinhaCampo({
          datasetId,
          campo,
          marcado,
          onMarcar,
          onMenu,
        }: {
          datasetId: string;
          campo: CatalogField;
          marcado: boolean;
          onMarcar?: (datasetId: string, campo: CatalogField) => void;
          onMenu?: (x: number, y: number) => void;
        }) {
          const contagem = campo.key === CONTAGEM_DE_REGISTROS;
          return (
            <li
              title={contagem ? "COUNT(*): conta as linhas da fonte" : campo.description ? campo.key + " — " + campo.description : campo.key + " · " + rotuloDoTipo(tipoDoCampo(campo))}
              draggable={Boolean(onMarcar)}
              onDragStart={(event) => {
                event.dataTransfer.setData(TIPO_ARRASTO, JSON.stringify({ dataset: datasetId, key: campo.key }));
                event.dataTransfer.effectAllowed = "copy";
              }}
              className={cx(
                "group/campo flex items-center gap-1.5 rounded px-1 py-0.5 text-[11px] text-neutral-700 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800",
                onMarcar && "cursor-grab active:cursor-grabbing",
                contagem && "font-semibold",
              )}
            >
              {onMarcar && (
                <input
                  type="checkbox"
                  checked={marcado}
                  onChange={() => onMarcar(datasetId, campo)}
                  aria-label={"Usar " + campo.label + " no visual"}
                  className="size-3.5 shrink-0 cursor-pointer accent-bp-primary"
                />
              )}
              <IconeCampo campo={campo} />
              {onMarcar ? (
                <button type="button" onClick={() => onMarcar(datasetId, campo)} className="min-w-0 flex-1 truncate text-left hover:text-bp-primary">
                  {campo.label}
                </button>
              ) : (
                <span className="min-w-0 flex-1 truncate">{campo.label}</span>
              )}
              {onMenu && !contagem && (
                <button
                  type="button"
                  onClick={(event) => {
                    const caixa = event.currentTarget.getBoundingClientRect();
                    onMenu(caixa.right - 224, caixa.bottom + 4);
                  }}
                  aria-label={"Tipo e nome de " + campo.label}
                  title={"Tipo: " + rotuloDoTipo(tipoDoCampo(campo)) + " — trocar tipo ou nome"}
                  className="shrink-0 rounded p-0.5 text-neutral-400 opacity-0 hover:bg-bp-primary-muted hover:text-bp-primary focus:opacity-100 group-hover/campo:opacity-100"
                >
                  <ChevronDown className="size-3" />
                </button>
              )}
            </li>
          );
        }

        /** "Personalizar gráfico" do card selecionado no canvas: título, tipo de gráfico,
 * formato dos números, meta, cor e os ajustes finos (quantidade, ordem, legenda…).
 * Mexe só no card do painel — o indicador salvo continua igual. "embutido" tira a
 * moldura/cabeçalho e a grade de tipos (usado dentro da aba "Formatar"). */
export function PersonalizarGraficoPanel({
  tile,
  fonte,
  onChange,
  onClose,
  embutido = false,
}: {
  tile: DashboardTile;
  fonte?: string;
  onChange: (patch: Partial<DashboardTile>) => void;
  onClose: () => void;
  embutido?: boolean;
}) {
  const [corAberta, setCorAberta] = useState(false);
  const settings = tile.visualizationSettings ?? PADRAO;
  const mudarSettings = (patch: Partial<VisualizationSettings>) => onChange({ visualizationSettings: { ...settings, ...patch } });
  const temAjustes = tile.visualization === "bar" || tile.visualization === "line" || tile.visualization === "donut";

  return (
    <section
      className={
        embutido
          ? ""
          : "rounded-xl border border-bp-primary/40 bg-white p-4 shadow-sm ring-1 ring-bp-primary/20 dark:bg-neutral-900"
      }
    >
      {!embutido && (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
              <SlidersHorizontal className="size-4 text-bp-primary" /> Personalizar gráfico
            </h2>
            {fonte && (
              <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-neutral-500 dark:text-neutral-400" title={fonte}>
                <Database className="size-3 shrink-0" /> {fonte}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Fechar"
            className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      <label className={cx(embutido ? "" : "mt-3", "block text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400")}>
        Título
        <input
          value={tile.title}
          onChange={(event) => onChange({ title: event.target.value })}
          className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-xs font-normal normal-case tracking-normal text-neutral-800 outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
        />
      </label>

      {!embutido && (
        <>
          <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Tipo de gráfico</p>
          <div className="mt-1 grid grid-cols-3 gap-1">
            {TIPOS.map(({ type, label, icon: Icone }) => (
              <button
                key={type}
                type="button"
                title={label}
                onClick={() => onChange({ visualization: type })}
                className={cx(
                  "flex flex-col items-center gap-0.5 rounded-md border px-1 py-1.5 text-[10px] font-medium",
                  tile.visualization === type
                    ? "border-bp-primary bg-bp-primary-muted text-bp-primary"
                    : "border-neutral-200 text-neutral-500 hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-400",
                )}
              >
                <Icone className="size-4" />
                {label}
              </button>
            ))}
          </div>
        </>
      )}

      <div className={cx("mt-3 grid gap-2", embutido ? "grid-cols-1" : "grid-cols-2")}>
        <label className="text-[11px] text-neutral-500 dark:text-neutral-400">
          Formato
          <select
            value={settings.numberFormat}
            onChange={(event) => mudarSettings({ numberFormat: event.target.value as VisualizationSettings["numberFormat"] })}
            className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-xs text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
          >
            <option value="number">Número</option>
            <option value="currency">Moeda (R$)</option>
            <option value="percent">Percentual</option>
          </select>
        </label>
        <label className="text-[11px] text-neutral-500 dark:text-neutral-400">
          Meta
          <input
            type="number"
            value={settings.goal ?? ""}
            onChange={(event) => mudarSettings({ goal: event.target.value === "" ? undefined : Number(event.target.value) })}
            placeholder="opcional"
            className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-xs text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
          />
        </label>
        {tile.visualization === "bar" && !embutido && (
          <label className="col-span-2 text-[11px] text-neutral-500 dark:text-neutral-400">
            Orientação
            <select
              value={settings.orientation}
              onChange={(event) => mudarSettings({ orientation: event.target.value as VisualizationSettings["orientation"] })}
              className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-xs text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
            >
              <option value="vertical">Vertical</option>
              <option value="horizontal">Horizontal</option>
            </select>
          </label>
        )}
      </div>

      <div className="mt-3">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            <Palette className="size-3" /> Cor
          </p>
          <button
            type="button"
            onClick={() => onChange({ color: undefined })}
            className="text-[10px] font-semibold text-neutral-400 hover:text-bp-primary"
          >
            Padrão
          </button>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {CORES.map((hex) => (
            <button
              key={hex}
              type="button"
              title={hex}
              onClick={() => onChange({ color: hex })}
              style={{ background: hex }}
              className={cx("size-5 rounded-full", tile.color?.toLowerCase() === hex && "ring-2 ring-bp-primary ring-offset-2 dark:ring-offset-neutral-900")}
            />
          ))}
          <button
            type="button"
            onClick={() => setCorAberta((atual) => !atual)}
            className="rounded border border-neutral-200 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-500 hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-700"
          >
            {corAberta ? "Fechar" : "Outra…"}
          </button>
        </div>
        {corAberta && (
          <div className="mt-2 space-y-1.5">
            <HexColorPicker color={tile.color ?? "#1a707e"} onChange={(hex) => onChange({ color: hex })} style={{ width: "100%", height: 120 }} />
            <HexColorInput
              color={tile.color ?? "#1a707e"}
              onChange={(hex) => onChange({ color: hex })}
              prefixed
              className="w-full rounded border border-neutral-200 bg-white px-1.5 py-1 font-mono text-[11px] uppercase outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800"
            />
          </div>
        )}
      </div>

      {temAjustes && (
        <div className="mt-3 border-t border-neutral-100 pt-3 dark:border-neutral-800">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Ajustes do gráfico</p>
          <AjustesGraficoPanel tipo={tile.visualization} settings={settings} onChange={(proximo) => onChange({ visualizationSettings: proximo })} compact />
        </div>
      )}
    </section>
  );
}

function IconeCampo({ campo }: { campo: CatalogField }) {
  if (campo.key === CONTAGEM_DE_REGISTROS) return <IconeTipoCampo campo={campo} className="size-3 shrink-0 text-bp-primary" />;
  const tipo = tipoDoCampo(campo);
  return <IconeTipoCampo tipo={tipo} className={"size-3 shrink-0 " + (tipo === "identificador" ? "text-amber-600 dark:text-amber-400" : "text-neutral-400")} />;
}
