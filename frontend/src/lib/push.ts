import { apiFetch } from "@/lib/api";

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const base64Safe = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64Safe);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function pushSuportado(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window;
}

export async function statusInscricao(): Promise<"ativado" | "negado" | "nao-ativado"> {
  if (!pushSuportado()) return "nao-ativado";
  if (Notification.permission === "denied") return "negado";
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription ? "ativado" : "nao-ativado";
}

export async function ativarNotificacoes(): Promise<void> {
  if (!pushSuportado()) throw new Error("Este navegador não suporta notificações push.");

  const permissao = await Notification.requestPermission();
  if (permissao !== "granted") throw new Error("Permissão de notificação negada.");

  const registration = await navigator.serviceWorker.register("/sw.js");
  const { public_key } = await apiFetch<{ public_key: string }>("/push/public-key");
  if (!public_key) throw new Error("VAPID_PUBLIC_KEY não configurada no servidor.");

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(public_key) as BufferSource,
  });

  const json = subscription.toJSON();
  await apiFetch("/push/subscribe", {
    method: "POST",
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: { p256dh: json.keys!.p256dh, auth: json.keys!.auth },
    }),
  });
}

export async function enviarTeste(): Promise<{ enviados: number; falhas: number }> {
  return apiFetch("/push/test", { method: "POST" });
}
