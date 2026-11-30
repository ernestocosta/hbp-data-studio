from datetime import UTC, datetime
from unittest.mock import MagicMock, patch

import httpx
import pytest

from app.notify.base import NotificationMessage
from app.notify.whatsapp import WhatsAppNotifier
from app.notify.whatsapp_n8n import N8nWhatsAppNotifier, WhatsAppChannel
from app.services.chat_render import render_whatsapp
from app.services.email_render import AlertEmailContext

URL = "http://host.docker.internal:5678/webhook/hbp-whatsapp"


def _settings(url: str = URL, token: str = "tok") -> MagicMock:
    return MagicMock(
        n8n_whatsapp_webhook_url=url,
        n8n_whatsapp_token=token,
        n8n_whatsapp_timeout_seconds=20,
    )


def _response(status: int, body) -> httpx.Response:
    return httpx.Response(status, json=body, request=httpx.Request("POST", URL))


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("(91) 99999-0000", "5591999990000"),  # DDD + celular: acrescenta 55
        ("91 3222-0000", "559132220000"),  # DDD + fixo
        ("+55 91 99999-0000", "5591999990000"),
        ("99999-0000", None),  # sem DDD
        ("", None),
    ],
)
def test_normaliza_telefone_brasileiro(raw, expected) -> None:
    assert WhatsAppNotifier.normalize_recipient(raw) == expected


@patch("app.notify.whatsapp_n8n.get_settings")
@patch("app.notify.whatsapp_n8n.httpx.post")
def test_n8n_envia_um_numero_por_post_e_guarda_id_da_evolution(mock_post, mock_settings) -> None:
    mock_settings.return_value = _settings()
    mock_post.return_value = _response(201, {"key": {"id": "3EB0ABC"}, "status": "PENDING"})

    result = N8nWhatsAppNotifier().send(
        NotificationMessage(title="Regra", body="Valor: 3.697", recipient="(91) 99999-0000")
    )

    assert result.ok is True and result.dry_run is False
    assert result.provider_message_id == "3EB0ABC"
    kwargs = mock_post.call_args.kwargs
    assert mock_post.call_args.args[0] == URL
    assert kwargs["headers"] == {"X-HBP-Token": "tok"}
    assert kwargs["json"] == {"number": "5591999990000", "text": "*Regra*\nValor: 3.697"}


@patch("app.notify.whatsapp_n8n.get_settings")
@patch("app.notify.whatsapp_n8n.httpx.post")
def test_n8n_numero_sem_whatsapp_vira_falha_legivel(mock_post, mock_settings) -> None:
    mock_settings.return_value = _settings()
    mock_post.return_value = _response(
        400,
        {
            "status": 400,
            "error": "Bad Request",
            "response": {"message": [{"exists": False, "jid": "x", "number": "5591999990000"}]},
        },
    )

    result = N8nWhatsAppNotifier().send(
        NotificationMessage(title="R", body="b", recipient="5591999990000")
    )

    assert result.ok is False
    assert result.detail == "WAHA/n8n HTTP 400: número 5591999990000 não tem WhatsApp"


@patch("app.notify.whatsapp_n8n.get_settings")
@patch("app.notify.whatsapp_n8n.httpx.post")
def test_n8n_token_errado_e_workflow_inativo(mock_post, mock_settings) -> None:
    mock_settings.return_value = _settings()
    notifier = N8nWhatsAppNotifier()
    message = NotificationMessage(title="R", body="b", recipient="5591999990000")

    mock_post.return_value = _response(403, {"message": "Authorization data is wrong!"})
    assert notifier.send(message).detail == "n8n recusou o token (confira N8N_WHATSAPP_TOKEN)"

    mock_post.return_value = _response(404, {"message": "webhook not registered"})
    assert notifier.send(message).detail == "Webhook do n8n não encontrado (workflow ativo?)"


@patch("app.notify.whatsapp_n8n.get_settings")
@patch("app.notify.whatsapp_n8n.httpx.post")
def test_n8n_sem_config_simula_e_template_meta_e_recusado(mock_post, mock_settings) -> None:
    mock_settings.return_value = _settings(url="")
    notifier = N8nWhatsAppNotifier()

    simulado = notifier.send(NotificationMessage(title="R", body="b", recipient="5591999990000"))
    template = notifier.send(
        NotificationMessage(
            title="R", body="b", recipient="5591999990000", metadata={"delivery_mode": "template"}
        )
    )

    assert simulado.ok is True and simulado.dry_run is True
    assert template.ok is False and "template" in template.detail
    mock_post.assert_not_called()


@patch("app.notify.whatsapp_n8n.get_settings")
def test_canal_prefere_n8n_e_cai_para_meta(mock_settings) -> None:
    channel = WhatsAppChannel()
    channel.meta = WhatsAppNotifier(access_token="t", phone_number_id="p")

    mock_settings.return_value = _settings()
    assert channel.provider == "n8n_evolution" and channel.configured is True

    mock_settings.return_value = _settings(url="")
    assert channel.provider == "meta_cloud_api" and channel.configured is True

    # Nenhum configurado: n8n em simulação (o status da tela mostra esse provedor).
    channel.meta = WhatsAppNotifier(access_token="", phone_number_id="")
    assert channel.provider == "n8n_evolution" and channel.configured is False


def test_render_whatsapp_usa_marcacao_do_whatsapp() -> None:
    titulo, corpo = render_whatsapp(
        AlertEmailContext(
            rule_name="Contas retidas",
            indicator_label="Faturamento · quantidade de contas retidas",
            metric_value=3697,
            operator=">=",
            threshold_value=0,
            message="Acima do limite.",
            checked_at=datetime(2026, 9, 24, 13, 0, tzinfo=UTC),
            dashboard_url="http://SEU_SERVIDOR:8080/faturamento",
            is_test=True,
        )
    )

    assert titulo == "🧪 TESTE · Contas retidas"
    assert corpo.splitlines() == [
        "_Faturamento · quantidade de contas retidas_",
        "",
        "*Valor atual:* 3.697",
        "*Condição:* >= 0",
        "*Verificado em:* 24/09/2026 às 10:00",
        "",
        "Acima do limite.",
        "",
        "Abrir painel completo: http://SEU_SERVIDOR:8080/faturamento",
    ]
