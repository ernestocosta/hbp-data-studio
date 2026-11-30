import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { CORES, contornoHover, opacidadeCrossFilter } from "@/lib/palette";
import { useCoresGrafico } from "@/lib/useChartColors";
import type { SetorResumo } from "@/features/prontuario/types";

type SetorChartProps = {
  dados: SetorResumo[];
  setorSelecionado?: string | null;
  onSelecionar?: (setor: string) => void;
};

export function SetorChart({ dados, setorSelecionado = null, onSelecionar }: SetorChartProps) {
  const top = [...dados].sort((a, b) => b.qtd - a.qtd).slice(0, 8);
  const [hover, setHover] = useState<string | null>(null);
  const cores = useCoresGrafico();

  return (
    <div className="chart-card rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm font-medium text-[#0b0b0b] dark:text-neutral-100">Setores com mais prontuários parados</div>
        {onSelecionar && <div className="text-xs text-[#898781] dark:text-neutral-500">clique numa barra para cruzar o filtro</div>}
      </div>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={top} layout="vertical" barSize={18} margin={{ left: 24, right: 32 }}>
          <defs>
            <linearGradient id="setor-grad-teal" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#3D9C98" />
              <stop offset="100%" stopColor={CORES.sequencial1} />
            </linearGradient>
          </defs>
          <CartesianGrid horizontal={false} stroke={cores.gridline} />
          <XAxis
            type="number"
            tickLine={false}
            axisLine={{ stroke: cores.baseline }}
            tick={{ fill: cores.ink.muted, fontSize: 12 }}
          />
          <YAxis
            type="category"
            dataKey="setor_atual"
            width={170}
            tickLine={false}
            axisLine={false}
            tick={{ fill: cores.ink.secondary, fontSize: 11 }}
          />
          <Tooltip
            // stroke explícito: sem isso o Recharts usa o próprio default (#ccc) no
            // retângulo do cursor, que cobre a banda inteira da categoria — não só a
            // barra — e aparece como um contorno em volta do gráfico todo ao clicar.
            cursor={{ fill: cores.cursorTint, stroke: "transparent" }}
            formatter={(value, name) =>
              name === "qtd" ? [String(value), "Prontuários"] : [String(value), name]
            }
            contentStyle={{
              fontSize: 12,
              borderColor: cores.gridline,
              borderRadius: 8,
              backgroundColor: cores.surface,
              color: cores.ink.primary,
              boxShadow: "0 4px 16px rgba(16, 24, 24, 0.12)",
            }}
          />
          <Bar
            dataKey="qtd"
            radius={[0, 4, 4, 0]}
            onClick={(data) => onSelecionar?.(String(data.payload?.setor_atual))}
            onMouseEnter={onSelecionar ? (data) => setHover(String(data.payload?.setor_atual)) : undefined}
            onMouseLeave={onSelecionar ? () => setHover(null) : undefined}
            cursor={onSelecionar ? "pointer" : undefined}
          >
            {top.map((d) => (
              <Cell
                key={d.setor_atual}
                fill="url(#setor-grad-teal)"
                fillOpacity={opacidadeCrossFilter(d.setor_atual, setorSelecionado)}
                {...contornoHover(hover === d.setor_atual)}
              />
            ))}
            <LabelList
              dataKey="qtd"
              position="right"
              formatter={(value: unknown) => (typeof value === "number" ? value.toLocaleString("pt-BR") : String(value ?? ""))}
              fill={cores.ink.secondary}
              fontSize={11}
              fontWeight={600}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}