import { useState, type DragEvent } from "react";
import { Plus, Search, Sigma, X } from "lucide-react";

import { IconeTipoCampo } from "./IconeTipoCampo";
import type { CatalogField } from "./types";

type Tipo = "dimensions" | "metrics";

/**
 * "O que medir" (métricas) e "Separar por" (dimensões) do Novo indicador. Cada bloco já
 * mostra os campos que dá pra usar logo abaixo — é só clicar pra adicionar (ou arrastar
 * pra dentro do bloco). Antes os campos ficavam numa lista no fim da coluna e o bloco
 * só dizia "Arraste ou clique em um campo", sem mostrar de onde.
 */
export function PrateleiraCampos({
  numero,
  titulo,
  pergunta,
  exemplo,
  opcional = false,
  tipo,
  escolhidos,
  campos,
  onToggle,
  onDrop,
}: {
  numero: number;
  titulo: string;
  pergunta: string;
  exemplo: string;
  opcional?: boolean;
  tipo: Tipo;
  /** Chaves já escolhidas, na ordem. */
  escolhidos: string[];
  /** Campos que fazem sentido neste bloco (métricas ou dimensões da fonte). */
  campos: CatalogField[];
  onToggle: (field: CatalogField, kind: Tipo) => void;
  onDrop: (event: DragEvent, kind: Tipo) => void;
}) {
  const [busca, setBusca] = useState("");
  const [arrastando, setArrastando] = useState(false);
  const termo = normalizar(busca);
  const livres = campos.filter((campo) => !escolhidos.includes(campo.key));
  const visiveis = termo ? livres.filter((campo) => normalizar(campo.label + " " + campo.key).includes(termo)) : livres;
  const metrica = tipo === "metrics";

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setArrastando(true);
      }}
      onDragLeave={() => setArrastando(false)}
      onDrop={(event) => {
        setArrastando(false);
        onDrop(event, tipo);
      }}
      className={
        "rounded-lg border p-3 transition-colors " +
        (arrastando ? "border-bp-primary bg-bp-primary-muted/40" : "border-neutral-200 dark:border-neutral-800")
      }
    >
      <div className="flex items-start gap-2">
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-bp-primary text-[11px] font-bold text-white">{numero}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-neutral-800 dark:text-neutral-100">
            {titulo}
            {opcional && <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">opcional</span>}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">{pergunta}</p>
        </div>
      </div>

      {/* Escolhidos */}
      <div className="mt-2.5 min-h-9 rounded-md bg-neutral-50 p-1.5 dark:bg-neutral-800/60">
        {escolhidos.length === 0 ? (
          <p className="px-1.5 py-1 text-[11px] text-neutral-400 dark:text-neutral-500">
            Nenhum escolhido. Clique num campo abaixo — {exemplo}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {escolhidos.map((chave) => {
              const campo = campos.find((item) => item.key === chave) ?? { key: chave, label: chave };
              return (
                <span key={chave} className="inline-flex items-center gap-1 rounded-md bg-bp-primary px-2 py-1 text-xs font-medium text-white shadow-sm">
                  <IconeCampo campo={campo} metrica={metrica} claro />
                  {campo.label}
                  <button type="button" aria-label={"Remover " + campo.label} title="Remover" onClick={() => onToggle(campo, tipo)} className="rounded opacity-80 hover:opacity-100">
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Disponíveis */}
      {livres.length > 0 && (
        <div className="mt-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Clique para adicionar</p>
            {livres.length > 8 && (
              <label className="relative block w-36">
                <Search className="pointer-events-none absolute left-1.5 top-1/2 size-3 -translate-y-1/2 text-neutral-400" />
                <input
                  value={busca}
                  onChange={(event) => setBusca(event.target.value)}
                  placeholder="Procurar campo"
                  className="w-full rounded border border-neutral-200 bg-white py-0.5 pl-5 pr-1.5 text-[11px] outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-900"
                />
              </label>
            )}
          </div>
          <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {visiveis.map((campo) => (
              <button
                key={campo.key}
                type="button"
                draggable
                onDragStart={(event) => event.dataTransfer.setData("application/x-studio-field", campo.key)}
                onClick={() => onToggle(campo, tipo)}
                title={campo.description ? campo.key + " — " + campo.description : campo.key}
                className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs text-neutral-700 hover:border-bp-primary hover:bg-bp-primary-muted hover:text-bp-primary dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
              >
                <Plus className="size-3 text-bp-primary" />
                <IconeCampo campo={campo} metrica={metrica} />
                {campo.label}
                {metrica && campo.default_aggregation && (
                  <span className="rounded bg-bp-primary-muted px-1 text-[9px] font-semibold uppercase text-bp-primary">{campo.default_aggregation}</span>
                )}
              </button>
            ))}
            {visiveis.length === 0 && <p className="text-[11px] text-neutral-400">Nenhum campo com esse nome.</p>}
          </div>
        </div>
      )}
      {campos.length === 0 && (
        <p className="mt-2 text-[11px] text-neutral-400">
          Esta fonte não tem {metrica ? "métricas (campos de valor)" : "campos para separar"} cadastrados.
        </p>
      )}
    </div>
  );
}

function IconeCampo({ campo, metrica, claro = false }: { campo: CatalogField; metrica: boolean; claro?: boolean }) {
  const classe = "size-3 shrink-0 " + (claro ? "text-white/80" : "text-neutral-400");
  if (metrica || campo.kind === "metric") return <Sigma className={classe} />;
  return <IconeTipoCampo campo={campo} className={classe} />;
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}
