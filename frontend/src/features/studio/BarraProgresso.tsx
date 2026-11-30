/** Barra de progresso reta (valor × meta): % atingido, "X de Y" e a barra preenchida.
 * Usada pelo visual "progress" no Studio e no painel publicado. Sem meta, mostra só o
 * valor e a dica para definir a meta em Formatar → Valores. */
export function BarraProgresso({
  valor,
  meta,
  formatar,
  cor,
  corTrilha,
  compacto = false,
}: {
  valor: number;
  meta?: number;
  formatar: (valor: number) => string;
  cor: string;
  corTrilha: string;
  compacto?: boolean;
}) {
  const temMeta = typeof meta === "number" && Number.isFinite(meta) && meta > 0;
  const razao = temMeta ? valor / meta : null;
  // A barra para em 100%, mas o número mostra o real (ex.: 112%) quando a meta é superada.
  const preenchimento = razao === null ? 0 : Math.max(0, Math.min(1, razao));
  const percentual = razao === null ? null : Math.round(razao * 100);
  const atingiu = razao !== null && razao >= 1;

  return (
    <div className="flex h-full w-full flex-col justify-center gap-2 px-1">
      <div className="flex items-baseline justify-between gap-2">
        <p className={`font-semibold tracking-tight text-neutral-900 dark:text-neutral-100 ${compacto ? "text-lg" : "text-3xl"}`}>
          {percentual !== null ? `${percentual}%` : formatar(valor)}
        </p>
        {temMeta && (
          <p className={`text-right text-neutral-500 dark:text-neutral-400 ${compacto ? "text-[10px]" : "text-xs"}`}>
            {formatar(valor)} de {formatar(meta)}
          </p>
        )}
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percentual ?? undefined}
        aria-label="Progresso da meta"
        className={`w-full overflow-hidden rounded-full ${compacto ? "h-3" : "h-5"}`}
        style={{ background: corTrilha }}
      >
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${preenchimento * 100}%`, background: cor }}
        />
      </div>
      {temMeta ? (
        <p className={`text-neutral-500 dark:text-neutral-400 ${compacto ? "text-[10px]" : "text-xs"}`}>
          {atingiu ? "Meta atingida" : `Faltam ${formatar(Math.max(0, meta - valor))}`}
        </p>
      ) : (
        !compacto && <p className="text-xs text-neutral-500 dark:text-neutral-400">Defina uma meta em Formatar → Valores para ver o progresso.</p>
      )}
    </div>
  );
}
