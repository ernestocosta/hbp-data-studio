import { useState, type DragEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Eye, EyeOff, Filter, Lock, LockOpen, PanelRightClose, Search, X } from "lucide-react";

import { TIPO_ARRASTO, lerArrasto } from "@/features/studio/ConstrucaoVisual";
import { ehNumerico, tipoDoCampo } from "@/features/studio/campos";
import type { CatalogDataset, CatalogField, StudioFilter } from "@/features/studio/types";

import { EditorValorFiltro, type BuscarValores } from "./EditorValorFiltro";
import {
  TIPOS_FILTRO,
  comBarraCoerente,
  ehCampoData,
  novoIdFiltro,
  aplicaAoVisual,
  comAlvo,
  comVisualNoFiltro,
  resumoDoValor,
  tipoDeFiltroDoCampo,
  valorInicial,
  type AlvoFiltro,
  type ConfigFiltros,
  type ItemFiltro,
  type NivelFiltro,
  type TipoFiltro,
} from "./tipos";

type CardSelecionado = { id: string; titulo: string; dataset?: string; filtrosIndicador: StudioFilter[] };

/**
 * Painel lateral "Filtros" (estilo Power BI) para quem edita: filtros deste visual, desta
 * página e de todas as páginas. Arrastar um campo da coluna Dados para um nível cria o
 * filtro. Cada filtro tem 👁 (visível na barra / oculto = regra fixa), 🔒 (travado) e o
 * valor padrão — o que o painel abre mostrando.
 */
