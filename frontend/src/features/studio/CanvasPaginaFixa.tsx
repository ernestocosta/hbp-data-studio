import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { encaixarMovimento, limitarNaPagina, moverPorTeclado, redimensionar, type Bordas, type CaixaPx, type Guia } from "./paginaFixa";

/**
 * Canvas da página fixa no editor, como no Power BI: cada card fica onde a pessoa o
 * solta (x, y, largura, altura em px da página), sem compactação e com sobreposição.
 * - arrasta pelo card inteiro (botões, campos e a barra de ações não arrastam); um
 *   clique sem mover continua sendo clique (seleção, filtro cruzado);
 * - redimensiona pelas 8 alças (bordas e cantos);
 * - guias inteligentes encaixam bordas/centros nos outros cards e no centro da página;
 * - "Ajustar à grade" arredonda para a grade quando nenhuma guia encaixa;
 * - setas movem o card selecionado (Shift = 10×); Alt+setas mudam o tamanho;
 * - o card nunca sai da página.
 * A página está escalada com CSS ("escala"): o deslocamento do mouse é dividido pela
 * escala, então o card acompanha o cursor em qualquer zoom.
 */

export type ItemPagina = {
  id: string;
  caixa: CaixaPx;
  /** Camada (z-index): maior fica por cima. */
  z: number;
  conteudo: ReactNode;
};

export type OpcoesGrade = { ajustar: boolean; tamanho: number; visivel: boolean };

/** Elementos que nunca começam arraste (barra de ações, popovers, campos). */
const NAO_ARRASTA = ".no-drag, button, input, textarea, select, a, label, [contenteditable='true'], [data-alca-redimensionar]";
/** Quanto o mouse precisa andar (px de tela) para um clique virar arraste. */
const INICIO_ARRASTE = 4;

