import logging
import os
import re

import httpx

from app.core.config import get_settings
from app.notify.base import NotificationMessage, NotificationResult

logger = logging.getLogger(__name__)


class WhatsAppNotifier:
    """Meta WhatsApp Cloud API. Sem credenciais, simula o envio com segurança."""

    def __init__(
        self,
        *,
        access_token: str | None = None,
        phone_number_id: str | None = None,
        api_version: str | None = None,
        timeout_seconds: float = 15,
    ) -> None:
        settings = get_settings()
        configured_token = getattr(settings, "whatsapp_access_token", "") or os.getenv(
            "WHATSAPP_ACCESS_TOKEN", ""
        )
        configured_phone_id = getattr(
            settings, "whatsapp_phone_number_id", ""
        ) or os.getenv("WHATSAPP_PHONE_NUMBER_ID", "")
        configured_version = getattr(settings, "whatsapp_api_version", "") or os.getenv(
            "WHATSAPP_API_VERSION", "v23.0"
        )
        self.access_token = (
            access_token if access_token is not None else configured_token
        )
        self.phone_number_id = (
            phone_number_id if phone_number_id is not None else configured_phone_id
        )
        self.api_version = api_version or configured_version
        self.timeout_seconds = timeout_seconds

    provider = "meta_cloud_api"
    simulates_when_unconfigured = True

    @property
    def configured(self) -> bool:
        return bool(self.access_token and self.phone_number_id)

    @staticmethod
    def normalize_recipient(recipient: str | None) -> str | None:
        if not recipient:
            return None
        digits = re.sub(r"\D", "", recipient)
        # DDD + número (10 ou 11 dígitos) sem DDI: assume Brasil. Sem DDD
        # (8/9 dígitos) não dá pra saber o destino — Meta e Evolution recusam.
        if len(digits) in (10, 11):
            digits = "55" + digits
        return digits if 12 <= len(digits) <= 15 else None

    def send(self, message: NotificationMessage) -> NotificationResult:
        recipient = self.normalize_recipient(message.recipient)
        if recipient is None:
            return NotificationResult(
                ok=False, detail="Telefone do destinatário inválido"
            )

        metadata = message.metadata or {}
        mode = metadata.get("delivery_mode", "text")
        try:
            payload = self._build_payload(recipient, message, mode)
        except ValueError as exc:
            return NotificationResult(ok=False, detail=str(exc))

        if not self.configured:
            return NotificationResult(
                ok=True,
                detail=f"dry-run: WhatsApp não configurado, envio {mode} simulado",
                dry_run=True,
            )

        url = f"https://graph.facebook.com/{self.api_version}/{self.phone_number_id}/messages"
        try:
            response = httpx.post(
                url,
                headers={"Authorization": f"Bearer {self.access_token}"},
                json=payload,
                timeout=self.timeout_seconds,
            )
            response.raise_for_status()
            response_data = response.json()
            messages = response_data.get("messages", [])
            message_id = messages[0].get("id") if messages else None
            return NotificationResult(ok=True, provider_message_id=message_id)
        except (httpx.HTTPError, ValueError) as exc:
            logger.exception(
                "whatsapp_send_failed", extra={"recipient_suffix": recipient[-4:]}
            )
            return NotificationResult(ok=False, detail=str(exc))

    @staticmethod
    def _build_payload(recipient: str, message: NotificationMessage, mode: str) -> dict:
        base = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": recipient,
        }
        metadata = message.metadata or {}
        if mode == "text":
            body = f"*{message.title}*\n{message.body}".strip()
            return {
                **base,
                "type": "text",
                "text": {"preview_url": False, "body": body},
            }
        if mode == "template":
            name = metadata.get("template_name")
            if not name:
                raise ValueError("template_name é obrigatório no modo template")
            template = {
                "name": name,
                "language": {"code": metadata.get("template_language") or "pt_BR"},
            }
            components = metadata.get("template_components")
            if components:
                template["components"] = components
            return {**base, "type": "template", "template": template}
        raise ValueError(f"Modo de entrega desconhecido: {mode}")
