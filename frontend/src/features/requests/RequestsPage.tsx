import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  LoaderCircle,
  MessageSquareText,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  UserRound,
} from "lucide-react";

import { useAuth } from "@/app/useAuth";
import { apiFetch } from "@/lib/api";

type RequestPriority = "low" | "normal" | "high" | "urgent";
type RequestStatus = "requested" | "triage" | "discovery" | "development" | "validation" | "published";

type IndicatorRequest = {
  id: number | string;
  title: string;
  business_question: string;
  domain_slug: string;
  priority: RequestPriority;
  status: RequestStatus;
  desired_date?: string | null;
  notes?: string | null;
  owner?: string | null;
  requested_by?: string | null;
  created_at?: string | null;
};

type RequestForm = {
  title: string;
  business_question: string;
  domain_slug: string;
  priority: RequestPriority;
  desired_date: string;
  notes: string;
};

const EMPTY_FORM: RequestForm = {
  title: "",
  business_question: "",
  domain_slug: "assistencial",
  priority: "normal",
  desired_date: "",
  notes: "",
};

const DOMAINS = [
  ["assistencial", "Assistencial"],
  ["administrativo", "Administrativo"],
  ["faturamento", "Faturamento"],
  ["financeiro", "Financeiro"],
  ["farmacia", "Farmácia"],
  ["enfermagem", "Enfermagem"],
  ["qualidade", "Qualidade"],
  ["diretoria", "Diretoria"],
] as const;

const COLUMNS: { status: RequestStatus; title: string; hint: string; dot: string }[] = [
  { status: "requested", title: "Recebidas", hint: "Aguardando avaliação", dot: "bg-amber-400" },
  { status: "triage", title: "Em análise", hint: "Escopo e fonte de dados", dot: "bg-sky-500" },
  { status: "development", title: "Em construção", hint: "Indicador sendo criado", dot: "bg-bp-primary" },
  { status: "published", title: "Entregues", hint: "Disponível para uso", dot: "bg-bp-green" },
];

const STATUS_OPTIONS: { value: RequestStatus; label: string }[] = [
  { value: "requested", label: "Recebida" },
  { value: "triage", label: "Em análise" },
  { value: "development", label: "Em desenvolvimento" },
  { value: "validation", label: "Em validação" },
  { value: "published", label: "Publicado" },
];

const INPUT_CLASS = "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/10 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100";

