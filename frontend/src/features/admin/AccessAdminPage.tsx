import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, KeyRound, ShieldCheck, UserCheck, UsersRound, UserX, X } from "lucide-react";

import { apiFetch } from "@/lib/api";

type AuditEvent = {
  id: number;
  actor_cd_usuario: string;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown>;
  created_at: string;
};

const AUDIT_ACTION_LABEL: Record<string, string> = {
  "access.granted": "Acesso concedido",
  "access.revoked": "Acesso revogado",
  "access.local_admin_bootstrap": "Bootstrap admin (dev)",
  "access.local_faturamento_bootstrap": "Bootstrap faturamento (dev)",
  "access.local_bi_bootstrap": "Bootstrap BI (dev)",
  "access_request.approved": "Solicitação aprovada",
  "access_request.rejected": "Solicitação rejeitada",
};

type Permission = { code: string; name: string };
type Role = { slug: string; name: string; description: string | null; permissions: Permission[] };
type Domain = { id: number; slug: string; name: string; description: string | null };
type OrganizationalUnit = { id: number; code: string; name: string; unit_type: string };
type Assignment = {
  id: number;
  role_slug: string;
  role_name: string;
  domain_slug: string | null;
  domain_name: string | null;
  organizational_unit_id: number | null;
  organizational_unit_name: string | null;
  granted_at: string;
  expires_at: string | null;
};
type AccessUser = {
  cd_usuario: string;
  name: string;
  email: string | null;
  legacy_role: string;
  is_active: boolean;
  assignments: Assignment[];
};
type AccessOverview = {
  roles: Role[];
  domains: Domain[];
  organizational_units: OrganizationalUnit[];
  users: AccessUser[];
};
type AccessRequest = {
  id: number;
  cd_usuario: string;
  nome: string;
  email: string | null;
  status: string;
  review_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
};

