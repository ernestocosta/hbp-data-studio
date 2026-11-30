import json
from datetime import UTC, datetime
from unittest.mock import MagicMock, patch

import httpx

from app.notify.base import InlineImage, NotificationMessage
from app.notify.telegram import TelegramNotifier
from app.services.dashboard_snapshot import DashboardKpi, DashboardSnapshot
from app.services.email_render import AlertEmailContext
from app.services.chat_render import render_telegram

TOKEN = "123:segredo"
PNG = b"\x89PNG\r\n\x1a\n"


def _settings() -> MagicMock:
    return MagicMock(telegram_bot_token=TOKEN, telegram_default_chat_id="")


def _ok(result) -> MagicMock:
    response = MagicMock()
    response.raise_for_status.return_value = None
    response.json.return_value = {"ok": True, "result": result}
    return response


def _image(cid: str) -> InlineImage:
    return InlineImage(cid=cid, data=PNG, width=496, height=200, alt=cid, title=f"Gráfico {cid}")


def test_render_telegram_escapa_html_e_inclui_painel() -> None:
    html, plain = render_telegram(
        AlertEmailContext(
            rule_name="Fila <crítica> & cia",
            indicator_label="Faturamento · quantidade de contas retidas",
            metric_value=3697,
            operator=">=",
            threshold_value=0,
            message="contas_retidas = 3.697",
            checked_at=datetime(2026, 9, 24, 13, 0, tzinfo=UTC),
            is_test=True,
            snapshot=DashboardSnapshot(
                title="Painel de Faturamento",
                url="http://SEU_SERVIDOR:8080/faturamento",
                kpis=[DashboardKpi("Faturamento realizado", "R$ 198.837.900,83")],
            ),
        )
    )

    assert html.startswith("🧪 <b>TESTE</b> · <b>Fila &lt;crítica&gt; &amp; cia</b>")
    assert "<b>Condição:</b> &gt;= 0" in html
    assert "<b>Verificado em:</b> 24/09/2026 às 10:00" in html
    assert "• Faturamento realizado: <b>R$ 198.837.900,83</b>" in html
    assert '<a href="http://SEU_SERVIDOR:8080/faturamento">Abrir painel completo</a>' in html
    # Texto puro pro histórico: sem tags, sem entidades.
    assert "Fila <crítica> & cia" in plain and "<b>" not in plain and "&gt;" not in plain


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.post")
def test_telegram_envia_texto_html_e_album_de_graficos(mock_post, mock_settings) -> None:
    mock_settings.return_value = _settings()
    mock_post.side_effect = [_ok({"message_id": 42}), _ok([])]

    result = TelegramNotifier().send(
        NotificationMessage(
            title="Regra",
            body="texto",
            html_body="<b>Regra</b>",
            recipient="-100123",
            inline_images=[_image("a"), _image("b"), _image("c")],
        )
    )

    assert result.ok is True
    assert result.provider_message_id == "42"
    assert result.detail == "Texto e 3 gráfico(s) enviados"
    texto, album = mock_post.call_args_list
    assert texto.args[0].endswith("/sendMessage")
    assert texto.kwargs["json"]["parse_mode"] == "HTML"
    assert texto.kwargs["json"]["text"] == "<b>Regra</b>"
    assert album.args[0].endswith("/sendMediaGroup")
    media = json.loads(album.kwargs["data"]["media"])
    assert [m["media"] for m in media] == ["attach://img0", "attach://img1", "attach://img2"]
    assert set(album.kwargs["files"]) == {"img0", "img1", "img2"}


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.post")
def test_telegram_um_grafico_usa_send_photo(mock_post, mock_settings) -> None:
    mock_settings.return_value = _settings()
    mock_post.side_effect = [_ok({"message_id": 1}), _ok({})]

    TelegramNotifier().send(
        NotificationMessage(title="R", body="t", recipient="1", inline_images=[_image("a")])
    )

    assert mock_post.call_args_list[1].args[0].endswith("/sendPhoto")


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.post")
def test_telegram_falha_nos_graficos_nao_invalida_o_texto(mock_post, mock_settings) -> None:
    mock_settings.return_value = _settings()
    request = httpx.Request("POST", f"https://api.telegram.org/bot{TOKEN}/sendMediaGroup")
    erro = httpx.Response(
        413, request=request, json={"ok": False, "description": "Request Entity Too Large"}
    )
    mock_post.side_effect = [
        _ok({"message_id": 7}),
        httpx.HTTPStatusError("413", request=request, response=erro),
    ]

    result = TelegramNotifier().send(
        NotificationMessage(
            title="R", body="t", recipient="1", inline_images=[_image("a"), _image("b")]
        )
    )

    assert result.ok is True
    assert result.detail == (
        "Texto enviado; gráficos não enviados (Telegram HTTP 413: Request Entity Too Large)"
    )
    assert TOKEN not in result.detail


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.post")
def test_telegram_sem_html_body_escapa_titulo(mock_post, mock_settings) -> None:
    mock_settings.return_value = _settings()
    mock_post.return_value = _ok({"message_id": 1})

    TelegramNotifier().send(
        NotificationMessage(title="fila_critica <x>", body="a & b", recipient="1")
    )

    # severity padrão "info"; antes em Markdown, o "_" quebrava o parse.
    assert mock_post.call_args.kwargs["json"]["text"] == "ℹ️ <b>fila_critica &lt;x&gt;</b>\na &amp; b"


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.get")
def test_discover_chats_lista_pessoas_e_grupos_sem_repetir(mock_get, mock_settings) -> None:
    mock_settings.return_value = _settings()
    mock_get.side_effect = [
        _ok({"username": "bp_data_studio_bot"}),
        _ok(
            [
                {"message": {"chat": {"id": 111, "type": "private", "first_name": "Ernesto", "last_name": "Costa", "username": "ecosta"}}},
                {"message": {"chat": {"id": 111, "type": "private", "first_name": "Ernesto", "last_name": "Costa", "username": "ecosta"}}},
                {"my_chat_member": {"chat": {"id": -100555, "type": "supergroup", "title": "DTI Alertas"}}},
            ]
        ),
    ]

    username, chats = TelegramNotifier().discover_chats()

    assert username == "bp_data_studio_bot"
    assert [(c.chat_id, c.type, c.name, c.username) for c in chats] == [
        ("111", "private", "Ernesto Costa", "ecosta"),
        ("-100555", "supergroup", "DTI Alertas", None),
    ]