export function RequestsPage() {
  const { usuario } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<RequestForm>(EMPTY_FORM);
  const [showDelivered, setShowDelivered] = useState(true);
  const canManage = Boolean(usuario?.role === "admin"
    || usuario?.role === "creator"
    || usuario?.role === "governance"
    || usuario?.roles?.some((role) => role === "creator" || role === "governance"));

  const requestsQuery = useQuery({
    queryKey: ["studio", "requests"],
    queryFn: () => apiFetch<unknown>("/studio/requests"),
  });
  const requests = useMemo(() => normalizeRequests(requestsQuery.data), [requestsQuery.data]);

  const createRequest = useMutation({
    mutationFn: () => apiFetch<unknown>("/studio/requests", {
      method: "POST",
      body: JSON.stringify({
        title: form.title.trim(),
        business_question: form.business_question.trim(),
        domain_slug: form.domain_slug,
        priority: form.priority,
        desired_date: form.desired_date || null,
        notes: form.notes.trim() || null,
      }),
    }),
    onSuccess: async () => {
      setForm(EMPTY_FORM);
      await queryClient.invalidateQueries({ queryKey: ["studio", "requests"] });
    },
  });

  const updateRequest = useMutation({
    mutationFn: ({ id, patch }: { id: IndicatorRequest["id"]; patch: Record<string, unknown> }) =>
      apiFetch<unknown>(`/studio/requests/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["studio", "requests"] }),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (form.title.trim().length < 3 || form.business_question.trim().length < 10) return;
    createRequest.mutate();
  }

  return (
    <main className="min-h-full bg-bp-cream p-4 lg:p-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1 flex items-center gap-2 text-bp-primary">
            <Sparkles className="size-4" />
            <span className="text-xs font-bold uppercase tracking-[0.16em]">Central de indicadores</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">Solicitações</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Da pergunta de negócio até a entrega do indicador, tudo em uma fila transparente.</p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs text-neutral-500 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
          <span className="size-2 rounded-full bg-bp-green" />
          {requests.length} {requests.length === 1 ? "solicitação" : "solicitações"}
        </div>
      </header>

      <div className="grid items-start gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
        <RequestFormPanel form={form} setForm={setForm} onSubmit={submit} mutation={createRequest} />

        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-4 py-3.5 dark:border-neutral-800">
            <div>
              <h2 className="flex items-center gap-2 font-semibold text-neutral-900 dark:text-neutral-100"><ClipboardList className="size-4 text-bp-primary" />Fila de desenvolvimento</h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">Acompanhe a evolução de cada necessidade.</p>
            </div>
            <label className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
              <input type="checkbox" checked={showDelivered} onChange={(event) => setShowDelivered(event.target.checked)} className="accent-bp-primary" /> Mostrar entregues
            </label>
          </div>

          {requestsQuery.isLoading ? (
            <div className="grid min-h-[520px] place-items-center"><LoaderCircle className="size-8 animate-spin text-bp-primary" /></div>
          ) : requestsQuery.isError ? (
            <div className="grid min-h-[520px] place-items-center text-center"><div><p className="text-sm font-medium text-red-700 dark:text-red-400">Não foi possível carregar a fila.</p><button type="button" onClick={() => requestsQuery.refetch()} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-xs font-semibold dark:border-neutral-700"><RefreshCw className="size-3.5" />Tentar novamente</button></div></div>
          ) : requests.length === 0 ? (
            <div className="grid min-h-[520px] place-items-center text-center"><div><MessageSquareText className="mx-auto mb-3 size-10 text-neutral-300 dark:text-neutral-600" /><p className="font-medium text-neutral-700 dark:text-neutral-300">Nenhuma solicitação ainda</p><p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Registre a primeira pergunta de negócio ao lado.</p></div></div>
          ) : (
            <div className="overflow-x-auto bg-neutral-50/70 p-4 dark:bg-neutral-800/70">
              <div className="grid min-w-[920px] grid-cols-4 gap-3">
                {COLUMNS.filter((column) => showDelivered || column.status !== "published").map((column) => {
                  const columnRequests = requests.filter((request) => statusColumn(request.status) === column.status);
                  return <div key={column.status} className="min-h-[520px] rounded-xl border border-neutral-200 bg-neutral-100/60 p-2.5 dark:border-neutral-800 dark:bg-neutral-800/60">
                    <div className="mb-3 flex items-start justify-between px-1"><div><div className="flex items-center gap-2"><span className={`size-2 rounded-full ${column.dot}`} /><h3 className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">{column.title}</h3></div><p className="mt-0.5 pl-4 text-[11px] text-neutral-400 dark:text-neutral-500">{column.hint}</p></div><span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-neutral-500 shadow-sm dark:bg-neutral-900 dark:text-neutral-400">{columnRequests.length}</span></div>
                    <div className="space-y-2.5">{columnRequests.map((request) => <RequestCard key={request.id} request={request} canManage={canManage} updating={updateRequest.isPending} onUpdate={(patch) => updateRequest.mutate({ id: request.id, patch })} />)}{columnRequests.length === 0 && <div className="rounded-lg border border-dashed border-neutral-200 bg-white/40 px-3 py-8 text-center text-xs text-neutral-400 dark:border-neutral-700 dark:bg-neutral-900/40 dark:text-neutral-500">Nenhum item nesta etapa</div>}</div>
                  </div>;
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function RequestFormPanel({ form, setForm, onSubmit, mutation }: { form: RequestForm; setForm: (form: RequestForm) => void; onSubmit: (event: FormEvent) => void; mutation: { isPending: boolean; isSuccess: boolean; isError: boolean } }) {
  return <aside className="sticky top-4 rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
    <div className="border-b border-neutral-100 p-4 dark:border-neutral-800"><div className="flex items-center gap-2"><span className="grid size-8 place-items-center rounded-lg bg-bp-primary-muted text-bp-primary"><Plus className="size-4" /></span><div><h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Pedir um indicador</h2><p className="text-xs text-neutral-500 dark:text-neutral-400">Comece pela decisão que precisa tomar.</p></div></div></div>
    <form onSubmit={onSubmit} className="space-y-4 p-4">
      <FormField label="Título" required><input value={form.title} minLength={3} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Ex.: Taxa de reinternação" className={INPUT_CLASS} /></FormField>
      <FormField label="Pergunta de negócio" required hint="Seja específico sobre o que deseja acompanhar."><textarea value={form.business_question} minLength={10} onChange={(event) => setForm({ ...form, business_question: event.target.value })} placeholder="Qual decisão este indicador deve apoiar?" rows={4} className="w-full resize-none rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/10 dark:border-neutral-700 dark:text-neutral-100" /></FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Área"><select value={form.domain_slug} onChange={(event) => setForm({ ...form, domain_slug: event.target.value })} className={INPUT_CLASS}>{DOMAINS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField>
        <FormField label="Prioridade"><select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value as RequestPriority })} className={INPUT_CLASS}><option value="low">Baixa</option><option value="normal">Normal</option><option value="high">Alta</option><option value="urgent">Urgente</option></select></FormField>
      </div>
      <FormField label="Data desejada"><input type="date" value={form.desired_date} min={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm({ ...form, desired_date: event.target.value })} className={INPUT_CLASS} /></FormField>
      <FormField label="Observações" hint="Opcional"><textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Filtros, público, periodicidade…" rows={2} className="w-full resize-none rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-bp-primary dark:border-neutral-700 dark:text-neutral-100" /></FormField>
      <button type="submit" disabled={form.title.trim().length < 3 || form.business_question.trim().length < 10 || mutation.isPending} className="flex w-full items-center justify-center gap-2 rounded-lg bg-bp-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:cursor-not-allowed disabled:opacity-50">{mutation.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}Enviar solicitação</button>
      {mutation.isSuccess && <p className="flex items-center justify-center gap-1.5 text-xs font-medium text-bp-green-dark"><CheckCircle2 className="size-3.5" />Solicitação registrada.</p>}
      {mutation.isError && <p className="text-center text-xs font-medium text-red-600 dark:text-red-400">Não foi possível registrar. Tente novamente.</p>}
    </form>
  </aside>;
}

function RequestCard({ request, canManage, updating, onUpdate }: { request: IndicatorRequest; canManage: boolean; updating: boolean; onUpdate: (patch: Record<string, unknown>) => void }) {
  const [editingOwner, setEditingOwner] = useState(false);
  const [owner, setOwner] = useState(request.owner ?? "");
  return <article className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900">
    <div className="mb-2 flex items-start justify-between gap-2"><PriorityBadge priority={request.priority} /><span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400 dark:text-neutral-500">#{request.id}</span></div>
    <h4 className="text-sm font-semibold leading-5 text-neutral-900 dark:text-neutral-100">{request.title}</h4>
    <p className="mt-1.5 line-clamp-3 text-xs leading-4 text-neutral-500 dark:text-neutral-400">{request.business_question}</p>
    <div className="mt-3 flex flex-wrap gap-1.5"><span className="rounded bg-bp-primary-muted px-1.5 py-1 text-[10px] font-semibold text-bp-primary">{domainLabel(request.domain_slug)}</span>{request.desired_date && <span className="inline-flex items-center gap-1 rounded bg-neutral-100 px-1.5 py-1 text-[10px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"><CalendarDays className="size-3" />{formatDate(request.desired_date)}</span>}</div>
    <div className="mt-3 border-t border-neutral-100 pt-2.5 text-[11px] text-neutral-400 dark:border-neutral-800 dark:text-neutral-500"><div className="flex items-center justify-between gap-2"><span className="inline-flex min-w-0 items-center gap-1"><UserRound className="size-3" /><span className="truncate">{request.owner ?? "Sem responsável"}</span></span>{request.created_at && <span className="inline-flex shrink-0 items-center gap-1"><Clock3 className="size-3" />{formatDate(request.created_at)}</span>}</div></div>
    {canManage && <div className="mt-3 space-y-2 rounded-lg bg-neutral-50 p-2 dark:bg-neutral-800">
      <select aria-label="Alterar etapa" value={request.status} disabled={updating} onChange={(event) => onUpdate({ status: event.target.value })} className="w-full rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100">{STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      {editingOwner ? <div className="flex gap-1"><input autoFocus value={owner} maxLength={20} onChange={(event) => setOwner(event.target.value)} placeholder="Usuário responsável" className="min-w-0 flex-1 rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-xs outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100" /><button type="button" onClick={() => { onUpdate({ owner: owner || null }); setEditingOwner(false); }} className="rounded-md bg-bp-primary px-2 text-xs font-semibold text-white">OK</button></div> : <button type="button" onClick={() => setEditingOwner(true)} className="flex w-full items-center justify-between text-left text-[11px] font-medium text-bp-primary"><span>{request.owner ? "Trocar responsável" : "Atribuir responsável"}</span><ChevronRight className="size-3" /></button>}
    </div>}
  </article>;
}

function FormField({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) { return <label className="block"><span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">{label}{required && <span className="text-red-500 dark:text-red-400"> *</span>}</span>{hint && <span className="ml-1 text-[10px] text-neutral-400 dark:text-neutral-500">{hint}</span>}<div className="mt-1.5">{children}</div></label>; }
function PriorityBadge({ priority }: { priority: RequestPriority }) { const style = priority === "urgent" ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400" : priority === "high" ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400" : priority === "low" ? "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400" : "bg-bp-green-muted text-bp-green-dark"; const label = priority === "urgent" ? "Urgente" : priority === "high" ? "Alta" : priority === "low" ? "Baixa" : "Normal"; return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${style}`}>{label}</span>; }
function statusColumn(status: RequestStatus): RequestStatus { if (status === "discovery") return "triage"; if (status === "validation") return "development"; return status; }
function domainLabel(slug: string) { return DOMAINS.find(([value]) => value === slug)?.[1] ?? slug; }
function formatDate(value: string) { const date = new Date(value.length === 10 ? `${value}T12:00:00` : value); return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }); }

