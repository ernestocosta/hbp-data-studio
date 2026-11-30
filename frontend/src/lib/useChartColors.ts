import { useTheme } from "@/app/useTheme";
import { CORES, CORES_ESCURO, type PaletaCores } from "@/lib/palette";

/** CORES com os tons neutros (ink/gridline/baseline/surface/cursorTint) trocados
 * pela variante escura quando o tema resolvido é "dark" — usar em qualquer gráfico
 * Recharts em vez de importar CORES direto, já que cor de SVG (stroke/fill) não
 * responde a classe `dark:` do Tailwind, só a valor JS mesmo. */
export function useCoresGrafico(): PaletaCores {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === "dark" ? { ...CORES, ...CORES_ESCURO } : CORES;
}
