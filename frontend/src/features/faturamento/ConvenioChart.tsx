import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { formatarMoeda, formatarMoedaCurta } from "@/lib/format";
import { contornoHover, corPorIdentidade, opacidadeCrossFilter } from "@/lib/palette";
import { useCoresGrafico } from "@/lib/useChartColors";
import { SourceMenu } from "@/features/faturamento/SourceMenu";
import type { ConvenioResumo } from "@/features/faturamento/types";

type ConvenioChartProps = {
  dados: ConvenioResumo[];
  /** cd_convenio selecionado no painel (cross-filter), ou null se nenhum. */
  convenioSelecionado?: string | null;
  /** Disparado ao clicar numa barra — alterna a seleção (clicar de novo limpa). */
  onSelecionar?: (cdConvenio: string) => void;
  /** Link pra "Ver consulta" no menu "⋯" — omitido, o menu não aparece. */
  sourceHref?: string;
};

export function ConvenioChart({ dados, convenioSelecionado = null, onSelecionar, sourceHref }: ConvenioChartProps) {
  const top = [...dados].sort((a, b) => b.valor_vencido - a.valor_vencido).slice(0, 8);
  const [hover, setHover] = useState<string | null>(null);
  const cores = useCoresGrafico();

  return (
    <div className="chart-card rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm font-medium text-[#0b0b0b] dark:text-neutral-100">Convênios com mais valor fora do prazo</div>
        <div className="flex items-center gap-2">
          {onSelecionar && <div className="text-xs text-[#898781] dark:text-neutral-500">clique numa barra para cruzar o filtro</div>}
          {sourceHref && <SourceMenu href={sourceHref} />}
        </div>
      </div>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={top} layout="vertical" barSize={18} margin={{ left: 24 }}>
          <defs>
            {top.map((d) => (
              // Cor pelo NOME do convênio, não pelo código: é o único identificador que
              // também existe na linha do indicador "por convênio" do Studio (ver
              // PublishedIndicators.tsx), que não tem cd_convenio — usar códigos aqui e
              // nome lá fazia o mesmo IASEP sair com cor diferente em cada tela.
              <linearGradient key={d.cd_convenio} id={`convenio-grad-${d.cd_convenio}`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={corPorIdentidade(d.nm_convenio)} stopOpacity={0.55} />
                <stop offset="100%" stopColor={corPorIdentidade(d.nm_convenio)} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid horizontal={false} stroke={cores.gridline} />
          <XAxis
            type="number"
            tickLine={false}
            axisLine={{ stroke: cores.baseline }}
            tick={{ fill: cores.ink.muted, fontSize: 12 }}
            tickFormatter={(v: number) => formatarMoedaCurta(v)}
          />
          <YAxis
            type="category"
            dataKey="nm_convenio"
            width={160}
            tickLine={false}
            axisLine={false}
            tick={{ fill: cores.ink.secondary, fontSize: 12 }}
          />
          <Tooltip
            // stroke explícito: sem isso o Recharts usa o próprio default (#ccc) no
            // retângulo do cursor, que cobre a banda inteira da categoria — não só a
            // barra — e aparece como um contorno em volta do gráfico todo ao clicar.
            cursor={{ fill: cores.cursorTint, stroke: "transparent" }}
            formatter={(value) => [formatarMoeda(Number(value)), "Valor fora do prazo"]}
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
            dataKey="valor_vencido"
            radius={[0, 4, 4, 0]}
            onClick={(data) => onSelecionar?.(String(data.payload?.cd_convenio))}
            onMouseEnter={onSelecionar ? (data) => setHover(String(data.payload?.cd_convenio)) : undefined}
            onMouseLeave={onSelecionar ? () => setHover(null) : undefined}
            cursor={onSelecionar ? "pointer" : undefined}
          >
            {top.map((d) => (
              <Cell
                key={d.cd_convenio}
                fill={`url(#convenio-grad-${d.cd_convenio})`}
                fillOpacity={opacidadeCrossFilter(d.cd_convenio, convenioSelecionado)}
                {...contornoHover(hover === String(d.cd_convenio))}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}