function normalizeRequests(response: unknown): IndicatorRequest[] {
  const envelope = response as { requests?: unknown[]; items?: unknown[] } | null;
  const raw = Array.isArray(response) ? response : envelope?.requests ?? envelope?.items ?? [];
  return raw.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object").map((item, index) => ({
    id: typeof item.id === "string" || typeof item.id === "number" ? item.id : index,
    title: String(item.title ?? "Solicitação sem título"),
    business_question: String(item.business_question ?? item.question ?? ""),
    domain_slug: String(item.domain_slug ?? item.domain ?? "administrativo"),
    priority: isPriority(item.priority) ? item.priority : "normal",
    status: isStatus(item.status) ? item.status : "requested",
    desired_date: typeof item.desired_date === "string" ? item.desired_date : null,
    notes: typeof item.notes === "string" ? item.notes : null,
    owner: typeof item.owner === "string" ? item.owner : null,
    requested_by: typeof item.requested_by === "string" ? item.requested_by : null,
    created_at: typeof item.created_at === "string" ? item.created_at : null,
  }));
}
function isPriority(value: unknown): value is RequestPriority { return value === "low" || value === "normal" || value === "high" || value === "urgent"; }
function isStatus(value: unknown): value is RequestStatus { return value === "requested" || value === "triage" || value === "discovery" || value === "development" || value === "validation" || value === "published"; }
