import { useEffect, useRef, useState } from "react";
import type { ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BellRing,
  Bot,
  Cable,
  ChevronDown,
  Code2,
  Database,
  FileArchive,
  FileSearch,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  X,
} from "lucide-react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "@/app/useAuth";
import { ThemeToggle } from "@/app/ThemeToggle";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { apiFetch } from "@/lib/api";

type HealthResponse = {
  postgres: { status: string };
  oracle: { status: string };
};

type Icone = ComponentType<{ className?: string }>;
type ItemMenu = { to: string; label: string; icon: Icone; domain?: string };

const NAV_ITEMS: ItemMenu[] = [
  { to: "/paineis", label: "Painéis por setor", icon: LayoutGrid, domain: "catalog" },
  { to: "/metadados", label: "Metadados", icon: Database, domain: "*" },
  { to: "/studio", label: "Studio de indicadores", icon: LayoutDashboard, domain: "*" },
  { to: "/assistente", label: "Assistente de dados", icon: Bot, domain: "*" },
  { to: "/prontuario", label: "Localização de prontuário", icon: FileSearch, domain: "prontuario" },
  { to: "/prontuario/tramites", label: "Trâmites de prontuário", icon: GitBranch, domain: "prontuario" },
];

const ROTAS_PRONTUARIO = new Set(["/prontuario", "/prontuario/tramites"]);

/** Rota ativa: "/prontuario" só na própria página (não em /prontuario/tramites). */
function rotaAtiva(pathname: string, to: string): boolean {
  if (to === "/prontuario") return pathname === "/prontuario";
  return pathname === to || pathname.startsWith(to + "/");
}

function classeTopo(isActive: boolean) {
  return `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors ${
    isActive
      ? "bg-bp-primary-muted text-bp-primary shadow-[inset_0_-2px_0_#1a707e] dark:shadow-[inset_0_-2px_0_var(--color-bp-primary)]"
      : "text-neutral-600 hover:bg-bp-green-muted hover:text-bp-green-dark dark:text-neutral-400"
  }`;
}

function classeGaveta(isActive: boolean) {
  return `flex items-center gap-2 rounded-md px-3 py-2 font-medium ${
    isActive
      ? "bg-bp-primary-muted text-bp-primary shadow-[inset_3px_0_0_#1a707e] dark:shadow-[inset_3px_0_0_var(--color-bp-primary)]"
      : "text-neutral-600 hover:bg-bp-green-muted hover:text-bp-green-dark dark:text-neutral-400"
  }`;
}

function LinkTopo({ item }: { item: ItemMenu }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === "/prontuario"} className={({ isActive }) => classeTopo(isActive)}>
      <Icon className="size-4 shrink-0" />
      <span>{item.label}</span>
    </NavLink>
  );
}

