import { useState, type DragEvent, type ReactNode } from "react";
import { Check, ChevronDown, Database, FileText, Filter, LoaderCircle, MousePointerClick, Pencil, Save, Sigma, TerminalSquare, Trash2, Type, X } from "lucide-react";

import { CONTAGEM_DE_REGISTROS, agregacoesDoTipo, campoDaFonte, ehData, nomeDaAgregacao, rotuloDaMedida } from "./campos";
import { IconeTipoCampo } from "./IconeTipoCampo";
import { GRANULARIDADES, GRANULARIDADE_PADRAO, nomeDaGranularidade, type Granularidade } from "./periodos";
import type { CatalogDataset, MedidaConfig, TipoCampo } from "./types";

/**
 * Visual em construção, no fluxo do Power BI: o card nasce no canvas, os campos são
 * marcados na coluna Dados e aparecem nos poços (Valores / Eixo) da aba "Criar visual",
 * a formatação fica na aba "Formatar" e nome, filtros e documentação ficam em "Detalhes".
 */

/** "Valor faturado por Convênio" — nome automático enquanto a pessoa não digita um. */
export function nomeAutomatico(metricas: string[], dimensoes: string[], fonte?: CatalogDataset, medidas?: Record<string, MedidaConfig>): string {
  if (!metricas.length) return "";
  const juntar = (lista: string[]) => (lista.length <= 1 ? lista.join("") : lista.slice(0, -1).join(", ") + " e " + lista[lista.length - 1]);
  const medida = juntar(metricas.map((chave) => rotuloDaMedida(fonte, chave, medidas?.[chave])));
  return dimensoes.length ? medida + " por " + juntar(dimensoes.map((chave) => campoDaFonte(fonte, chave)?.label ?? chave)) : medida;
}

/** Campo arrastado da coluna Dados (ou de um poço para o outro). */
export type CampoArrastado = { dataset: string; key: string; origem?: "dimensions" | "metrics" };
export const TIPO_ARRASTO = "application/x-studio-campo";

export function lerArrasto(event: DragEvent): CampoArrastado | null {
  try {
    const dados = JSON.parse(event.dataTransfer.getData(TIPO_ARRASTO) || "null") as CampoArrastado | null;
    return dados && typeof dados.key === "string" && typeof dados.dataset === "string" ? dados : null;
  } catch {
    return null;
  }
}

/** Menu flutuante (▾ dos campos): posição fixa na tela, para não ser cortado pela
 * rolagem da coluna; clicar fora fecha. */
export function MenuFlutuante({ x, y, onFechar, children }: { x: number; y: number; onFechar: () => void; children: ReactNode }) {
  const largura = 224;
  const left = Math.max(8, Math.min(x, window.innerWidth - largura - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - 320));
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onFechar} onContextMenu={(event) => { event.preventDefault(); onFechar(); }} />
      <div
        role="menu"
        style={{ left, top, width: largura }}
        className="fixed z-50 max-h-80 overflow-y-auto rounded-lg border border-neutral-200 bg-white py-1 text-xs shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
      >
        {children}
      </div>
    </>
  );
}

