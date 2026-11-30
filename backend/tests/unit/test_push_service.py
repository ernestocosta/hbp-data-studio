from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database.postgres.session import Base
from app.models.push import PushSubscription  # noqa: F401 — registra a tabela no Base.metadata
from app.schemas.push import PushKeys, SubscriptionRequest
from app.services import push_service


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    session = Session()
    yield session
    session.close()


def _payload(endpoint="https://push.example/abc"):
    return SubscriptionRequest(
        endpoint=endpoint, keys=PushKeys(p256dh="pkey", auth="akey")
    )


def test_salvar_inscricao_cria_nova(db):
    push_service.salvar_inscricao(db, "F000126", _payload())
    inscricoes = db.query(PushSubscription).all()
    assert len(inscricoes) == 1
    assert inscricoes[0].cd_usuario == "F000126"


def test_salvar_inscricao_atualiza_existente(db):
    push_service.salvar_inscricao(db, "F000126", _payload())
    push_service.salvar_inscricao(db, "F000126", _payload())  # mesmo endpoint
    assert db.query(PushSubscription).count() == 1


def test_remover_inscricao(db):
    push_service.salvar_inscricao(db, "F000126", _payload())
    push_service.remover_inscricao(db, "https://push.example/abc")
    assert db.query(PushSubscription).count() == 0


@patch("app.services.push_service.webpush")
@patch("app.services.push_service.get_settings")
def test_enviar_para_usuario_sucesso(mock_settings, mock_webpush, db):
    mock_settings.return_value = MagicMock(
        vapid_private_key="priv", vapid_subject="mailto:a@b.com"
    )
    push_service.salvar_inscricao(db, "F000126", _payload())

    enviados, falhas = push_service.enviar_para_usuario(db, "F000126", "Título", "Corpo")

    assert enviados == 1
    assert falhas == 0
    mock_webpush.assert_called_once()


@patch("app.services.push_service.webpush")
@patch("app.services.push_service.get_settings")
def test_enviar_para_usuario_remove_inscricao_expirada(mock_settings, mock_webpush, db):
    from pywebpush import WebPushException

    mock_settings.return_value = MagicMock(
        vapid_private_key="priv", vapid_subject="mailto:a@b.com"
    )
    push_service.salvar_inscricao(db, "F000126", _payload())

    erro = WebPushException("expirado")
    erro.response = MagicMock(status_code=410)
    mock_webpush.side_effect = erro

    enviados, falhas = push_service.enviar_para_usuario(db, "F000126", "Título", "Corpo")

    assert enviados == 0
    assert falhas == 1
    assert db.query(PushSubscription).count() == 0
