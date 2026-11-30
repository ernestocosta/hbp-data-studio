export type Usuario = {
  cd_usuario: string;
  nome: string;
  email: string | null;
  role: string;
  domains: string[];
  roles: string[];
  mfa_enabled?: boolean;
  pending?: boolean;
  /** Conta do Cadastro de usuários com pasta/painel liberado (ou acesso irrestrito). */
  paineis_liberados?: boolean;
  /** O admin pediu troca de senha no próximo acesso. */
  trocar_senha?: boolean;
  /** "studio" (Cadastro de usuários), "soulmv" ou "local". */
  origem?: string;
};

export type Sessao = {
  token: string;
  usuario: Usuario;
};

const STORAGE_KEY = "interface-bi-bp:sessao";
export const AUTH_INVALID_EVENT = "interface-bi-bp:auth-invalid";

function tokenAindaValido(token: string): boolean {
  try {
    const partes = token.split(".");
    if (partes.length !== 3) return false;

    const payloadBase64 = partes[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(payloadBase64)) as { exp?: unknown };
    return typeof payload.exp === "number" && payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

function sessaoValida(valor: unknown): valor is Sessao {
  if (!valor || typeof valor !== "object") return false;

  const sessao = valor as Partial<Sessao>;
  const usuario = sessao.usuario as Partial<Usuario> | undefined;
  return (
    typeof sessao.token === "string" &&
    tokenAindaValido(sessao.token) &&
    !!usuario &&
    typeof usuario.cd_usuario === "string" &&
    typeof usuario.nome === "string" &&
    typeof usuario.role === "string"
  );
}

export function salvarSessao(sessao: Sessao) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sessao));
}

export function lerSessao(): Sessao | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const sessao = JSON.parse(raw) as unknown;
    if (sessaoValida(sessao)) return sessao;

    limparSessao();
    return null;
  } catch {
    limparSessao();
    return null;
  }
}

export function limparSessao() {
  localStorage.removeItem(STORAGE_KEY);
}

export function invalidarSessao() {
  limparSessao();
  window.dispatchEvent(new Event(AUTH_INVALID_EVENT));
}
