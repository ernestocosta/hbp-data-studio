import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Search, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";

type Channel = "whatsapp" | "telegram" | "webpush" | "email";
/** "bot" = contato do Bot de consultas no WhatsApp (resumo da manhã + perguntas). */
type Kind = Channel | "bot";
type RuleRef = { id: number; name: string; is_active: boolean };
type Recipient = { channel: Channel; recipient: string; rules: RuleRef[] };
type RemoveResult = {
  channel: Channel;
  recipient: string;
  updated_rules: RuleRef[];
  paused_rules: RuleRef[];
};
type BotContact = {
  id: number;
  name: string;
  phone: string;
  scopes: string[];
  is_active: boolean;
};

type Tag = { key: string; label: string; active: boolean };
type Row = {
  key: string;
  kind: Kind;
  title: string;
  subtitle: string | null;
  tags: Tag[];
  search: string;
  remove: () => void;
};

const KIND_LABEL: Record<Kind, string> = {
  email: "E-mail",
  whatsapp: "WhatsApp (alertas)",
  bot: "WhatsApp (bot)",
  telegram: "Telegram",
  webpush: "Notificação do navegador",
};

const KIND_ORDER: Kind[] = ["bot", "email", "whatsapp", "telegram", "webpush"];

const SCOPE_LABEL: Record<string, string> = { "*": "Tudo", faturamento: "Faturamento", prontuario: "Prontuário" };

function formatPhone(phone: string) {
  const m = phone.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : phone;
}

function scopeText(scopes: string[]) {
  if (scopes.includes("*")) return "Tudo";
  return scopes.map((scope) => SCOPE_LABEL[scope] ?? scope).join(", ");
}

/** Lista "Ver todos" de quem recebe algo pela plataforma: destinatários das regras de
 * automação e contatos do Bot de consultas no WhatsApp, com exclusão. */
