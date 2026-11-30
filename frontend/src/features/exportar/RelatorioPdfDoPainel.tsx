import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle } from "lucide-react";

import { ApiError } from "@/lib/api";
import { usePainelVisualizador } from "@/features/public/PublicDashboardPage";
import { RelatorioPdf } from "@/features/exportar/RelatorioPdf";

/** Relatório PDF (A4 paisagem) a partir do editor do Studio: usa a versão SALVA do painel,
 * com os filtros padrão — o mesmo relatório da tela de visualização (/paineis/{id}). */
export function RelatorioPdfDoPainel({ dashboardId, onFechar }: { dashboardId: number | string; onFechar: () => void }) {
  const controle = usePainelVisualizador(`/paineis/${encodeURIComponent(String(dashboardId))}`);
  const { query } = controle;
  const fechar = useRef(onFechar);
  fechar.current = onFechar;

  useEffect(() => {
    if (!query.isError) return;
    window.alert(query.error instanceof ApiError ? query.error.message : "Não foi possível carregar o painel para o PDF.");
    fechar.current();
  }, [query.isError, query.error]);

  if (query.data) return <RelatorioPdf controle={controle} codigo={String(dashboardId)} onFechar={onFechar} />;
  return createPortal(
    <div className="fixed inset-0 z-[300] grid place-items-center bg-neutral-300/80 backdrop-blur-sm">
      <div className="flex items-center gap-3 rounded-xl bg-white px-5 py-4 text-sm font-semibold text-neutral-700 shadow-xl">
        <LoaderCircle className="size-5 animate-spin text-bp-primary" /> Preparando o relatório em PDF…
      </div>
    </div>,
    document.body,
  );
}
