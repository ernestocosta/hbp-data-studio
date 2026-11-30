import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { AuthProvider } from "@/app/AuthProvider";
import { useAuth } from "@/app/useAuth";
import { Layout } from "@/app/Layout";
import { ThemeProvider } from "@/app/ThemeProvider";
import { useTheme } from "@/app/useTheme";
import { AccessAdminPage } from "@/features/admin/AccessAdminPage";
import { UsuariosPage } from "@/features/admin/usuarios/UsuariosPage";
import { AIChatPage } from "@/features/ai";
import { AutomationsPage } from "@/features/automations/AutomationsPage";
import { LoginPage } from "@/features/auth/LoginPage";
import { SecuritySettingsPage } from "@/features/auth/SecuritySettingsPage";
import { TrocarSenhaPage } from "@/features/auth/TrocarSenhaPage";
import { FaturamentoPage } from "@/features/faturamento/FaturamentoPage";
import { FilaIndicadoresPage } from "@/features/fila/FilaIndicadoresPage";
import { CatalogPage } from "@/features/catalog/CatalogPage";
import { ConexoesPage } from "@/features/conexoes/ConexoesPage";
import { MetadadosPage } from "@/features/metadados/MetadadosPage";
import { GovernanceOverviewPage } from "@/features/governance/GovernanceOverviewPage";
import { QueriesAdminPage } from "@/features/admin/queries/QueriesAdminPage";
import { PaineisPage } from "@/features/paineis/PaineisPage";
import { PainelViewPage } from "@/features/paineis/PainelViewPage";
import { ProntuarioPage } from "@/features/prontuario/ProntuarioPage";
import { TramitesPage } from "@/features/prontuario/TramitesPage";
import { PublicDashboardPage } from "@/features/public/PublicDashboardPage";
import { StudioPage } from "@/features/studio";
import { WeknowImportPage } from "@/features/weknow/WeknowImportPage";
import { ApiError } from "@/lib/api";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          return false;
        }
        return failureCount < 2;
      },
    },
  },
});

function AuthenticatedRoutes({ usuario }: { usuario: NonNullable<ReturnType<typeof useAuth>["usuario"]> }) {
  const { refrescarUsuario } = useAuth();
  if (usuario.pending) {
    return (
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/acesso-pendente" replace />} />
          <Route path="acesso-pendente" element={<PendingAccessPage onRefresh={refrescarUsuario} />} />
          <Route path="conta/seguranca" element={<SecuritySettingsPage />} />
          <Route path="*" element={<Navigate to="/acesso-pendente" replace />} />
        </Route>
      </Routes>
    );
  }
  if (usuario.trocar_senha) {
    return (
      <Routes>
        <Route element={<Layout />}>
          <Route path="*" element={<TrocarSenhaPage obrigatoria />} />
        </Route>
      </Routes>
    );
  }
  const hasGlobalAccess = usuario.role === "admin" || usuario.domains?.includes("*");
  const hasFaturamento = hasGlobalAccess || usuario.domains?.includes("faturamento");
  const hasProntuario = hasGlobalAccess || usuario.domains?.includes("prontuario");
  const canUseStudio = usuario.role === "admin" || usuario.roles?.some((role) => role === "creator" || role === "governance");
  const canUseGovernance = usuario.role === "admin" || usuario.roles?.includes("governance");
  const canUseConsultas =
    usuario.role === "admin" || usuario.roles?.some((role) => role === "developer" || role === "governance");
  const hasCatalogAccess = usuario.role === "admin" || Boolean(usuario.domains?.length) || Boolean(usuario.paineis_liberados);
  const initialRoute = canUseStudio ? "/studio" : hasGlobalAccess || usuario.paineis_liberados ? "/paineis" : hasFaturamento ? "/faturamento" : hasProntuario ? "/prontuario" : hasCatalogAccess ? "/catalogo" : "/sem-acesso";

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to={initialRoute} replace />} />
        <Route path="catalogo" element={<CatalogPage />} />
          <Route path="metadados" element={canUseStudio ? <MetadadosPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="paineis" element={hasCatalogAccess ? <PaineisPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="paineis/:id" element={hasCatalogAccess ? <PainelViewPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="studio" element={canUseStudio ? <StudioPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="assistente" element={hasCatalogAccess ? <AIChatPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="faturamento" element={hasFaturamento ? <FaturamentoPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="prontuario" element={hasProntuario ? <ProntuarioPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="prontuario/tramites" element={hasProntuario ? <TramitesPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="admin/accessos" element={usuario.role === "admin" ? <AccessAdminPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="admin/usuarios" element={usuario.role === "admin" ? <UsuariosPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="admin/automacoes" element={usuario.role === "admin" ? <AutomationsPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="admin/fila-indicadores" element={usuario.role === "admin" ? <FilaIndicadoresPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="admin/governanca" element={canUseGovernance ? <GovernanceOverviewPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="admin/consultas" element={canUseConsultas ? <QueriesAdminPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="admin/conexoes" element={canUseConsultas ? <ConexoesPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="admin/weknow" element={canUseConsultas ? <WeknowImportPage /> : <Navigate to={initialRoute} replace />} />
        <Route path="conta/seguranca" element={<SecuritySettingsPage />} />
        <Route path="conta/senha" element={<TrocarSenhaPage />} />
        <Route path="sem-acesso" element={<div className="p-8"><h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Acesso ainda não configurado</h1><p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">Solicite ao administrador a liberação das pastas e painéis que você precisa ver.</p></div>} />
        <Route path="*" element={<Navigate to={initialRoute} replace />} />
      </Route>
    </Routes>
  );
}

function PendingAccessPage({ onRefresh }: { onRefresh: () => Promise<void> }) {
  return (
    <div className="grid min-h-full place-items-center p-8">
      <section className="max-w-lg rounded-xl border border-amber-200 bg-white p-6 text-center shadow-sm dark:border-amber-900 dark:bg-neutral-900">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Acesso aguardando aprovação</h1>
        <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
          Seu usuário do Soul MV foi validado. Um administrador ainda precisa aprovar o acesso à plataforma e conceder os domínios necessários.
        </p>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="mt-5 rounded-md bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
        >
          Verificar novamente
        </button>
      </section>
    </div>
  );
}

function ToasterComTema() {
  const { resolvedTheme } = useTheme();
  return <Toaster richColors position="top-right" theme={resolvedTheme} />;
}

function AppRoutes() {
  const { usuario } = useAuth();

  return (
    <Routes>
      {/* Fora do portão de login: link só-leitura pra quem não tem (e não precisa
          ter) conta no sistema — ver botão "Compartilhar" em Meus dashboards. */}
      <Route path="painel-publico/:token" element={<PublicDashboardPage />} />
      <Route path="*" element={usuario ? <AuthenticatedRoutes usuario={usuario} /> : <LoginPage />} />
    </Routes>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <AppRoutes />
            <ToasterComTema />
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}