/** Menu suspenso do topo (Prontuário, Administração): abre no clique, fecha fora/Esc/ao navegar. */
function MenuSuspenso({ rotulo, icon: Icon, itens, alinharDireita = false }: { rotulo: string; icon: Icone; itens: ItemMenu[]; alinharDireita?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const ativo = itens.some((item) => rotaAtiva(pathname, item.to));

  useEffect(() => {
    setAberto(false);
  }, [pathname]);

  useEffect(() => {
    if (!aberto) return;
    const aoClicarFora = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setAberto(false);
    };
    const aoTeclar = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAberto(false);
    };
    document.addEventListener("mousedown", aoClicarFora);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("mousedown", aoClicarFora);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [aberto]);

  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" aria-haspopup="menu" aria-expanded={aberto} onClick={() => setAberto((atual) => !atual)} className={classeTopo(ativo)}>
        <Icon className="size-4 shrink-0" />
        <span>{rotulo}</span>
        <ChevronDown className={`size-3.5 shrink-0 transition-transform ${aberto ? "rotate-180" : ""}`} />
      </button>
      {aberto && (
        <div
          role="menu"
          className={`absolute top-full z-50 mt-1.5 min-w-60 rounded-lg border border-neutral-200 bg-white p-1.5 text-sm shadow-lg dark:border-neutral-800 dark:bg-neutral-900 ${alinharDireita ? "right-0" : "left-0"}`}
        >
          {itens.map((item) => {
            const ItemIcon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/prontuario"}
                role="menuitem"
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-md px-3 py-2 font-medium ${
                    isActive ? "bg-bp-primary-muted text-bp-primary" : "text-neutral-600 hover:bg-bp-green-muted hover:text-bp-green-dark dark:text-neutral-300"
                  }`
                }
              >
                <ItemIcon className="size-4 shrink-0" />
                {item.label}
              </NavLink>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LinkGaveta({ item, onNavigate }: { item: ItemMenu; onNavigate: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === "/prontuario"} onClick={onNavigate} className={({ isActive }) => classeGaveta(isActive)}>
      <Icon className="size-4 shrink-0" />
      <span>{item.label}</span>
    </NavLink>
  );
}

/**
 * Casca do app: menu no topo (no lugar da barra lateral). Itens principais ficam
 * direto na barra; Prontuário e Administração viram menus suspensos. No celular o
 * botão ☰ abre a gaveta com tudo.
 */
export function Layout() {
  const { usuario, sair } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["health"],
    queryFn: () => apiFetch<HealthResponse>("/health"),
    // Status só aparece para admin no cabeçalho — os demais não precisam consultar.
    enabled: usuario?.role === "admin",
    refetchInterval: 60_000,
  });

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const allowedDomains = new Set(usuario?.domains ?? []);
  const assignedRoles = new Set(usuario?.roles ?? []);
  const isAdmin = usuario?.role === "admin";
  const canUseStudio = isAdmin || assignedRoles.has("creator") || assignedRoles.has("governance");
  const canUseGovernance = isAdmin || assignedRoles.has("governance");
  const canUseConsultas = isAdmin || assignedRoles.has("developer") || assignedRoles.has("governance");
  const visibleItems = NAV_ITEMS.filter(({ to, domain }) => {
    if (to === "/catalogo") return true;
    if (to === "/paineis") return isAdmin || allowedDomains.size > 0 || Boolean(usuario?.paineis_liberados);
    if (to === "/studio" || to === "/metadados") return canUseStudio;
    if (to === "/assistente") return isAdmin || allowedDomains.size > 0;
    return usuario?.role === "admin" || allowedDomains.has("*") || allowedDomains.has(domain ?? "");
  });
  const principais = visibleItems.filter((item) => !ROTAS_PRONTUARIO.has(item.to));
  const prontuario = visibleItems.filter((item) => ROTAS_PRONTUARIO.has(item.to));

  const adminItems: ItemMenu[] = [
    ...(isAdmin ? [{ to: "/admin/usuarios", label: "Cadastro de usuários", icon: UserCog }] : []),
    ...(isAdmin ? [{ to: "/admin/accessos", label: "Papéis e acessos", icon: ShieldCheck }] : []),
    ...(isAdmin ? [{ to: "/admin/automacoes", label: "Automações e alertas", icon: BellRing }] : []),
    ...(isAdmin ? [{ to: "/admin/fila-indicadores", label: "Fila de indicadores", icon: ListChecks }] : []),
    ...(canUseGovernance ? [{ to: "/admin/governanca", label: "Governança de dados", icon: ShieldAlert }] : []),
    ...(canUseConsultas ? [{ to: "/admin/conexoes", label: "Conexões de dados", icon: Cable }] : []),
    ...(canUseConsultas ? [{ to: "/admin/consultas", label: "Consultas SQL", icon: Code2 }] : []),
    ...(canUseConsultas ? [{ to: "/admin/weknow", label: "Importar weKnow", icon: FileArchive }] : []),
  ];
  const fecharMenu = () => setMenuOpen(false);

  return (
    <div className="flex h-screen min-w-0 flex-col bg-bp-cream text-neutral-900 dark:text-neutral-100">
      <header className="relative z-40 flex h-14 shrink-0 items-center gap-3 border-b border-neutral-200 bg-white/95 px-3 shadow-sm dark:border-neutral-800 dark:bg-neutral-900/95 sm:px-5">
        <button type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(true)} className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 lg:hidden">
          <Menu className="size-5" />
        </button>
        <Link to="/" title="Beneficente Portuguesa do Pará · Crie, organize e publique indicadores governados." className="flex h-10 shrink-0 items-center">
          <img src="/bp-logo.png" alt="Beneficente Portuguesa do Pará" className="h-full w-auto max-w-40 object-contain object-left" />
        </Link>

        <nav aria-label="Menu principal" className="hidden min-w-0 flex-1 items-center gap-1 lg:flex">
          {principais.map((item) => (
            <LinkTopo key={item.to} item={item} />
          ))}
          {prontuario.length === 1 && <LinkTopo item={prontuario[0]} />}
          {prontuario.length > 1 && <MenuSuspenso rotulo="Prontuário" icon={FileSearch} itens={prontuario} />}
          {adminItems.length > 0 && <MenuSuspenso rotulo="Administração" icon={ShieldCheck} itens={adminItems} />}
        </nav>
        <span className="flex-1 lg:hidden" />

        <div className="flex shrink-0 items-center gap-3 text-sm">
          {isAdmin && (
            <div className="hidden items-center gap-2 text-neutral-500 dark:text-neutral-400 2xl:flex">
              <Activity className="size-4" />
              {isLoading && <span>verificando conexão…</span>}
              {isError && <span className="text-red-600 dark:text-red-400">erro ao consultar /health</span>}
              {data && (
                <span>
                  postgres: {data.postgres.status} · oracle: {data.oracle.status}
                </span>
              )}
            </div>
          )}
          <ThemeToggle />
          {usuario && (
            <div className="flex items-center gap-3 border-l border-neutral-200 pl-3 dark:border-neutral-800">
              <NotificationBell />
              <span className="hidden max-w-56 truncate text-neutral-700 dark:text-neutral-300 xl:inline" title={`${usuario.nome} (${usuario.role})`}>
                {usuario.nome} <span className="text-neutral-400 dark:text-neutral-500">({usuario.role})</span>
              </span>
              <Link
                to={usuario.origem === "studio" ? "/conta/senha" : "/conta/seguranca"}
                className="flex items-center gap-1 text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                title={usuario.origem === "studio" ? "Alterar senha" : "Segurança da conta"}
              >
                <KeyRound className="size-4" />
              </Link>
              <button onClick={sair} className="flex items-center gap-1 text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100" title="Sair">
                <LogOut className="size-4" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Celular/tablet: gaveta com todos os itens. */}
      {menuOpen && <button type="button" aria-label="Fechar menu" onClick={fecharMenu} className="fixed inset-0 z-40 bg-black/50 lg:hidden" />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 overflow-y-auto border-r border-neutral-200 bg-white p-4 shadow-xl transition-transform duration-200 dark:border-neutral-800 dark:bg-neutral-900 lg:hidden ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-5 flex h-14 items-center justify-between border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <img src="/bp-logo.png" alt="Beneficente Portuguesa do Pará" className="h-full w-auto object-contain object-left" />
          <button type="button" aria-label="Fechar menu" onClick={fecharMenu} className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">
            <X className="size-5" />
          </button>
        </div>
        <nav className="flex flex-col gap-1 text-sm">
          {visibleItems.map((item) => (
            <LinkGaveta key={item.to} item={item} onNavigate={fecharMenu} />
          ))}
        </nav>
        <div className="mt-4 px-3 text-xs text-neutral-400 dark:text-neutral-500">Crie, organize e publique indicadores governados.</div>
        {adminItems.length > 0 && (
          <div className="mt-6 flex flex-col gap-1 border-t border-neutral-100 pt-4 text-sm dark:border-neutral-800">
            <div className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-400 dark:text-neutral-500">Administração</div>
            {adminItems.map((item) => (
              <LinkGaveta key={item.to} item={item} onNavigate={fecharMenu} />
            ))}
          </div>
        )}
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
        <Outlet />
      </main>
    </div>
  );
}
