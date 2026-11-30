import { useEffect, useState, type ReactNode } from "react";

import { apiFetch, ApiError } from "@/lib/api";
import {
  AUTH_INVALID_EVENT,
  lerSessao,
  limparSessao,
  salvarSessao,
  type Sessao,
  type Usuario,
} from "@/lib/auth";
import { AuthContext, type LoginResult } from "@/app/useAuth";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Sessao | null>(() => lerSessao());

  useEffect(() => {
    const encerrarSessaoInvalida = () => setSessao(null);
    window.addEventListener(AUTH_INVALID_EVENT, encerrarSessaoInvalida);
    return () => window.removeEventListener(AUTH_INVALID_EVENT, encerrarSessaoInvalida);
  }, []);

  async function entrar(usuario: string, senha: string): Promise<LoginResult> {
    try {
      const resposta = await apiFetch<
        { mfa_required: true; mfa_token: string } | { mfa_required: false; access_token: string; usuario: Usuario }
      >("/auth/login", {
        method: "POST",
        body: JSON.stringify({ usuario, senha }),
      });
      if (resposta.mfa_required) {
        return { mfaRequired: true, mfaToken: resposta.mfa_token };
      }
      const novaSessao: Sessao = { token: resposta.access_token, usuario: resposta.usuario };
      salvarSessao(novaSessao);
      setSessao(novaSessao);
      return { mfaRequired: false };
    } catch (error) {
      if (error instanceof ApiError) {
        throw new Error(error.message);
      }
      throw error;
    }
  }

  async function confirmarMfa(mfaToken: string, code: string) {
    try {
      const resposta = await apiFetch<{ access_token: string; usuario: Usuario }>("/auth/mfa/verify", {
        method: "POST",
        body: JSON.stringify({ mfa_token: mfaToken, code }),
      });
      const novaSessao: Sessao = { token: resposta.access_token, usuario: resposta.usuario };
      salvarSessao(novaSessao);
      setSessao(novaSessao);
    } catch (error) {
      if (error instanceof ApiError) {
        throw new Error(error.message);
      }
      throw error;
    }
  }

  async function refrescarUsuario() {
    if (!sessao) return;
    const usuarioAtualizado = await apiFetch<Usuario>("/auth/me");
    const novaSessao: Sessao = { ...sessao, usuario: usuarioAtualizado };
    salvarSessao(novaSessao);
    setSessao(novaSessao);
  }

  function sair() {
    limparSessao();
    setSessao(null);
  }

  return (
    <AuthContext.Provider value={{ usuario: sessao?.usuario ?? null, entrar, confirmarMfa, refrescarUsuario, sair }}>
      {children}
    </AuthContext.Provider>
  );
}