export function AccessAdminPage() {
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState("");
  const [roleSlug, setRoleSlug] = useState("");
  const [domainSlug, setDomainSlug] = useState("");
  const [unitId, setUnitId] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});

  const overviewQuery = useQuery({
    queryKey: ["admin", "access", "overview"],
    queryFn: () => apiFetch<AccessOverview>("/admin/access/overview"),
  });
  const auditQuery = useQuery({
    queryKey: ["admin", "access", "audit-events"],
    queryFn: () => apiFetch<AuditEvent[]>("/admin/access/audit-events?limit=100"),
  });
  const pendingRequestsQuery = useQuery({
    queryKey: ["admin", "access", "requests", "pending"],
    queryFn: () => apiFetch<AccessRequest[]>("/admin/access/requests?status=pending"),
  });

  const grantMutation = useMutation({
    mutationFn: () =>
      apiFetch<Assignment>(`/admin/access/users/${encodeURIComponent(userId)}/assignments`, {
        method: "POST",
        body: JSON.stringify({
          role_slug: roleSlug,
          domain_slug: domainSlug || null,
          organizational_unit_id: unitId ? Number(unitId) : null,
        }),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "access", "overview"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "access", "audit-events"] }),
      ]);
      setRoleSlug("");
      setDomainSlug("");
      setUnitId("");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (assignmentId: number) =>
      apiFetch<void>(`/admin/access/assignments/${assignmentId}`, { method: "DELETE" }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "access", "overview"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "access", "audit-events"] }),
      ]),
  });
  const reviewRequestMutation = useMutation({
    mutationFn: ({ requestId, action }: { requestId: number; action: "approve" | "reject" }) =>
      apiFetch<AccessRequest>(`/admin/access/requests/${requestId}/${action}`, {
        method: "POST",
        body: JSON.stringify({ review_notes: reviewNotes[requestId]?.trim() || null }),
      }),
    onSuccess: async (request) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "access", "requests"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "access", "audit-events"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "access", "overview"] }),
      ]);
      setReviewNotes((current) => {
        const next = { ...current };
        delete next[request.id];
        return next;
      });
      if (request.status === "approved") setUserId(request.cd_usuario);
    },
  });

  if (overviewQuery.isLoading) {
    return <p className="p-6 text-sm text-neutral-500 dark:text-neutral-400">Carregando administração de acessos…</p>;
  }
  if (overviewQuery.isError || !overviewQuery.data) {
    return <p className="p-6 text-sm text-red-600 dark:text-red-400">Não foi possível carregar os acessos.</p>;
  }

  const data = overviewQuery.data;
  const assignmentCount = data.users.reduce((total, user) => total + user.assignments.length, 0);

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      <div>
        <div className="mb-1 flex items-center gap-2 text-bp-primary">
          <ShieldCheck className="size-5" />
          <span className="text-xs font-semibold uppercase tracking-[0.14em]">Administração</span>
        </div>
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Papéis e acessos</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          Controle quem cria, governa e visualiza indicadores em cada domínio e setor.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard icon={UsersRound} label="Usuários cadastrados" value={data.users.length} />
        <SummaryCard icon={KeyRound} label="Papéis disponíveis" value={data.roles.length} />
        <SummaryCard icon={ShieldCheck} label="Acessos ativos" value={assignmentCount} />
      </div>

      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <div className="border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Solicitações pendentes</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Primeiro acesso validado no Soul MV. Depois de aprovar, conceda ao usuário o papel e o domínio necessários.
          </p>
        </div>
        {pendingRequestsQuery.isLoading ? (
          <p className="px-5 py-6 text-sm text-neutral-500 dark:text-neutral-400">Carregando solicitações…</p>
        ) : pendingRequestsQuery.isError ? (
          <p className="px-5 py-6 text-sm text-red-600 dark:text-red-400">Não foi possível carregar as solicitações.</p>
        ) : pendingRequestsQuery.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                <tr><th className="px-5 py-3">Usuário</th><th className="px-5 py-3">Solicitado em</th><th className="px-5 py-3">Parecer</th><th className="px-5 py-3 text-right">Ações</th></tr>
              </thead>
              <tbody>
                {pendingRequestsQuery.data.map((request) => (
                  <tr key={request.id} className="border-t border-neutral-100 dark:border-neutral-800">
                    <td className="px-5 py-3">
                      <div className="font-medium text-neutral-900 dark:text-neutral-100">{request.nome}</div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">{request.cd_usuario}{request.email && ` · ${request.email}`}</div>
                    </td>
                    <td className="px-5 py-3 text-neutral-600 dark:text-neutral-300">{new Date(request.created_at).toLocaleString("pt-BR")}</td>
                    <td className="min-w-64 px-5 py-3">
                      <textarea
                        value={reviewNotes[request.id] ?? ""}
                        onChange={(event) => setReviewNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                        maxLength={400}
                        rows={2}
                        placeholder="Motivo ou orientação (opcional)"
                        className="w-full resize-y rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/15 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                      />
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-2">
                        <button type="button" disabled={reviewRequestMutation.isPending} onClick={() => reviewRequestMutation.mutate({ requestId: request.id, action: "reject" })} className="inline-flex items-center gap-1 rounded-md border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"><UserX className="size-3.5" />Rejeitar</button>
                        <button type="button" disabled={reviewRequestMutation.isPending} onClick={() => reviewRequestMutation.mutate({ requestId: request.id, action: "approve" })} className="inline-flex items-center gap-1 rounded-md bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"><UserCheck className="size-3.5" />Aprovar</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-neutral-500 dark:text-neutral-400">Nenhuma solicitação pendente.</p>
        )}
      </section>

      <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mb-4">
          <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Conceder acesso</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Sem domínio ou setor, o papel vale globalmente. Prefira sempre o menor escopo necessário.
          </p>
        </div>
        <div className="grid gap-3 lg:grid-cols-4">
          <AccessSelect label="Usuário" value={userId} onChange={setUserId}>
            <option value="">Selecione um usuário</option>
            {data.users.map((user) => (
              <option key={user.cd_usuario} value={user.cd_usuario}>
                {user.name} ({user.cd_usuario})
              </option>
            ))}
          </AccessSelect>
          <AccessSelect label="Papel" value={roleSlug} onChange={setRoleSlug}>
            <option value="">Selecione um papel</option>
            {data.roles.map((role) => (
              <option key={role.slug} value={role.slug}>{role.name}</option>
            ))}
          </AccessSelect>
          <AccessSelect label="Domínio" value={domainSlug} onChange={setDomainSlug}>
            <option value="">Todos os domínios</option>
            {data.domains.map((domain) => (
              <option key={domain.slug} value={domain.slug}>{domain.name}</option>
            ))}
          </AccessSelect>
          <AccessSelect label="Setor" value={unitId} onChange={setUnitId}>
            <option value="">Todos os setores</option>
            {data.organizational_units.map((unit) => (
              <option key={unit.id} value={unit.id}>{unit.name}</option>
            ))}
          </AccessSelect>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            disabled={!userId || !roleSlug || grantMutation.isPending}
            onClick={() => grantMutation.mutate()}
            className="rounded-md bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {grantMutation.isPending ? "Concedendo…" : "Conceder acesso"}
          </button>
          {grantMutation.isError && (
            <span className="text-sm text-red-600 dark:text-red-400">Não foi possível conceder este acesso.</span>
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <div className="border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Usuários e escopos</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            A revogação é lógica e permanece na{" "}
            <a href="#trilha-auditoria" className="underline hover:text-bp-primary">trilha de auditoria</a>.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
              <tr>
                <th className="px-5 py-3 font-semibold">Usuário</th>
                <th className="px-5 py-3 font-semibold">Situação</th>
                <th className="px-5 py-3 font-semibold">Papéis e escopos</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((user) => (
                <tr key={user.cd_usuario} className="border-t border-neutral-100 align-top dark:border-neutral-800">
                  <td className="px-5 py-4">
                    <div className="font-medium text-neutral-900 dark:text-neutral-100">{user.name}</div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">{user.cd_usuario}{user.email && ` · ${user.email}`}</div>
                  </td>
                  <td className="px-5 py-4">
                    <span className={`rounded-full px-2 py-1 text-xs font-medium ${
                      user.is_active ? "bg-bp-green-muted text-bp-green-dark" : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"
                    }`}>
                      {user.is_active ? "Ativo" : "Inativo"}
                    </span>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex flex-wrap gap-2">
                      {user.assignments.length === 0 && (
                        <span className="text-xs text-neutral-400 dark:text-neutral-500">Sem acesso granular</span>
                      )}
                      {user.assignments.map((assignment) => (
                        <span
                          key={assignment.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-bp-primary/20 bg-bp-primary-muted px-2.5 py-1 text-xs font-medium text-bp-primary"
                        >
                          {assignment.role_name}
                          <span className="font-normal opacity-70">
                            · {assignment.domain_name ?? "Global"}
                            {assignment.organizational_unit_name && ` / ${assignment.organizational_unit_name}`}
                          </span>
                          <button
                            type="button"
                            title="Revogar acesso"
                            disabled={revokeMutation.isPending}
                            onClick={() => revokeMutation.mutate(assignment.id)}
                            className="ml-0.5 rounded-full p-0.5 hover:bg-white/70 disabled:opacity-50 dark:hover:bg-white/10"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="trilha-auditoria" className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-center gap-2 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <History className="size-4 text-bp-primary" />
          <div>
            <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">Trilha de auditoria</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Concessões e revogações de acesso, mais recentes primeiro.</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
              <tr>
                <th className="px-5 py-3 font-semibold">Quando</th>
                <th className="px-5 py-3 font-semibold">Quem</th>
                <th className="px-5 py-3 font-semibold">Ação</th>
                <th className="px-5 py-3 font-semibold">Detalhes</th>
              </tr>
            </thead>
            <tbody>
              {auditQuery.isLoading && (
                <tr><td colSpan={4} className="px-5 py-6 text-center text-neutral-400 dark:text-neutral-500">Carregando trilha de auditoria…</td></tr>
              )}
              {auditQuery.data?.map((event) => (
                <tr key={event.id} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td className="px-5 py-3 text-neutral-500 dark:text-neutral-400">{new Date(event.created_at).toLocaleString("pt-BR")}</td>
                  <td className="px-5 py-3 font-medium text-neutral-900 dark:text-neutral-100">{event.actor_cd_usuario}</td>
                  <td className="px-5 py-3 text-neutral-700 dark:text-neutral-300">{AUDIT_ACTION_LABEL[event.action] ?? event.action}</td>
                  <td className="px-5 py-3 text-xs text-neutral-500 dark:text-neutral-400">
                    {event.target_type} #{event.target_id}
                    {Object.keys(event.details).length > 0 && (
                      <span className="ml-1 opacity-70">
                        · {Object.entries(event.details).map(([key, value]) => `${key}: ${value ?? "—"}`).join(", ")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {auditQuery.data?.length === 0 && (
                <tr><td colSpan={4} className="px-5 py-6 text-center text-neutral-400 dark:text-neutral-500">Nenhum evento registrado ainda.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function SummaryCard({ icon: Icon, label, value }: { icon: typeof UsersRound; label: string; value: number }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-2 flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400"><Icon className="size-4 text-bp-primary" />{label}</div>
      <div className="text-2xl font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">{value.toLocaleString("pt-BR")}</div>
    </div>
  );
}

function AccessSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-neutral-600 dark:text-neutral-400">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-normal text-neutral-900 outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/15 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
      >
        {children}
      </select>
    </label>
  );
}
