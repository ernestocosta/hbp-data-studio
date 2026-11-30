from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser
from app.api.routes import automations
from app.database.postgres.session import Base, get_db
from app.main import app
from app.models import access, indicator, platform, push  # noqa: F401 - resolve FKs do metadata
from app.models.automation import AutomationDelivery, AutomationRule
from app.notify.email import EmailNotifier
from app.notify.registry import _NOTIFIERS
from app.services import automation_service
from app.services.email_render import AlertEmailContext, format_number, render_alert_email


def _settings(**overrides) -> MagicMock:
    values = {
        "smtp_host": "",
        "smtp_port": 587,
        "smtp_username": "",
        "smtp_password": "",
        "smtp_from_email": "",
        "smtp_from_name": "BP Data Studio",
        "smtp_starttls": True,
        "smtp_use_ssl": False,
        "smtp_timeout_seconds": 15,
        "telegram_bot_token": "",
        "telegram_default_chat_id": "",
        "vapid_private_key": "",
        "whatsapp_access_token": "",
        "whatsapp_phone_number_id": "",
        "whatsapp_api_version": "",
    }
    values.update(overrides)
    return MagicMock(**values)


@contextmanager
def _client() -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)

    def override_db():
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[automations.admin_required] = lambda: CurrentUser(
        "ADMIN", "admin"
    )
    try:
        yield TestClient(app), test_session
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture(autouse=True)
def _metric(monkeypatch):
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "prontuario.qtd_critico",
        ("Teste", lambda: 3589.0),
    )


def test_format_number_pt_br() -> None:
    assert format_number(3589.0) == "3.589"
    assert format_number(1234.5) == "1.234,50"
    assert format_number(0) == "0"


def _ctx(**overrides) -> AlertEmailContext:
    values = {
        "rule_name": "Fila <crítica>",
        "indicator_label": "Prontuário · fila crítica (90+ dias)",
        "metric_value": 3589.0,
        "operator": ">",
        "threshold_value": 1000,
        "message": "Linha 1\nLinha 2 & mais",
        "checked_at": datetime(2026, 9, 24, 12, 16, tzinfo=UTC),
        "dashboard_url": "http://SEU_SERVIDOR:8080/prontuario/tramites",
    }
    values.update(overrides)
    return AlertEmailContext(**values)


def test_render_alert_email_escapa_html_e_usa_horario_de_belem() -> None:
    subject, text, html, images = render_alert_email(_ctx())

    assert subject == "[BP Data Studio] Fila <crítica>: 3.589"
    assert "Verificado:  24/09/2026 às 09:16" in text
    assert "Abrir painel: http://SEU_SERVIDOR:8080/prontuario/tramites" in text
    assert "Fila &lt;crítica&gt;" in html and "Fila <crítica>" not in html
    assert "Linha 1<br>Linha 2 &amp; mais" in html
    assert 'href="http://SEU_SERVIDOR:8080/prontuario/tramites"' in html


def test_render_subject_template_com_variavel_desconhecida_nao_quebra() -> None:
    subject, _, html, _ = render_alert_email(
        _ctx(subject_template="{name} {foo}\n{metric_value}", is_test=True, dashboard_url=None)
    )
    assert subject == "[TESTE] Fila <crítica> {foo} 3.589"
    assert "Abrir painel" not in html


@patch("app.notify.email.smtplib.SMTP")
@patch("app.notify.email.get_settings")
def test_email_com_html_vai_como_multipart_alternative(mock_settings, mock_smtp) -> None:
    from app.notify.base import NotificationMessage

    mock_settings.return_value = _settings(
        smtp_host="smtp.bp.local", smtp_from_email="bi@exemplo.org.br"
    )
    client = MagicMock()
    client.__enter__.return_value = client
    mock_smtp.return_value = client

    result = EmailNotifier().send(
        NotificationMessage(
            title="A", body="texto", html_body="<p>html</p>", recipient="x@exemplo.org.br"
        )
    )

    assert result.ok is True
    sent = client.send_message.call_args.args[0]
    assert sent.get_content_type() == "multipart/alternative"
    assert [part.get_content_type() for part in sent.iter_parts()] == [
        "text/plain",
        "text/html",
    ]


@patch("app.notify.webpush.get_settings")
@patch("app.notify.telegram.get_settings")
@patch("app.notify.email.get_settings")
def test_status_por_canal(mock_email, mock_telegram, mock_webpush, monkeypatch) -> None:
    settings = _settings(smtp_host="smtp.bp.local", smtp_from_email="bi@exemplo.org.br")
    mock_email.return_value = mock_telegram.return_value = mock_webpush.return_value = settings
    # `registry._NOTIFIERS["whatsapp"]` é um singleton construído na importação
    # do módulo — `WhatsAppChannel.__init__` já instanciou `WhatsAppNotifier()`
    # com o settings real da época, então patchear `get_settings` agora não
    # muda esse objeto. Zera os atributos já lidos direto no singleton;
    # monkeypatch desfaz sozinho no fim do teste.
    whatsapp_meta = _NOTIFIERS["whatsapp"].meta
    monkeypatch.setattr(whatsapp_meta, "access_token", "")
    monkeypatch.setattr(whatsapp_meta, "phone_number_id", "")

    with _client() as (client, _):
        response = client.get("/api/v1/admin/automations/status")

    assert response.status_code == 200
    channels = response.json()["channels"]
    assert channels["email"] == {
        "configured": True,
        "state": "ready",
        "provider": "smtp",
        "sender": "bi@exemplo.org.br",
    }
    # Sem credencial: WhatsApp simula; Telegram e Web Push falham.
    assert channels["whatsapp"]["state"] == "dry_run"
    assert channels["telegram"]["state"] == "not_configured"
    assert channels["webpush"]["state"] == "not_configured"