export function PainelFiltros({
  config,
  onChange,
  datasets,
  metadados,
  secao,
  card,
  buscarValores,
  onFechar,
  visuais = [],
}: {
  config: ConfigFiltros;
  onChange: (config: ConfigFiltros) => void;
  datasets: CatalogDataset[];
  metadados: string[];
  secao: string;
  card: CardSelecionado | null;
  buscarValores: (item: Pick<ItemFiltro, "dataset" | "campo">) => BuscarValores | undefined;
  onFechar: () => void;
  /** Visuais (cards) do painel: "Aplicar a" e "Filtros do painel que afetam este visual". */
  visuais?: { id: string; titulo: string; secao: string }[];
}) {
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);
  const termo = busca.trim().toLowerCase();
  const fontes = (metadados.length ? metadados : datasets.map((d) => d.id)).map((id) => datasets.find((d) => d.id === id)).filter((d): d is CatalogDataset => Boolean(d));

  function campoDe(item: Pick<ItemFiltro, "dataset" | "campo">): { campo?: CatalogField; fonte?: CatalogDataset } {
    const candidatas = item.dataset ? datasets.filter((d) => d.id === item.dataset) : fontes;
    for (const fonte of candidatas) {
      const campo = fonte.fields.find((f) => f.key.toLowerCase() === item.campo.toLowerCase());
      if (campo) return { campo, fonte };
    }
    return {};
  }
  function rotuloDe(item: ItemFiltro): string {
    return item.rotulo || campoDe(item).campo?.label || item.campo || "Período (parâmetro)";
  }
  function atualizar(id: string, patch: Partial<ItemFiltro>) {
    onChange(comBarraCoerente({ ...config, itens: config.itens.map((item) => (item.id === id ? { ...item, ...patch } : item)) }));
  }
  function substituir(novo: ItemFiltro) {
    onChange(comBarraCoerente({ ...config, itens: config.itens.map((item) => (item.id === novo.id ? novo : item)) }));
  }
  function visuaisDoItem(item: ItemFiltro) {
    return item.nivel === "pagina" ? visuais.filter((visual) => visual.secao === (item.secao || "Geral")) : visuais;
  }
  function remover(id: string) {
    onChange(comBarraCoerente({ ...config, itens: config.itens.filter((item) => item.id !== id) }));
  }
  function criar(nivel: NivelFiltro, dataset: string, chave: string) {
    const fonte = datasets.find((d) => d.id === dataset);
    const campo = fonte?.fields.find((f) => f.key === chave);
    if (!fonte || !campo || campo.is_filterable === false) return;
    if (nivel === "visual" && !card) return;
    const tipoCampo = tipoDoCampo(campo);
    const tipo = tipoDeFiltroDoCampo(tipoCampo);
    const item: ItemFiltro = {
      id: novoIdFiltro(),
      nivel,
      dataset,
      campo: campo.key,
      tipo,
      // Filtro de visual nasce oculto (regra do card); os outros já vão para a barra.
      visivel: nivel !== "visual",
      travado: false,
      padrao: valorInicial(tipo, tipoCampo),
      ...(nivel === "pagina" ? { secao } : {}),
      ...(nivel === "visual" && card ? { tile_id: card.id } : {}),
    };
    onChange(comBarraCoerente({ ...config, itens: [...config.itens, item] }));
    setAberto(item.id);
  }

  const filtrar = (lista: ItemFiltro[]) => (termo ? lista.filter((item) => rotuloDe(item).toLowerCase().includes(termo) || item.campo.toLowerCase().includes(termo)) : lista);
  const doVisual = card ? filtrar(config.itens.filter((item) => item.nivel === "visual" && item.tile_id === card.id)) : [];
  const daPagina = filtrar(config.itens.filter((item) => item.nivel === "pagina" && (item.secao || "Geral") === secao));
  const doPainel = filtrar(config.itens.filter((item) => item.nivel === "painel"));
  const afetamCard = card ? config.itens.filter((item) => item.nivel === "painel" || (item.nivel === "pagina" && (item.secao || "Geral") === secao)) : [];

  const cartao = (item: ItemFiltro) => {
    const { campo, fonte } = campoDe(item);
    const tipoCampo = campo ? tipoDoCampo(campo) : item.tipo === "data" ? "data" : undefined;
    const tiposPossiveis = TIPOS_FILTRO.filter((t) => t.value !== "data" || ehCampoData(tipoCampo));
    const camposValor = (fonte?.fields ?? []).filter((f) => ehNumerico(tipoDoCampo(f))).map((f) => ({ key: f.key, label: f.label }));
    const expandido = aberto === item.id;
    return (
      <div key={item.id} className={"rounded-lg border bg-white text-xs dark:bg-neutral-900 " + (expandido ? "border-bp-primary/60" : "border-neutral-200 dark:border-neutral-700")}>
        <div className="flex items-center gap-1 px-2 py-1.5">
          <button type="button" onClick={() => setAberto(expandido ? null : item.id)} className="flex min-w-0 flex-1 items-center gap-1 text-left">
            {expandido ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0" />}
            <span className="min-w-0">
              <span className="block truncate font-semibold text-neutral-800 dark:text-neutral-100">{rotuloDe(item)}</span>
              <span className="block truncate text-[10px] text-neutral-500 dark:text-neutral-400">{resumoDoValor(item.tipo, item.padrao, tipoCampo)}</span>
            </span>
          </button>
          <button
            type="button"
            title={item.visivel ? "Visível para quem visualiza (clique para ocultar — vira regra fixa)" : "Oculto: regra fixa, ninguém que visualiza vê (clique para mostrar na barra)"}
            onClick={() => atualizar(item.id, { visivel: !item.visivel })}
            className={"rounded p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 " + (item.visivel ? "text-bp-primary" : "text-neutral-400")}
          >
            {item.visivel ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
          </button>
          <button
            type="button"
            title={item.travado ? "Travado: quem visualiza vê, mas não muda (clique para destravar)" : "Destravado (clique para travar)"}
            onClick={() => atualizar(item.id, { travado: !item.travado })}
            disabled={item.tipo === "topn"}
            className={"rounded p-1 hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-800 " + (item.travado ? "text-amber-600" : "text-neutral-400")}
          >
            {item.travado ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
          </button>
          <button type="button" title="Excluir filtro" onClick={() => remover(item.id)} className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40">
            <X className="size-3.5" />
          </button>
        </div>
        {expandido && (
          <div className="space-y-2 border-t border-neutral-100 px-2 py-2 dark:border-neutral-800">
            {fonte && <p className="text-[10px] text-neutral-400">{fonte.name} · {item.campo}</p>}
            <label className="block">
              <span className="text-[10px] font-semibold uppercase text-neutral-500">Nome no chip</span>
              <input
                value={item.rotulo ?? ""}
                placeholder={campo?.label ?? item.campo}
                onChange={(event) => atualizar(item.id, { rotulo: event.target.value || undefined })}
                className="mt-0.5 w-full rounded-md border border-neutral-200 bg-white px-2 py-1 outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-900"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-semibold uppercase text-neutral-500">Tipo de filtro</span>
              <select
                value={item.tipo}
                onChange={(event) => {
                  const tipo = event.target.value as TipoFiltro;
                  atualizar(item.id, { tipo, padrao: valorInicial(tipo, tipoCampo), travado: tipo === "topn" ? true : item.travado });
                }}
                className="mt-0.5 w-full rounded-md border border-neutral-200 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-900"
              >
                {tiposPossiveis.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            {item.nivel !== "visual" && (
              <div>
                <span className="text-[10px] font-semibold uppercase text-neutral-500">Aplicar a</span>
                <select
                  value={item.alvo ?? "todos"}
                  onChange={(event) => substituir(comAlvo(item, event.target.value as AlvoFiltro, visuaisDoItem(item).map((visual) => visual.id)))}
                  className="mt-0.5 w-full rounded-md border border-neutral-200 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-900"
                >
                  <option value="todos">Todos os visuais</option>
                  <option value="selecionados">Visuais selecionados</option>
                </select>
                {(item.alvo === "selecionados" || (item.ignorar ?? []).length > 0) && (
                  <div className="mt-1 max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-neutral-100 p-1.5 dark:border-neutral-800">
                    {visuaisDoItem(item).length === 0 && <p className="text-[10px] text-neutral-400">Nenhum visual nesta página ainda.</p>}
                    {visuaisDoItem(item).map((visual) => (
                      <label key={visual.id} className="flex items-center gap-1.5 text-neutral-700 dark:text-neutral-200">
                        <input type="checkbox" checked={aplicaAoVisual(item, visual.id)} onChange={(event) => substituir(comVisualNoFiltro(item, visual.id, event.target.checked))} />
                        <span className="truncate">{visual.titulo || "Visual sem título"}</span>
                      </label>
                    ))}
                  </div>
                )}
                <p className="mt-0.5 text-[10px] text-neutral-400">
                  {item.alvo === "selecionados" ? "Visual novo só entra neste filtro quando for marcado." : "Vale para todos os visuais, inclusive os criados depois."}
                </p>
              </div>
            )}
            <div>
              <span className="text-[10px] font-semibold uppercase text-neutral-500">Valor padrão (o painel abre assim)</span>
              <div className="mt-1">
                <EditorValorFiltro
                  tipo={item.tipo}
                  tipoCampo={tipoCampo}
                  valor={item.padrao}
                  onChange={(padrao) => atualizar(item.id, { padrao })}
                  buscarValores={item.campo ? buscarValores(item) : undefined}
                  chave={"editor|" + (item.dataset ?? "") + "|" + item.campo}
                  camposValor={camposValor}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-3 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
          <Filter className="size-4 text-bp-primary" /> Filtros
        </h2>
        <button type="button" onClick={onFechar} title="Recolher filtros" aria-label="Recolher filtros" className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-bp-primary dark:hover:bg-neutral-800">
          <PanelRightClose className="size-4" />
        </button>
      </div>
      <label className="flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-900">
        <Search className="size-3.5 text-neutral-400" />
        <input value={busca} onChange={(event) => setBusca(event.target.value)} placeholder="Buscar filtro…" className="w-full bg-transparent text-xs outline-none dark:text-neutral-100" />
      </label>
      <Nivel
        titulo="Filtros deste visual"
        dica={card ? card.titulo : "Selecione um card no canvas"}
        desativado={!card}
        onSoltar={(dataset, chave) => criar("visual", dataset, chave)}
        fontes={fontes}
        onAdicionar={(dataset, chave) => criar("visual", dataset, chave)}
      >
        {card?.filtrosIndicador.map((filtro, indice) => (
          <div key={"ind" + indice} title="Filtro do próprio indicador (vale em todo lugar onde ele aparece). Edite pelo indicador." className="flex items-center gap-1.5 rounded-lg border border-dashed border-neutral-200 px-2 py-1.5 text-xs text-neutral-500 dark:border-neutral-700">
            <Lock className="size-3 shrink-0" />
            <span className="truncate">
              {filtro.field} {filtro.operator} {filtro.value}
            </span>
            <span className="ml-auto shrink-0 text-[10px]">do indicador · fixo</span>
          </div>
        ))}
        {doVisual.map(cartao)}
        {card && afetamCard.length > 0 && (
          <div className="rounded-lg border border-neutral-200 bg-white p-2 text-xs dark:border-neutral-700 dark:bg-neutral-900">
            <p className="mb-1 text-[10px] font-semibold uppercase text-neutral-500">Filtros do painel que afetam este visual</p>
            {afetamCard.map((item) => (
              <label key={"afeta-" + item.id} className="flex items-center gap-1.5 py-0.5 text-neutral-700 dark:text-neutral-200">
                <input type="checkbox" checked={aplicaAoVisual(item, card.id)} onChange={(event) => substituir(comVisualNoFiltro(item, card.id, event.target.checked))} />
                <span className="min-w-0 flex-1 truncate">{rotuloDe(item)}</span>
                <span className="shrink-0 text-[10px] text-neutral-400">{item.nivel === "pagina" ? "esta página" : "todas as páginas"}</span>
              </label>
            ))}
            <p className="mt-1 text-[10px] text-neutral-400">Desmarcado = este visual ignora o filtro (aparece o aviso “Ignora” nele).</p>
          </div>
        )}
      </Nivel>
      <Nivel titulo={"Filtros desta página"} dica={secao} onSoltar={(dataset, chave) => criar("pagina", dataset, chave)} fontes={fontes} onAdicionar={(dataset, chave) => criar("pagina", dataset, chave)}>
        {daPagina.map(cartao)}
      </Nivel>
      <Nivel titulo="Filtros em todas as páginas" onSoltar={(dataset, chave) => criar("painel", dataset, chave)} fontes={fontes} onAdicionar={(dataset, chave) => criar("painel", dataset, chave)}>
        {doPainel.map(cartao)}
      </Nivel>
      <label className="flex items-start gap-2 rounded-lg bg-neutral-50 p-2 text-[11px] text-neutral-600 dark:bg-neutral-800/60 dark:text-neutral-300">
        <input type="checkbox" checked={config.permitir_extras} onChange={(event) => onChange({ ...config, permitir_extras: event.target.checked })} className="mt-0.5" />
        <span>
          Permitir que visualizadores adicionem filtros
          <span className="block text-[10px] text-neutral-400">Botão "+" na barra. O que eles adicionam não fica salvo no painel.</span>
        </span>
      </label>
      <p className="text-[10px] leading-relaxed text-neutral-400">
        👁 visível na barra do topo · oculto = regra fixa (nunca aparece, vale sempre). 🔒 travado: quem visualiza vê, mas não muda. Arraste os chips da barra para mudar a ordem.
      </p>
    </section>
  );
}

function Nivel({
  titulo,
  dica,
  desativado,
  onSoltar,
  fontes,
  onAdicionar,
  children,
}: {
  titulo: string;
  dica?: string;
  desativado?: boolean;
  onSoltar: (dataset: string, chave: string) => void;
  fontes: CatalogDataset[];
  onAdicionar: (dataset: string, chave: string) => void;
  children?: ReactNode;
}) {
  const [sobre, setSobre] = useState(false);
  function aoSoltar(event: DragEvent) {
    event.preventDefault();
    setSobre(false);
    if (desativado) return;
    const campo = lerArrasto(event);
    if (campo && campo.dataset) onSoltar(campo.dataset, campo.key);
  }
  return (
    <div
      onDragOver={(event) => {
        if (desativado || !event.dataTransfer.types.includes(TIPO_ARRASTO)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setSobre(true);
      }}
      onDragLeave={() => setSobre(false)}
      onDrop={aoSoltar}
      className={"space-y-1.5 rounded-lg p-1.5 transition-colors " + (sobre ? "bg-bp-primary-muted ring-2 ring-bp-primary/50" : "")}
    >
      <p className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
        <span>{titulo}</span>
        {dica && <span className="truncate text-[10px] font-normal text-neutral-400">{dica}</span>}
      </p>
      {children}
      {!desativado && (
        <select
          value=""
          onChange={(event) => {
            const [dataset, chave] = event.target.value.split("|");
            if (dataset && chave) onAdicionar(dataset, chave);
          }}
          className="w-full rounded-md border border-dashed border-neutral-300 bg-transparent px-2 py-1.5 text-[11px] text-neutral-500 dark:border-neutral-700"
          aria-label={"Adicionar campo em " + titulo}
        >
          <option value="">Arraste um campo aqui ou escolha…</option>
          {fontes.map((fonte) => (
            <optgroup key={fonte.id} label={fonte.name}>
              {fonte.fields
                .filter((campo) => campo.is_filterable !== false)
                .map((campo) => (
                  <option key={campo.key} value={fonte.id + "|" + campo.key}>
                    {campo.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      )}
    </div>
  );
}
