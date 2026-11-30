import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BellRing, ChevronDown, ChevronUp, Clock3, Eye, FlaskConical, MessageCircle, Pencil, Play, Plus, Search, Send, X } from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";

import { RecipientsPanel } from "./RecipientsPanel";
import { WhatsAppBotPanel } from "./WhatsAppBotPanel";

type Channel = "whatsapp" | "telegram" | "webpush" | "email";
type ChannelState = "ready" | "dry_run" | "not_configured";
type ChannelStatus = { configured: boolean; state: ChannelState; provider: string; sender: string | null };
type Status = { channels: Record<Channel, ChannelStatus> };
type Metric = { key: string; label: string };
type TestResponse = {
  channel: Channel;
  metric_value: number;
  rendered_subject: string;
  rendered_body: string;
  rendered_html: string | null;
  preview_images: string[];
  sent: boolean;
  results: { recipient: string | null; status: string; detail: string | null }[];
};

const CHANNEL_STATE: Record<ChannelState, { label: string; tone: string; warning: string | null }> = {
  ready: {
    label: "pronto",
    tone: "bg-bp-green-muted text-bp-green-dark",
    warning: null,
  },
  dry_run: {
    label: "simulação",
    tone: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400",
    warning: "Canal sem credenciais: os envios serão apenas simulados e registrados no histórico.",
  },
  not_configured: {
    label: "não configurado",
    tone: "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400",
    warning: "Canal não configurado no servidor: os envios vão falhar até as credenciais serem definidas.",
  },
};
type ConditionType = "threshold" | "pct_change";
type Rule = {
  id: number;
  name: string;
  channel: Channel;
  metric_key: string;
  condition_type: ConditionType;
  operator: string;
  threshold_value: number;
  schedule_label: string;
  schedule_interval_minutes: number;
  recipients: string[];
  delivery_mode: "text" | "template";
  message_template: string | null;
  template_name: string | null;
  template_language: string | null;
  is_active: boolean;
  next_run_at: string | null;
  created_by: string;
  created_at: string;
};

const CHANNEL_LABEL: Record<Channel, string> = {
  email: "E-mail",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  webpush: "Notificação do navegador",
};

const RECIPIENT_FIELD: Record<Channel, { label: string; placeholder: string; help: string }> = {
  email: {
    label: "Endereços de e-mail",
    placeholder: "gestor@exemplo.org.br",
    help: "Um ou mais endereços separados por vírgula.",
  },
  whatsapp: {
    label: "Telefones com DDI",
    placeholder: "5591999999999",
    help: "Um ou mais telefones separados por vírgula.",
  },
  telegram: {
    label: "Chat IDs do Telegram",
    placeholder: "-1001234567890",
    help: "ID do chat/grupo do bot — um ou mais separados por vírgula.",
  },
  webpush: {
    label: "Usuários da plataforma",
    placeholder: "F000126",
    help: "cd_usuario de quem já ativou o sino de notificação — um ou mais separados por vírgula.",
  },
};
type Delivery = {
  id: number;
  rule_id: number;
  metric_value: number;
  threshold_matched: boolean;
  recipient: string | null;
  status: string;
  detail: string | null;
  rendered_subject: string | null;
  rendered_body: string | null;
  created_at: string;
};
type RunResult = {
  metric_value: number;
  threshold_matched: boolean;
  deliveries: Delivery[];
};
type DeliveryMode = "text" | "template";

const OPERATORS = [">", ">=", "<", "<=", "==", "!="];

