import { useEffect, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import { toast } from "sonner";

import { ativarNotificacoes, enviarTeste, pushSuportado, statusInscricao } from "@/lib/push";

export function NotificationBell() {
  const [status, setStatus] = useState<"carregando" | "ativado" | "negado" | "nao-ativado" | "indisponivel">(
    "carregando"
  );

  useEffect(() => {
    if (!pushSuportado()) {
      setStatus("indisponivel");
      return;
    }
    statusInscricao().then(setStatus);
  }, []);

  async function onClick() {
    if (status === "ativado") {
      try {
        const { enviados, falhas } = await enviarTeste();
        toast.success(`Teste enviado (${enviados} dispositivo(s), ${falhas} falha(s))`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Falha ao enviar teste");
      }
      return;
    }

    try {
      await ativarNotificacoes();
      setStatus("ativado");
      toast.success("Notificações ativadas neste navegador.");
    } catch (e) {
      setStatus(await statusInscricao());
      toast.error(e instanceof Error ? e.message : "Falha ao ativar notificações");
    }
  }

  if (status === "indisponivel") return null;

  return (
    <button
      onClick={onClick}
      disabled={status === "carregando"}
      title={status === "ativado" ? "Enviar notificação de teste" : "Ativar notificações neste navegador"}
      className="flex items-center gap-1 text-neutral-500 hover:text-neutral-900 disabled:opacity-50 dark:text-neutral-400 dark:hover:text-neutral-100"
    >
      {status === "ativado" ? <BellRing className="size-4 text-bp-primary" /> : <Bell className="size-4" />}
    </button>
  );
}
