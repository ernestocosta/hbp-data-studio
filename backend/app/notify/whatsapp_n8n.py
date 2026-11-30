import base64
import io
import logging

import httpx
from PIL import Image

from app.core.config import get_settings
from app.notify.base import InlineImage, NotificationMessage, NotificationResult
from app.notify.whatsapp import WhatsAppNotifier
from app.notify.whatsapp_button import panel_link, split_panel_link

logger = logging.getLogger(__name__)

# WhatsApp comprime tudo pra JPEG; mandar JPEG já pronto evita PNG pesado e
# a conversão do lado do WAHA (que não existe pra imagem).
_MAX_IMAGES = 4
_MAX_WIDTH = 1280
_JPEG_QUALITY = 85
# Envio de mídia é bem mais lento que texto (upload + 1 chamada por imagem).
_MEDIA_TIMEOUT_SECONDS = 90


def to_whatsapp_image(image: InlineImage, index: int) -> dict:
    """PNG do painel -> JPEG em base64 no formato que o workflow do n8n espera."""
    with Image.open(io.BytesIO(image.data)) as im:
        if im.mode in ("RGBA", "LA", "P"):
            rgba = im.convert("RGBA")
            fundo = Image.new("RGB", rgba.size, "white")
            fundo.paste(rgba, mask=rgba.split()[-1])
            rgb = fundo
        else:
            rgb = im.convert("RGB")
        if rgb.width > _MAX_WIDTH:
            altura = round(rgb.height * _MAX_WIDTH / rgb.width)
            rgb = rgb.resize((_MAX_WIDTH, altura), Image.LANCZOS)
        buf = io.BytesIO()
        rgb.save(buf, format="JPEG", quality=_JPEG_QUALITY, optimize=True)
    return {
        "filename": f"{image.cid or f'grafico-{index + 1}'}.jpg",
        "mimetype": "image/jpeg",
        "data": base64.b64encode(buf.getvalue()).decode("ascii"),
        "caption": image.title or image.alt or "",
    }


class N8nWhatsAppNotifier:
    """WhatsApp via webhook do n8n, que repassa pro WAHA (engine GOWS).

    Um POST por destinatário com {number, text, images}: o workflow manda o
    texto e depois um sendImage por gráfico (legenda = título do gráfico) e
    responde com o resultado consolidado (nó "Respond to Webhook"), então o
    histórico registra enviado/falhou de verdade por número.
    """

    provider = "n8n_evolution"
    simulates_when_unconfigured = True

    @property
    def configured(self) -> bool:
        settings = get_settings()
        return bool(settings.n8n_whatsapp_webhook_url and settings.n8n_whatsapp_token)

    def send(self, message: NotificationMessage) -> NotificationResult:
        number = WhatsAppNotifier.normalize_recipient(message.recipient)
        if number is None:
            return NotificationResult(
                ok=False, detail="Telefone do destinatário inválido (use 55 + DDD + número)"
            )

        metadata = message.metadata or {}
        if metadata.get("delivery_mode") == "template":
            # Template aprovado é conceito da Meta; o WAHA só manda texto livre.
            return NotificationResult(
                ok=False,
                detail="Modo template Meta não existe no n8n/WAHA — use texto livre",
            )

        if not self.configured:
            return NotificationResult(
                ok=True,
                dry_run=True,
                detail="dry-run: n8n não configurado, envio de WhatsApp simulado",
            )

        settings = get_settings()
        # A linha "Abrir painel completo: <url>" sai do texto e vira o botão
        # (prévia de link customizada), que o n8n manda depois dos gráficos.
        corpo, painel_url, painel_titulo = split_panel_link(message.body)
        text = f"*{message.title}*\n{corpo}".strip()
        images = self._images(message)
        payload: dict = {"number": number, "text": text}
        timeout = settings.n8n_whatsapp_timeout_seconds
        if images:
            payload["images"] = images
            timeout = max(timeout, _MEDIA_TIMEOUT_SECONDS)
        if painel_url:
            payload["link"] = panel_link(painel_url, painel_titulo)
            timeout = max(timeout, _MEDIA_TIMEOUT_SECONDS)
        try:
            response = httpx.post(
                settings.n8n_whatsapp_webhook_url,
                headers={"X-HBP-Token": settings.n8n_whatsapp_token},
                json=payload,
                timeout=timeout,
            )
        except httpx.HTTPError:
            logger.exception("n8n_whatsapp_failed", extra={"recipient_suffix": number[-4:]})
            return NotificationResult(ok=False, detail="Falha de comunicação com o n8n")

        try:
            body = response.json()
        except ValueError:
            body = {}
        if not isinstance(body, dict):
            body = {}

        if response.status_code in (401, 403):
            return NotificationResult(
                ok=False, detail="n8n recusou o token (confira N8N_WHATSAPP_TOKEN)"
            )
        if response.status_code == 404:
            return NotificationResult(
                ok=False, detail="Webhook do n8n não encontrado (workflow ativo?)"
            )
        if not response.is_success:
            return NotificationResult(
                ok=False,
                detail=f"WAHA/n8n HTTP {response.status_code}: {self._error(body)}",
            )

        message_id = (body.get("key") or {}).get("id")
        if images:
            return NotificationResult(
                ok=True,
                provider_message_id=message_id,
                detail=f"Texto e {len(images)} gráfico(s) enviados",
            )
        return NotificationResult(ok=True, provider_message_id=message_id)

    @staticmethod
    def _images(message: NotificationMessage) -> list[dict]:
        """Gráficos do painel em JPEG. Se a conversão de um falhar, ele fica de
        fora e o resto segue — o texto nunca deixa de sair por causa de imagem."""
        result = []
        for index, image in enumerate((message.inline_images or [])[:_MAX_IMAGES]):
            try:
                result.append(to_whatsapp_image(image, index))
            except Exception:
                logger.exception("whatsapp_image_convert_failed", extra={"cid": image.cid})
        return result

    @staticmethod
    def _error(body: dict) -> str:
        """Erro do WAHA (no formato que o workflow devolve) em texto curto.
        Número sem WhatsApp vem como response.message = [{"exists": false, ...}]."""
        response = body.get("response") or {}
        messages = response.get("message") if isinstance(response, dict) else None
        if isinstance(messages, list) and messages:
            first = messages[0]
            if isinstance(first, dict) and first.get("exists") is False:
                return f"número {first.get('number', '')} não tem WhatsApp".strip()
            return str(first)[:300]
        return str(body.get("message") or body.get("error") or "resposta sem detalhe")[:300]


class WhatsAppChannel:
    """Canal "whatsapp" do registry: n8n+WAHA quando configurado; senão a
    Meta Cloud API (que por sua vez simula quando está sem credencial)."""

    simulates_when_unconfigured = True

    def __init__(self) -> None:
        self.n8n = N8nWhatsAppNotifier()
        self.meta = WhatsAppNotifier()

    def _active(self):
        if self.n8n.configured or not self.meta.configured:
            return self.n8n
        return self.meta

    @property
    def provider(self) -> str:
        return self._active().provider

    @property
    def configured(self) -> bool:
        return self._active().configured

    def send(self, message: NotificationMessage) -> NotificationResult:
        return self._active().send(message)
