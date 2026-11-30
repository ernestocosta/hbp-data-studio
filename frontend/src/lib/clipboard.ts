/**
 * Copia texto para a área de transferência. Resolve `true` se copiou.
 *
 * `navigator.clipboard` só existe em contexto seguro (HTTPS ou localhost); acessando pelo IP
 * da rede interna (http://172.28.…) ele fica `undefined`. Nesse caso cai no método antigo:
 * um <textarea> fora da tela + `document.execCommand("copy")`, que ainda funciona em HTTP.
 */
export async function copiarTexto(texto: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      // Permissão negada: tenta o método antigo abaixo.
    }
  }
  const area = document.createElement("textarea");
  area.value = texto;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-9999px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, texto.length);
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(area);
  }
}
