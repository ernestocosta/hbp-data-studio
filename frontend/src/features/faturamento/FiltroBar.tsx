import type { ConvenioResumo } from "@/features/faturamento/types";

type FiltroBarProps = {
  dtInicio: string;
  dtFim: string;
  cdConvenio: string;
  convenios: ConvenioResumo[];
  onChange: (patch: Partial<{ dtInicio: string; dtFim: string; cdConvenio: string }>) => void;
  onLimpar: () => void;
};

export function FiltroBar({ dtInicio, dtFim, cdConvenio, convenios, onChange, onLimpar }: FiltroBarProps) {
  const temFiltro = dtInicio !== "" || dtFim !== "" || cdConvenio !== "";

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-3 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex flex-col gap-1">
        <label htmlFor="dt-inicio" className="text-xs text-[#52514e] dark:text-neutral-300">
          Fechamento de
        </label>
        <input
          id="dt-inicio"
          type="date"
          value={dtInicio}
          onChange={(e) => onChange({ dtInicio: e.target.value })}
          className="rounded-md border border-[#e1e0d9] px-2 py-1 text-sm text-[#0b0b0b] dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-100"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="dt-fim" className="text-xs text-[#52514e] dark:text-neutral-300">
          até
        </label>
        <input
          id="dt-fim"
          type="date"
          value={dtFim}
          onChange={(e) => onChange({ dtFim: e.target.value })}
          className="rounded-md border border-[#e1e0d9] px-2 py-1 text-sm text-[#0b0b0b] dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-100"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="convenio" className="text-xs text-[#52514e] dark:text-neutral-300">
          Convênio
        </label>
        <select
          id="convenio"
          value={cdConvenio}
          onChange={(e) => onChange({ cdConvenio: e.target.value })}
          className="min-w-48 rounded-md border border-[#e1e0d9] px-2 py-1 text-sm text-[#0b0b0b] dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-100"
        >
          <option value="">Todos os convênios</option>
          {convenios
            .slice()
            .sort((a, b) => a.nm_convenio.localeCompare(b.nm_convenio))
            .map((c) => (
              <option key={c.cd_convenio} value={c.cd_convenio}>
                {c.nm_convenio}
              </option>
            ))}
        </select>
      </div>

      {temFiltro && (
        <button
          onClick={onLimpar}
          className="rounded-md px-3 py-1.5 text-sm text-[#52514e] hover:text-[#0b0b0b] dark:text-neutral-300 dark:hover:text-neutral-100"
        >
          Limpar filtros
        </button>
      )}
    </div>
  );
}
