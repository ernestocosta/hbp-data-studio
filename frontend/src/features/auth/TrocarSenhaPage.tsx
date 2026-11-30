import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/app/useAuth";
import { CampoSenha } from "@/features/admin/usuarios/componentes";
import { apiFetch } from "@/lib/api";

/** Troca de senha das contas criadas no Cadastro de usuários (as do Soul MV
 * trocam a senha no próprio MV). Também é a tela obrigatória quando o admin
 * marca "Solicitar alteração de senha no próximo acesso". */
export function TrocarSenhaPage({ obrigatoria = false }: { obrigatoria?: boolean }) {
  const { usuario, refrescarUsuario, sair } = useAuth();
  const navigate = useNavigate();
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    if (nova.length < 6) return setErro("A nova senha precisa ter pelo menos 6 caracteres.");
    if (nova !== confirmacao) return setErro("A confirmação não confere com a nova senha.");
    if (nova === atual) return setErro("A nova senha precisa ser diferente da atual.");
    setSalvando(true);
    try {
      await apiFetch<void>("/conta/senha", { method: "POST", body: JSON.stringify({ senha_atual: atual, nova_senha: nova }) });
      await refrescarUsuario();
      toast.success("Senha alterada.");
      navigate("/", { replace: true });
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível trocar a senha.");
    } finally {
      setSalvando(false);
    }
  }

  if (usuario?.origem && usuario.origem !== "studio") {
    return (
      <div className="p-8 text-sm text-neutral-600 dark:text-neutral-400">
        Sua conta usa a senha do Soul MV — a troca é feita no próprio MV.
      </div>
    );
  }

  return (
    <div className="grid min-h-full place-items-center p-6">
      <form
        onSubmit={enviar}
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-sm ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800"
      >
        <div className="mb-1 flex items-center gap-2 text-bp-primary">
          <KeyRound className="size-5" />
          <span className="text-xs font-semibold uppercase tracking-[0.14em]">Minha conta</span>
        </div>
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Alterar senha</h1>
        <p className="mb-5 mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          {obrigatoria
            ? "O administrador pediu que você troque a senha antes de continuar."
            : "Mínimo de 6 caracteres. Não use a mesma senha de outros sistemas."}
        </p>
        <div className="flex flex-col gap-3">
          <CampoSenha rotulo="Senha atual" obrigatorio valor={atual} onChange={setAtual} />
          <CampoSenha rotulo="Nova senha" obrigatorio valor={nova} onChange={setNova} />
          <CampoSenha rotulo="Confirmar nova senha" obrigatorio valor={confirmacao} onChange={setConfirmacao} />
        </div>
        {erro && <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{erro}</p>}
        <div className="mt-6 flex items-center justify-between gap-3">
          {obrigatoria ? (
            <button type="button" onClick={sair} className="text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200">
              Sair
            </button>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={salvando}
            className="rounded-md bg-bp-primary px-5 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {salvando ? "Salvando…" : "Salvar nova senha"}
          </button>
        </div>
      </form>
    </div>
  );
}
