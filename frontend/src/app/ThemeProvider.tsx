import { useEffect, useMemo, useState, type ReactNode } from "react";

import { ThemeContext, type ResolvedTheme, type Theme } from "@/app/useTheme";

const STORAGE_KEY = "hbp-theme";

function lerTemaSalvo(): Theme {
  try {
    const salvo = window.localStorage.getItem(STORAGE_KEY);
    if (salvo === "light" || salvo === "dark" || salvo === "system") return salvo;
  } catch {
    // localStorage indisponível (modo privado etc.) — cai no padrão "system".
  }
  return "system";
}

function sistemaPrefereEscuro(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function aplicarClasse(resolved: ResolvedTheme) {
  document.documentElement.classList.toggle("dark", resolved === "dark");
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => lerTemaSalvo());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    (theme === "system" ? (sistemaPrefereEscuro() ? "dark" : "light") : theme),
  );

  useEffect(() => {
    if (theme !== "system") {
      setResolvedTheme(theme);
      aplicarClasse(theme);
      return;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const atualizar = () => {
      const resolved: ResolvedTheme = media.matches ? "dark" : "light";
      setResolvedTheme(resolved);
      aplicarClasse(resolved);
    };
    atualizar();
    media.addEventListener("change", atualizar);
    return () => media.removeEventListener("change", atualizar);
  }, [theme]);

  function definirTema(novoTema: Theme) {
    setTheme(novoTema);
    try {
      window.localStorage.setItem(STORAGE_KEY, novoTema);
    } catch {
      // Ignora falha de persistencia — a preferencia so nao sobrevive a um reload.
    }
  }

  const value = useMemo(() => ({ theme, resolvedTheme, definirTema }), [theme, resolvedTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