export function RecipientsPanel() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<Kind | "all">("all");

  const recipientsQuery = useQuery({
    queryKey: ["automations", "recipients"],
    queryFn: () => apiFetch<Recipient[]>("/admin/automations/recipients"),
  });
  // Mesma chave do WhatsAppBotPanel: os dois ficam sincronizados.
  const botQuery = useQuery({
    queryKey: ["whatsapp-bot", "contacts"],
    queryFn: () => apiFetch<BotContact[]>("/admin/whatsapp-bot/contacts"),
  });

  const removeRecipientMutation = useMutation({
    mutationFn: (item: Recipient) =>
      apiFetch<RemoveResult>("/admin/automations/recipients/remove", {
        method: "POST",
        body: JSON.stringify({ channel: item.channel, recipient: item.recipient }),
      }),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["automations", "recipients"] }),
        queryClient.invalidateQueries({ queryKey: ["automations", "rules"] }),
      ]);
      const total = result.updated_rules.length;
      const paused = result.paused_rules.length;
      toast.success(
        `${result.recipient} removido de ${total} regra${total === 1 ? "" : "s"}.` +
          (paused
            ? ` ${paused} regra${paused === 1 ? "" : "s"} ficou sem destinatário e foi pausada.`
            : "")
      );
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeBotMutation = useMutation({
    mutationFn: (contact: BotContact) =>
      apiFetch<void>(`/admin/whatsapp-bot/contacts/${contact.id}`, { method: "DELETE" }),
    onSuccess: async (_, contact) => {
      await queryClient.invalidateQueries({ queryKey: ["whatsapp-bot"] });
      toast.success(`${contact.name} removido do bot do WhatsApp.`);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const busy = removeRecipientMutation.isPending || removeBotMutation.isPending;
  // mutate é estável no TanStack Query: não recria as linhas a cada render.
  const removeBot = removeBotMutation.mutate;
  const removeRecipient = removeRecipientMutation.mutate;

  const rows = useMemo<Row[]>(() => {
    const botRows: Row[] = (botQuery.data ?? []).map((contact) => ({
      key: `bot:${contact.id}`,
      kind: "bot" as const,
      title: contact.name,
      subtitle: formatPhone(contact.phone),
      tags: [
        {
          key: "bot",
          label: `Bot de consultas + resumo da manhã · ${scopeText(contact.scopes)}`,
          active: contact.is_active,
        },
      ],
      search: `${contact.name} ${contact.phone} ${formatPhone(contact.phone)} bot whatsapp`.toLowerCase(),
      remove: () => {
        const message =
          `Remover ${contact.name} (${formatPhone(contact.phone)}) do bot do WhatsApp?\n\n` +
          "Ele para de receber o resumo da manhã e não consegue mais consultar o bot.";
        if (window.confirm(message)) removeBot(contact);
      },
    }));

    const ruleRows: Row[] = (recipientsQuery.data ?? []).map((item) => ({
      key: `${item.channel}:${item.recipient}`,
      kind: item.channel,
      title: item.channel === "whatsapp" ? formatPhone(item.recipient) : item.recipient,
      subtitle: null,
      tags: item.rules.map((rule) => ({ key: String(rule.id), label: rule.name, active: rule.is_active })),
      search: `${item.recipient} ${item.rules.map((rule) => rule.name).join(" ")}`.toLowerCase(),
      remove: () => {
        const names = item.rules.map((rule) => `• ${rule.name}`).join("\n");
        const message =
          `Remover ${item.recipient} (${KIND_LABEL[item.channel]}) de ${item.rules.length} regra(s)?\n\n` +
          `${names}\n\n` +
          "Regras que ficarem sem nenhum destinatário serão pausadas.";
        if (window.confirm(message)) removeRecipient(item);
      },
    }));

    return [...botRows, ...ruleRows];
  }, [botQuery.data, recipientsQuery.data, removeBot, removeRecipient]);

  const counts = useMemo(() => {
    const result: Partial<Record<Kind, number>> = {};
    for (const row of rows) result[row.kind] = (result[row.kind] ?? 0) + 1;
    return result;
  }, [rows]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (kindFilter !== "all" && row.kind !== kindFilter) return false;
      return !term || row.search.includes(term);
    });
  }, [rows, search, kindFilter]);

  const loading = recipientsQuery.isLoading || botQuery.isLoading;
  const loaded = recipientsQuery.isSuccess || botQuery.isSuccess;

  return (
    <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-bp-primary" />
          <div>
            <h2 className="font-semibold">Destinatários cadastrados</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Todos que recebem algo da plataforma: contatos do bot do WhatsApp e destinatários dos alertas.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-sm font-medium text-bp-primary hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
        >
          {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          {open ? "Ocultar" : `Ver todos${loaded ? ` (${rows.length})` : ""}`}
        </button>
      </div>

      {open && (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 px-5 py-3 dark:border-neutral-800">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nome, telefone, e-mail ou regra"
                className="w-full rounded-lg border border-neutral-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <FilterChip active={kindFilter === "all"} onClick={() => setKindFilter("all")}>
                Todos ({rows.length})
              </FilterChip>
              {KIND_ORDER.filter((key) => counts[key]).map((key) => (
                <FilterChip key={key} active={kindFilter === key} onClick={() => setKindFilter(key)}>
                  {KIND_LABEL[key]} ({counts[key]})
                </FilterChip>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                <tr>
                  <th className="px-5 py-3">Destinatário</th>
                  <th className="px-5 py-3">Canal</th>
                  <th className="px-5 py-3">Recebe</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {loading && (
                  <tr><td colSpan={4} className="px-5 py-6 text-center text-neutral-400 dark:text-neutral-500">Carregando destinatários…</td></tr>
                )}
                {(recipientsQuery.isError || botQuery.isError) && (
                  <tr>
                    <td colSpan={4} className="px-5 py-3 text-center text-red-600 dark:text-red-400">
                      {recipientsQuery.isError
                        ? "Não foi possível carregar os destinatários dos alertas."
                        : "Não foi possível carregar os contatos do bot do WhatsApp."}
                    </td>
                  </tr>
                )}
                {!loading && loaded && filtered.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-6 text-center text-neutral-400 dark:text-neutral-500">
                      {rows.length === 0 ? "Nenhum destinatário cadastrado." : "Nenhum destinatário encontrado."}
                    </td>
                  </tr>
                )}
                {filtered.map((row) => (
                  <tr key={row.key}>
                    <td className="px-5 py-3">
                      <span className="block break-all font-medium text-neutral-800 dark:text-neutral-200">{row.title}</span>
                      {row.subtitle && (
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">{row.subtitle}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-neutral-600 dark:text-neutral-400">
                      {KIND_LABEL[row.kind] ?? row.kind}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {row.tags.map((tag) => (
                          <span
                            key={tag.key}
                            title={tag.active ? "Ativo" : "Pausado"}
                            className={`rounded-full px-2.5 py-0.5 text-xs ${
                              tag.active
                                ? "bg-bp-green-muted text-bp-green-dark"
                                : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"
                            }`}
                          >
                            {tag.label}
                            {!tag.active && " (pausado)"}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        title={row.kind === "bot" ? "Remover do bot do WhatsApp" : "Excluir destinatário de todas as regras"}
                        aria-label={`Excluir ${row.title}`}
                        disabled={busy}
                        onClick={row.remove}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-neutral-700 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {busy ? "Aguarde…" : "Excluir"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium ${
        active
          ? "bg-bp-primary text-white"
          : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
      }`}
    >
      {children}
    </button>
  );
}
