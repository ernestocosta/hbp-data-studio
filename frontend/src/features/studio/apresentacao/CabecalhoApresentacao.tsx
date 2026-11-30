import { useEffect, useRef, useState, type ReactNode } from "react";
import { Minimize2, RefreshCw } from "lucide-react";

import { textoAtualizado } from "@/features/paineis/carregamento";

/**
 * Cabeçalho compacto do modo apresentação (reaproveitável): título, abas, filtros,
 * "Atualizado há X min", atualizar e sair, numa linha fina por cima do painel. Some
 * sozinho depois de alguns segundos sem uso e volta quando o mouse chega ao topo da tela.
 * Fica aberto enquanto o mouse está nele ou o foco está num filtro.
 */
export function CabecalhoApresentacao({
  titulo,
  abas,
  filtros,
  atualizadoEm,
  atualizando = false,
  onAtualizar,
  onSair,
  ocultarApos = 2500,
}: {
  titulo: string;
  abas?: ReactNode;
  filtros?: ReactNode;
  atualizadoEm?: Date | null;
  atualizando?: boolean;
  onAtualizar?: () => void;
  onSair: () => void;
  ocultarApos?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const [visivel, setVisivel] = useState(true);
  const [agora, setAgora] = useState(() => Date.now());

  useEffect(() => {
    const relogio = window.setInterval(() => setAgora(Date.now()), 30_000);
    return () => window.clearInterval(relogio);
  }, []);

  useEffect(() => {
    let temporizador: number | undefined;
    const ocupado = () => {
      const cabecalho = ref.current;
      if (!cabecalho) return false;
      return cabecalho.matches(":hover") || cabecalho.contains(document.activeElement);
    };
    const agendar = () => {
      window.clearTimeout(temporizador);
      temporizador = window.setTimeout(() => {
        if (ocupado()) agendar();
        else setVisivel(false);
      }, ocultarApos);
    };
    const aoMover = (evento: MouseEvent) => {
      if (evento.clientY <= 24) {
        setVisivel(true);
        agendar();
      }
    };
    const aoFocar = () => {
      if (ref.current?.contains(document.activeElement)) {
        setVisivel(true);
        agendar();
      }
    };
    agendar();
    window.addEventListener("mousemove", aoMover);
    document.addEventListener("focusin", aoFocar);
    return () => {
      window.clearTimeout(temporizador);
      window.removeEventListener("mousemove", aoMover);
      document.removeEventListener("focusin", aoFocar);
    };
  }, [ocultarApos]);

  return (
    <header
      ref={ref}
      className={
        "absolute inset-x-0 top-0 z-40 flex min-h-10 items-center gap-3 border-b border-neutral-200 bg-white/95 px-3 py-1 shadow-sm backdrop-blur transition-transform duration-200 print:hidden dark:border-neutral-800 dark:bg-neutral-900/95 " +
        (visivel ? "translate-y-0" : "-translate-y-full")
      }
    >
      <h1 className="max-w-[30%] shrink-0 truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100" title={titulo}>
        {titulo}
      </h1>
      {abas}
      <div className="min-w-0 flex-1">{filtros}</div>
      {atualizadoEm && (
        <span className="shrink-0 whitespace-nowrap text-[11px] text-neutral-500 dark:text-neutral-400" title={"Leitura mais antiga entre os visuais: " + atualizadoEm.toLocaleString("pt-BR")}>
          {textoAtualizado(atualizadoEm, agora)}
        </span>
      )}
      {onAtualizar && (
        <button
          type="button"
          onClick={onAtualizar}
          title="Atualizar todos os visuais (ignora o cache)"
          aria-label="Atualizar todos os visuais"
          className="shrink-0 rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-bp-primary dark:text-neutral-400 dark:hover:bg-neutral-800"
        >
          <RefreshCw className={"size-4" + (atualizando ? " animate-spin" : "")} />
        </button>
      )}
      <button
        type="button"
        onClick={onSair}
        title="Sair da apresentação (Esc)"
        className="flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-semibold text-neutral-600 hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
      >
        <Minimize2 className="size-3.5" /> Sair
      </button>
    </header>
  );
}