export function ItemDeMenu({ ativo, icone, onClick, children, perigo }: { ativo?: boolean; icone?: ReactNode; onClick: () => void; children: ReactNode; perigo?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={
        "flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800 " +
        (perigo ? "text-red-600 dark:text-red-400" : ativo ? "font-semibold text-bp-primary" : "text-neutral-700 dark:text-neutral-200")
      }
    >
      <span className="grid size-3.5 shrink-0 place-items-center">{ativo ? <Check className="size-3.5" /> : icone}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

export function CartaoConstrucao({
  titulo,
  tituloAuto,
  onTitulo,
  editandoNome,
  fonte,
  temMetrica,
  carregando,
  erro,
  grafico,
  salvando,
  erroSalvar,
  salvo,
  onSalvar,
  onDetalhes,
  onFechar,
  onSqlLab,
  modo = "completo",
}: {
  titulo: string;
  tituloAuto: string;
  onTitulo: (titulo: string) => void;
  /** Indicador já salvo sendo alterado (senão é um visual novo). */
  editandoNome?: string;
  fonte?: string;
  temMetrica: boolean;
  carregando: boolean;
  erro: boolean;
  grafico: ReactNode;
  salvando: boolean;
  erroSalvar?: string;
  salvo: boolean;
  onSalvar: () => void;
  onDetalhes: () => void;
  onFechar: () => void;
  onSqlLab: () => void;
  /** "completo" (padrão), só a faixa de controles ou só a prévia (card no canvas). */
  modo?: "completo" | "cabecalho" | "corpo";
}) {
  // "cabecalho" e "corpo": o Studio mostra os controles (título, Detalhes, Salvar)
  // na faixa acima do canvas e a prévia como um card DENTRO da página do painel.
  const cabecalho = (
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 px-4 py-2.5 dark:border-neutral-800">
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
          {editandoNome ? "Editando" : "Novo visual · não salvo"}
        </span>
        <input
          value={titulo}
          onChange={(event) => onTitulo(event.target.value)}
          placeholder={tituloAuto || "Título do visual"}
          aria-label="Título do visual"
          className="min-w-40 flex-1 rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-neutral-900 outline-none hover:border-neutral-200 focus:border-bp-primary dark:text-neutral-100 dark:hover:border-neutral-700"
        />
        {fonte && (
          <span className="flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400" title="Metadado usado por este visual">
            <Database className="size-3" /> {fonte}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onDetalhes}
            title="Nome, filtros, documentação e o editor completo"
            className="flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
          >
            <FileText className="size-3.5" /> Detalhes
          </button>
          <button
            type="button"
            onClick={onFechar}
            title={editandoNome ? "Parar de editar" : "Descartar este visual"}
            className="flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-semibold text-neutral-600 hover:border-red-300 hover:text-red-600 dark:border-neutral-700 dark:text-neutral-300"
          >
            <X className="size-3.5" /> {editandoNome ? "Fechar" : "Descartar"}
          </button>
          <button
            type="button"
            onClick={onSalvar}
            disabled={!temMetrica || salvando}
            title={temMetrica ? "Salvar o indicador e colocar no painel" : "Coloque ao menos um campo em Valores (qualquer campo, ou Σ Contagem de registros)"}
            className="flex items-center gap-1 rounded-lg bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-bp-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {salvando ? <LoaderCircle className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {editandoNome ? "Salvar alterações" : "Salvar no painel"}
          </button>
        </div>
      </div>
  );
  const corpo = (
      <div className={modo === "corpo" ? "h-full min-h-0 flex-1 p-4" : "h-[340px] p-4"}>
        {!temMetrica ? (
          <div className="grid h-full place-items-center text-center">
            <div className="max-w-sm">
              <MousePointerClick className="mx-auto mb-3 size-8 text-bp-primary" />
              <p className="font-semibold text-neutral-800 dark:text-neutral-100">Monte o visual pela coluna Dados →</p>
              <ol className="mt-2 space-y-1 text-left text-xs text-neutral-600 dark:text-neutral-300">
                <li>
                  <b>1.</b> Marque ou arraste <b>qualquer campo</b> para <b>Valores</b>: número entra como Soma; texto, código e data entram como Contagem (troque no ▾ do item).
                </li>
                <li>
                  <b>2.</b> No checkbox, número vai pra <b>Valores</b> e texto/data/código vai pra <b>Eixo</b> — arraste o campo para trocar de poço.
                </li>
                <li>
                  <b>3.</b> Para contar linhas, use <Sigma className="inline size-3" /> <b>Contagem de registros</b>, no topo de cada fonte.
                </li>
                <li>
                  <b>4.</b> Troque o tipo de gráfico em <b>Visualizações</b> e ajuste em <b>Formatar</b>.
                </li>
              </ol>
              <button type="button" onClick={onSqlLab} className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-bp-primary hover:underline">
                <TerminalSquare className="size-3" /> Faltou um campo? Criar metadado no SQL Lab
              </button>
            </div>
          </div>
        ) : erro ? (
          <p className="grid h-full place-items-center text-center text-sm font-medium text-red-700 dark:text-red-400">Não foi possível consultar uma amostra com estes campos.</p>
        ) : carregando || !grafico ? (
          <div className="grid h-full place-items-center text-center">
            <div>
              <LoaderCircle className="mx-auto mb-2 size-6 animate-spin text-neutral-300 dark:text-neutral-600" />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Consultando amostra no MV…</p>
            </div>
          </div>
        ) : (
          <div className="h-full overflow-hidden">{grafico}</div>
        )}
      </div>
  );
  const mensagem = (erroSalvar || salvo) && (
        <p className={"border-t border-neutral-100 px-4 py-2 text-xs dark:border-neutral-800 " + (erroSalvar ? "text-red-600 dark:text-red-400" : "text-bp-green-dark dark:text-green-400")}>
          {erroSalvar ? "Não foi possível salvar: " + erroSalvar : "Alterações salvas. Os painéis que usam este indicador já mostram a versão nova."}
        </p>
  );
  if (modo === "cabecalho") {
    return (
    <div className="flex flex-col rounded-xl border-2 border-dashed border-bp-primary/60 bg-white shadow-sm dark:bg-neutral-900">
        {cabecalho}
        {mensagem}
      </div>
    );
  }
  if (modo === "corpo") {
    return (
      <div className="flex h-full flex-col overflow-hidden rounded-xl border-2 border-dashed border-bp-primary/60 bg-white shadow-sm dark:bg-neutral-900">
        {corpo}
      </div>
    );
  }
  return (
    <div className="flex flex-col rounded-xl border-2 border-dashed border-bp-primary/60 bg-white shadow-sm dark:bg-neutral-900">
      {cabecalho}
      {corpo}
      {mensagem}
    </div>
  );
}

export type ItemPoco = { key: string; label: string; tipo?: TipoCampo; agregacao?: string; rotuloProprio?: boolean; granularidade?: Granularidade };

/** Ícone do item no poço: o mesmo da coluna Dados (IconeTipoCampo, pelo tipo do
 * metadado). Data é calendário — antes o Eixo mostrava sempre o "T" do poço. */
function IconeDoItem({ kind, tipo }: { kind: Kind; tipo?: TipoCampo }) {
  if (kind === "metrics") return <Sigma className="size-3" />;
  return <IconeTipoCampo tipo={tipo} className="size-3" />;
}
type Kind = "dimensions" | "metrics";

/** Poços da aba "Criar visual" (Valores / Eixo / Filtros), como no Power BI. Aceitam
 * campo arrastado da coluna Dados e de um poço para o outro; cada item de Valores tem o
 * menu ▾ (agregação, renomear, remover). */
export function PocosConstrucao({
  fonte,
  valores,
  eixo,
  filtros,
  onRemover,
  onDetalhes,
  onSoltar,
  onAgregacao,
  onRenomear,
  onGranularidade,
  mostrarItensSemDados,
  onMostrarItensSemDados,
}: {
  fonte?: string;
  valores: ItemPoco[];
  eixo: ItemPoco[];
  filtros: number;
  onRemover: (kind: Kind, key: string) => void;
  onDetalhes: () => void;
  onSoltar?: (kind: Kind, campo: CampoArrastado) => void;
  onAgregacao?: (key: string, aggregation: string) => void;
  onRenomear?: (key: string, label: string) => void;
  /** Campo de data no Eixo: nível da hierarquia (Ano, Trimestre, Mês, Semana, Dia, Hora). */
  onGranularidade?: (key: string, granularidade: Granularidade) => void;
  mostrarItensSemDados?: boolean;
  onMostrarItensSemDados?: (mostrar: boolean) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
        {fonte ? (
          <>
            Fonte: <b className="text-neutral-700 dark:text-neutral-200">{fonte}</b>. Marque ou arraste campos de Dados — qualquer campo entra em Valores.
          </>
        ) : (
          "Marque ou arraste os campos da coluna Dados — o visual aparece no canvas."
        )}
      </p>
      <Poco
        kind="metrics"
        titulo="Valores"
        icone={<Sigma className="size-3" />}
        vazio="Arraste ou marque qualquer campo"
        itens={valores}
        onRemover={(key) => onRemover("metrics", key)}
        onSoltar={onSoltar}
        onAgregacao={onAgregacao}
        onRenomear={onRenomear}
      />
      <Poco
        kind="dimensions"
        titulo="Eixo / Categoria"
        icone={<Type className="size-3" />}
        vazio="Marque ou arraste um campo de texto, código ou data"
        itens={eixo}
        onRemover={(key) => onRemover("dimensions", key)}
        onSoltar={onSoltar}
        onGranularidade={onGranularidade}
        mostrarItensSemDados={mostrarItensSemDados}
        onMostrarItensSemDados={onMostrarItensSemDados}
      />
      <div>
        <p className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">Filtros deste visual</p>
        <button
          type="button"
          onClick={onDetalhes}
          className="mt-1 flex w-full items-center justify-between gap-1 rounded-md border border-dashed border-neutral-300 px-2 py-1.5 text-left text-[11px] text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
        >
          <span className="flex items-center gap-1">
            <Filter className="size-3" /> {filtros ? filtros + " filtro(s)" : "Adicionar filtro"}
          </span>
          {filtros > 0 && <Check className="size-3 text-bp-primary" />}
        </button>
      </div>
    </div>
  );
}

function Poco({
  kind,
  titulo,
  vazio,
  itens,
  onRemover,
  onSoltar,
  onAgregacao,
  onRenomear,
  onGranularidade,
  mostrarItensSemDados = true,
  onMostrarItensSemDados,
}: {
  kind: Kind;
  titulo: string;
  icone: ReactNode;
  vazio: string;
  itens: ItemPoco[];
  onRemover: (key: string) => void;
  onSoltar?: (kind: Kind, campo: CampoArrastado) => void;
  onAgregacao?: (key: string, aggregation: string) => void;
  onRenomear?: (key: string, label: string) => void;
  onGranularidade?: (key: string, granularidade: Granularidade) => void;
  mostrarItensSemDados?: boolean;
  onMostrarItensSemDados?: (mostrar: boolean) => void;
}) {
  const [sobre, setSobre] = useState(false);
  const [menu, setMenu] = useState<{ key: string; x: number; y: number } | null>(null);
  const itemDoMenu = menu ? itens.find((item) => item.key === menu.key) : undefined;
  const opcoes = kind === "metrics" && itemDoMenu?.tipo ? agregacoesDoTipo(itemDoMenu.tipo) : [];
  // Data no Eixo: hierarquia (como no Power BI) — o ▾ do item troca o nível.
  const dataNoEixo = (item: ItemPoco) => kind === "dimensions" && Boolean(item.tipo && ehData(item.tipo)) && Boolean(onGranularidade);
  const menuDeData = itemDoMenu ? dataNoEixo(itemDoMenu) : false;
  const agregacaoAtual = itemDoMenu?.agregacao;
  const foraDaLista = agregacaoAtual && !opcoes.some((opcao) => opcao.value === agregacaoAtual) ? agregacaoAtual : null;

  function soltar(event: DragEvent) {
    event.preventDefault();
    setSobre(false);
    const campo = lerArrasto(event);
    if (campo && onSoltar) onSoltar(kind, campo);
  }

  function renomear(item: ItemPoco) {
    setMenu(null);
    if (!onRenomear) return;
    const nome = window.prompt("Nome deste valor no visual (vazio volta ao automático):", item.label);
    if (nome !== null) onRenomear(item.key, nome);
  }

  return (
    <div
      onDragOver={(event) => {
        if (!onSoltar || !event.dataTransfer.types.includes(TIPO_ARRASTO)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        if (!sobre) setSobre(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSobre(false);
      }}
      onDrop={soltar}
      className={"-m-1 rounded-lg p-1 " + (sobre ? "bg-bp-primary-muted ring-2 ring-bp-primary/50" : "")}
    >
      <p className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">{titulo}</p>
      <div className="mt-1 space-y-1">
        {itens.length === 0 ? (
          <p className="rounded-md border border-dashed border-neutral-300 px-2 py-1.5 text-[11px] text-neutral-400 dark:border-neutral-700">{vazio}</p>
        ) : (
          itens.map((item) => (
            <div
              key={item.key}
              title={item.key === CONTAGEM_DE_REGISTROS ? "COUNT(*) — conta as linhas da fonte" : item.key}
              draggable={Boolean(onSoltar)}
              onDragStart={(event) => {
                event.dataTransfer.setData(TIPO_ARRASTO, JSON.stringify({ dataset: "", key: item.key, origem: kind }));
                event.dataTransfer.effectAllowed = "move";
              }}
              className="flex cursor-grab items-center gap-1 rounded-md border border-bp-primary/30 bg-bp-primary-muted px-2 py-1 text-[11px] font-medium text-bp-primary active:cursor-grabbing"
            >
              <span className="shrink-0 opacity-70">
                <IconeDoItem kind={kind} tipo={item.tipo} />
              </span>
              <span className="min-w-0 flex-1 truncate">
                {item.label}
                {dataNoEixo(item) && <span className="font-normal opacity-70"> · {nomeDaGranularidade(item.granularidade ?? GRANULARIDADE_PADRAO)}</span>}
              </span>
              {(kind === "metrics" && (onAgregacao || onRenomear)) || dataNoEixo(item) ? (
                <button
                  type="button"
                  onClick={(event) => {
                    const caixa = event.currentTarget.getBoundingClientRect();
                    setMenu(menu?.key === item.key ? null : { key: item.key, x: caixa.right - 224, y: caixa.bottom + 4 });
                  }}
                  aria-label={"Opções de " + item.label}
                  title="Agregação, renomear, remover"
                  className="shrink-0 rounded px-0.5 hover:bg-white/60 dark:hover:bg-neutral-800"
                >
                  <ChevronDown className="size-3" />
                </button>
              ) : (
                <button type="button" onClick={() => onRemover(item.key)} aria-label={"Tirar " + item.label} title="Tirar do visual" className="shrink-0 rounded hover:text-red-600">
                  <X className="size-3" />
                </button>
              )}
            </div>
          ))
        )}
      </div>
      {menu && itemDoMenu && (
        <MenuFlutuante x={menu.x} y={menu.y} onFechar={() => setMenu(null)}>
          {menuDeData && onGranularidade && (
            <>
              <p className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">Agrupar data por</p>
              {GRANULARIDADES.map((opcao) => (
                <ItemDeMenu
                  key={opcao.value}
                  ativo={opcao.value === (itemDoMenu.granularidade ?? GRANULARIDADE_PADRAO)}
                  onClick={() => {
                    onGranularidade(itemDoMenu.key, opcao.value);
                    setMenu(null);
                  }}
                >
                  {opcao.label}
                </ItemDeMenu>
              ))}
              {onMostrarItensSemDados && (
                <>
                  <div className="my-1 border-t border-neutral-100 dark:border-neutral-800" />
                  <ItemDeMenu
                    ativo={mostrarItensSemDados}
                    icone={<span className="size-3 rounded-sm border border-neutral-400" />}
                    onClick={() => {
                      onMostrarItensSemDados(!mostrarItensSemDados);
                      setMenu(null);
                    }}
                  >
                    Mostrar itens sem dados
                  </ItemDeMenu>
                </>
              )}
              <div className="my-1 border-t border-neutral-100 dark:border-neutral-800" />
            </>
          )}
          {onAgregacao && opcoes.length > 0 && itemDoMenu.key !== CONTAGEM_DE_REGISTROS && (
            <>
              <p className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">Resumir por</p>
              {opcoes.map((opcao) => (
                <ItemDeMenu
                  key={opcao.value}
                  ativo={opcao.value === agregacaoAtual}
                  onClick={() => {
                    onAgregacao(itemDoMenu.key, opcao.value);
                    setMenu(null);
                  }}
                >
                  {opcao.label}
                </ItemDeMenu>
              ))}
              {foraDaLista && (
                <ItemDeMenu ativo onClick={() => setMenu(null)}>
                  {nomeDaAgregacao(foraDaLista)}
                </ItemDeMenu>
              )}
              <div className="my-1 border-t border-neutral-100 dark:border-neutral-800" />
            </>
          )}
          {onRenomear && (
            <ItemDeMenu icone={<Pencil className="size-3" />} onClick={() => renomear(itemDoMenu)}>
              Renomear para este visual
            </ItemDeMenu>
          )}
          <ItemDeMenu
            perigo
            icone={<Trash2 className="size-3" />}
            onClick={() => {
              setMenu(null);
              onRemover(itemDoMenu.key);
            }}
          >
            Remover campo
          </ItemDeMenu>
        </MenuFlutuante>
      )}
    </div>
  );
}
