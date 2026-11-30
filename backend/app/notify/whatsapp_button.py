"""Botão "Abrir painel completo" do WhatsApp (n8n + WAHA/GOWS).

WhatsApp Web não oficial não mostra botão de URL de verdade (só a Cloud API da
Meta). O mais perto disso é mandar o link com prévia customizada
(POST /api/send/link-custom-preview do WAHA): a imagem abaixo desenha um botão
e tocar nela abre o painel.
"""

import base64
import io
import logging
import re

from PIL import Image, ImageDraw, ImageFont

logger = logging.getLogger(__name__)

_PAINEL_PREFIX = "Abrir painel completo: "
_PAINEL_TITULO = re.compile(r"^📊 \*(.+)\*$", re.MULTILINE)
_BOTAO_VERDE = (46, 107, 63)
_BOTAO_VERDE_CLARO = (74, 124, 89)


def split_panel_link(body: str) -> tuple[str, str | None, str | None]:
    """Tira a linha "Abrir painel completo: <url>" do corpo (vira botão).

    Devolve (corpo sem a linha, url, título do painel).
    """
    url = None
    linhas = []
    for linha in body.split("\n"):
        if url is None and linha.startswith(_PAINEL_PREFIX):
            url = linha[len(_PAINEL_PREFIX):].strip() or None
            continue
        linhas.append(linha)
    corpo = "\n".join(linhas).rstrip()
    match = _PAINEL_TITULO.search(corpo)
    return corpo, url, (match.group(1).strip() if match else None)


def _font(size: int, bold: bool = True):
    try:
        from matplotlib import font_manager

        path = font_manager.findfont(
            font_manager.FontProperties(family="DejaVu Sans", weight="bold" if bold else "normal"),
            fallback_to_default=True,
        )
        return ImageFont.truetype(path, size)
    except Exception:
        try:
            return ImageFont.load_default(size=size)
        except TypeError:
            return ImageFont.load_default()


def panel_button_image(subtitulo: str | None = None) -> dict:
    """Imagem de "botão" (JPEG base64) usada como prévia do link do painel —
    no WhatsApp, tocar na prévia abre o painel."""
    largura, altura = 1200, 630
    img = Image.new("RGB", (largura, altura), (245, 247, 245))
    d = ImageDraw.Draw(img)

    bx0, by0, bx1, by1 = 110, 200, largura - 110, 430
    d.rounded_rectangle((bx0 + 6, by0 + 10, bx1 + 6, by1 + 10), radius=115, fill=(210, 218, 211))
    d.rounded_rectangle((bx0, by0, bx1, by1), radius=115, fill=_BOTAO_VERDE)

    texto = "Abrir painel completo  →"
    fonte = _font(62)
    w = d.textlength(texto, font=fonte)
    d.text(((largura - w) / 2, (by0 + by1) / 2), texto, font=fonte, fill="white", anchor="lm")

    topo = "BP Data Studio"
    fonte_topo = _font(44)
    w = d.textlength(topo, font=fonte_topo)
    d.text(((largura - w) / 2, 120), topo, font=fonte_topo, fill=_BOTAO_VERDE_CLARO, anchor="lm")

    if subtitulo:
        sub = subtitulo if len(subtitulo) <= 48 else subtitulo[:47] + "…"
        fonte_sub = _font(42, bold=False)
        w = d.textlength(sub, font=fonte_sub)
        d.text(((largura - w) / 2, 515), sub, font=fonte_sub, fill=(90, 100, 92), anchor="lm")

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88, optimize=True)
    return {
        "filename": "abrir-painel.jpg",
        "mimetype": "image/jpeg",
        "data": base64.b64encode(buf.getvalue()).decode("ascii"),
    }


def panel_link(url: str, painel_titulo: str | None = None) -> dict:
    """Bloco "link" do payload do n8n. Se a imagem falhar, vai sem imagem;
    se o WAHA recusar a prévia, o n8n manda fallback_text como texto simples."""
    link = {
        "url": url,
        "title": "Abrir painel completo",
        "description": painel_titulo or "BP Data Studio",
        "text": url,
        "fallback_text": f"{_PAINEL_PREFIX}{url}",
    }
    try:
        link["image"] = panel_button_image(painel_titulo)
    except Exception:
        logger.exception("whatsapp_panel_button_failed")
    return link
