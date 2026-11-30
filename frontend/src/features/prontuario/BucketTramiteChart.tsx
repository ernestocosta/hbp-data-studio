import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { BUCKET_TRAMITE_COR, CORES, contornoHover, opacidadeCrossFilter } from "@/lib/palette";
import { useCoresGrafico } from "@/lib/useChartColors";
import type { BucketResumoProntuario } from "@/features/prontuario/types";

const BUCKET_GRADIENT_DARK: Record<string, string> = {
  "0-30": "#086b08",
  "31-90": "#a86c00",
  "90+": "#7a1f1f",
};

type BucketTramiteChartProps = {
  dados: BucketResumoProntuario[];
  bucketSelecionado?: string | null;
  onSelecionar?: (bucket: string) => void;
};

export function BucketTramiteChart({ dados, bucketSelecionado = null, onSelecionar }: BucketTramiteChartProps) {
  const [hover, setHover] = useState<string | null>(null);
  const cores = useCoresGrafico();
  return (
    <div className="chart-card rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm font-medium text-[#0b0b0b] dark:text-neutral-100">Por tempo parado</div>
        {onSelecionar && <div className="text-xs text-[#898781] dark:text-neutral-500">clique numa barra para cruzar o filtro</div>}
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={dados} barSize={32} margin={{ top: 24 }}>
          <defs>
            {dados.map((d) => (
              <linearGradient key={d.bucket} id={`bucket-grad-${d.bucket}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={BUCKET_TRAMITE_COR[d.bucket] ?? CORES.sequencial1} />
                <stop offset="100%" stopColor={BUCKET_GRADIENT_DARK[d.bucket] ?? CORES.sequencial1} />
              </linearGradient>
            ))}
            <filter id="bucket-90-shadow" x="-40%" y="-40%" width="180%" height="180%">
              <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#7a1f1f" floodOpacity="0.35" />
            </filter>
          </defs>
          <CartesianGrid vertical={false} stroke={cores.gridline} />
          <XAxis
            dataKey="bucket"
            tickLine={false}
            axisLine={{ stroke: cores.baseline }}
            tick={{ fill: cores.ink.muted, fontSize: 12 }}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: cores.ink.muted, fontSize: 12 }}
            tickFormatter={(v: number) => v.toLocaleString("pt-BR")}
          />
          <Tooltip
            // stroke explícito: sem isso o Recharts usa o próprio default (#ccc) no
            // retângulo do cursor, que cobre a banda inteira da categoria — não só a
            // barra — e aparece como um contorno em volta do gráfico todo ao clicar.
            cursor={{ fill: cores.cursorTint, stroke: "transparent" }}
            formatter={(value) => [String(value), "Prontuários"]}
            labelFormatter={(bucket) => `${bucket} dias`}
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
            radius={[4, 4, 0, 0]}
            onClick={(data) => onSelecionar?.(String(data.payload?.bucket))}
            onMouseEnter={onSelecionar ? (data) => setHover(String(data.payload?.bucket)) : undefined}
            onMouseLeave={onSelecionar ? () => setHover(null) : undefined}
            cursor={onSelecionar ? "pointer" : undefined}
          >
            {dados.map((d) => (
              <Cell
                key={d.bucket}
                fill={`url(#bucket-grad-${d.bucket})`}
                filter={d.bucket === "90+" ? "url(#bucket-90-shadow)" : undefined}
                fillOpacity={opacidadeCrossFilter(d.bucket, bucketSelecionado)}
                {...contornoHover(hover === d.bucket)}
              />
            ))}
            <LabelList
              dataKey="qtd"
              position="top"
              formatter={(value: unknown) => (typeof value === "number" ? value.toLocaleString("pt-BR") : String(value ?? ""))}
              fill={cores.ink.primary}
              fontSize={12}
              fontWeight={600}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}