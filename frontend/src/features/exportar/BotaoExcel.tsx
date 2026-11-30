import { useState } from "react";
import { FileSpreadsheet, LoaderCircle } from "lucide-react";

import { apiBaixar, ApiError } from "@/lib/api";

/** Baixa o visual (tabela/planilha) em Excel formatado, com os filtros da tela. O servidor
 * refaz a mesma consulta do visual (permissões e cache iguais) — ver backend exportar_excel.py. */
export function BotaoExcel({ base, corpo, tileId, titulo, filtrosTexto }: { base: string | null; corpo: Record<string, unknown>; tileId: string; titulo: string; filtrosTexto: string[] }) {
  const [baixando, setBaixando] = useState(false);
  if (!base) return null;
  async function baixar() {
    setBaixando(true);
    try {
      await apiBaixar(`${base}/visual/${encodeURIComponent(tileId)}/excel`, { ...corpo, forcar: false, filtros_texto: filtrosTexto }, `${titulo || "tabela"}.xlsx`);
    } catch (erro) {
      window.alert(erro instanceof ApiError ? erro.message : "Não foi possível gerar o Excel.");
    } finally {
      setBaixando(false);
    }
  }
  return (
    <button
      type="button"
      onClick={() => void baixar()}
      disabled={baixando}
      title="Baixar esta tabela em Excel (com os filtros aplicados)"
      className="flex shrink-0 items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 hover:border-emerald-400 disabled:opacity-60 print:hidden dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
    >
      {baixando ? <LoaderCircle className="size-3 animate-spin" /> : <FileSpreadsheet className="size-3" />}
      Excel
    </button>
  );
}
