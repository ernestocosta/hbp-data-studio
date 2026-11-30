import { DataTable, type DataTableColumn } from "@/lib/DataTable";
import { BUCKET_TRAMITE_COR } from "@/lib/palette";
import { formatarDataHora } from "@/lib/format";
import type { ProntuarioParado } from "@/features/prontuario/types";

const COLUNAS: DataTableColumn<ProntuarioParado>[] = [
  {
    key: "cd_atendimento",
    label: "Atendimento",
    render: (p) => <span className="text-[#0b0b0b] dark:text-neutral-100">{p.cd_atendimento}</span>,
    sortValue: (p) => p.cd_atendimento,
  },
  {
    key: "setor_atual",
    label: "Setor atual",
    render: (p) => <span className="text-[#52514e] dark:text-neutral-400">{p.setor_atual}</span>,
    sortValue: (p) => p.setor_atual,
  },
  {
    key: "dt_envio",
    label: "Último envio",
    render: (p) => <span className="text-[#52514e] dark:text-neutral-400">{formatarDataHora(p.dt_envio)}</span>,
    sortValue: (p) => p.dt_envio,
  },
  {
    key: "dias_parado",
    label: "Dias parado",
    align: "right",
    sortValue: (p) => p.dias_parado,
    render: (p) => (
      <span
        className="rounded-full px-2 py-0.5 text-xs font-medium text-white"
        style={{ backgroundColor: BUCKET_TRAMITE_COR[p.bucket] }}
      >
        {p.dias_parado}
      </span>
    ),
  },
];

export function TramitesTable({ dados }: { dados: ProntuarioParado[] }) {
  return (
    <DataTable
      itemLabelPlural="prontuário"
      columns={COLUNAS}
      rows={dados}
      rowKey={(p) => p.cd_atendimento}
      searchFields={(p) => [p.setor_atual, String(p.cd_atendimento)]}
      searchPlaceholder="Buscar por atendimento ou setor…"
    />
  );
}