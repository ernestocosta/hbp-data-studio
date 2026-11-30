from app.notify.base import Notifier
from app.notify.email import EmailNotifier
from app.notify.telegram import TelegramNotifier
from app.notify.webpush import WebPushNotifier
from app.notify.whatsapp_n8n import WhatsAppChannel

_NOTIFIERS: dict[str, Notifier] = {
    "email": EmailNotifier(),
    "telegram": TelegramNotifier(),
    "webpush": WebPushNotifier(),
    # n8n+Evolution quando configurado; senão Meta Cloud API (ver WhatsAppChannel).
    "whatsapp": WhatsAppChannel(),
}


def get_notifier(channel: str) -> Notifier:
    try:
        return _NOTIFIERS[channel]
    except KeyError as exc:
        raise ValueError(f"Canal de notificação desconhecido: {channel!r}") from exc


def all_notifiers() -> dict[str, Notifier]:
    return dict(_NOTIFIERS)
