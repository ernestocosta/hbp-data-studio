from unittest.mock import MagicMock, patch

import httpx
import pytest

from app.notify.base import NotificationMessage
from app.notify.email import EmailNotifier
from app.notify.registry import get_notifier
from app.notify.telegram import TelegramNotifier


def test_registry_retorna_telegram():
    assert isinstance(get_notifier("telegram"), TelegramNotifier)


def test_registry_retorna_email():
    assert isinstance(get_notifier("email"), EmailNotifier)


def test_registry_canal_desconhecido():
    with pytest.raises(ValueError, match="desconhecido"):
        get_notifier("fax")


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.post")
def test_telegram_sem_token_nao_envia(mock_post, mock_settings):
    mock_settings.return_value = MagicMock(
        telegram_bot_token="", telegram_default_chat_id=""
    )
    resultado = TelegramNotifier().send(NotificationMessage(title="t", body="b"))
    assert resultado.ok is False
    mock_post.assert_not_called()


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.post")
def test_telegram_envia_com_chat_id_padrao(mock_post, mock_settings):
    mock_settings.return_value = MagicMock(
        telegram_bot_token="123:abc", telegram_default_chat_id="-100"
    )
    mock_post.return_value = MagicMock(raise_for_status=lambda: None)

    resultado = TelegramNotifier().send(
        NotificationMessage(title="Ocupação alta", body="95%", severity="critical")
    )

    assert resultado.ok is True
    _args, kwargs = mock_post.call_args
    assert kwargs["json"]["chat_id"] == "-100"
    assert "Ocupação alta" in kwargs["json"]["text"]


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.post")
def test_telegram_erro_nao_expoe_token(mock_post, mock_settings):
    token = "123:credencial-secreta"
    mock_settings.return_value = MagicMock(
        telegram_bot_token=token, telegram_default_chat_id="-100"
    )
    request = httpx.Request(
        "POST", f"https://api.telegram.org/bot{token}/sendMessage"
    )
    response = httpx.Response(
        400,
        request=request,
        json={"ok": False, "description": "Bad Request: chat not found"},
    )
    mock_post.return_value = response

    resultado = TelegramNotifier().send(
        NotificationMessage(title="Teste", body="Mensagem")
    )

    assert resultado.ok is False
    assert resultado.detail == "Telegram HTTP 400: Bad Request: chat not found"
    assert token not in resultado.detail


@patch("app.notify.email.get_settings")
def test_email_sem_smtp_simula_sem_repetir_destinatario_no_detail(mock_settings):
    mock_settings.return_value = MagicMock(smtp_host="", smtp_from_email="")

    resultado = EmailNotifier().send(
        NotificationMessage(
            title="Alerta", body="Indicador fora do limite", recipient="Gestor@EXEMPLO.ORG.BR"
        )
    )

    assert resultado.ok is True
    assert resultado.dry_run is True
    assert resultado.detail == "dry-run: SMTP não configurado, envio de e-mail simulado"


@patch("app.notify.email.get_settings")
@patch("app.notify.email.smtplib.SMTP")
def test_email_envia_por_smtp_starttls(mock_smtp, mock_settings):
    mock_settings.return_value = MagicMock(
        smtp_host="smtp.bp.local",
        smtp_port=587,
        smtp_username="alertas",
        smtp_password="segredo",
        smtp_from_email="alertas@exemplo.org.br",
        smtp_from_name="BP Data Studio",
        smtp_starttls=True,
        smtp_use_ssl=False,
        smtp_timeout_seconds=15,
    )
    client = MagicMock()
    client.__enter__.return_value = client
    mock_smtp.return_value = client

    resultado = EmailNotifier().send(
        NotificationMessage(
            title="Alerta", body="Indicador fora do limite", recipient="gestor@exemplo.org.br"
        )
    )

    assert resultado.ok is True
    assert resultado.provider_message_id
    client.starttls.assert_called_once()
    client.login.assert_called_once_with("alertas", "segredo")
    client.send_message.assert_called_once()
