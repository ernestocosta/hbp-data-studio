import { invalidarSessao, lerSessao } from "@/lib/auth";

const BASE_URL = "/api/v1";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** "detail" do FastAPI: texto, ou lista de erros de validação (422 do Pydantic) — antes
 * a lista aparecia na tela como "[object Object],[object Object]". */
function formatarDetalhe(detail: unknown): string | undefined {
  if (typeof detail === "string") return detail;
  if (!Array.isArray(detail)) return undefined;
  return detail
    .map((item) => {
      if (item && typeof item === "object" && "msg" in item) {
        const erro = item as { msg?: unknown; loc?: unknown };
        const local = Array.isArray(erro.loc) ? erro.loc.filter((parte) => parte !== "body").join(" › ") : "";
        return local ? `${local}: ${String(erro.msg)}` : String(erro.msg);
      }
      return String(item);
    })
    .join(" | ");
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const sessao = lerSessao();
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(sessao ? { Authorization: `Bearer ${sessao.token}` } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = (await response.json()) as { detail?: unknown };
      message = formatarDetalhe(body.detail) ?? message;
    } catch {
      // corpo não é JSON — mantém statusText
    }
    if (response.status === 401) {
      invalidarSessao();
    }
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

/** Nome do arquivo do Content-Disposition (prefere filename*, que leva acento). */
function nomeDoAnexo(cabecalho: string | null): string | null {
  if (!cabecalho) return null;
  const estendido = /filename\*=UTF-8''([^;]+)/i.exec(cabecalho);
  if (estendido) {
    try {
      return decodeURIComponent(estendido[1].trim());
    } catch {
      // cai no filename simples
    }
  }
  const simples = /filename="?([^";]+)"?/i.exec(cabecalho);
  return simples ? simples[1].trim() : null;
}

/** POST que devolve um arquivo (ex.: Excel do visual) e dispara o download no navegador. */
export async function apiBaixar(path: string, body: unknown, nomePadrao: string): Promise<void> {
  const sessao = lerSessao();
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(sessao ? { Authorization: `Bearer ${sessao.token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let message = response.statusText;
    try {
      const corpo = (await response.json()) as { detail?: unknown };
      message = formatarDetalhe(corpo.detail) ?? message;
    } catch {
      // corpo não é JSON
    }
    if (response.status === 401) invalidarSessao();
    throw new ApiError(response.status, message);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeDoAnexo(response.headers.get("Content-Disposition")) ?? nomePadrao;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
