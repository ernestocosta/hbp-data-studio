import { useEffect, useRef, useState, type ReactNode } from "react";
import { Monitor, X } from "lucide-react";

/**
 * Disposição do painel (como no weKnow → Cadastro de Dashboards → Disposição):
 * - "livre": o canvas ocupa a largura da tela (comportamento de sempre);
 * - "fixo": o painel é uma página com largura × altura definidas (ex.: 1920 × 1080),
 *   desenhada nesse tamanho e escalada pra caber na tela conforme a "Exibição".
 * Fica salva em layout.disposicao do painel.
 */
export type Disposicao = {
  modo: "livre" | "fixo";
  largura: number;
  altura: number;
  /** Página fixa: ajustar à largura, caber inteira na tela, ou tamanho real (com rolagem). */
  exibicao: "largura" | "tela" | "real";
  /** Ao visualizar em tela estreita (< 768px): manter o layout reduzido ou empilhar os cards. */
  telasPequenas: "fixa" | "empilhar";
  /** Sobe os visuais automaticamente para não sobrar espaço vazio entre eles. */
  compactar?: boolean;
  /** Barra das abas (seções) no painel publicado: no topo (padrão) ou embaixo, como no weKnow. */
  abas?: "topo" | "embaixo";
  /** Página fixa: "Ajustar à grade" (encaixe), tamanho da grade em px e grade visível. */
  grade?: GradePagina;
};

export type GradePagina = { ajustar: boolean; tamanho: number; visivel: boolean };
/** "Ajustar à grade" vem ligado por padrão; quem quiser posição livre desmarca. */
export const GRADE_PADRAO: GradePagina = { ajustar: true, tamanho: 10, visivel: false };
export const TAMANHOS_GRADE = [5, 10, 20, 40] as const;

function normalizarGrade(bruto: unknown): GradePagina {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return GRADE_PADRAO;
  const g = bruto as Partial<Record<keyof GradePagina, unknown>>;
  const tamanho = Number(g.tamanho);
  return {
    // Só desliga se foi desmarcado de propósito (painel sem "grade" salva = padrão, ligado).
    ajustar: g.ajustar !== false,
    tamanho: (TAMANHOS_GRADE as readonly number[]).includes(tamanho) ? tamanho : GRADE_PADRAO.tamanho,
    visivel: g.visivel === true,
  };
}

export const DISPOSICAO_PADRAO: Disposicao = {
  modo: "livre",
  largura: 1920,
  altura: 1080,
  exibicao: "largura",
  telasPequenas: "fixa",
  compactar: false,
};

export const RESOLUCOES = [
  { id: "1920x1080", label: "16:9 (1920 × 1080)", largura: 1920, altura: 1080 },
  { id: "1366x768", label: "16:9 (1366 × 768)", largura: 1366, altura: 768 },
  { id: "1280x720", label: "16:9 (1280 × 720)", largura: 1280, altura: 720 },
  { id: "1024x768", label: "4:3 (1024 × 768)", largura: 1024, altura: 768 },
  { id: "960x720", label: "4:3 (960 × 720)", largura: 960, altura: 720 },
] as const;

const MINIMO = 320;
const MAXIMO = 7680;

function limitar(valor: number, padrao: number): number {
  return Number.isFinite(valor) && valor > 0 ? Math.min(MAXIMO, Math.max(MINIMO, Math.round(valor))) : padrao;
}

/** layout.disposicao (vindo do servidor) → Disposicao válida; sem nada salvo = "livre". */
export function normalizeDisposicao(rawLayout: unknown): Disposicao {
  const raw =
    rawLayout && typeof rawLayout === "object" && !Array.isArray(rawLayout)
      ? (rawLayout as { disposicao?: unknown }).disposicao
      : undefined;
  if (!raw || typeof raw !== "object") return DISPOSICAO_PADRAO;
  const d = raw as Partial<Record<keyof Disposicao, unknown>>;
  return {
    modo: d.modo === "fixo" ? "fixo" : "livre",
    largura: limitar(Number(d.largura), DISPOSICAO_PADRAO.largura),
    altura: limitar(Number(d.altura), DISPOSICAO_PADRAO.altura),
    exibicao: d.exibicao === "tela" || d.exibicao === "real" ? d.exibicao : "largura",
    telasPequenas: d.telasPequenas === "empilhar" ? "empilhar" : "fixa",
    compactar: d.compactar === true,
    abas: d.abas === "embaixo" ? "embaixo" : "topo",
    grade: normalizarGrade(d.grade),
  };
}

/** Escala da página fixa no espaço disponível (1 = tamanho real). */
export function escalaDaDisposicao(d: Disposicao, larguraDisponivel: number, alturaDisponivel: number): number {
  if (d.modo !== "fixo" || larguraDisponivel <= 0 || d.exibicao === "real") return 1;
  const pelaLargura = larguraDisponivel / d.largura;
  if (d.exibicao === "tela" && alturaDisponivel > 0) return Math.min(pelaLargura, alturaDisponivel / d.altura);
  return pelaLargura;
}

