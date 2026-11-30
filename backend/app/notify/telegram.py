import json
import logging
from dataclasses import dataclass
from html import escape

import httpx

from app.core.config import get_settings
from app.notify.base import InlineImage, NotificationMessage, NotificationResult

logger = logging.getLogger(__name__)

_SEVERITY_PREFIX = {"info": "ℹ️", "warning": "⚠️", "critical": "🔴"}
_API = "https://api.telegram.org/bot{token}/{method}"
_TEXT_LIMIT = 4096
_CAPTION_LIMIT = 1024
_MEDIA_GROUP_LIMIT = 10


@dataclass
class TelegramChat:
    chat_id: str
    type: str  # private | group | supergroup | channel
    name: str
    username: str | None = None


class TelegramError(Exception):
    pass


def _error_detail(exc: httpx.HTTPError) -> str:
    """Mensagem da API do Telegram sem expor o token (que vai na URL)."""
    if isinstance(exc, httpx.HTTPStatusError):
        description = None
        try:
            description = exc.response.json().get("description")
        except (ValueError, AttributeError):
            pass
        detail = f"Telegram HTTP {exc.response.status_code}"
        return f"{detail}: {description}" if description else detail
    return "Falha de comunicação com o Telegram"


class TelegramNotifier:
    provider = "telegram_bot_api"
    # Sem token o envio falha (não há dry-run) — por isso a tela avisa antes.
    simulates_when_unconfigured = False

    @property
    def configured(self) -> bool:
        return bool(get_settings().telegram_bot_token)

    def _url(self, method: str) -> str:
        return _API.format(token=get_settings().telegram_bot_token, method=method)

    def send(self, message: NotificationMessage) -> NotificationResult:
        settings = get_settings()
        if not settings.telegram_bot_token:
            return NotificationResult(
                ok=False, detail="TELEGRAM_BOT_TOKEN não configurado"
            )

        chat_id = message.recipient or settings.telegram_default_chat_id
        if not chat_id:
            return NotificationResult(
                ok=False,
                detail="Nenhum chat_id definido (nem na mensagem, nem como padrão)",
            )

        # html_body já vem pronto do chat_render.render_telegram (tags b/i/a, escapado).
        # Sem ele, monta título + corpo escapados — antes era Markdown, que
        # quebrava com "_" ou "*" no nome da regra.
        if message.html_body:
            texto = message.html_body
        else:
            prefixo = _SEVERITY_PREFIX.get(message.severity, "")
            texto = f"{prefixo} <b>{escape(message.title)}</b>\n{escape(message.body)}".strip()

        try:
            response = httpx.post(
                self._url("sendMessage"),
                json={
                    "chat_id": chat_id,
                    "text": texto[:_TEXT_LIMIT],
                    "parse_mode": "HTML",
                    "disable_web_page_preview": True,
                },
                timeout=10,
            )
            response.raise_for_status()
        except httpx.HTTPError as exc:
            logger.exception("telegram_send_failed", extra={"chat_id": chat_id})
            return NotificationResult(ok=False, detail=_error_detail(exc))

        message_id = None
        try:
            message_id = str(response.json()["result"]["message_id"])
        except (ValueError, KeyError, TypeError):
            pass

        images = (message.inline_images or [])[:_MEDIA_GROUP_LIMIT]
        if not images:
            return NotificationResult(ok=True, provider_message_id=message_id)

        # O texto já chegou; se só os gráficos falharem, a entrega conta como
        # enviada e o histórico registra o que faltou.
        try:
            self._send_images(chat_id, images)
        except httpx.HTTPError as exc:
            logger.exception("telegram_media_failed", extra={"chat_id": chat_id})
            return NotificationResult(
                ok=True,
                provider_message_id=message_id,
                detail=f"Texto enviado; gráficos não enviados ({_error_detail(exc)})",
            )
        return NotificationResult(
            ok=True,
            provider_message_id=message_id,
            detail=f"Texto e {len(images)} gráfico(s) enviados",
        )

    def _send_images(self, chat_id: str, images: list[InlineImage]) -> None:
        if len(images) == 1:
            image = images[0]
            response = httpx.post(
                self._url("sendPhoto"),
                data={"chat_id": chat_id, "caption": image.title[:_CAPTION_LIMIT]},
                files={"photo": (f"{image.cid}.png", image.data, "image/png")},
                timeout=30,
            )
            response.raise_for_status()
            return
        media = [
            {
                "type": "photo",
                "media": f"attach://img{index}",
                "caption": image.title[:_CAPTION_LIMIT],
            }
            for index, image in enumerate(images)
        ]
        response = httpx.post(
            self._url("sendMediaGroup"),
            data={"chat_id": chat_id, "media": json.dumps(media, ensure_ascii=False)},
            files={
                f"img{index}": (f"{image.cid}.png", image.data, "image/png")
                for index, image in enumerate(images)
            },
            timeout=30,
        )
        response.raise_for_status()

    def discover_chats(self) -> tuple[str | None, list[TelegramChat]]:
        """(username do bot, chats que falaram com ele). Usa getUpdates, que só
        guarda as últimas 24h e não funciona se o bot tiver webhook — por isso
        a pessoa precisa mandar /start pouco antes de clicar em "Descobrir"."""
        if not self.configured:
            raise TelegramError("TELEGRAM_BOT_TOKEN não configurado")
        try:
            me = httpx.get(self._url("getMe"), timeout=10)
            me.raise_for_status()
            updates = httpx.get(
                self._url("getUpdates"),
                params={"allowed_updates": json.dumps(["message", "my_chat_member", "channel_post"])},
                timeout=10,
            )
            updates.raise_for_status()
        except httpx.HTTPError as exc:
            raise TelegramError(_error_detail(exc)) from exc

        username = (me.json().get("result") or {}).get("username")
        chats: dict[str, TelegramChat] = {}
        for update in updates.json().get("result") or []:
            for key in ("message", "my_chat_member", "channel_post"):
                chat = (update.get(key) or {}).get("chat")
                if not chat:
                    continue
                name = chat.get("title") or " ".join(
                    part for part in (chat.get("first_name"), chat.get("last_name")) if part
                )
                chats[str(chat["id"])] = TelegramChat(
                    chat_id=str(chat["id"]),
                    type=chat.get("type", ""),
                    name=name or str(chat["id"]),
                    username=chat.get("username"),
                )
        return username, list(chats.values())