export function AutomationsPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("Alerta de prontuários críticos");
  const [channel, setChannel] = useState<Channel>("whatsapp");
  const [metricKey, setMetricKey] = useState("prontuario.qtd_critico");
  const [conditionType, setConditionType] = useState<ConditionType>("threshold");
  const [operator, setOperator] = useState(">");
  const [threshold, setThreshold] = useState("0");
  const [intervalMinutes, setIntervalMinutes] = useState("1440");
  const [recipients, setRecipients] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("template");
  const [message, setMessage] = useState(
    "A fila crítica está com {metric_value} prontuários. Limite configurado: {operator} {threshold_value}."
  );
  const [templateName, setTemplateName] = useState("hello_world");
  const [templateLanguage, setTemplateLanguage] = useState("en_US");

  const statusQuery = useQuery({
    queryKey: ["automations", "status"],
    queryFn: () => apiFetch<Status>("/admin/automations/status"),
  });
  // Template aprovado só existe na Meta Cloud API. Com n8n + Evolution (ou em
  // simulação) o WhatsApp manda sempre texto livre.
  const metaTemplates = statusQuery.data?.channels.whatsapp?.provider === "meta_cloud_api";
  const formMode: DeliveryMode = channel === "whatsapp" && metaTemplates ? deliveryMode : "text";
  const metricsQuery = useQuery({
    queryKey: ["automations", "metrics"],
    queryFn: () => apiFetch<Metric[]>("/admin/automations/metrics"),
  });
  const rulesQuery = useQuery({
    queryKey: ["automations", "rules"],
    queryFn: () => apiFetch<Rule[]>("/admin/automations/rules"),
  });
  const deliveriesQuery = useQuery({
    queryKey: ["automations", "deliveries"],
    queryFn: () => apiFetch<Delivery[]>("/admin/automations/deliveries?limit=30"),
  });

  const labels = useMemo(
    () => new Map((metricsQuery.data ?? []).map((metric) => [metric.key, metric.label])),
    [metricsQuery.data]
  );
  const rulesById = useMemo(
    () => new Map((rulesQuery.data ?? []).map((rule) => [rule.id, rule])),
    [rulesQuery.data]
  );
  const [expandedDeliveryId, setExpandedDeliveryId] = useState<number | null>(null);
  const [testResult, setTestResult] = useState<TestResponse | null>(null);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["automations", "rules"] }),
      queryClient.invalidateQueries({ queryKey: ["automations", "deliveries"] }),
      queryClient.invalidateQueries({ queryKey: ["automations", "recipients"] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<Rule>("/admin/automations/rules", {
        method: "POST",
        body: JSON.stringify({
          name,
          channel,
          metric_key: metricKey,
          condition_type: conditionType,
          operator,
          threshold_value: Number(threshold),
          schedule_label: `A cada ${intervalMinutes} minutos`,
          schedule_interval_minutes: Number(intervalMinutes),
          timezone: "America/Sao_Paulo",
          next_run_at: new Date(
            Date.now() + Number(intervalMinutes) * 60_000
          ).toISOString(),
          recipients: recipients.split(",").map((item) => item.trim()).filter(Boolean),
          // Modo template/nome de template só existe na API do WhatsApp — os
          // outros canais sempre mandam o texto livre renderizado.
          delivery_mode: formMode,
          message_template:
            formMode === "text" ? message : null,
          template_name:
            formMode === "template"
              ? templateName.trim()
              : null,
          template_language:
            formMode === "template"
              ? templateLanguage
              : null,
          is_active: true,
        }),
      }),
    onSuccess: async () => {
      toast.success("Automação criada e pronta para execução.");
      await refresh();
    },
    onError: () => toast.error("Não foi possível criar a automação."),
  });

  const runMutation = useMutation({
    mutationFn: (ruleId: number) =>
      apiFetch<RunResult>(`/admin/automations/rules/${ruleId}/run`, { method: "POST" }),
    onSuccess: async (result) => {
      const mode = result.deliveries.some((delivery) => delivery.status === "dry_run")
        ? "simulada"
        : "processada";
      toast.success(
        result.threshold_matched
          ? `Regra atingida: notificação ${mode}.`
          : `Valor atual ${result.metric_value}: condição ainda não atingida.`
      );
      await refresh();
    },
    onError: () => toast.error("Falha ao executar a regra."),
  });

  // Envio de teste: usa o valor real do indicador, ignora a condição e não
  // grava no histórico. Com send=false só monta a prévia.
  const testMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch<TestResponse>("/admin/automations/test", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (result) => setTestResult(result),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Não foi possível executar o teste."),
  });

  function runTest(payload: Record<string, unknown>, testChannel: Channel, recipientCount: number, send: boolean) {
    if (send && status?.channels[testChannel]?.state === "ready") {
      const ok = window.confirm(
        `O canal ${CHANNEL_LABEL[testChannel]} está configurado: isso vai enviar uma mensagem real para ${recipientCount} destinatário(s). Continuar?`
      );
      if (!ok) return;
    }
    testMutation.mutate({ ...payload, send });
  }

  function formTestPayload() {
    return {
      name,
      channel,
      metric_key: metricKey,
      operator,
      threshold_value: Number(threshold),
      recipients: recipientList,
      delivery_mode: formMode,
      message_template: formMode === "text" ? message : null,
      template_name: formMode === "template" ? templateName.trim() : null,
      template_language: formMode === "template" ? templateLanguage : null,
    };
  }

  const toggleMutation = useMutation({
    mutationFn: (rule: Rule) =>
      apiFetch<Rule>(`/admin/automations/rules/${rule.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !rule.is_active }),
      }),
    onSuccess: refresh,
  });

  // Sem isso não dava pra ver (nem editar) o que já foi configurado numa regra
  // existente — nem o telefone/destinatário aparecia em lugar nenhum da interface,
  // o que também impedia confirmar se duas regras de nome igual eram de fato
  // duplicadas por engano ou tinham destinatários diferentes.
  const [expandedRuleId, setExpandedRuleId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    conditionType: ConditionType;
    operator: string;
    threshold: string;
    intervalMinutes: string;
    recipients: string;
    deliveryMode: DeliveryMode;
    message: string;
    templateName: string;
    templateLanguage: string;
  } | null>(null);

  function toggleDetails(rule: Rule) {
    setEditDraft(null);
    setExpandedRuleId((current) => (current === rule.id ? null : rule.id));
  }

  function beginEdit(rule: Rule) {
    setExpandedRuleId(rule.id);
    setEditDraft({
      name: rule.name,
      conditionType: rule.condition_type,
      operator: rule.operator,
      threshold: String(rule.threshold_value),
      intervalMinutes: String(rule.schedule_interval_minutes),
      recipients: rule.recipients.join(", "),
      deliveryMode: rule.delivery_mode,
      message: rule.message_template ?? "",
      templateName: rule.template_name ?? "",
      templateLanguage: rule.template_language ?? "",
    });
  }

  const updateMutation = useMutation({
    mutationFn: (vars: { id: number; patch: Record<string, unknown> }) =>
      apiFetch<Rule>(`/admin/automations/rules/${vars.id}`, {
        method: "PATCH",
        body: JSON.stringify(vars.patch),
      }),
    onSuccess: async () => {
      toast.success("Regra atualizada.");
      setEditDraft(null);
      await refresh();
    },
    onError: () => toast.error("Não foi possível atualizar a regra."),
  });

  function editMode(rule: Rule): DeliveryMode {
    return rule.channel === "whatsapp" && metaTemplates && editDraft ? editDraft.deliveryMode : "text";
  }

  function saveEdit(rule: Rule) {
    if (!editDraft) return;
    const recipients = editDraft.recipients.split(",").map((item) => item.trim()).filter(Boolean);
    updateMutation.mutate({
      id: rule.id,
      patch: {
        name: editDraft.name,
        condition_type: editDraft.conditionType,
        operator: editDraft.operator,
        threshold_value: Number(editDraft.threshold),
        schedule_label: `A cada ${editDraft.intervalMinutes} minutos`,
        schedule_interval_minutes: Number(editDraft.intervalMinutes),
        recipients,
        delivery_mode: editMode(rule),
        message_template: editMode(rule) === "text" ? editDraft.message : null,
        template_name: editMode(rule) === "template" ? editDraft.templateName.trim() : null,
        template_language: editMode(rule) === "template" ? editDraft.templateLanguage : null,
      },
    });
  }

  const status = statusQuery.data;
  const recipientList = recipients.split(",").map((item) => item.trim()).filter(Boolean);
  const hasContent =
    formMode === "template" ? templateName.trim() : message.trim();
  const canPreview = name.trim().length >= 2 && Boolean(metricKey) && Number.isFinite(Number(threshold)) && Boolean(hasContent);
  const canCreate = canPreview && Number(intervalMinutes) >= 1 && recipientList.length > 0;
  const channelWarning = status ? CHANNEL_STATE[status.channels[channel].state].warning : null;

  return (
    <div className="flex flex-col gap-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-1 flex items-center gap-2 text-bp-primary">
            <BellRing className="size-5" />
            <span className="text-xs font-semibold uppercase tracking-[0.14em]">Automação</span>
          </div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Automações e alertas</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Monitore indicadores e avise os responsáveis por e-mail, WhatsApp, Telegram ou
            notificação do navegador quando um limite for atingido.
          </p>
        </div>
        {status && (
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(CHANNEL_LABEL) as Channel[]).map((key) => {
              const channelStatus = status.channels[key];
              if (!channelStatus) return null;
              const state = CHANNEL_STATE[channelStatus.state];
              return (
                <span
                  key={key}
                  title={channelStatus.sender ? `Remetente: ${channelStatus.sender}` : channelStatus.provider}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ${state.tone}`}
                >
                  {CHANNEL_LABEL[key]}: {state.label}
                </span>
              );
            })}
          </div>
        )}
      </header>

      <div className="grid gap-5 xl:grid-cols-[1fr_1.2fr]">
        <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="mb-5 flex items-center gap-2">
            <Plus className="size-4 text-bp-primary" />
            <h2 className="font-semibold">Nova regra</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" wide>
              <input value={name} onChange={(e) => setName(e.target.value)} className="control" />
            </Field>
            <Field label="Canal" wide>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as Channel)}
                className="control"
              >
                {(Object.keys(CHANNEL_LABEL) as Channel[]).map((key) => (
                  <option key={key} value={key}>
                    {CHANNEL_LABEL[key]}
                  </option>
                ))}
              </select>
              {channelWarning && (
                <span className="mt-1.5 flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="mt-px size-3.5 shrink-0" />
                  {channelWarning}
                </span>
              )}
            </Field>
            <Field label="Indicador" wide>
              <select value={metricKey} onChange={(e) => setMetricKey(e.target.value)} className="control">
                {(metricsQuery.data ?? []).map((metric) => (
                  <option key={metric.key} value={metric.key}>{metric.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Tipo de condição" wide>
              <select value={conditionType} onChange={(e) => setConditionType(e.target.value as ConditionType)} className="control">
                <option value="threshold">Limite fixo (valor atual do indicador)</option>
                <option value="pct_change">Variação % desde a última verificação</option>
              </select>
              <span className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">
                {conditionType === "pct_change"
                  ? "Compara o valor de agora com o da última vez que essa regra rodou — pega quedas/altas súbitas mesmo dentro de um limite seguro."
                  : "Compara o valor atual diretamente com o limite configurado."}
              </span>
            </Field>
            <Field label="Condição">
              <select value={operator} onChange={(e) => setOperator(e.target.value)} className="control">
                {OPERATORS.map((item) => <option key={item}>{item}</option>)}
              </select>
            </Field>
            <Field label={conditionType === "pct_change" ? "Limite (%)" : "Limite"}>
              <input type="number" value={threshold} onChange={(e) => setThreshold(e.target.value)} className="control" />
            </Field>
            <Field label="Intervalo (minutos)">
              <input type="number" min="1" value={intervalMinutes} onChange={(e) => setIntervalMinutes(e.target.value)} className="control" />
            </Field>
            <Field label={RECIPIENT_FIELD[channel].label} wide>
              <input
                placeholder={RECIPIENT_FIELD[channel].placeholder}
                value={recipients}
                onChange={(e) => setRecipients(e.target.value)}
                className="control"
              />
              <span className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">
                {RECIPIENT_FIELD[channel].help}
              </span>
              {channel === "telegram" && (
                <TelegramChatPicker onPick={(chatId) => setRecipients((current) => addRecipient(current, chatId))} />
              )}
            </Field>
            {channel === "whatsapp" && metaTemplates && (
              <Field label="Modo de envio" wide>
                <select value={deliveryMode} onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)} className="control">
                  <option value="text">Texto livre — conversa dentro da janela permitida</option>
                  <option value="template">Template Meta aprovado — notificação proativa</option>
                </select>
                <span className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">
                  Para alertas iniciados pelo portal, use um template aprovado. Texto livre exige
                  uma conversa aberta pelo destinatário nas últimas 24 horas.
                </span>
              </Field>
            )}
            {formMode === "text" ? (
              <Field label="Mensagem" wide>
                <textarea rows={4} value={message} onChange={(e) => setMessage(e.target.value)} className="control resize-none" />
                <span className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">
                  Variáveis: {"{metric_value}"}, {"{threshold_value}"}, {"{operator}"} e {"{name}"}.
                </span>
              </Field>
            ) : (
              <>
                <Field label="Nome do template">
                  <input placeholder="alerta_indicador" value={templateName} onChange={(e) => setTemplateName(e.target.value)} className="control" />
                </Field>
                <Field label="Idioma do template">
                  <input value={templateLanguage} onChange={(e) => setTemplateLanguage(e.target.value)} className="control" />
                </Field>
              </>
            )}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canCreate || createMutation.isPending}
              onClick={() => createMutation.mutate()}
              className="inline-flex items-center gap-2 rounded-md bg-bp-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
            >
              <Send className="size-4" />
              Criar automação
            </button>
            <button
              type="button"
              disabled={!canPreview || testMutation.isPending}
              onClick={() => runTest(formTestPayload(), channel, recipientList.length, false)}
              className="inline-flex items-center gap-2 rounded-md border border-neutral-200 px-3 py-2.5 text-sm font-medium text-neutral-700 hover:border-bp-primary/40 hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300"
            >
              <Eye className="size-4" />
              Pré-visualizar
            </button>
            <button
              type="button"
              disabled={!canPreview || recipientList.length === 0 || testMutation.isPending}
              onClick={() => runTest(formTestPayload(), channel, recipientList.length, true)}
              className="inline-flex items-center gap-2 rounded-md border border-bp-primary/25 px-3 py-2.5 text-sm font-semibold text-bp-primary hover:bg-bp-primary-muted disabled:opacity-50"
            >
              <FlaskConical className="size-4" />
              Enviar teste
            </button>
          </div>
          <p className="mt-2 text-[11px] text-neutral-400 dark:text-neutral-500">
            O teste usa o valor atual do indicador, ignora a condição e não entra no histórico.
          </p>
        </section>

        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
            <h2 className="font-semibold">Regras configuradas</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Execute agora para validar o piloto sem esperar o agendamento.</p>
          </div>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {rulesQuery.isLoading && <p className="p-5 text-sm text-neutral-400 dark:text-neutral-500">Carregando regras…</p>}
            {rulesQuery.data?.length === 0 && <p className="p-5 text-sm text-neutral-400 dark:text-neutral-500">Nenhuma regra criada.</p>}
            {rulesQuery.data?.map((rule) => {
              const expanded = expandedRuleId === rule.id;
              const editing = expanded && editDraft !== null;
              return (
                <article key={rule.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleDetails(rule)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleDetails(rule);
                      }
                    }}
                    className="flex w-full flex-wrap items-center justify-between gap-4 p-5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <MessageCircle className="size-4 text-bp-green" />
                        <h3 className="font-medium text-neutral-900 dark:text-neutral-100">{rule.name}</h3>
                      </div>
                      <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                        {CHANNEL_LABEL[rule.channel]}
                        {" · "}{labels.get(rule.metric_key) ?? rule.metric_key}{" "}
                        {rule.condition_type === "pct_change"
                          ? `variação ${rule.operator} ${rule.threshold_value}%`
                          : `${rule.operator} ${rule.threshold_value}`}
                        {" · "}{rule.schedule_label}{" · "}{rule.recipients.length} destinatário(s)
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMutation.mutate(rule);
                        }}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          rule.is_active ? "bg-bp-green-muted text-bp-green-dark" : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"
                        }`}
                      >
                        {rule.is_active ? "Ativa" : "Pausada"}
                      </button>
                      <button
                        type="button"
                        disabled={runMutation.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          runMutation.mutate(rule.id);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-bp-primary/25 px-3 py-2 text-xs font-semibold text-bp-primary hover:bg-bp-primary-muted disabled:opacity-50"
                      >
                        <Play className="size-3.5" /> Executar agora
                      </button>
                      {expanded ? <ChevronUp className="size-4 text-neutral-400 dark:text-neutral-500" /> : <ChevronDown className="size-4 text-neutral-400 dark:text-neutral-500" />}
                    </div>
                  </div>

                  {expanded && (
                    <div className="border-t border-neutral-100 bg-neutral-50/60 px-5 py-4 dark:border-neutral-800 dark:bg-neutral-800/60">
                      {!editing ? (
                        <div className="space-y-2 text-sm">
                          <DetailRow
                            label="Tipo de condição"
                            value={rule.condition_type === "pct_change" ? "Variação % desde a última verificação" : "Limite fixo"}
                          />
                          <DetailRow label="Destinatários" value={rule.recipients.join(", ") || "—"} />
                          {rule.channel === "whatsapp" && (
                            <DetailRow label="Modo de envio" value={rule.delivery_mode === "template" ? "Template Meta aprovado" : "Texto livre"} />
                          )}
                          {rule.channel === "whatsapp" && rule.delivery_mode === "template" ? (
                            <>
                              <DetailRow label="Template" value={rule.template_name ?? "—"} />
                              <DetailRow label="Idioma do template" value={rule.template_language ?? "—"} />
                            </>
                          ) : (
                            <DetailRow label="Mensagem" value={rule.message_template ?? "—"} />
                          )}
                          <DetailRow label="Criada por" value={`${rule.created_by} em ${new Date(rule.created_at).toLocaleString("pt-BR")}`} />
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => beginEdit(rule)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                            >
                              <Pencil className="size-3.5" /> Editar
                            </button>
                            <button
                              type="button"
                              disabled={testMutation.isPending}
                              onClick={() => runTest({ rule_id: rule.id }, rule.channel, rule.recipients.length, false)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:border-bp-primary/40 hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                            >
                              <Eye className="size-3.5" /> Pré-visualizar
                            </button>
                            <button
                              type="button"
                              disabled={testMutation.isPending}
                              onClick={() => runTest({ rule_id: rule.id }, rule.channel, rule.recipients.length, true)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-bp-primary/25 bg-white px-3 py-1.5 text-xs font-semibold text-bp-primary hover:bg-bp-primary-muted disabled:opacity-50 dark:bg-neutral-800"
                            >
                              <FlaskConical className="size-3.5" /> Enviar teste
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Nome" wide>
                              <input value={editDraft.name} onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })} className="control" />
                            </Field>
                            <Field label="Tipo de condição" wide>
                              <select value={editDraft.conditionType} onChange={(e) => setEditDraft({ ...editDraft, conditionType: e.target.value as ConditionType })} className="control">
                                <option value="threshold">Limite fixo (valor atual do indicador)</option>
                                <option value="pct_change">Variação % desde a última verificação</option>
                              </select>
                            </Field>
                            <Field label="Condição">
                              <select value={editDraft.operator} onChange={(e) => setEditDraft({ ...editDraft, operator: e.target.value })} className="control">
                                {OPERATORS.map((item) => <option key={item}>{item}</option>)}
                              </select>
                            </Field>
                            <Field label={editDraft.conditionType === "pct_change" ? "Limite (%)" : "Limite"}>
                              <input type="number" value={editDraft.threshold} onChange={(e) => setEditDraft({ ...editDraft, threshold: e.target.value })} className="control" />
                            </Field>
                            <Field label="Intervalo (minutos)">
                              <input type="number" min="1" value={editDraft.intervalMinutes} onChange={(e) => setEditDraft({ ...editDraft, intervalMinutes: e.target.value })} className="control" />
                            </Field>
                            <Field label={RECIPIENT_FIELD[rule.channel].label} wide>
                              <input
                                placeholder={RECIPIENT_FIELD[rule.channel].placeholder}
                                value={editDraft.recipients}
                                onChange={(e) => setEditDraft({ ...editDraft, recipients: e.target.value })}
                                className="control"
                              />
                              {rule.channel === "telegram" && (
                                <TelegramChatPicker
                                  onPick={(chatId) =>
                                    setEditDraft((draft) => (draft ? { ...draft, recipients: addRecipient(draft.recipients, chatId) } : draft))
                                  }
                                />
                              )}
                            </Field>
                            {rule.channel === "whatsapp" && metaTemplates && (
                              <Field label="Modo de envio" wide>
                                <select value={editDraft.deliveryMode} onChange={(e) => setEditDraft({ ...editDraft, deliveryMode: e.target.value as DeliveryMode })} className="control">
                                  <option value="text">Texto livre — conversa dentro da janela permitida</option>
                                  <option value="template">Template Meta aprovado — notificação proativa</option>
                                </select>
                              </Field>
                            )}
                            {editMode(rule) === "text" ? (
                              <Field label="Mensagem" wide>
                                <textarea rows={3} value={editDraft.message} onChange={(e) => setEditDraft({ ...editDraft, message: e.target.value })} className="control resize-none" />
                              </Field>
                            ) : (
                              <>
                                <Field label="Nome do template">
                                  <input value={editDraft.templateName} onChange={(e) => setEditDraft({ ...editDraft, templateName: e.target.value })} className="control" />
                                </Field>
                                <Field label="Idioma do template">
                                  <input value={editDraft.templateLanguage} onChange={(e) => setEditDraft({ ...editDraft, templateLanguage: e.target.value })} className="control" />
                                </Field>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={updateMutation.isPending}
                              onClick={() => saveEdit(rule)}
                              className="inline-flex items-center gap-1.5 rounded-md bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
                            >
                              Salvar alterações
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditDraft(null)}
                              className="text-xs font-medium text-neutral-500 hover:underline dark:text-neutral-400"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      </div>

      <RecipientsPanel />

      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-center gap-2 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <Clock3 className="size-4 text-bp-primary" />
          <h2 className="font-semibold">Histórico de execuções</h2>
        </div>
        <p className="border-b border-neutral-100 px-5 py-3 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          “Aceito pelo provedor/SMTP” confirma o recebimento pelo servidor do canal. A confirmação de
          entrega no aparelho será exibida quando o webhook do canal estiver configurado. Clique numa
          linha para ver a mensagem enviada.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
              <tr><th className="px-5 py-3">Quando</th><th className="px-5 py-3">Regra</th><th className="px-5 py-3">Valor</th><th className="px-5 py-3">Destino</th><th className="px-5 py-3">Resultado</th></tr>
            </thead>
            <tbody>
              {deliveriesQuery.data?.map((delivery) => {
                const rule = rulesById.get(delivery.rule_id);
                const open = expandedDeliveryId === delivery.id;
                return (
                  <DeliveryRow
                    key={delivery.id}
                    delivery={delivery}
                    ruleName={rule?.name ?? `#${delivery.rule_id}`}
                    channel={rule?.channel}
                    open={open}
                    onToggle={() => setExpandedDeliveryId(open ? null : delivery.id)}
                  />
                );
              })}
              {deliveriesQuery.data?.length === 0 && (
                <tr><td colSpan={5} className="px-5 py-6 text-center text-neutral-400 dark:text-neutral-500">Nenhuma execução registrada.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <WhatsAppBotPanel />

      {testResult && <TestResultModal result={testResult} onClose={() => setTestResult(null)} />}
    </div>
  );
}

