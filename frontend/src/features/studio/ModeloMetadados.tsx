import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Database, GripHorizontal, Link2, Trash2 } from "lucide-react";

import type { CatalogDataset, CatalogField, ModeloMetadados, PontaRelacao, RelacaoMetadado } from "./types";

/** Modelo dos metadados do painel (estilo "Exibição de modelo" do Power BI): cada
 * metadado escolhido vira uma caixa com os campos, que dá pra arrastar pra qualquer
 * lugar; puxando a bolinha de um campo até um campo de outro metadado cria uma
 * ligação. As ligações são o que faz o filtro cruzado do painel: clicar numa barra
 * de um gráfico filtra os gráficos dos metadados ligados pelo campo equivalente.
 * Posições e ligações ficam em `layout.modelo` do dashboard. */

const LARGURA = 250;
const CABECALHO = 38;
const LINHA = 26;
const LINHAS_VISIVEIS = 10;
const ESPACO_X = 90;
const ESPACO_Y = 70;

export const MODELO_VAZIO: ModeloMetadados = { posicoes: {}, relacoes: [] };

type Ligando = { origem: PontaRelacao; x: number; y: number; moveu: boolean };

export function camposDoModelo(dataset: CatalogDataset): CatalogField[] {
  const vistos = new Set<string>();
  return dataset.fields.filter((campo) => {
    if (vistos.has(campo.key)) return false;
    vistos.add(campo.key);
    return true;
  });
}

/** Tira do modelo o que não é mais dos metadados escolhidos (posição e ligação). */
export function limparModelo(modelo: ModeloMetadados, escolhidos: string[]): ModeloMetadados {
  const ids = new Set(escolhidos);
  return {
    posicoes: Object.fromEntries(Object.entries(modelo.posicoes).filter(([id]) => ids.has(id))),
    relacoes: modelo.relacoes.filter((relacao) => ids.has(relacao.origem.dataset) && ids.has(relacao.destino.dataset)),
  };
}

function mesmaPonta(a: PontaRelacao, b: PontaRelacao) {
  return a.dataset === b.dataset && a.campo === b.campo;
}