/** "Telas pequenas → Empilhar": um card embaixo do outro, na ordem de leitura. */
export function empilharLayout<T extends { x: number; y: number; w: number; h: number }>(layout: readonly T[]): T[] {
  let topo = 0;
  return [...layout]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((item) => {
      const empilhado = { ...item, x: 0, y: topo, w: 12 };
      topo += item.h;
      return empilhado;
    });
}

/** Moldura da página fixa: desenha no tamanho definido e escala com CSS. */
export function PaginaDisposicao({
  disposicao,
  escala,
  ativo,
  mostrarInfo,
  alturaDesenho,
  children,
}: {
  disposicao: Disposicao;
  escala: number;
  ativo: boolean;
  mostrarInfo: boolean;
  /** Altura desenhada, se algum card antigo passar do fim da página (padrão: a da página). */
  alturaDesenho?: number;
  children: ReactNode;
}) {
  if (!ativo) return <>{children}</>;
  const altura = Math.max(disposicao.altura, alturaDesenho ?? 0);
  return (
    <div className={disposicao.exibicao === "real" ? "overflow-auto" : ""}>
      {mostrarInfo && (
        <p className="mb-2 text-center text-[11px] text-neutral-400 dark:text-neutral-500">
          Página fixa {disposicao.largura} × {disposicao.altura} · exibindo em {Math.round(escala * 100)}%
        </p>
      )}
      <div className="mx-auto" style={{ width: disposicao.largura * escala, height: altura * escala }}>
        <div
          className="relative rounded-lg bg-white/50 ring-1 ring-neutral-200 dark:bg-neutral-900/40 dark:ring-neutral-700"
          style={{
            width: disposicao.largura,
            height: altura,
            transform: escala === 1 ? undefined : "scale(" + escala + ")",
            transformOrigin: "top left",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

const CONTROLE =
  "mt-1 w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-sm font-normal text-neutral-800 outline-none focus:border-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100";

function CampoNumero({ rotulo, valor, desabilitado, onConfirmar }: { rotulo: string; valor: number; desabilitado: boolean; onConfirmar: (valor: number) => void }) {
  // Texto local enquanto digita; só limita/grava ao sair do campo (ou Enter).
  const [texto, setTexto] = useState(String(valor));
  useEffect(() => setTexto(String(valor)), [valor]);
  const confirmar = () => {
    const numero = limitar(Number(texto), valor);
    setTexto(String(numero));
    if (numero !== valor) onConfirmar(numero);
  };
  return (
    <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
      {rotulo}
      <input
        type="number"
        min={MINIMO}
        max={MAXIMO}
        value={texto}
        disabled={desabilitado}
        onChange={(event) => setTexto(event.target.value)}
        onBlur={confirmar}
        onKeyDown={(event) => {
          if (event.key === "Enter") confirmar();
        }}
        className={CONTROLE}
      />
    </label>
  );
}

/** Botão "Dimensão" no topo do painel + janela com as opções de disposição. */
export function DisposicaoBotao({ valor, onChange }: { valor: Disposicao; onChange: (disposicao: Disposicao) => void }) {
  const [aberto, setAberto] = useState(false);
  const [posicao, setPosicao] = useState<{ top: number; right: number }>({ top: 80, right: 24 });
  const [personalizado, setPersonalizado] = useState(false);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const janelaRef = useRef<HTMLDivElement>(null);
  const fixo = valor.modo === "fixo";
  const grade = valor.grade ?? GRADE_PADRAO;
  const preset = RESOLUCOES.find((item) => item.largura === valor.largura && item.altura === valor.altura)?.id;
  const emPersonalizado = personalizado || !preset;
  const set = (patch: Partial<Disposicao>) => onChange({ ...valor, ...patch });

  useEffect(() => {
    if (!aberto) return;
    const fora = (event: MouseEvent) => {
      const alvo = event.target as Node;
      if (janelaRef.current?.contains(alvo) || botaoRef.current?.contains(alvo)) return;
      setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  function abrir() {
    // Janela fixa na tela (o cabeçalho do painel corta popovers com overflow-hidden).
    const caixa = botaoRef.current?.getBoundingClientRect();
    if (caixa) setPosicao({ top: caixa.bottom + 8, right: Math.max(8, window.innerWidth - caixa.right) });
    setPersonalizado(false);
    setAberto((atual) => !atual);
  }

  return (
    <>
      <button
        ref={botaoRef}
        type="button"
        title="Dimensão do painel (disposição)"
        onClick={abrir}
        className={
          "print:hidden flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold hover:border-bp-primary/40 hover:text-bp-primary " +
          (aberto || fixo
            ? "border-bp-primary/40 text-bp-primary"
            : "border-neutral-200 text-neutral-600 dark:border-neutral-800 dark:text-neutral-300")
        }
      >
        <Monitor className="size-4" /> {fixo ? valor.largura + " × " + valor.altura : "Dimensão"}
      </button>
      {aberto && (
        <div
          ref={janelaRef}
          className="fixed z-50 w-80 space-y-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-xl dark:border-neutral-700 dark:bg-neutral-900"
          style={{ top: posicao.top, right: posicao.right }}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Disposição do painel</p>
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar" className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800">
              <X className="size-3.5" />
            </button>
          </div>

          <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Modo
            <select value={valor.modo} onChange={(event) => set({ modo: event.target.value as Disposicao["modo"] })} className={CONTROLE}>
              <option value="livre">Livre (ocupa a largura da tela)</option>
              <option value="fixo">Fixo (tamanho definido)</option>
            </select>
          </label>

          {fixo && (
            <>
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                  Resolução
                  <select
                    value={emPersonalizado ? "personalizado" : preset}
                    onChange={(event) => {
                      if (event.target.value === "personalizado") {
                        setPersonalizado(true);
                        return;
                      }
                      const escolhida = RESOLUCOES.find((item) => item.id === event.target.value);
                      if (escolhida) {
                        setPersonalizado(false);
                        set({ largura: escolhida.largura, altura: escolhida.altura });
                      }
                    }}
                    className={CONTROLE}
                  >
                    <option value="personalizado">Personalizado</option>
                    {RESOLUCOES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPersonalizado(true);
                    set({ largura: limitar(window.screen.width, valor.largura), altura: limitar(window.screen.height, valor.altura) });
                  }}
                  className="mt-1 text-xs font-semibold text-bp-primary hover:underline"
                >
                  Usar resolução atual ({window.screen.width} × {window.screen.height})
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <CampoNumero rotulo="Largura" valor={valor.largura} desabilitado={!emPersonalizado} onConfirmar={(largura) => set({ largura })} />
                <CampoNumero rotulo="Altura" valor={valor.altura} desabilitado={!emPersonalizado} onConfirmar={(altura) => set({ altura })} />
              </div>

              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                Exibição
                <select value={valor.exibicao} onChange={(event) => set({ exibicao: event.target.value as Disposicao["exibicao"] })} className={CONTROLE}>
                  <option value="largura">Ajustar à largura</option>
                  <option value="tela">Ajustar à tela (painel inteiro visível)</option>
                  <option value="real">Tamanho real (com rolagem)</option>
                </select>
              </label>

              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                Telas pequenas
                <select value={valor.telasPequenas} onChange={(event) => set({ telasPequenas: event.target.value as Disposicao["telasPequenas"] })} className={CONTROLE}>
                  <option value="fixa">Fixa (reduz o painel)</option>
                  <option value="empilhar">Empilhar os cards</option>
                </select>
              </label>
            </>
          )}

          <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Abas das páginas
            <select value={valor.abas ?? "topo"} onChange={(event) => set({ abas: event.target.value as Disposicao["abas"] })} className={CONTROLE}>
              <option value="topo">No topo</option>
              <option value="embaixo">Embaixo (como no weKnow)</option>
            </select>
          </label>

          {fixo ? (
            // Página fixa (estilo Power BI): sem compactação; posição livre com guias de
            // alinhamento. A grade é opcional: encaixe e/ou linhas visíveis.
            <fieldset className="space-y-2 rounded-lg border border-neutral-200 p-2.5 dark:border-neutral-700">
              <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Grade</legend>
              <label className="flex items-center gap-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                <input type="checkbox" checked={grade.ajustar} onChange={(event) => set({ grade: { ...grade, ajustar: event.target.checked } })} className="accent-bp-primary" />
                Ajustar à grade
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                <input type="checkbox" checked={grade.visivel} onChange={(event) => set({ grade: { ...grade, visivel: event.target.checked } })} className="accent-bp-primary" />
                Mostrar grade
              </label>
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                Tamanho da grade
                <select value={grade.tamanho} onChange={(event) => set({ grade: { ...grade, tamanho: Number(event.target.value) } })} className={CONTROLE}>
                  {TAMANHOS_GRADE.map((tamanho) => (
                    <option key={tamanho} value={tamanho}>
                      {tamanho} px
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-[11px] font-normal leading-snug text-neutral-500 dark:text-neutral-400">
                Setas movem o visual selecionado ({grade.ajustar ? grade.tamanho + " px" : "1 px"}); Shift + setas, 10 vezes mais; Alt + setas mudam o tamanho. Ctrl + Z desfaz e Ctrl + Y refaz.
              </p>
            </fieldset>
          ) : (
            <label className="flex items-start gap-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={Boolean(valor.compactar)}
                onChange={(event) => set({ compactar: event.target.checked })}
                className="mt-0.5 accent-bp-primary"
              />
              <span>
                Compactar verticalmente
                <span className="block text-[11px] font-normal text-neutral-500 dark:text-neutral-400">
                  Sobe os visuais automaticamente para não sobrar espaço vazio entre eles.
                </span>
              </span>
            </label>
          )}

          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            {fixo
              ? "Arraste e redimensione livremente; os cards não saem da página e podem se sobrepor. Clique em “Salvar painel” para guardar."
              : "O painel se adapta à largura de quem abre. Clique em “Salvar painel” para guardar."}
          </p>
        </div>
      )}
    </>
  );
}
