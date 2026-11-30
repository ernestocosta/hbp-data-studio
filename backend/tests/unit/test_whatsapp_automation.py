from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import httpx
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.models.platform  # noqa: F401  # registra FK usada por push_subscriptions
from app.database.postgres.session import Base
from app.models.automation import AutomationDelivery, AutomationRule
from app.notify.base import NotificationMessage
from app.notify.whatsapp import WhatsAppNotifier
from app.services import automation_service


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


def _rule(**overrides):
    values = {
        "name": "Fila crítica",
        "metric_key": "prontuario.qtd_critico",
        "operator": ">",
        "threshold_value": 100,
        "schedule_label": "A cada hora",
        "schedule_interval_minutes": 60,
        "timezone": "America/Sao_Paulo",
        "recipients": ["+55 (91) 99999-0000"],
        "delivery_mode": "text",
        "message_template": "Fila atual: {metric_value}",
        "is_active": True,
        "created_by": "admin.bp",
    }
    values.update(overrides)
    return AutomationRule(**values)


def test_whatsapp_sem_credenciais_faz_dry_run_sem_http() -> None:
    notifier = WhatsAppNotifier(access_token="", phone_number_id="")
    with patch("app.notify.whatsapp.httpx.post") as post:
        result = notifier.send(
            NotificationMessage(
                title="Alerta", body="Teste", recipient="+55 91 99999-0000"
            )
        )
    assert result.ok is True
    assert result.dry_run is True
    post.assert_not_called()


@patch("app.notify.whatsapp.httpx.post")
def test_whatsapp_meta_template_aprovado(mock_post) -> None:
    response = MagicMock()
    response.raise_for_status.return_value = None
    response.json.return_value = {"messages": [{"id": "wamid.123"}]}
    mock_post.return_value = response
    notifier = WhatsAppNotifier(
        access_token="token", phone_number_id="phone-id", api_version="v23.0"
    )

    result = notifier.send(
        NotificationMessage(
            title="Alerta",
            body="ignorado pelo template",
            recipient="5591999990000",
            metadata={
                "delivery_mode": "template",
                "template_name": "alerta_indicador",
                "template_language": "pt_BR",
                "template_components": [
                    {"type": "body", "parameters": [{"type": "text", "text": "2392"}]}
                ],
            },
        )
    )

    assert result.ok is True
    assert result.provider_message_id == "wamid.123"
    payload = mock_post.call_args.kwargs["json"]
    assert payload["type"] == "template"
    assert payload["template"]["name"] == "alerta_indicador"


def test_execute_rule_dispara_e_audita_em_dry_run(db, monkeypatch) -> None:
    rule = _rule()
    db.add(rule)
    db.commit()
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "prontuario.qtd_critico",
        ("Teste", lambda: 2392.0),
    )

    result = automation_service.execute_rule(
        db,
        rule,
        triggered_by="admin.bp",
        notifier=WhatsAppNotifier(access_token="", phone_number_id=""),
    )

    assert result.threshold_matched is True
    assert result.deliveries[0].status == "dry_run"
    assert db.query(AutomationDelivery).count() == 1


def test_execute_rule_nao_envia_quando_limiar_nao_atingido(db, monkeypatch) -> None:
    rule = _rule(threshold_value=3000)
    db.add(rule)
    db.commit()
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "prontuario.qtd_critico",
        ("Teste", lambda: 2392.0),
    )
    notifier = MagicMock(spec=WhatsAppNotifier)

    result = automation_service.execute_rule(
        db, rule, triggered_by="scheduler", notifier=notifier
    )

    assert result.threshold_matched is False
    assert result.deliveries[0].status == "not_triggered"
    notifier.send.assert_not_called()


def test_execute_rule_pct_change_sem_execucao_anterior_nao_dispara(db, monkeypatch) -> None:
    rule = _rule(condition_type="pct_change", operator="<=", threshold_value=-10)
    db.add(rule)
    db.commit()
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "prontuario.qtd_critico",
        ("Teste", lambda: 100.0),
    )
    notifier = MagicMock(spec=WhatsAppNotifier)

    result = automation_service.execute_rule(
        db, rule, triggered_by="scheduler", notifier=notifier
    )

    assert result.threshold_matched is False
    assert "anterior" in result.deliveries[0].detail
    notifier.send.assert_not_called()


def test_execute_rule_pct_change_dispara_em_queda_percentual(db, monkeypatch) -> None:
    rule = _rule(condition_type="pct_change", operator="<=", threshold_value=-10)
    db.add(rule)
    db.commit()
    # Execução anterior com valor 100 — a de agora cai pra 80 (queda de 20%, que
    # bate a condição "<=-10%") mesmo sem cruzar nenhum limite fixo.
    db.add(
        AutomationDelivery(
            rule_id=rule.id,
            triggered_by="scheduler",
            metric_value=100.0,
            threshold_matched=False,
            status="not_triggered",
        )
    )
    db.commit()
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "prontuario.qtd_critico",
        ("Teste", lambda: 80.0),
    )

    result = automation_service.execute_rule(
        db,
        rule,
        triggered_by="scheduler",
        notifier=WhatsAppNotifier(access_token="", phone_number_id=""),
    )

    assert result.threshold_matched is True
    assert result.deliveries[0].status == "dry_run"


def test_run_due_processa_apenas_vencidas_e_reagenda(db, monkeypatch) -> None:
    now = datetime.now(UTC)
    due = _rule(next_run_at=now - timedelta(minutes=1))
    future = _rule(name="Futura", next_run_at=now + timedelta(hours=1))
    db.add_all([due, future])
    db.commit()
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "prontuario.qtd_critico",
        ("Teste", lambda: 2392.0),
    )

    results = automation_service.run_due_rules(
        db,
        now=now,
        notifier=WhatsAppNotifier(access_token="", phone_number_id=""),
    )

    assert len(results) == 1
    assert due.next_run_at.replace(tzinfo=UTC) == now + timedelta(minutes=60)
    assert future.next_run_at.replace(tzinfo=UTC) > now


def test_whatsapp_erro_http_e_registrado_sem_expor_token() -> None:
    notifier = WhatsAppNotifier(access_token="segredo", phone_number_id="phone-id")
    with patch(
        "app.notify.whatsapp.httpx.post", side_effect=httpx.ConnectError("offline")
    ):
        result = notifier.send(
            NotificationMessage(title="Alerta", body="Teste", recipient="5591999990000")
        )
    assert result.ok is False
    assert "segredo" not in (result.detail or "")
