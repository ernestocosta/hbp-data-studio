from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database.postgres.session import Base
from app.models import access, indicator, platform, push  # noqa: F401 - resolve FKs do metadata
from app.models.automation import AutomationDelivery, AutomationRule
from app.notify.registry import _NOTIFIERS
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
        "recipients": ["-1001234567890"],
        "delivery_mode": "text",
        "message_template": "Fila atual: {metric_value}",
        "is_active": True,
        "created_by": "admin.bp",
    }
    values.update(overrides)
    return AutomationRule(**values)


def test_regra_sem_channel_explicito_usa_whatsapp_por_padrao(db) -> None:
    rule = _rule()
    db.add(rule)
    db.commit()
    db.refresh(rule)
    assert rule.channel == "whatsapp"


@patch("app.notify.telegram.get_settings")
@patch("app.notify.telegram.httpx.post")
def test_execute_rule_canal_telegram_usa_o_registry(mock_post, mock_settings, db, monkeypatch) -> None:
    mock_settings.return_value = MagicMock(
        telegram_bot_token="123:abc", telegram_default_chat_id=""
    )
    mock_post.return_value = MagicMock(raise_for_status=lambda: None)

    rule = _rule(channel="telegram", recipients=["-1001234567890"])
    db.add(rule)
    db.commit()
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "prontuario.qtd_critico",
        ("Teste", lambda: 2392.0),
    )

    result = automation_service.execute_rule(db, rule, triggered_by="admin.bp")

    assert result.threshold_matched is True
    assert result.deliveries[0].status == "sent"
    # chat_id não é telefone — não passa pela normalização de dígitos do WhatsApp
    assert (
        db.query(AutomationDelivery).first().recipient == "-1001234567890"
    )
    mock_post.assert_called_once()


def test_execute_rule_canal_whatsapp_continua_normalizando_telefone(
    db, monkeypatch
) -> None:
    # `registry._NOTIFIERS["whatsapp"]` é um singleton construído na importação
    # do módulo (WhatsAppChannel.__init__ já instancia WhatsAppNotifier() com o
    # settings real da época) — patchear `get_settings` durante o teste não
    # muda esse objeto já construído. Zera os atributos já lidos direto no
    # singleton; monkeypatch desfaz sozinho no fim do teste.
    whatsapp_meta = _NOTIFIERS["whatsapp"].meta
    monkeypatch.setattr(whatsapp_meta, "access_token", "")
    monkeypatch.setattr(whatsapp_meta, "phone_number_id", "")
    rule = _rule(
        channel="whatsapp",
        recipients=["+55 (91) 99999-0000"],
    )
    db.add(rule)
    db.commit()
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "prontuario.qtd_critico",
        ("Teste", lambda: 2392.0),
    )

    result = automation_service.execute_rule(db, rule, triggered_by="admin.bp")

    assert result.deliveries[0].status == "dry_run"  # sem credencial Meta no teste
    assert db.query(AutomationDelivery).first().recipient == "5591999990000"