function DeliveryRow({
  delivery,
  ruleName,
  channel,
  open,
  onToggle,
}: {
  delivery: Delivery;
  ruleName: string;
  channel: Channel | undefined;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr
        onClick={onToggle}
        className="cursor-pointer border-t border-neutral-100 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800"
      >
        <td className="px-5 py-3 text-neutral-500 dark:text-neutral-400">{new Date(delivery.created_at).toLocaleString("pt-BR")}</td>
        <td className="px-5 py-3 text-neutral-700 dark:text-neutral-300">{ruleName}</td>
        <td className="px-5 py-3 font-medium tabular-nums">{delivery.metric_value.toLocaleString("pt-BR")}</td>
        <td className="px-5 py-3 text-neutral-500 dark:text-neutral-400">{delivery.recipient ?? "—"}</td>
        <td className="px-5 py-3"><DeliveryBadge status={delivery.status} channel={channel} /></td>
      </tr>
      {open && (
        <tr className="bg-neutral-50/60 dark:bg-neutral-800/60">
          <td colSpan={5} className="px-5 py-4">
            <div className="space-y-2 text-sm">
              <DetailRow label="Detalhe" value={delivery.detail ?? "—"} />
              {delivery.threshold_matched ? (
                <>
                  <DetailRow label={channel === "email" ? "Assunto" : "Título"} value={delivery.rendered_subject ?? "— (entrega anterior ao registro da mensagem)"} />
                  <div className="flex flex-wrap gap-2">
                    <span className="w-40 shrink-0 font-medium text-neutral-500 dark:text-neutral-400">Mensagem</span>
                    <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-sans text-neutral-800 dark:text-neutral-200">
                      {delivery.rendered_body ?? "— (entrega anterior ao registro da mensagem)"}
                    </pre>
                  </div>
                </>
              ) : null}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function TestResultModal({ result, onClose }: { result: TestResponse; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/40 p-4" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-white shadow-xl dark:bg-neutral-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-neutral-100 p-4 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            {result.sent ? <FlaskConical className="size-4 text-bp-primary" /> : <Eye className="size-4 text-bp-primary" />}
            <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
              {result.sent ? "Resultado do envio de teste" : "Prévia da mensagem"} · {CHANNEL_LABEL[result.channel]}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 dark:text-neutral-500 dark:hover:bg-neutral-800">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-4 overflow-y-auto p-4 text-sm">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Valor atual do indicador: <strong className="tabular-nums">{result.metric_value.toLocaleString("pt-BR")}</strong>. A condição
            da regra não foi avaliada.
          </p>
          <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-700">
            <div className="border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">{result.channel === "email" ? "Assunto" : "Título"}: </span>
              <span className="font-medium text-neutral-900 dark:text-neutral-100">{result.rendered_subject}</span>
            </div>
            {result.rendered_html ? (
              // sandbox vazio: sem scripts nem navegação — só renderiza o e-mail.
              <iframe title="Prévia do e-mail" sandbox="" srcDoc={result.rendered_html} className="block h-[520px] w-full bg-white" />
            ) : (
              <pre className="whitespace-pre-wrap break-words px-3 py-3 font-sans text-neutral-800 dark:text-neutral-200">{result.rendered_body}</pre>
            )}
            {result.preview_images.length > 0 && (
              <div className="space-y-2 border-t border-neutral-200 bg-white p-3 dark:border-neutral-700">
                <p className="text-xs text-neutral-500">Gráficos enviados em seguida, como álbum:</p>
                {result.preview_images.map((src, index) => (
                  <img key={index} src={src} alt={`Gráfico ${index + 1}`} className="w-full rounded border border-neutral-100" />
                ))}
              </div>
            )}
          </div>
          {result.rendered_html && (
            <details className="text-xs text-neutral-500 dark:text-neutral-400">
              <summary className="cursor-pointer">Versão em texto puro (enviada junto)</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-neutral-700 dark:text-neutral-300">{result.rendered_body}</pre>
            </details>
          )}
          {result.sent && (
            <div className="space-y-2">
              {result.results.map((item, index) => (
                <div key={`${item.recipient}-${index}`} className="flex flex-wrap items-center gap-2">
                  <DeliveryBadge status={item.status} channel={result.channel} />
                  <span className="text-neutral-700 dark:text-neutral-300">{item.recipient ?? "—"}</span>
                  {item.detail && <span className="w-full text-xs text-neutral-500 dark:text-neutral-400">{item.detail}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function addRecipient(current: string, value: string) {
  const items = current.split(",").map((item) => item.trim()).filter(Boolean);
  return items.includes(value) ? items.join(", ") : [...items, value].join(", ");
}

type TelegramChats = {
  bot_username: string | null;
  chats: { chat_id: string; type: string; name: string; username: string | null }[];
};

const TELEGRAM_CHAT_TYPE: Record<string, string> = {
  private: "pessoa",
  group: "grupo",
  supergroup: "grupo",
  channel: "canal",
};

// Lista quem mandou /start pro bot (ou grupos onde ele foi adicionado) nas
// últimas 24h, via getUpdates — clique adiciona o chat_id aos destinatários.
function TelegramChatPicker({ onPick }: { onPick: (chatId: string) => void }) {
  const chatsQuery = useQuery({
    queryKey: ["automations", "telegram-chats"],
    queryFn: () => apiFetch<TelegramChats>("/admin/automations/telegram/chats"),
    enabled: false,
    retry: false,
  });
  const data = chatsQuery.data;
  return (
    <div className="mt-2 space-y-2">
      <button
        type="button"
        disabled={chatsQuery.isFetching}
        onClick={() => chatsQuery.refetch()}
        className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:border-bp-primary/40 hover:text-bp-primary disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300"
      >
        <Search className="size-3.5" />
        {chatsQuery.isFetching ? "Buscando…" : "Descobrir chat_id"}
      </button>
      {chatsQuery.isError && (
        <p className="text-[11px] text-red-600 dark:text-red-400">
          {chatsQuery.error instanceof Error ? chatsQuery.error.message : "Não foi possível consultar o Telegram."}
        </p>
      )}
      {data && (
        <div className="rounded-md border border-neutral-200 p-2 text-[11px] dark:border-neutral-700">
          <p className="mb-1.5 text-neutral-500 dark:text-neutral-400">
            {data.bot_username ? (
              <>Peça pra pessoa mandar <strong>/start</strong> para <strong>@{data.bot_username}</strong> (ou adicione o bot ao grupo) e clique em buscar de novo.</>
            ) : (
              <>Peça pra pessoa mandar /start para o bot e clique em buscar de novo.</>
            )}
          </p>
          {data.chats.length === 0 ? (
            <p className="text-neutral-400 dark:text-neutral-500">Nenhuma conversa nas últimas 24 horas.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {data.chats.map((chat) => (
                <button
                  key={chat.chat_id}
                  type="button"
                  onClick={() => onPick(chat.chat_id)}
                  title={`Adicionar ${chat.chat_id}`}
                  className="rounded-full border border-bp-primary/25 px-2.5 py-1 font-medium text-bp-primary hover:bg-bp-primary-muted"
                >
                  + {chat.name}
                  {chat.username ? ` (@${chat.username})` : ""} · {TELEGRAM_CHAT_TYPE[chat.type] ?? chat.type}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <label className={`flex flex-col text-xs font-medium text-neutral-600 dark:text-neutral-400 ${wide ? "sm:col-span-2" : ""}`}><span className="mb-1">{label}</span>{children}</label>;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <span className="w-40 shrink-0 font-medium text-neutral-500 dark:text-neutral-400">{label}</span>
      <span className="min-w-0 flex-1 break-words text-neutral-800 dark:text-neutral-200">{value}</span>
    </div>
  );
}

function DeliveryBadge({ status, channel }: { status: string; channel?: Channel }) {
  const tone = status === "sent" ? "bg-bp-green-muted text-bp-green-dark" : status === "failed" ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400" : status === "dry_run" ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400" : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400";
  const sentLabel = channel === "email" ? "Aceito pelo SMTP" : "Aceito pelo provedor";
  const label = { sent: sentLabel, failed: "Falhou", dry_run: "Simulado", not_triggered: "Não acionado" }[status] ?? status;
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}>{label}</span>;
}
