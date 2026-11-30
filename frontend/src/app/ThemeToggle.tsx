import { Monitor, Moon, Sun } from "lucide-react";

import { useTheme, type Theme } from "@/app/useTheme";

const OPCOES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Claro", icon: Sun },
  { value: "dark", label: "Escuro", icon: Moon },
  { value: "system", label: "Sistema", icon: Monitor },
];

export function ThemeToggle() {
  const { theme, definirTema } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Tema"
      className="flex items-center gap-0.5 rounded-md border border-neutral-200 bg-neutral-50 p-0.5 dark:border-neutral-700 dark:bg-neutral-800"
    >
      {OPCOES.map(({ value, label, icon: Icon }) => {
        const ativo = theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={ativo}
            title={label}
            onClick={() => definirTema(value)}
            className={`flex items-center justify-center rounded p-1.5 ${
              ativo
                ? "bg-white text-bp-primary shadow-sm dark:bg-neutral-700 dark:text-bp-primary"
                : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            }`}
          >
            <Icon className="size-4" />
            <span className="sr-only">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
