import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { BUCKET_COR, CORES, contornoHover, opacidadeCrossFilter } from "@/lib/palette";
import { useCoresGrafico } from "@/lib/useChartColors";
import { formatarMoeda } from "@/lib/format";
import { SourceMenu } from "@/features/faturamento/SourceMenu";
import type { BucketResumo } from "@/features/faturamento/types";

const GRADIENTE_ESCURO: Record<string, string> = {
  "0-30": "#086b08",
  "31-60": "#a86c00",
  "61-90": "#a8461f",
  "90+": "#7a1f1f",
};

type BucketChartProps = {
  dados: BucketResumo[];
  bucketSelecionado?: string | null;
  onSelecionar?: (bucket: string) => void;
  /** Link pra "Ver consulta" no menu "⋯" — omitido, o menu não aparece (ex.:
   * usuário sem papel developer). */
  sourceHref?: string;
};

export function BucketChart({ dados, bucketSelecionado = null, onSelecionar, sourceHref }: BucketChartProps) {
  const [hover, setHover] = useState<string | null>(null);
  const cores = useCoresGrafico();
  return (
    <div className="chart-card rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm font-medium text-[#0b0b0b] dark:text-neutral-100">Contas retidas por faixa de dias</div>
        <div className="flex items-center gap-2">
          {onSelecionar && <div className="text-xs text-[#898781] dark:text-neutral-500">clique numa barra para cruzar o filtro</div>}
          {sourceHref && <SourceMenu href={sourceHref} />}
        </div>
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={dados} barSize={24} margin={{ top: 8 }}>
          <defs>
            {dados.map((d) => (
              <linearGradient key={d.bucket} id={`fat-bucket-grad-${d.bucket}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={BUCKET_COR[d.bucket] ?? CORES.sequencial1} />
                <stop offset="100%" stopColor={GRADIENTE_ESCURO[d.bucket] ?? CORES.sequencial1} />
              </linearGradient>
            ))}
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
            formatter={(value, name) =>
              name === "valor_total" ? [formatarMoeda(Number(value)), "Valor"] : [String(value), "Contas"]
            }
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
            dataKey="qtd_contas"
            radius={[4, 4, 0, 0]}
            onClick={(data) => onSelecionar?.(String(data.payload?.bucket))}
            onMouseEnter={onSelecionar ? (data) => setHover(String(data.payload?.bucket)) : undefined}
            onMouseLeave={onSelecionar ? () => setHover(null) : undefined}
            cursor={onSelecionar ? "pointer" : undefined}
          >
            {dados.map((d) => (
              <Cell
                key={d.bucket}
                fill={`url(#fat-bucket-grad-${d.bucket})`}
                fillOpacity={opacidadeCrossFilter(d.bucket, bucketSelecionado)}
                {...contornoHover(hover === d.bucket)}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}