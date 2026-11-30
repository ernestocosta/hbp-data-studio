/**
 * `crypto.randomUUID()` só existe em "contextos seguros" do navegador
 * (https:// ou http://localhost). Em produção o hospital acessa por
 * http://<ip-do-servidor>:8080 — HTTP simples, IP direto — e nesse caso
 * `crypto.randomUUID` nem existe (`typeof crypto.randomUUID === "undefined"`),
 * o que derrubava a tela inteira com "TypeError: crypto.randomUUID is not
 * a function" ao salvar um indicador no Studio.
 *
 * Esses IDs são só chaves de UI (key de tile, id local de item de lista)
 * e nunca vão pro banco como identificador real — não precisam da garantia
 * criptográfica do randomUUID, só precisam ser únicos o suficiente na sessão.
 */
export function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}