import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid, parseaddr

from app.core.config import get_settings
from app.notify.base import NotificationMessage, NotificationResult


class EmailNotifier:
    """Envia alertas por SMTP e simula com segurança enquanto não configurado."""

    provider = "smtp"
    # Sem SMTP o envio é simulado (dry-run) em vez de falhar — ver send().
    simulates_when_unconfigured = True

    @property
    def configured(self) -> bool:
        settings = get_settings()
        return bool(settings.smtp_host and settings.smtp_from_email)

    @property
    def sender_address(self) -> str | None:
        return get_settings().smtp_from_email or None

    @staticmethod
    def normalize_recipient(recipient: str | None) -> str | None:
        if not recipient:
            return None
        _, address = parseaddr(recipient.strip())
        if not address or "@" not in address:
            return None
        local, _, domain = address.rpartition("@")
        if not local or "." not in domain or any(char.isspace() for char in address):
            return None
        return address.casefold()

    def send(self, message: NotificationMessage) -> NotificationResult:
        settings = get_settings()
        recipient = self.normalize_recipient(message.recipient)
        if recipient is None:
            return NotificationResult(
                ok=False, detail="E-mail do destinatário inválido"
            )

        if not self.configured:
            # O destinatário já fica na coluna recipient da entrega, completo —
            # repetir mascarado aqui só confundia quem lia o histórico.
            return NotificationResult(
                ok=True,
                dry_run=True,
                detail="dry-run: SMTP não configurado, envio de e-mail simulado",
            )

        email = EmailMessage()
        email["Subject"] = message.title
        email["From"] = formataddr(
            (settings.smtp_from_name, settings.smtp_from_email)
        )
        email["To"] = recipient
        email["Message-ID"] = make_msgid()
        email.set_content(message.body)
        if message.html_body:
            email.add_alternative(message.html_body, subtype="html")
            # Imagens vão embutidas (multipart/related), não por URL: o servidor
            # do portal é interno e o proxy de imagens do Gmail não o alcança.
            html_part = email.get_payload()[1]
            for image in message.inline_images or []:
                html_part.add_related(
                    image.data,
                    maintype="image",
                    subtype="png",
                    cid=f"<{image.cid}>",
                    filename=f"{image.cid}.png",
                    disposition="inline",
                )

        try:
            if settings.smtp_use_ssl:
                client = smtplib.SMTP_SSL(
                    settings.smtp_host,
                    settings.smtp_port,
                    timeout=settings.smtp_timeout_seconds,
                    context=ssl.create_default_context(),
                )
            else:
                client = smtplib.SMTP(
                    settings.smtp_host,
                    settings.smtp_port,
                    timeout=settings.smtp_timeout_seconds,
                )
            with client:
                client.ehlo()
                if settings.smtp_starttls and not settings.smtp_use_ssl:
                    client.starttls(context=ssl.create_default_context())
                    client.ehlo()
                if settings.smtp_username:
                    client.login(settings.smtp_username, settings.smtp_password)
                client.send_message(email)
            return NotificationResult(
                ok=True, provider_message_id=str(email["Message-ID"])
            )
        except smtplib.SMTPAuthenticationError as exc:
            return NotificationResult(
                ok=False,
                detail=f"Falha de autenticação no servidor SMTP: {self._smtp_error(exc)}",
            )
        except smtplib.SMTPRecipientsRefused as exc:
            return NotificationResult(
                ok=False,
                detail=f"Servidor SMTP recusou o destinatário: {self._smtp_error(exc)}",
            )
        except (smtplib.SMTPException, OSError) as exc:
            return NotificationResult(
                ok=False,
                detail=f"Falha de comunicação com o servidor SMTP: {self._smtp_error(exc)}",
            )

    @staticmethod
    def _smtp_error(exc: Exception) -> str:
        """Resposta do servidor (código + texto) pra aparecer no histórico.
        Não inclui credenciais — smtplib não as coloca nas exceções."""
        if isinstance(exc, smtplib.SMTPRecipientsRefused):
            parts = [
                f"{code} {message.decode(errors='replace') if isinstance(message, bytes) else message}"
                for code, message in exc.recipients.values()
            ]
            return "; ".join(parts) or exc.__class__.__name__
        if isinstance(exc, smtplib.SMTPResponseException):
            message = exc.smtp_error
            if isinstance(message, bytes):
                message = message.decode(errors="replace")
            return f"{exc.smtp_code} {message}"[:500]
        return (str(exc) or exc.__class__.__name__)[:500]
