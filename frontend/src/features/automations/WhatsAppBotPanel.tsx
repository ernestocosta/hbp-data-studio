import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";

type Scope = "*" | "faturamento" | "prontuario";
type Contact = {
  id: number;
  name: string;
  phone: string;
  cd_usuario: string | null;
  scopes: Scope[];
  is_active: boolean;
  created_by: string;
  created_at: string;
  last_message_at: string | null;
};
type BotMessage = {
  id: number;
  chat_id: string;
  phone: string | null;
  contact_id: number | null;
  text_in: string | null;
  command: string | null;
  reply: string | null;
  status: string;
  detail: string | null;
  created_at: string;
};
type BotStatus = { configured: boolean; inbound_token: boolean; waha_base_url: string; contacts_active: number };

const SCOPE_OPTIONS: { value: Scope; label: string }[] = [
  { value: "*", label: "Tudo" },
  { value: "faturamento", label: "Faturamento" },
  { value: "prontuario", label: "Prontuário" },
];

const STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  answered: { label: "respondida", tone: "bg-bp-green-muted text-bp-green-dark" },
  unauthorized: { label: "não autorizado", tone: "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400" },
  unauth_notified: { label: "não autorizado (avisado)", tone: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400" },
  ignored_unauth: { label: "não cadastrado (ignorado)", tone: "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400" },
  ignored: { label: "conversa (ignorada)", tone: "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400" },
  morning_sent: { label: "bom dia enviado", tone: "bg-bp-green-muted text-bp-green-dark" },
  morning_error: { label: "bom dia com erro", tone: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400" },
  rate_limited: { label: "limite de uso", tone: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400" },
  error: { label: "erro", tone: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400" },
};

function formatPhone(phone: string | null) {
  if (!phone) return "—";
  const m = phone.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : phone;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Date(value.endsWith("Z") || value.includes("+") ? value : `${value}Z`).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function scopeText(scopes: Scope[]) {
  if (scopes.includes("*")) return "Tudo";
  return scopes.map((scope) => SCOPE_OPTIONS.find((option) => option.value === scope)?.label ?? scope).join(", ");
}

/** Bot de consultas: quem pode perguntar pelo WhatsApp, simulador e histórico de conversas. */
export function WhatsAppBotPanel() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [cdUsuario, setCdUsuario] = useState("");
  const [scopes, setScopes] = useState<Scope[]>(["*"]);
  const [simContactId, setSimContactId] = useState<number | "">("");
  const [simText, setSimText] = useState("status");
  const [simReply, setSimReply] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ["whatsapp-bot", "status"],
    queryFn: () => apiFetch<BotStatus>("/admin/whatsapp-bot/status"),
  });
  const contactsQuery = useQuery({
    queryKey: ["whatsapp-bot", "contacts"],
    queryFn: () => apiFetch<Contact[]>("/admin/whatsapp-bot/contacts"),
  });
  const messagesQuery = useQuery({
    queryKey: ["whatsapp-bot", "messages"],
    queryFn: () => apiFetch<BotMessage[]>("/admin/whatsapp-bot/messages?limit=30"),
    refetchInterval: 15_000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["whatsapp-bot"] });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<Contact>("/admin/whatsapp-bot/contacts", {
        method: "POST",
        body: JSON.stringify({ name, phone, cd_usuario: cdUsuario || null, scopes }),
      }),
    onSuccess: async () => {
      toast.success("Número autorizado no bot.");
      setName("");
      setPhone("");
      setCdUsuario("");
      setScopes(["*"]);
      await refresh();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível salvar o contato."),
  });

  const toggleMutation = useMutation({
    mutationFn: (contact: Contact) =>
      apiFetch<Contact>(`/admin/whatsapp-bot/contacts/${contact.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !contact.is_active }),
      }),
    onSuccess: refresh,
  });

  const deleteMutation = useMutation({
    mutationFn: (contact: Contact) => apiFetch<void>(`/admin/whatsapp-bot/contacts/${contact.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      toast.success("Contato removido.");
      await refresh();
    },
  });

  const welcomeMutation = useMutation({
    mutationFn: (contact: Contact) =>
      apiFetch<{ ok: boolean; detail: string | null }>(`/admin/whatsapp-bot/contacts/${contact.id}/welcome`, { method: "POST" }),
    onSuccess: async (result, contact) => {
      if (result.ok) toast.success(`Boas-vindas enviadas para ${contact.name}.`);
      else toast.error(result.detail || "O WhatsApp não aceitou a mensagem.");
      await refresh();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível enviar."),
  });

  const simulateMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ command: string; reply: string }>("/admin/whatsapp-bot/simulate", {
        method: "POST",
        body: JSON.stringify({ contact_id: simContactId, text: simText }),
      }),
    onSuccess: (result) => setSimReply(result.reply || "(sem resposta — o bot ignoraria esta mensagem)"),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Falha na simulação."),
  });

  function toggleScope(scope: Scope) {
    if (scope === "*") {
      setScopes(["*"]);
      return;
    }
    setScopes((current) => {
      const semTudo = current.filter((item) => item !== "*");
      const next = semTudo.includes(scope) ? semTudo.filter((item) => item !== scope) : [...semTudo, scope];
      return next.length ? next : ["*"];
    });
  }

  const contacts = contactsQuery.data ?? [];
  const contactsById = new Map(contacts.map((contact) => [contact.id, contact]));
  const status = statusQuery.data;
  const canCreate = name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 10 && !createMutation.isPending;

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-neutral-900 dark:text-neutral-100">
            <MessageCircle className="h-4 w-4" /> Bot de consultas no WhatsApp
          </h2>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Números autorizados podem perguntar do jeito que quiserem ("bom dia", "contas fora do prazo?", "fila crítica", "painel",
            número do indicador...) a qualquer hora — o bot fica sempre ativo e responde na hora. Toda manhã (dias úteis, 07:30) ele manda o resumo pronto dos indicadores. "ok"/emoji soltos não recebem resposta; números não cadastrados são ignorados, sem gravar o texto.
          </p>
        </div>
        {status && (
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              status.configured && status.inbound_token
                ? "bg-bp-green-muted text-bp-green-dark"
                : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
            }`}
          >
            {status.configured && status.inbound_token ? "bot ativo" : "WAHA não configurado"}
          </span>
        )}
      </header>

      <div className="mt-5 grid gap-3 md:grid-cols-[1.2fr_1fr_0.8fr_auto] md:items-end">
        <label className="flex flex-col gap-1 text-xs font-medium text-neutral-600 dark:text-neutral-400">
          Nome
          <input value={name} onChange={(e) => setName(e.target.value)} className="control" placeholder="Ex.: Maria (Faturamento)" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-neutral-600 dark:text-neutral-400">
          WhatsApp
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="control" placeholder="(91) 98888-7777" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-neutral-600 dark:text-neutral-400">
          Usuário MV (opcional)
          <input value={cdUsuario} onChange={(e) => setCdUsuario(e.target.value)} className="control" placeholder="F000123" />
        </label>
        <button
          type="button"
          disabled={!canCreate}
          onClick={() => createMutation.mutate()}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-bp-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> Autorizar
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-neutral-600 dark:text-neutral-400">
        <span className="text-xs font-medium">Pode consultar:</span>
        {SCOPE_OPTIONS.map((option) => (
          <label key={option.value} className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={scopes.includes(option.value)} onChange={() => toggleScope(option.value)} />
            {option.label}
          </label>
        ))}
      </div>

      <div className="mt-5 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-2.5">Nome</th>
              <th className="px-4 py-2.5">WhatsApp</th>
              <th className="px-4 py-2.5">Escopo</th>
              <th className="px-4 py-2.5">Última mensagem</th>
              <th className="px-4 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {contacts.map((contact) => (
              <tr key={contact.id} className="border-t border-neutral-100 dark:border-neutral-800">
                <td className="px-4 py-2.5 text-neutral-900 dark:text-neutral-100">
                  {contact.name}
                  {contact.cd_usuario && <span className="ml-2 text-xs text-neutral-400">{contact.cd_usuario}</span>}
                </td>
                <td className="px-4 py-2.5">{formatPhone(contact.phone)}</td>
                <td className="px-4 py-2.5">{scopeText(contact.scopes)}</td>
                <td className="px-4 py-2.5">{formatDate(contact.last_message_at)}</td>
                <td className="px-4 py-2.5">
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => toggleMutation.mutate(contact)}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                        contact.is_active
                          ? "bg-bp-green-muted text-bp-green-dark"
                          : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"
                      }`}
                    >
                      {contact.is_active ? "ativo" : "pausado"}
                    </button>
                    <button
                      type="button"
                      title="Enviar agora a mensagem de boas-vindas com o resumo dos indicadores"
                      disabled={!contact.is_active || welcomeMutation.isPending}
                      onClick={() => {
                        if (window.confirm(`Enviar agora as boas-vindas pelo WhatsApp para ${contact.name}?`)) welcomeMutation.mutate(contact);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300"
                    >
                      <Send className="h-3.5 w-3.5" /> Boas-vindas
                    </button>
                    <button
                      type="button"
                      title="Remover"
                      onClick={() => {
                        if (window.confirm(`Remover ${contact.name} do bot?`)) deleteMutation.mutate(contact);
                      }}
                      className="rounded-md border border-neutral-200 p-1.5 text-neutral-500 hover:text-red-600 dark:border-neutral-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {contacts.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-5 text-center text-neutral-400 dark:text-neutral-500">
                  Nenhum número autorizado ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Simular conversa</h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">Mostra a resposta sem mandar nada pelo WhatsApp.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <select
              value={simContactId}
              onChange={(e) => setSimContactId(e.target.value ? Number(e.target.value) : "")}
              className="control max-w-[12rem]"
            >
              <option value="">Contato…</option>
              {contacts.map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.name}
                </option>
              ))}
            </select>
            <input value={simText} onChange={(e) => setSimText(e.target.value)} className="control flex-1" placeholder="status" />
            <button
              type="button"
              disabled={simContactId === "" || simulateMutation.isPending}
              onClick={() => simulateMutation.mutate()}
              className="inline-flex items-center gap-2 rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-neutral-700 hover:border-bp-primary/40 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
            >
              <Send className="h-4 w-4" /> Simular
            </button>
          </div>
          {simReply && (
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-[#e7fbe6] p-3 font-sans text-sm text-neutral-900 dark:bg-emerald-950/40 dark:text-neutral-100">
              {simReply}
            </pre>
          )}
        </div>

        <div>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Últimas conversas</h3>
          <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto text-sm">
            {(messagesQuery.data ?? []).map((message) => {
              const tag = STATUS_LABEL[message.status] ?? { label: message.status, tone: "bg-neutral-100 text-neutral-500" };
              const contact = message.contact_id ? contactsById.get(message.contact_id) : undefined;
              return (
                <li key={message.id} className="rounded-lg border border-neutral-100 p-2.5 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <span>
                      {contact?.name ?? (message.phone ? formatPhone(message.phone) : message.chat_id)} · {formatDate(message.created_at)}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${tag.tone}`}>{tag.label}</span>
                  </div>
                  <p className="mt-1 text-neutral-900 dark:text-neutral-100">“{message.text_in || "(sem texto)"}”</p>
                  {message.detail && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{message.detail}</p>}
                </li>
              );
            })}
            {messagesQuery.data?.length === 0 && <li className="text-neutral-400">Nenhuma mensagem recebida ainda.</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}
