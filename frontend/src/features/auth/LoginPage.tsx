import { useState, type FormEvent, type ReactNode } from "react";
import { BarChart3, Eye, EyeOff, Loader2, Lock, LogIn, Monitor, ShieldCheck, User } from "lucide-react";

import { useAuth } from "@/app/useAuth";

const LEMBRAR_KEY = "bp.login.usuario";

function lerUsuarioLembrado(): string {
  try {
    return window.localStorage.getItem(LEMBRAR_KEY) ?? "";
  } catch {
    return "";
  }
}

function guardarUsuario(usuario: string | null) {
  try {
    if (usuario) window.localStorage.setItem(LEMBRAR_KEY, usuario);
    else window.localStorage.removeItem(LEMBRAR_KEY);
  } catch {
    /* sem armazenamento: só não lembra o usuário */
  }
}

/**
 * Login da Interface BI (sempre escuro, como a arte da BP): à esquerda a chamada
 * institucional sobre a foto da fachada; à direita o cartão de acesso com o mesmo
 * usuário/senha do Soul MV, 2º fator quando a conta tem MFA e "Lembrar meu usuário"
 * (só o nome de usuário fica no navegador — senha nunca).
 */
export function LoginPage() {
  const { entrar, confirmarMfa } = useAuth();
  const [usuario, setUsuario] = useState(lerUsuarioLembrado);
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [lembrar, setLembrar] = useState(() => lerUsuarioLembrado() !== "");
  const [codigo, setCodigo] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function onSubmitCredenciais(event: FormEvent) {
    event.preventDefault();
    setErro(null);
    setCarregando(true);
    guardarUsuario(lembrar ? usuario.trim() : null);
    try {
      const resultado = await entrar(usuario, senha);
      if (resultado.mfaRequired) {
        setMfaToken(resultado.mfaToken);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao entrar.");
    } finally {
      setCarregando(false);
    }
  }

  async function onSubmitCodigo(event: FormEvent) {
    event.preventDefault();
    if (!mfaToken) return;
    setErro(null);
    setCarregando(true);
    try {
      await confirmarMfa(mfaToken, codigo);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Código inválido.");
    } finally {
      setCarregando(false);
    }
  }

  const campo =
    "w-full rounded-lg border border-white/10 bg-white/[0.04] py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-neutral-500 outline-none transition focus:border-[#2fc6c9]/70 focus:bg-white/[0.06] focus:ring-2 focus:ring-[#2fc6c9]/20";

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#050d0f] text-white">
      {/* Foto institucional decorativa; o formulário mantém seu próprio fundo. */}
      <img
        aria-hidden
        alt=""
        src="/bp-fachada-login.webp"
        fetchPriority="high"
        decoding="async"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[60%_center] lg:object-[center_65%]"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(5,13,15,0.86)_0%,rgba(5,13,15,0.60)_35%,rgba(5,13,15,0.26)_62%,rgba(5,13,15,0.48)_100%)]" />
      {/* Linhas curvas sutis. */}
      <svg aria-hidden className="pointer-events-none absolute inset-0 size-full opacity-40" preserveAspectRatio="none" viewBox="0 0 1000 600">
        <path d="M380 600 C 520 470, 640 420, 1000 300" fill="none" stroke="#1d8f8f" strokeWidth="1" />
        <path d="M430 600 C 600 500, 760 470, 1000 420" fill="none" stroke="#1d8f8f" strokeOpacity="0.5" strokeWidth="1" />
      </svg>
      {/* Barras de gráfico ao fundo (canto direito). */}
      <div aria-hidden className="pointer-events-none absolute bottom-0 right-0 hidden items-end gap-3 pr-2 opacity-[0.12] lg:flex">
        {[90, 150, 230, 300, 390].map((altura) => (
          <span key={altura} className="w-7 rounded-t bg-[#2fc6c9]" style={{ height: altura }} />
        ))}
      </div>

      <div className="relative mx-auto grid min-h-screen max-w-7xl items-center gap-10 px-6 py-10 lg:grid-cols-[1fr_440px] lg:px-16">
        {/* Lado institucional. */}
        <section className="hidden flex-col justify-between self-stretch py-6 lg:flex">
          <div className="mt-[8vh] max-w-xl">
            <p className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.3em] text-[#2fc6c9]">
              <span className="h-px w-8 bg-[#2fc6c9]" /> Hospital
            </p>
            <img src="/bp-logo-branca.png" alt="Beneficente Portuguesa do Pará" className="mt-5 h-20 w-auto object-contain object-left" />
            <h1 className="mt-10 text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">
              Dados que apoiam
              <br />
              <span className="bg-gradient-to-r from-[#3fdc7c] to-[#2fc6c9] bg-clip-text text-transparent">melhores decisões</span>
            </h1>
            <p className="mt-5 max-w-md text-base leading-relaxed text-neutral-300">
              Acesse a Interface BI e acompanhe indicadores, resultados e informações em tempo real.
            </p>
            <div className="mt-10 grid max-w-md grid-cols-3 gap-6">
              <Destaque icone={<BarChart3 className="size-5" />} texto={<>Indicadores<br />em tempo real</>} />
              <Destaque icone={<Monitor className="size-5" />} texto={<>Informações<br />confiáveis</>} />
              <Destaque icone={<ShieldCheck className="size-5" />} texto={<>Apoio à<br />gestão hospitalar</>} />
            </div>
          </div>
          <div className="mt-12">
            <span className="block h-px w-8 bg-[#2fc6c9]" />
            <p className="mt-3 text-[10px] font-medium uppercase leading-5 tracking-[0.3em] text-neutral-400">
              Beneficente Portuguesa do Pará
              <br />
              Tecnologia da Informação
            </p>
          </div>
        </section>

        {/* Cartão de acesso. */}
        <form
          onSubmit={mfaToken ? onSubmitCodigo : onSubmitCredenciais}
          className="relative mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-[#2fc6c9]/35 bg-[#0a1618]/80 p-8 shadow-[0_0_0_1px_rgba(47,198,201,0.05),0_30px_80px_rgba(0,0,0,0.55),0_0_60px_rgba(47,198,201,0.08)] backdrop-blur-xl sm:p-10"
        >
          <svg aria-hidden className="pointer-events-none absolute right-0 top-0 h-40 w-64 opacity-70" viewBox="0 0 256 160" fill="none">
            <path d="M40 0 C 150 10, 170 80, 256 120" stroke="#2fc6c9" strokeOpacity="0.45" strokeWidth="1.2" />
          </svg>

          <div className="relative mb-7 flex flex-col items-center">
            <img src="/bp-logo-branca.png" alt="Beneficente Portuguesa do Pará" className="h-16 w-auto object-contain" />
            <p className="mt-5 text-xs font-semibold uppercase tracking-[0.3em] text-[#2fc6c9]">Interface BI</p>
            <span className="mt-2 h-0.5 w-8 rounded-full bg-[#2fc6c9]" />
          </div>

          {!mfaToken ? (
            <>
              <p className="mb-6 text-sm text-neutral-300">Entre com o mesmo usuário e senha do Soul MV.</p>

              <label className="mb-1.5 block text-sm font-semibold text-white" htmlFor="usuario">
                Usuário
              </label>
              <div className="relative mb-5">
                <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
                <input
                  id="usuario"
                  className={campo}
                  placeholder="Digite seu usuário"
                  autoComplete="username"
                  value={usuario}
                  onChange={(e) => setUsuario(e.target.value)}
                  autoFocus={!usuario}
                  required
                />
              </div>

              <label className="mb-1.5 block text-sm font-semibold text-white" htmlFor="senha">
                Senha
              </label>
              <div className="relative mb-4">
                <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
                <input
                  id="senha"
                  type={mostrarSenha ? "text" : "password"}
                  className={campo + " pr-11"}
                  placeholder="Digite sua senha"
                  autoComplete="current-password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  autoFocus={Boolean(usuario)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setMostrarSenha((atual) => !atual)}
                  aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
                  title={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-neutral-400 hover:text-white"
                >
                  {mostrarSenha ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                </button>
              </div>

              <label className="mb-6 flex w-fit cursor-pointer items-center gap-2 text-sm text-neutral-300">
                <input
                  type="checkbox"
                  checked={lembrar}
                  onChange={(e) => setLembrar(e.target.checked)}
                  className="size-4 cursor-pointer appearance-none rounded border border-white/25 bg-transparent transition checked:border-[#2fc6c9] checked:bg-[#2fc6c9] checked:shadow-[inset_0_0_0_3px_#0a1618]"
                />
                Lembrar meu usuário
              </label>
            </>
          ) : (
            <>
              <p className="mb-6 text-sm text-neutral-300">Digite o código de 6 dígitos do seu aplicativo autenticador.</p>
              <label className="mb-1.5 block text-sm font-semibold text-white" htmlFor="codigo">
                Código de verificação
              </label>
              <input
                id="codigo"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                className="mb-4 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 text-center text-lg tracking-[0.4em] text-white outline-none focus:border-[#2fc6c9]/70 focus:ring-2 focus:ring-[#2fc6c9]/20"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
                autoFocus
                required
              />
              <button
                type="button"
                onClick={() => {
                  setMfaToken(null);
                  setCodigo("");
                  setErro(null);
                }}
                className="mb-5 text-xs font-medium text-neutral-400 hover:text-white hover:underline"
              >
                ← voltar
              </button>
            </>
          )}

          {erro && <p className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{erro}</p>}

          <button
            type="submit"
            disabled={carregando || (mfaToken !== null && codigo.length !== 6)}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#2bb8c2] to-[#137a86] px-4 py-3 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(43,184,194,0.25)] transition hover:brightness-110 active:translate-y-px disabled:opacity-60"
          >
            {carregando ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
            {mfaToken ? "Verificar código" : "Entrar"}
          </button>

          <div className="mt-7 flex items-center justify-center gap-2 border-t border-white/10 pt-5 text-xs text-neutral-400">
            <Lock className="size-3.5" /> Acesso restrito aos usuários autorizados.
          </div>
          {/* Assinatura de quem desenvolveu o sistema. */}
          <div className="mt-5 flex flex-col items-center gap-2">
            <span className="text-[10px] font-medium uppercase tracking-[0.3em] text-neutral-500">Desenvolvido por</span>
            <span className="rounded-lg bg-white px-3 py-1.5 shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
              <img src="/controldesk-logo.png" alt="Control Desk — Tecnologia e Inovação" className="h-8 w-auto object-contain" />
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}

function Destaque({ icone, texto }: { icone: ReactNode; texto: ReactNode }) {
  return (
    <div>
      <span className="grid size-11 place-items-center rounded-lg border border-[#2fc6c9]/25 bg-[#2fc6c9]/10 text-[#3fdc7c]">{icone}</span>
      <p className="mt-3 text-sm leading-snug text-neutral-200">{texto}</p>
    </div>
  );
}
