import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database.postgres.session import Base
from app.models import access, indicator, platform, push  # noqa: F401 - resolve FKs do metadata
from app.models.automation import AutomationRule
from app.services import automation_service


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


def _rule(name: str, channel: str, recipients: list[str], **overrides):
    values = {
        "name": name,
        "channel": channel,
        "metric_key": "prontuario.qtd_critico",
        "operator": ">",
        "threshold_value": 100,
        "schedule_label": "A cada hora",
        "schedule_interval_minutes": 60,
        "timezone": "America/Sao_Paulo",
        "recipients": recipients,
        "delivery_mode": "text",
        "message_template": "Fila atual: {metric_value}",
        "is_active": True,
        "created_by": "admin.bp",
    }
    values.update(overrides)
    return AutomationRule(**values)


def test_lista_agrupa_o_mesmo_destinatario_de_varias_regras(db) -> None:
    db.add_all(
        [
            _rule("Contas retidas", "email", ["Gestor@exemplo.org.br", "outro@exemplo.org.br"]),
            _rule("Fila crítica", "email", ["gestor@exemplo.org.br"]),
            _rule("Fila WhatsApp", "whatsapp", ["+55 (91) 99999-0000"]),
        ]
    )
    db.commit()

    itens = automation_service.list_recipients(db)
    por_destino = {(item.channel, item.recipient.lower()): item for item in itens}

    assert len(itens) == 3
    gestor = por_destino[("email", "gestor@exemplo.org.br")]
    assert [rule.name for rule in gestor.rules] == ["Contas retidas", "Fila crítica"]
    assert ("whatsapp", "5591999990000") in por_destino


def test_remover_tira_de_todas_as_regras_e_pausa_a_que_ficar_vazia(db) -> None:
    contas = _rule("Contas retidas", "email", ["gestor@exemplo.org.br", "outro@exemplo.org.br"])
    fila = _rule("Fila crítica", "email", ["GESTOR@exemplo.org.br"])
    # Mesmo texto em outro canal: não pode ser mexido.
    telegram = _rule("Telegram", "telegram", ["gestor@exemplo.org.br"])
    db.add_all([contas, fila, telegram])
    db.commit()

    result = automation_service.remove_recipient(
        db, "email", "gestor@exemplo.org.br", removed_by="admin.bp"
    )

    for rule in (contas, fila, telegram):
        db.refresh(rule)
    assert contas.recipients == ["outro@exemplo.org.br"]
    assert contas.is_active is True
    assert fila.recipients == []
    assert fila.is_active is False
    assert telegram.recipients == ["gestor@exemplo.org.br"]
    assert [rule.name for rule in result.updated_rules] == ["Contas retidas", "Fila crítica"]
    assert [rule.name for rule in result.paused_rules] == ["Fila crítica"]


def test_remover_whatsapp_reconhece_telefone_em_outro_formato(db) -> None:
    rule = _rule("Fila WhatsApp", "whatsapp", ["+55 (91) 99999-0000", "5591988887777"])
    db.add(rule)
    db.commit()

    automation_service.remove_recipient(db, "whatsapp", "5591999990000", removed_by="admin.bp")

    db.refresh(rule)
    assert rule.recipients == ["5591988887777"]
    assert rule.is_active is True


def test_remover_destinatario_inexistente_da_erro(db) -> None:
    db.add(_rule("Contas retidas", "email", ["gestor@exemplo.org.br"]))
    db.commit()

    with pytest.raises(ValueError):
        automation_service.remove_recipient(
            db, "email", "ninguem@exemplo.org.br", removed_by="admin.bp"
        )