const ALCAS: { chave: string; bordas: Bordas; classe: string; cursor: string }[] = [
  { chave: "n", bordas: { n: true }, classe: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2", cursor: "ns-resize" },
  { chave: "s", bordas: { s: true }, classe: "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2", cursor: "ns-resize" },
  { chave: "o", bordas: { o: true }, classe: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2", cursor: "ew-resize" },
  { chave: "l", bordas: { l: true }, classe: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2", cursor: "ew-resize" },
  { chave: "no", bordas: { n: true, o: true }, classe: "left-0 top-0 -translate-x-1/2 -translate-y-1/2", cursor: "nwse-resize" },
  { chave: "nl", bordas: { n: true, l: true }, classe: "right-0 top-0 translate-x-1/2 -translate-y-1/2", cursor: "nesw-resize" },
  { chave: "so", bordas: { s: true, o: true }, classe: "bottom-0 left-0 -translate-x-1/2 translate-y-1/2", cursor: "nesw-resize" },
  { chave: "sl", bordas: { s: true, l: true }, classe: "bottom-0 right-0 translate-x-1/2 translate-y-1/2", cursor: "nwse-resize" },
];

type Interacao = {
  id: string;
  tipo: "mover" | "redimensionar";
  bordas: Bordas;
  inicioX: number;
  inicioY: number;
  inicial: CaixaPx;
  ativo: boolean;
};

function campoDeTexto(alvo: EventTarget | null): boolean {
  const el = alvo as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  return Boolean(el.closest("input, textarea, select, [contenteditable='true']"));
}

/** Fundo com a grade visível (linhas finas a cada "tamanho" px, mais fortes a cada 5). */
export function estiloGrade(tamanho: number): CSSProperties {
  const forte = tamanho * 5;
  return {
    backgroundImage: [
      "linear-gradient(to right, rgba(115,115,115,.22) 1px, transparent 1px)",
      "linear-gradient(to bottom, rgba(115,115,115,.22) 1px, transparent 1px)",
      "linear-gradient(to right, rgba(115,115,115,.10) 1px, transparent 1px)",
      "linear-gradient(to bottom, rgba(115,115,115,.10) 1px, transparent 1px)",
    ].join(","),
    backgroundSize: [forte, forte, tamanho, tamanho].map((n) => n + "px " + n + "px").join(", "),
  };
}

export function CanvasPaginaFixa({
  largura,
  altura,
  alturaDesenho,
  escala,
  itens,
  selecionado,
  onSelecionar,
  onMudar,
  grade,
}: {
  largura: number;
  altura: number;
  /** Altura desenhada (≥ altura): cards antigos que passam do fim continuam visíveis. */
  alturaDesenho: number;
  escala: number;
  itens: ItemPagina[];
  selecionado: string | null;
  onSelecionar: (id: string) => void;
  onMudar: (id: string, caixa: CaixaPx) => void;
  grade: OpcoesGrade;
}) {
  const [interacao, setInteracao] = useState<Interacao | null>(null);
  const [previa, setPrevia] = useState<{ id: string; caixa: CaixaPx; guias: Guia[] } | null>(null);
  const interacaoRef = useRef<Interacao | null>(null);
  const previaRef = useRef(previa);
  previaRef.current = previa;
  const itensRef = useRef(itens);
  itensRef.current = itens;
  const opcoesRef = useRef({ largura, altura, escala, grade, onMudar });
  opcoesRef.current = { largura, altura, escala, grade, onMudar };

  // Movimento do mouse e soltar: no window, para não perder o arraste fora do card.
  useEffect(() => {
    if (!interacao) return;
    const outras = () => itensRef.current.filter((item) => item.id !== interacao.id).map((item) => item.caixa);
    const aoMover = (evento: PointerEvent) => {
      const atual = interacaoRef.current;
      if (!atual) return;
      const { largura: L, altura: A, escala: e, grade: g } = opcoesRef.current;
      const telaX = evento.clientX - atual.inicioX;
      const telaY = evento.clientY - atual.inicioY;
      if (!atual.ativo) {
        if (Math.hypot(telaX, telaY) < INICIO_ARRASTE) return;
        atual.ativo = true;
        document.body.classList.add("arrastando-visual");
        window.getSelection()?.removeAllRanges();
      }
      evento.preventDefault();
      const dx = telaX / (e || 1);
      const dy = telaY / (e || 1);
      const op = { largura: L, altura: A, grade: g.ajustar ? g.tamanho : undefined };
      const resultado =
        atual.tipo === "mover"
          ? encaixarMovimento({ ...atual.inicial, x: atual.inicial.x + dx, y: atual.inicial.y + dy }, outras(), op)
          : redimensionar(atual.inicial, atual.bordas, dx, dy, outras(), op);
      setPrevia({ id: atual.id, ...resultado });
    };
    const terminar = (confirmar: boolean) => {
      const atual = interacaoRef.current;
      interacaoRef.current = null;
      document.body.classList.remove("arrastando-visual");
      const final = previaRef.current;
      setInteracao(null);
      setPrevia(null);
      if (!atual?.ativo) return;
      // O clique que vem logo depois de soltar não seleciona/filtra nada.
      const engolir = (evento: MouseEvent) => {
        evento.stopPropagation();
        evento.preventDefault();
      };
      window.addEventListener("click", engolir, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", engolir, { capture: true }), 0);
      if (confirmar && final && final.id === atual.id) opcoesRef.current.onMudar(atual.id, final.caixa);
    };
    const aoSoltar = () => terminar(true);
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.preventDefault();
        terminar(false);
      }
    };
    window.addEventListener("pointermove", aoMover);
    window.addEventListener("pointerup", aoSoltar);
    window.addEventListener("pointercancel", aoSoltar);
    window.addEventListener("keydown", aoTeclar, true);
    return () => {
      window.removeEventListener("pointermove", aoMover);
      window.removeEventListener("pointerup", aoSoltar);
      window.removeEventListener("pointercancel", aoSoltar);
      window.removeEventListener("keydown", aoTeclar, true);
    };
  }, [interacao]);
  useEffect(() => () => document.body.classList.remove("arrastando-visual"), []);

  // Teclado: setas movem o card selecionado (Shift = 10×); Alt+setas mudam o tamanho.
  useEffect(() => {
    if (!selecionado) return;
    const aoTeclar = (evento: KeyboardEvent) => {
      if (!evento.key.startsWith("Arrow") || evento.ctrlKey || evento.metaKey || campoDeTexto(evento.target) || interacaoRef.current) return;
      const item = itensRef.current.find((entrada) => entrada.id === selecionado);
      if (!item) return;
      const { largura: L, altura: A, grade: g, onMudar: mudar } = opcoesRef.current;
      const passo = (g.ajustar ? g.tamanho : 1) * (evento.shiftKey ? 10 : 1);
      const dx = evento.key === "ArrowLeft" ? -passo : evento.key === "ArrowRight" ? passo : 0;
      const dy = evento.key === "ArrowUp" ? -passo : evento.key === "ArrowDown" ? passo : 0;
      evento.preventDefault();
      const c = item.caixa;
      const nova = evento.altKey ? limitarNaPagina({ ...c, w: c.w + dx, h: c.h + dy }, L, A) : moverPorTeclado(c, dx, dy, L, A);
      if (nova.x !== c.x || nova.y !== c.y || nova.w !== c.w || nova.h !== c.h) mudar(item.id, nova);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [selecionado]);

  function comecar(evento: ReactPointerEvent, item: ItemPagina, tipo: Interacao["tipo"], bordas: Bordas) {
    if (evento.button !== 0) return;
    const nova: Interacao = { id: item.id, tipo, bordas, inicioX: evento.clientX, inicioY: evento.clientY, inicial: item.caixa, ativo: tipo === "redimensionar" };
    if (tipo === "redimensionar") {
      evento.preventDefault();
      evento.stopPropagation();
      document.body.classList.add("arrastando-visual");
    }
    interacaoRef.current = nova;
    setInteracao(nova);
  }

  const espessura = 1 / (escala || 1);
  const ordenados = [...itens].sort((a, b) => a.z - b.z);
  return (
    <div
      className="relative"
      style={{ width: largura, height: alturaDesenho, ...(grade.visivel ? estiloGrade(Math.max(2, grade.tamanho)) : {}) }}
      data-canvas-pagina-fixa=""
    >
      {alturaDesenho > altura && (
        // Cards antigos abaixo do fim da página: mostra onde a página termina.
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-amber-400/70" style={{ top: altura }} />
      )}
      {ordenados.map((item) => {
        const emInteracao = previa?.id === item.id;
        const caixa = emInteracao ? previa.caixa : item.caixa;
        const ativo = selecionado === item.id;
        const movendo = emInteracao && interacao?.tipo === "mover";
        const redimensionando = emInteracao && interacao?.tipo === "redimensionar";
        return (
          <div
            key={item.id}
            data-pagina-item={item.id}
            className={"group/pagina absolute touch-none " + (movendo ? "react-draggable-dragging cursor-grabbing " : "") + (redimensionando ? "resizing " : "")}
            style={{ left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, zIndex: emInteracao ? 10000 : item.z }}
            onPointerDown={(evento) => {
              const alvo = evento.target as HTMLElement;
              if (alvo.closest(NAO_ARRASTA)) return;
              onSelecionar(item.id);
              comecar(evento, item, "mover", {});
            }}
          >
            {item.conteudo}
            {ALCAS.map((alca) => (
              <span
                key={alca.chave}
                data-alca-redimensionar=""
                aria-hidden="true"
                onPointerDown={(evento) => {
                  onSelecionar(item.id);
                  comecar(evento, item, "redimensionar", alca.bordas);
                }}
                className={
                  "absolute z-40 rounded-[2px] border border-bp-primary bg-white shadow-sm transition-opacity dark:bg-neutral-900 " +
                  alca.classe +
                  (ativo || emInteracao ? " opacity-100" : " pointer-events-none opacity-0 group-hover/pagina:pointer-events-auto group-hover/pagina:opacity-100")
                }
                style={{ width: 10 / (escala || 1), height: 10 / (escala || 1), cursor: alca.cursor }}
              />
            ))}
          </div>
        );
      })}
      {previa?.guias.map((guia, indice) => (
        <div
          key={guia.orientacao + guia.pos + "-" + indice}
          aria-hidden="true"
          className="pointer-events-none absolute border-dashed border-rose-500"
          style={
            guia.orientacao === "v"
              ? { left: guia.pos, top: guia.de, height: Math.max(0, guia.ate - guia.de), borderLeftWidth: espessura, zIndex: 10001 }
              : { top: guia.pos, left: guia.de, width: Math.max(0, guia.ate - guia.de), borderTopWidth: espessura, zIndex: 10001 }
          }
        />
      ))}
    </div>
  );
}

/** A mesma página, só para ver (apresentação, PDF, link público): posição e camada salvas. */
export function PaginaFixaEstatica({ largura, alturaDesenho, itens }: { largura: number; alturaDesenho: number; itens: ItemPagina[] }) {
  return (
    <div className="relative" style={{ width: largura, height: alturaDesenho }}>
      {[...itens]
        .sort((a, b) => a.z - b.z)
        .map((item) => (
          <div key={item.id} className="absolute" style={{ left: item.caixa.x, top: item.caixa.y, width: item.caixa.w, height: item.caixa.h, zIndex: item.z }}>
            {item.conteudo}
          </div>
        ))}
    </div>
  );
}
