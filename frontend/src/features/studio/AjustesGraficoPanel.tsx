import { SecoesAjustes } from "./FormatarVisual";
import type { VisualizationSettings, VisualizationType } from "./types";

/** Ajustes do gráfico (cores, quantidade, ordem, rótulos, legenda, rolagem, 3D…) no
 * mesmo estilo da aba "Formatar" — ver FormatarVisual.tsx. Usado na prévia do Novo
 * indicador (cartões lado a lado) e no "Ajustes deste card" (compacto, em coluna).
 * Cada card guarda os próprios ajustes, sem mexer no indicador. */
export function AjustesGraficoPanel({
  tipo,
  settings,
  onChange,
  compact = false,
  chaveCategorias,
  semCorBase = false,
}: {
  tipo: VisualizationType;
  settings: VisualizationSettings;
  onChange: (settings: VisualizationSettings) => void;
  compact?: boolean;
  /** De onde vêm as barras/fatias pra "uma cor para cada barra" (id do card ou "__editor"). */
  chaveCategorias?: string;
  /** Esconde a cor principal (no card ela vem do botão "Cor"). */
  semCorBase?: boolean;
}) {
  if (tipo !== "bar" && tipo !== "line" && tipo !== "donut") return null;
  return (
    <div className={compact ? "-mx-3 max-h-[70vh] overflow-y-auto" : ""}>
      <SecoesAjustes tipo={tipo} settings={settings} onChange={onChange} modo={compact ? "coluna" : "grade"} chaveCategorias={chaveCategorias} semCorBase={semCorBase} />
    </div>
  );
}
