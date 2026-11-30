import type { LucideIcon } from "lucide-react";

/** Aviso de "em construção" pra uma aba/tela que ainda não tem dado real —
 * padrão que já apareceu bem em "SUS / AIH" (Faturamento) e vale replicar em
 * qualquer outro lugar do Studio que hoje fica em branco ou mostra erro por não
 * ter dado ainda, em vez de deixar claro pra quem tá vendo o que falta. */
export function WipNotice({
  icon: Icon,
  title,
  description,
  tags,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Peças que já existem/estão a caminho — cada uma some com "· em validação". */
  tags: string[];
}) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-start gap-4">
        <div className="rounded-lg bg-bp-green-muted p-3 text-bp-green-dark">
          <Icon className="size-5" />
        </div>
        <div>
          <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">{title}</h2>
          <p className="mt-1 max-w-3xl text-sm text-neutral-600 dark:text-neutral-400">{description}</p>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            {tags.map((tag) => (
              <span key={tag} className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
                {tag} · em validação
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
