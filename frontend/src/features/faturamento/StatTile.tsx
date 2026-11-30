type StatTileProps = {
  label: string;
  value: string;
  tone?: "neutral" | "critical";
};

export function StatTile({ label, value, tone = "neutral" }: StatTileProps) {
  return (
    <div className="chart-card rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="text-sm text-[#52514e] dark:text-neutral-300">{label}</div>
      <div
        className={`mt-1 text-[28px] font-semibold proportional-nums ${tone === "critical" ? "text-[#d03b3b] dark:text-red-400" : "text-[#0b0b0b] dark:text-neutral-100"}`}
      >
        {value}
      </div>
    </div>
  );
}