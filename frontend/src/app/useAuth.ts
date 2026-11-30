import { createContext, useContext } from "react";

import type { Usuario } from "@/lib/auth";

export type LoginResult = { mfaRequired: false } | { mfaRequired: true; mfaToken: string };

export type AuthContextValue = {
  usuario: Usuario | null;
  entrar: (usuario: string, senha: string) => Promise<LoginResult>;
  confirmarMfa: (mfaToken: string, code: string) => Promise<void>;
  refrescarUsuario: () => Promise<void>;
  sair: () => void;
};

// Separado de AuthProvider.tsx de propósito: um arquivo que só exporta
// componente React aceita Fast Refresh do Vite; misturar com um hook faz o
// HMR invalidar o módulo inteiro e derrubar a tela até um refresh manual.
export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth precisa estar dentro de <AuthProvider>");
  }
  return context;
}