@patch("app.notify.email.get_settings")
def test_envio_de_teste_so_previa_nao_envia(mock_settings) -> None:
    mock_settings.return_value = _settings()

    with _client() as (client, test_session):
        response = client.post(
            "/api/v1/admin/automations/test",
            json={
                "name": "Fila crítica",
                "channel": "email",
                "metric_key": "prontuario.qtd_critico",
                "operator": ">",
                "threshold_value": 1000,
                "recipients": [],
                "message_template": "{name}: {metric_value} ({operator} {threshold_value})",
                "send": False,
            },
        )
        with test_session() as db:
            assert db.query(AutomationDelivery).count() == 0

    assert response.status_code == 200
    body = response.json()
    assert body["rendered_subject"] == "[BP Data Studio · TESTE] Fila crítica: 3.589"
    assert "Fila crítica: 3.589 (> 1.000)" in body["rendered_body"]
    assert "E-MAIL DE TESTE" in body["rendered_body"]
    assert body["rendered_html"].startswith("<!DOCTYPE html>")
    assert body["sent"] is False
    assert body["results"] == []


@patch("app.notify.email.get_settings")
def test_envio_de_teste_de_regra_salva_em_dry_run_nao_grava_historico(mock_settings) -> None:
    mock_settings.return_value = _settings()

    with _client() as (client, test_session):
        with test_session() as db:
            rule = AutomationRule(
                name="Teste de e-mail",
                channel="email",
                metric_key="prontuario.qtd_critico",
                operator=">",
                # Condição falsa de propósito: o teste envia mesmo assim.
                threshold_value=999999,
                schedule_label="Diariamente",
                schedule_interval_minutes=1440,
                timezone="America/Sao_Paulo",
                recipients=["Gestor@EXEMPLO.org.br"],
                delivery_mode="text",
                message_template="Valor: {metric_value}",
                is_active=True,
                created_by="ADMIN",
            )
            db.add(rule)
            db.commit()
            rule_id = rule.id

        response = client.post(
            "/api/v1/admin/automations/test", json={"rule_id": rule_id}
        )
        with test_session() as db:
            assert db.query(AutomationDelivery).count() == 0

    assert response.status_code == 200
    body = response.json()
    assert "Valor: 3.589" in body["rendered_body"]
    assert body["results"] == [
        {
            "recipient": "Gestor@EXEMPLO.org.br",
            "status": "dry_run",
            "detail": "dry-run: SMTP não configurado, envio de e-mail simulado",
        }
    ]


def test_envio_de_teste_sem_regra_exige_campos() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/admin/automations/test", json={"recipients": ["a@b.org"]}
        )
    assert response.status_code == 422


@patch("app.notify.email.get_settings")
def test_execute_rule_grava_assunto_e_corpo_renderizados(mock_settings) -> None:
    mock_settings.return_value = _settings()
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    rule = AutomationRule(
        name="Fila crítica",
        channel="email",
        metric_key="prontuario.qtd_critico",
        operator=">",
        threshold_value=100,
        schedule_label="Diariamente",
        schedule_interval_minutes=1440,
        timezone="America/Sao_Paulo",
        # Mais de 32 caracteres — estourava a coluna antiga no Postgres.
        recipients=["gestor.do.faturamento.hospitalar@exemplo.org.br"],
        delivery_mode="text",
        message_template="A fila está em {metric_value}.",
        is_active=True,
        created_by="ADMIN",
    )
    db.add(rule)
    db.commit()

    result = automation_service.execute_rule(db, rule, triggered_by="ADMIN")

    delivery = result.deliveries[0]
    assert delivery.status == "dry_run"
    assert delivery.recipient == "gestor.do.faturamento.hospitalar@exemplo.org.br"
    assert delivery.rendered_subject == "[BP Data Studio] Fila crítica: 3.589"
    assert "A fila está em 3.589." in delivery.rendered_body
    assert "ALERTA DISPARADO" in delivery.rendered_body
    assert "[TESTE]" not in delivery.rendered_subject
    db.close()


@patch("app.notify.email.smtplib.SMTP")
@patch("app.notify.email.get_settings")
def test_email_falha_smtp_traz_resposta_do_servidor(mock_settings, mock_smtp) -> None:
    import smtplib

    mock_settings.return_value = _settings(
        smtp_host="smtp.bp.local", smtp_from_email="bi@exemplo.org.br"
    )
    client = MagicMock()
    client.__enter__.return_value = client
    client.send_message.side_effect = smtplib.SMTPRecipientsRefused(
        {"x@exemplo.org.br": (550, b"5.1.1 User unknown")}
    )
    mock_smtp.return_value = client

    from app.notify.base import NotificationMessage

    result = EmailNotifier().send(
        NotificationMessage(title="A", body="B", recipient="x@exemplo.org.br")
    )

    assert result.ok is False
    assert result.detail == "Servidor SMTP recusou o destinatário: 550 5.1.1 User unknown"


@patch("app.notify.webpush.get_settings")
def test_webpush_sem_vapid_falha_sem_excecao(mock_settings) -> None:
    from app.notify.base import NotificationMessage
    from app.notify.webpush import WebPushNotifier

    mock_settings.return_value = _settings()
    result = WebPushNotifier().send(
        NotificationMessage(title="A", body="B", recipient="F000126")
    )
    assert result.ok is False
    assert result.detail == "VAPID_PRIVATE_KEY não configurada"
