import { useMemo, useState } from "react";

import { DataTable, type DataTableColumn } from "@/lib/DataTable";
import { BUCKET_COR } from "@/lib/palette";
import { formatarData, formatarMoeda } from "@/lib/format";
import type { ContaRetida } from "@/features/faturamento/types";

// Conta parada há mais de 10 anos e sem nenhum valor pendente (R$ 0,00) não é uma
// pendência de cobrança de verdade — é ruído histórico do MV que enche a tabela sem
// ajudar ninguém no dia a dia (ver relato do piloto). Oculta por padrão, com opção
// de trazer de volta pra quem precisa de uma auditoria completa.
const RUIDO_DIAS_MIN = 365 * 10;
function ehRuido(conta: ContaRetida): boolean {
  return conta.valor === 0 && conta.dias_retida > RUIDO_DIAS_MIN;
}

const COLUNAS: DataTableColumn<ContaRetida>[] = [
  {
    key: "cd_conta",
    label: "Conta",
    render: (c) => <span className="text-[#0b0b0b] dark:text-neutral-100">{c.cd_conta}</span>,
    sortValue: (c) => c.cd_conta,
  },
  {
    key: "origem",
    label: "Origem",
    render: (c) => <span className="text-[#52514e] dark:text-neutral-400">{c.origem}</span>,
    sortValue: (c) => c.origem,
  },
  {
    key: "nm_convenio",
    label: "Convênio",
    render: (c) => <span className="text-[#52514e] dark:text-neutral-400">{c.nm_convenio}</span>,
    sortValue: (c) => c.nm_convenio,
  },
  {
    key: "dt_referencia",
    label: "Fechamento",
    render: (c) => <span className="text-[#52514e] dark:text-neutral-400">{formatarData(c.dt_referencia)}</span>,
    sortValue: (c) => c.dt_referencia,
  },
  {
    key: "dias_retida",
    label: "Dias retida",
    align: "right",
    sortValue: (c) => c.dias_retida,
    render: (c) => (
      <span
        className="rounded-full px-2 py-0.5 text-xs font-medium text-white"
        style={{ backgroundColor: BUCKET_COR[c.bucket] }}
      >
        {c.dias_retida}
      </span>
    ),
  },
  {
    key: "valor",
    label: "Valor",
    align: "right",
    sortValue: (c) => c.valor,
    render: (c) => <span className="text-[#0b0b0b] dark:text-neutral-100">{formatarMoeda(c.valor)}</span>,
  },
];

export function ContasTable({ contas }: { contas: ContaRetida[] }) {
  const [ocultarRuido, setOcultarRuido] = useState(true);
  const totalRuido = useMemo(() => contas.filter(ehRuido).length, [contas]);
  const visiveis = useMemo(
    () => (ocultarRuido ? contas.filter((c) => !ehRuido(c)) : contas),
    [contas, ocultarRuido],
  );

  return (
    <div className="space-y-2">
      {totalRuido > 0 && (
        <label className="flex items-center gap-2 text-xs text-[#52514e] dark:text-neutral-400">
          <input
            type="checkbox"
            checked={ocultarRuido}
            onChange={(e) => setOcultarRuido(e.target.checked)}
            className="size-3.5 accent-bp-primary"
          />
          Ocultar {totalRuido.toLocaleString("pt-BR")} conta{totalRuido === 1 ? "" : "s"} parada
          {totalRuido === 1 ? "" : "s"} há mais de 10 anos e sem valor (R$ 0,00)
        </label>
      )}
      <DataTable
        itemLabelPlural="conta"
        columns={COLUNAS}
        rows={visiveis}
        rowKey={(c) => `${c.origem}-${c.cd_conta}`}
        searchFields={(c) => [c.nm_convenio, c.origem, String(c.cd_conta)]}
        searchPlaceholder="Buscar por conta, origem ou convênio…"
        exportFilename="contas-retidas.csv"
      />
    </div>
  );
}