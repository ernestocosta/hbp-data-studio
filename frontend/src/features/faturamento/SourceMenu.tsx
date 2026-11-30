import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Code2, MoreVertical } from "lucide-react";

/** Menu "⋯" mínimo, com um item só ("Ver consulta") — não existe componente de
 * dropdown compartilhado no projeto ainda; se surgir um segundo uso fora do
 * Faturamento, vale promover isso pra um lugar comum. */
export function SourceMenu({ href }: { href: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    function onClickFora(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickFora);
    return () => document.removeEventListener("mousedown", onClickFora);
  }, []);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((atual) => !atual)}
        title="Mais opções"
        className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
      >
        <MoreVertical className="size-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-10 mt-1 w-40 rounded-lg border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              navigate(href);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-neutral-700 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <Code2 className="size-3.5" /> Ver consulta
          </button>
        </div>
      )}
    </div>
  );
}
