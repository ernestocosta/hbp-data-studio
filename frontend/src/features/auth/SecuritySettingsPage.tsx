import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";

import { useAuth } from "@/app/useAuth";
import { apiFetch, ApiError } from "@/lib/api";

type MfaSetupResponse = { secret: string; otpauth_url: string };

/** Autenticação em duas etapas (TOTP) — segredo mostrado como texto pra digitar
 * manualmente no aplicativo autenticador (Google Authenticator, Authy...), em vez
 * de gerar um QR code: isso evitaria mandar o segredo pra um serviço externo de
 * geração de imagem, o que não faz sentido pra um dado que existe justamente pra
 * proteger a conta. A maioria dos autenticadores já aceita entrada manual. */
export function SecuritySettingsPage() {
  const { usuario, refrescarUsuario } = useAuth();
  const [setup, setSetup] = useState<MfaSetupResponse | null>(null);
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  const setupMutation = useMutation({
    mutationFn: () => apiFetch<MfaSetupResponse>("/auth/mfa/setup", { method: "POST" }),
    onSuccess: (data) => {
      setSetup(data);
      setErro(null);
    },
  });

  const enableMutation = useMutation({
    mutationFn: () => apiFetch<void>("/auth/mfa/enable", { method: "POST", body: JSON.stringify({ code: codigo }) }),
    onSuccess: async () => {
      setSetup(null);
      setCodigo("");
      setErro(null);
      await refrescarUsuario();
    },
    onError: (error) => setErro(error instanceof ApiError ? error.message : "Código inválido."),
  });

  const disableMutation = useMutation({
    mutationFn: () => apiFetch<void>("/auth/mfa/disable", { method: "POST" }),
    onSuccess: () => refrescarUsuario(),
  });

  const ativado = usuario?.mfa_enabled ?? false;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 p-6">
      <div>
        <div className="mb-1 flex items-center gap-2 text-bp-primary">
          <KeyRound className="size-5" />
          <span className="text-xs font-semibold uppercase tracking-[0.14em]">Segurança</span>
        </div>
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Autenticação em duas etapas</h1>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Além da senha do Soul MV, exige um código de 6 dígitos do seu celular pra entrar — uma
          camada a mais de proteção, importante pra um sistema com dado de paciente.
        </p>
      </div>

      {ativado ? (
        <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="mb-3 flex items-center gap-2 text-bp-green-dark">
            <ShieldCheck className="size-5" />
            <p className="font-semibold">Ativada nesta conta</p>
          </div>
          <p className="mb-4 text-sm text-neutral-500 dark:text-neutral-400">
            Todo login vai pedir o código do seu aplicativo autenticador, além da senha.
          </p>
          <button
            type="button"
            disabled={disableMutation.isPending}
            onClick={() => disableMutation.mutate()}
            className="inline-flex items-center gap-2 rounded-md border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <ShieldOff className="size-4" /> Desativar
          </button>
        </section>
      ) : (
        <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          {!setup ? (
            <>
              <p className="mb-4 text-sm text-neutral-500 dark:text-neutral-400">Não está ativada nesta conta.</p>
              <button
                type="button"
                disabled={setupMutation.isPending}
                onClick={() => setupMutation.mutate()}
                className="inline-flex items-center gap-2 rounded-md bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
              >
                Ativar autenticação em duas etapas
              </button>
            </>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="mb-1 text-sm font-medium text-neutral-700 dark:text-neutral-300">1. Adicione esta chave no seu aplicativo autenticador</p>
                <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
                  Google Authenticator, Authy, Microsoft Authenticator... escolha "inserir chave manualmente".
                </p>
                <code className="block break-all rounded-md bg-neutral-50 p-3 text-sm font-semibold tracking-wider text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                  {setup.secret}
                </code>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300" htmlFor="codigo-mfa">
                  2. Digite o código de 6 dígitos gerado pelo aplicativo
                </label>
                <input
                  id="codigo-mfa"
                  inputMode="numeric"
                  maxLength={6}
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="w-40 rounded-md border border-neutral-300 px-3 py-2 text-center text-lg tracking-[0.4em] outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/15 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
              </div>
              {erro && <p className="text-sm text-red-600 dark:text-red-400">{erro}</p>}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={codigo.length !== 6 || enableMutation.isPending}
                  onClick={() => enableMutation.mutate()}
                  className="inline-flex items-center gap-2 rounded-md bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
                >
                  <Check className="size-4" /> Confirmar e ativar
                </button>
                <button type="button" onClick={() => setSetup(null)} className="text-sm text-neutral-500 hover:underline dark:text-neutral-400">
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