export function ModeloMetadadosCanvas({
  datasets,
  escolhidos,
  modelo,
  onChange,
}: {
  datasets: CatalogDataset[];
  escolhidos: string[];
  modelo: ModeloMetadados;
  onChange: (modelo: ModeloMetadados) => void;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const porId = useMemo(() => new Map(datasets.map((dataset) => [dataset.id, dataset])), [datasets]);
  const caixas = escolhidos.map((id) => porId.get(id)).filter((dataset): dataset is CatalogDataset => Boolean(dataset));
  const [rolagem, setRolagem] = useState<Record<string, number>>({});
  const [arrasto, setArrasto] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [ligando, setLigando] = useState<Ligando | null>(null);
  // Clique simples na bolinha (sem arrastar): fica "esperando" o campo do outro lado.
  const [pendente, setPendente] = useState<PontaRelacao | null>(null);

  const campos = useMemo(() => new Map(caixas.map((dataset) => [dataset.id, camposDoModelo(dataset)])), [caixas]);

  function posicao(id: string): { x: number; y: number } {
    const salva = modelo.posicoes[id];
    if (salva) return salva;
    const indice = Math.max(0, escolhidos.indexOf(id));
    const altura = CABECALHO + LINHAS_VISIVEIS * LINHA;
    return { x: 24 + (indice % 4) * (LARGURA + ESPACO_X), y: 24 + Math.floor(indice / 4) * (altura + ESPACO_Y) };
  }

  function alturaLista(id: string) {
    return Math.max(1, Math.min(campos.get(id)?.length ?? 0, LINHAS_VISIVEIS)) * LINHA;
  }

  function pontoNaArea(event: { clientX: number; clientY: number }) {
    const area = areaRef.current;
    if (!area) return { x: 0, y: 0 };
    const caixa = area.getBoundingClientRect();
    return { x: event.clientX - caixa.left + area.scrollLeft, y: event.clientY - caixa.top + area.scrollTop };
  }

  /** Ponto de saída/chegada da linha num campo: borda esquerda ou direita da caixa,
   * na altura da linha do campo (presa ao topo/fundo da lista se o campo rolou pra fora). */
  function ancora(ponta: PontaRelacao, lado: "esquerda" | "direita") {
    const pos = posicao(ponta.dataset);
    const indice = (campos.get(ponta.dataset) ?? []).findIndex((campo) => campo.key === ponta.campo);
    const topoLista = pos.y + CABECALHO;
    const bruto = topoLista + Math.max(0, indice) * LINHA + LINHA / 2 - (rolagem[ponta.dataset] ?? 0);
    const y = Math.min(Math.max(bruto, topoLista + 4), topoLista + alturaLista(ponta.dataset) - 4);
    return { x: lado === "direita" ? pos.x + LARGURA : pos.x, y };
  }

  function caminho(origem: PontaRelacao, destino: PontaRelacao) {
    const a = posicao(origem.dataset);
    const b = posicao(destino.dataset);
    const origemNaEsquerda = a.x + LARGURA / 2 <= b.x + LARGURA / 2;
    const p1 = ancora(origem, origemNaEsquerda ? "direita" : "esquerda");
    const p2 = ancora(destino, origemNaEsquerda ? "esquerda" : "direita");
    const curva = Math.max(40, Math.abs(p2.x - p1.x) / 2);
    const s = origemNaEsquerda ? 1 : -1;
    return { d: `M ${p1.x} ${p1.y} C ${p1.x + s * curva} ${p1.y}, ${p2.x - s * curva} ${p2.y}, ${p2.x} ${p2.y}`, meio: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } };
  }

  function ligar(origem: PontaRelacao, destino: PontaRelacao) {
    if (origem.dataset === destino.dataset) return;
    const existe = modelo.relacoes.some(
      (relacao) =>
        (mesmaPonta(relacao.origem, origem) && mesmaPonta(relacao.destino, destino)) ||
        (mesmaPonta(relacao.origem, destino) && mesmaPonta(relacao.destino, origem)),
    );
    if (existe) return;
    const nova: RelacaoMetadado = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, origem, destino };
    onChange({ ...modelo, relacoes: [...modelo.relacoes, nova] });
  }

  function remover(id: string) {
    onChange({ ...modelo, relacoes: modelo.relacoes.filter((relacao) => relacao.id !== id) });
  }

  function campoSobOPonteiro(event: { clientX: number; clientY: number }): PontaRelacao | null {
    const alvo = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-campo]");
    if (!alvo?.dataset.campo || !alvo.dataset.metadado) return null;
    return { dataset: alvo.dataset.metadado, campo: alvo.dataset.campo };
  }

  // ---- arrastar caixa ----
  function iniciarArrasto(event: ReactPointerEvent<HTMLElement>, id: string) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const ponto = pontoNaArea(event);
    const pos = posicao(id);
    setArrasto({ id, dx: ponto.x - pos.x, dy: ponto.y - pos.y });
  }
  function moverArrasto(event: ReactPointerEvent<HTMLElement>) {
    if (!arrasto) return;
    const ponto = pontoNaArea(event);
    onChange({
      ...modelo,
      posicoes: { ...modelo.posicoes, [arrasto.id]: { x: Math.max(0, Math.round(ponto.x - arrasto.dx)), y: Math.max(0, Math.round(ponto.y - arrasto.dy)) } },
    });
  }

  // ---- puxar ligação ----
  function iniciarLigacao(event: ReactPointerEvent<HTMLElement>, origem: PontaRelacao) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const ponto = pontoNaArea(event);
    setLigando({ origem, x: ponto.x, y: ponto.y, moveu: false });
  }
  function moverLigacao(event: ReactPointerEvent<HTMLElement>) {
    if (!ligando) return;
    const ponto = pontoNaArea(event);
    setLigando({ ...ligando, x: ponto.x, y: ponto.y, moveu: true });
  }
  function terminarLigacao(event: ReactPointerEvent<HTMLElement>) {
    if (!ligando) return;
    const destino = campoSobOPonteiro(event);
    if (destino && destino.dataset !== ligando.origem.dataset) {
      ligar(ligando.origem, destino);
      setPendente(null);
    } else if (!ligando.moveu) {
      setPendente((atual) => (atual && mesmaPonta(atual, ligando.origem) ? null : ligando.origem));
    }
    setLigando(null);
  }
  function clicarCampo(ponta: PontaRelacao) {
    if (!pendente || pendente.dataset === ponta.dataset) return;
    ligar(pendente, ponta);
    setPendente(null);
  }

  const ligados = new Set(modelo.relacoes.flatMap((relacao) => [`${relacao.origem.dataset}|${relacao.origem.campo}`, `${relacao.destino.dataset}|${relacao.destino.campo}`]));
  const largura = Math.max(1200, ...caixas.map((dataset) => posicao(dataset.id).x + LARGURA + 60));
  const altura = Math.max(560, ...caixas.map((dataset) => posicao(dataset.id).y + CABECALHO + alturaLista(dataset.id) + 60));
  const nomeCampo = (ponta: PontaRelacao) => campos.get(ponta.dataset)?.find((campo) => campo.key === ponta.campo)?.label ?? ponta.campo;
  const filtravel = (ponta: PontaRelacao) => campos.get(ponta.dataset)?.find((campo) => campo.key === ponta.campo)?.is_filterable !== false;
  const origemLigando = ligando ? ancora(ligando.origem, ligando.x >= posicao(ligando.origem.dataset).x + LARGURA / 2 ? "direita" : "esquerda") : null;

  if (caixas.length === 0) {
    return (
      <div className="grid min-h-[420px] place-items-center bg-neutral-50/70 p-6 text-center text-sm text-neutral-500 dark:bg-neutral-950/40 dark:text-neutral-400">
        Escolha os metadados na visão Lista — aqui eles viram caixas pra você posicionar e ligar os campos.
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-neutral-100 bg-white px-5 py-2 text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
        <span>
          Arraste a caixa pelo título. Pra ligar, puxe a bolinha <span className="inline-block size-2 rounded-full bg-bp-primary align-middle" /> de um campo até o campo do outro metadado (ou clique na bolinha e depois no outro campo).
        </span>
        {pendente && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
            Ligando “{nomeCampo(pendente)}” — clique no campo do outro metadado
            <button type="button" onClick={() => setPendente(null)} className="ml-2 underline">cancelar</button>
          </span>
        )}
      </div>

      <div
        ref={areaRef}
        className="relative max-h-[calc(100vh-24rem)] min-h-[420px] overflow-auto bg-neutral-50/70 dark:bg-neutral-950/40"
        style={{ backgroundImage: "radial-gradient(circle, rgba(120,120,120,0.18) 1px, transparent 1px)", backgroundSize: "18px 18px" }}
      >
        <div className="relative" style={{ width: largura, height: altura }}>
          <svg className="pointer-events-none absolute inset-0 text-bp-primary" width={largura} height={altura}>
            {modelo.relacoes.map((relacao) => {
              if (!campos.has(relacao.origem.dataset) || !campos.has(relacao.destino.dataset)) return null;
              const { d, meio } = caminho(relacao.origem, relacao.destino);
              return (
                <g key={relacao.id}>
                  <path d={d} fill="none" stroke="currentColor" strokeWidth={2} />
                  <path d={d} fill="none" stroke="transparent" strokeWidth={12} className="pointer-events-auto cursor-pointer" onClick={() => { if (window.confirm(`Remover a ligação ${nomeCampo(relacao.origem)} ⇄ ${nomeCampo(relacao.destino)}?`)) remover(relacao.id); }}>
                    <title>{`${nomeCampo(relacao.origem)} ⇄ ${nomeCampo(relacao.destino)} — clique para remover`}</title>
                  </path>
                  <circle cx={meio.x} cy={meio.y} r={4} fill="currentColor" />
                </g>
              );
            })}
            {ligando && origemLigando && (
              <path d={`M ${origemLigando.x} ${origemLigando.y} L ${ligando.x} ${ligando.y}`} fill="none" stroke="currentColor" strokeWidth={2} strokeDasharray="6 4" />
            )}
          </svg>

          {caixas.map((dataset) => {
            const pos = posicao(dataset.id);
            const lista = campos.get(dataset.id) ?? [];
            return (
              <div
                key={dataset.id}
                className={`absolute flex flex-col overflow-hidden rounded-lg border bg-white shadow-sm dark:bg-neutral-900 ${arrasto?.id === dataset.id ? "border-bp-primary shadow-lg" : "border-neutral-200 dark:border-neutral-700"}`}
                style={{ left: pos.x, top: pos.y, width: LARGURA }}
              >
                <div
                  onPointerDown={(event) => iniciarArrasto(event, dataset.id)}
                  onPointerMove={moverArrasto}
                  onPointerUp={() => setArrasto(null)}
                  onPointerCancel={() => setArrasto(null)}
                  className="flex shrink-0 cursor-grab touch-none select-none items-center gap-2 border-b border-neutral-100 bg-bp-primary-muted px-3 active:cursor-grabbing dark:border-neutral-800"
                  style={{ height: CABECALHO }}
                  title={dataset.name}
                >
                  <Database className="size-3.5 shrink-0 text-bp-primary" />
                  <span className="min-w-0 flex-1 truncate text-xs font-semibold text-neutral-800 dark:text-neutral-100">{dataset.name}</span>
                  <GripHorizontal className="size-3.5 shrink-0 text-neutral-400" />
                </div>
                <ul
                  className="overflow-y-auto"
                  style={{ height: alturaLista(dataset.id) }}
                  onScroll={(event) => {
                    const topo = event.currentTarget.scrollTop;
                    setRolagem((atual) => ({ ...atual, [dataset.id]: topo }));
                  }}
                >
                  {lista.length === 0 && <li className="px-3 text-[11px] leading-[26px] text-neutral-400">Sem campos.</li>}
                  {lista.map((campo) => {
                    const ponta = { dataset: dataset.id, campo: campo.key };
                    const temLigacao = ligados.has(`${dataset.id}|${campo.key}`);
                    const esperando = pendente !== null && pendente.dataset !== dataset.id;
                    const ativo = pendente !== null && mesmaPonta(pendente, ponta);
                    return (
                      <li
                        key={campo.key}
                        data-metadado={dataset.id}
                        data-campo={campo.key}
                        onClick={() => clicarCampo(ponta)}
                        title={`${campo.label} (${campo.key})${campo.is_filterable === false ? " — não filtrável" : ""}`}
                        className={`relative flex items-center gap-1.5 px-3 pr-7 text-xs ${esperando ? "cursor-pointer hover:bg-amber-50 dark:hover:bg-amber-950/30" : ""} ${ativo ? "bg-amber-100 dark:bg-amber-950/50" : ""} ${temLigacao ? "font-semibold text-bp-primary" : "text-neutral-700 dark:text-neutral-300"}`}
                        style={{ height: LINHA }}
                      >
                        {temLigacao && <Link2 className="size-3 shrink-0" />}
                        <span className="truncate">{campo.label}</span>
                        <span className="ml-auto truncate pl-1 font-mono text-[9px] text-neutral-400">{campo.data_type ?? ""}</span>
                        <button
                          type="button"
                          aria-label={`Ligar ${campo.label}`}
                          title="Puxe até um campo de outro metadado"
                          onPointerDown={(event) => iniciarLigacao(event, ponta)}
                          onPointerMove={moverLigacao}
                          onPointerUp={terminarLigacao}
                          onPointerCancel={() => setLigando(null)}
                          onClick={(event) => event.stopPropagation()}
                          className="absolute right-2 top-1/2 size-3 -translate-y-1/2 touch-none rounded-full border-2 border-bp-primary bg-white hover:bg-bp-primary dark:bg-neutral-900"
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      <div className="border-t border-neutral-100 bg-white px-5 py-3 dark:border-neutral-800 dark:bg-neutral-900">
        <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
          Ligações ({modelo.relacoes.length})
        </p>
        {modelo.relacoes.length === 0 ? (
          <p className="text-xs text-neutral-400 dark:text-neutral-500">Nenhuma ligação ainda. Sem ligação, o filtro cruzado só vale entre gráficos do mesmo metadado.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {modelo.relacoes.map((relacao) => {
              const origem = porId.get(relacao.origem.dataset);
              const destino = porId.get(relacao.destino.dataset);
              const aviso = !filtravel(relacao.origem) || !filtravel(relacao.destino);
              return (
                <li key={relacao.id} className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-800">
                  <span className="text-neutral-500 dark:text-neutral-400">{origem?.name ?? relacao.origem.dataset}.</span>
                  <b className="text-neutral-800 dark:text-neutral-100">{nomeCampo(relacao.origem)}</b>
                  <span className="text-bp-primary">⇄</span>
                  <span className="text-neutral-500 dark:text-neutral-400">{destino?.name ?? relacao.destino.dataset}.</span>
                  <b className="text-neutral-800 dark:text-neutral-100">{nomeCampo(relacao.destino)}</b>
                  {aviso && <span className="text-amber-600 dark:text-amber-400" title="Um dos campos não é filtrável no metadado: o filtro cruzado não chega nesse lado.">⚠</span>}
                  <button type="button" onClick={() => remover(relacao.id)} title="Remover ligação" className="rounded p-0.5 text-neutral-400 hover:text-red-600">
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Campo do metadado `destino` que corresponde a `campo` de `origem`, pelas ligações
 * do modelo (só ligação direta). Mesmo metadado: o próprio campo. */
export function campoRelacionado(modelo: ModeloMetadados, origem: string, campo: string, destino: string): string | null {
  if (origem === destino) return campo;
  for (const relacao of modelo.relacoes) {
    if (relacao.origem.dataset === origem && relacao.origem.campo === campo && relacao.destino.dataset === destino) return relacao.destino.campo;
    if (relacao.destino.dataset === origem && relacao.destino.campo === campo && relacao.origem.dataset === destino) return relacao.origem.campo;
  }
  return null;
}

/** `layout.modelo` vindo do backend → estrutura do front (tolerante a lixo/antigo). */
export function normalizeModelo(rawLayout: unknown): ModeloMetadados {
  const bruto = rawLayout && typeof rawLayout === "object" && !Array.isArray(rawLayout) ? (rawLayout as { modelo?: unknown }).modelo : undefined;
  if (!bruto || typeof bruto !== "object") return MODELO_VAZIO;
  const { posicoes, relacoes } = bruto as { posicoes?: unknown; relacoes?: unknown };
  const pos: ModeloMetadados["posicoes"] = {};
  if (posicoes && typeof posicoes === "object") {
    for (const [id, valor] of Object.entries(posicoes as Record<string, unknown>)) {
      const { x, y } = (valor ?? {}) as { x?: unknown; y?: unknown };
      if (typeof x === "number" && typeof y === "number") pos[id] = { x, y };
    }
  }
  const ponta = (valor: unknown): PontaRelacao | null => {
    const { dataset, campo } = (valor ?? {}) as { dataset?: unknown; campo?: unknown };
    return dataset != null && typeof campo === "string" && campo ? { dataset: String(dataset), campo } : null;
  };
  const lista: RelacaoMetadado[] = [];
  if (Array.isArray(relacoes)) {
    for (const item of relacoes) {
      const origem = ponta((item as { origem?: unknown })?.origem);
      const destino = ponta((item as { destino?: unknown })?.destino);
      const id = (item as { id?: unknown })?.id;
      if (origem && destino) lista.push({ id: typeof id === "string" && id ? id : `${origem.dataset}.${origem.campo}-${destino.dataset}.${destino.campo}`, origem, destino });
    }
  }
  return { posicoes: pos, relacoes: lista };
}
