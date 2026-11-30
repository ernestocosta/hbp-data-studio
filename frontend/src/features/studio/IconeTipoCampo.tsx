import { Calendar, Hash, KeyRound, Sigma, ToggleLeft, Type } from "lucide-react";

import { CONTAGEM_DE_REGISTROS, rotuloDoTipo, tipoDoCampo } from "./campos";
import type { CatalogField, TipoCampo } from "./types";

/**
 * Ícone do tipo de um campo — o MESMO na coluna Dados, nos poços (Valores / Eixo), no
 * Formatar, nos metadados e no editor antigo. O tipo vem sempre de `tipoDoCampo` (tipo
 * novo do metadado, com fallback no data_type): campo de data é calendário em todo lugar,
 * nunca o "T" de texto.
 */
export function IconeTipoCampo({
  campo,
  tipo,
  className = "size-3 shrink-0",
}: {
  campo?: Pick<CatalogField, "key" | "data_type" | "kind" | "tipo">;
  /** Tipo já resolvido (por tipoDoCampo); sem ele, resolve a partir do campo. */
  tipo?: TipoCampo;
  className?: string;
}) {
  if (campo?.key === CONTAGEM_DE_REGISTROS) return <Sigma className={className} aria-label="Contagem de registros" />;
  const efetivo = tipo ?? tipoDoCampo(campo);
  const titulo = rotuloDoTipo(efetivo);
  if (efetivo === "data" || efetivo === "data_hora") return <Calendar className={className} aria-label={titulo} />;
  if (efetivo === "identificador") return <KeyRound className={className} aria-label={titulo} />;
  if (efetivo === "booleano") return <ToggleLeft className={className} aria-label={titulo} />;
  if (efetivo === "inteiro") return <Hash className={className} aria-label={titulo} />;
  if (efetivo === "decimal" || efetivo === "moeda") return <Sigma className={className} aria-label={titulo} />;
  return <Type className={className} aria-label={titulo} />;
}
