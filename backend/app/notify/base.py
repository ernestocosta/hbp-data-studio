from dataclasses import dataclass
from typing import Protocol


@dataclass
class InlineImage:
    """Imagem embutida no e-mail por Content-ID (<img src="cid:...">)."""

    cid: str  # sem os < >
    data: bytes  # PNG
    width: int  # largura de exibição no e-mail (px)
    height: int  # altura de exibição no e-mail (px)
    alt: str
    title: str = ""


@dataclass
class NotificationMessage:
    title: str
    body: str
    severity: str = "info"  # info | warning | critical
    recipient: str | None = (
        None  # chat_id (Telegram), telefone (WhatsApp)... None = destino padrão do canal
    )
    metadata: dict | None = None
    # Só o e-mail usa: vira a parte text/html do multipart/alternative, com
    # `body` como a versão em texto puro.
    html_body: str | None = None
    # Imagens referenciadas por cid: no html_body (logo, gráficos do painel).
    inline_images: list[InlineImage] | None = None


@dataclass
class NotificationResult:
    ok: bool
    detail: str | None = None
    provider_message_id: str | None = None
    dry_run: bool = False  # canal sem credencial configurada, simulou o envio com segurança


class Notifier(Protocol):
    """Cada canal (Telegram, WhatsApp, ...) implementa isto. `registry.py` decide
    qual usar a partir do campo `channel` da regra/preferência de notificação —
    novo canal = nova classe aqui, sem tocar em quem dispara o alerta.
    """

    # Nome do provedor exibido no status da tela de Automações.
    provider: str
    # True = sem credencial, simula (dry-run); False = sem credencial, falha.
    simulates_when_unconfigured: bool

    @property
    def configured(self) -> bool: ...

    def send(self, message: NotificationMessage) -> NotificationResult: ...
