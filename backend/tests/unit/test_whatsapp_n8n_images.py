import base64
import io
from types import SimpleNamespace

from PIL import Image

from app.notify import whatsapp_n8n
from app.notify.base import InlineImage, NotificationMessage


def _png(width=1600, height=600, mode="RGBA") -> bytes:
    buf = io.BytesIO()
    Image.new(mode, (width, height), (20, 120, 60, 255) if mode == "RGBA" else "green").save(buf, format="PNG")
    return buf.getvalue()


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
        return {"key": {"id": "MSG1"}, "status": "SENT", "enviados": 3}


def _capture(monkeypatch):
    calls = []

    def fake_post(url, **kwargs):
        calls.append(kwargs)
        return _Resp()

    monkeypatch.setattr(whatsapp_n8n, "get_settings", _settings)
    monkeypatch.setattr(whatsapp_n8n.httpx, "post", fake_post)
    return calls


def test_png_vira_jpeg_redimensionado():
    img = InlineImage(cid="chart-x", data=_png(), width=560, height=210, alt="alt", title="Gráfico X")
    out = whatsapp_n8n.to_whatsapp_image(img, 0)
    assert out["mimetype"] == "image/jpeg"
    assert out["filename"] == "chart-x.jpg"
    assert out["caption"] == "Gráfico X"
    with Image.open(io.BytesIO(base64.b64decode(out["data"]))) as im:
        assert im.format == "JPEG"
        assert im.width == 1280


def test_envia_texto_e_imagens(monkeypatch):
    calls = _capture(monkeypatch)
    images = [
        InlineImage(cid=f"c{i}", data=_png(800, 300), width=560, height=210, alt="", title=f"G{i}")
        for i in range(6)
    ]
    result = whatsapp_n8n.N8nWhatsAppNotifier().send(
        NotificationMessage(title="T", body="corpo", recipient="91991800935", inline_images=images)
    )
    assert result.ok and result.provider_message_id == "MSG1"
    payload = calls[0]["json"]
    assert payload["number"] == "5591991800935"
    assert payload["text"].startswith("*T*")
    assert len(payload["images"]) == 4  # limite
    assert calls[0]["timeout"] == 90
    assert "4 gráfico(s)" in result.detail


def test_sem_imagens_continua_so_texto(monkeypatch):
    calls = _capture(monkeypatch)
    result = whatsapp_n8n.N8nWhatsAppNotifier().send(
        NotificationMessage(title="T", body="corpo", recipient="5591991800935")
    )
    assert result.ok
    assert "images" not in calls[0]["json"]
    assert calls[0]["timeout"] == 20


def test_imagem_corrompida_nao_impede_envio(monkeypatch):
    calls = _capture(monkeypatch)
    ruim = InlineImage(cid="bad", data=b"nao-e-png", width=1, height=1, alt="", title="x")
    boa = InlineImage(cid="ok", data=_png(400, 200, "RGB"), width=1, height=1, alt="", title="y")
    result = whatsapp_n8n.N8nWhatsAppNotifier().send(
        NotificationMessage(title="T", body="b", recipient="5591991800935", inline_images=[ruim, boa])
    )
    assert result.ok
    assert [i["caption"] for i in calls[0]["json"]["images"]] == ["y"]
