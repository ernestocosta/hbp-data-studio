import base64
import io
from types import SimpleNamespace

from PIL import Image

from app.notify import whatsapp_n8n
from app.notify.base import NotificationMessage
from app.notify.whatsapp_button import panel_button_image, split_panel_link

URL = "http://SEU_SERVIDOR:8088/faturamento"
CORPO = (
    "_Faturamento_\n\n*Valor atual:* 3.979\n\n📊 *Painel de Faturamento*\n"
    f"• Total: *R$ 1,00*\n\nAbrir painel completo: {URL}"
)


def _settings():
    return SimpleNamespace(
        n8n_whatsapp_webhook_url="http://n8n/webhook/hbp-whatsapp",
        n8n_whatsapp_token="tok",
        n8n_whatsapp_timeout_seconds=20,
    )


class _Resp:
    status_code = 200
    is_success = True

    def json(self):
        return {"key": {"id": "MSG1"}, "status": "SENT", "enviados": 2}


def _capture(monkeypatch):
    calls = []

    def fake_post(url, **kwargs):
        calls.append(kwargs)
        return _Resp()

    monkeypatch.setattr(whatsapp_n8n, "get_settings", _settings)
    monkeypatch.setattr(whatsapp_n8n.httpx, "post", fake_post)
    return calls


def test_split_tira_a_linha_do_link():
    corpo, url, titulo = split_panel_link(CORPO)
    assert url == URL
    assert titulo == "Painel de Faturamento"
    assert "Abrir painel completo" not in corpo
    assert corpo.endswith("*R$ 1,00*")


def test_split_sem_link_nao_mexe():
    assert split_panel_link("corpo") == ("corpo", None, None)


def test_imagem_do_botao_e_jpeg():
    img = panel_button_image("Painel de Faturamento")
    assert img["mimetype"] == "image/jpeg"
    with Image.open(io.BytesIO(base64.b64decode(img["data"]))) as im:
        assert im.format == "JPEG"
        assert im.size == (1200, 630)


def test_link_vira_botao_no_payload(monkeypatch):
    calls = _capture(monkeypatch)
    result = whatsapp_n8n.N8nWhatsAppNotifier().send(
        NotificationMessage(title="T", body=CORPO, recipient="5591991800935")
    )
    assert result.ok
    payload = calls[0]["json"]
    assert URL not in payload["text"]
    link = payload["link"]
    assert link["url"] == URL and link["text"] == URL
    assert link["title"] == "Abrir painel completo"
    assert link["description"] == "Painel de Faturamento"
    assert link["fallback_text"] == f"Abrir painel completo: {URL}"
    assert link["image"]["mimetype"] == "image/jpeg"


def test_sem_link_nao_manda_botao(monkeypatch):
    calls = _capture(monkeypatch)
    whatsapp_n8n.N8nWhatsAppNotifier().send(
        NotificationMessage(title="T", body="corpo", recipient="5591991800935")
    )
    assert "link" not in calls[0]["json"]
