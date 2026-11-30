from collections.abc import Generator
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.routes import access_admin, auth
from app.auth.mv_auth import MvUserProfile
from app.database.postgres.session import Base, get_db
from app.models.access import AccessRequest
from app.models.platform import PlatformUser


class _Context:
    def __init__(self, client: TestClient, session_factory: sessionmaker[Session]) -> None:
        self.client = client
        self.session_factory = session_factory


def _settings() -> SimpleNamespace:
    return SimpleNamespace(
        app_env="development",
        app_name="BP Analytics Studio",
        local_admin_user="admin.bp",
        local_admin_password="senha-de-teste",
        local_admin_name="Administrador BP",
        local_faturamento_user="faturamento.bp",
        local_faturamento_password="senha-faturamento",
        local_faturamento_name="Equipe de Faturamento",
        local_bi_user="bi.bp",
        local_bi_password="senha-bi",
        local_bi_name="Equipe de BI",
        presidente_user="presidente",
        presidente_password="",
        presidente_name="Presidente",
        secret_key="chave-de-teste",
        jwt_algorithm="HS256",
        jwt_access_expire_minutes=480,
    )


@pytest.fixture
def ctx(monkeypatch) -> Generator[_Context, None, None]:
    monkeypatch.setattr(auth, "get_settings", _settings)
    monkeypatch.setattr("app.auth.security.get_settings", _settings)

    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)

    app = FastAPI()
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(access_admin.router, prefix="/api/v1")

    def override_db() -> Generator[Session, None, None]:
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    try:
        yield _Context(TestClient(app), test_session)
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def _mv_login(ctx: _Context, monkeypatch, *, usuario: str = "F000126") -> dict:
    monkeypatch.setattr(
        auth,
        "authenticate",
        lambda usuario_, senha: MvUserProfile(
            cd_usuario=usuario,
            nm_usuario="Fulano de Tal",
            ds_email="fulano@exemplo.org.br",
            tp_privilegio="U",
        ),
    )
    return ctx.client.post(
        "/api/v1/auth/login", json={"usuario": usuario, "senha": "senha-certa"}
    )


def _admin_headers(ctx: _Context) -> dict:
    response = ctx.client.post(
        "/api/v1/auth/login", json={"usuario": "admin.bp", "senha": "senha-de-teste"}
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_login_soulmv_novo_usuario_fica_pendente(ctx: _Context, monkeypatch) -> None:
    response = _mv_login(ctx, monkeypatch)
    assert response.status_code == 200
    body = response.json()
    assert body["usuario"]["pending"] is True
    assert body["usuario"]["role"] == "usuario"

    me = ctx.client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me.status_code == 200
    assert me.json()["pending"] is True


def test_login_local_bypass_nunca_fica_pendente(ctx: _Context) -> None:
    response = ctx.client.post(
        "/api/v1/auth/login", json={"usuario": "admin.bp", "senha": "senha-de-teste"}
    )
    assert response.status_code == 200
    assert response.json()["usuario"]["pending"] is False


def test_usuario_desativado_e_bloqueado_no_login(ctx: _Context, monkeypatch) -> None:
    first = _mv_login(ctx, monkeypatch)
    assert first.status_code == 200

    with ctx.session_factory() as db:
        user = db.get(PlatformUser, "F000126")
        user.is_active = False
        db.commit()

    blocked = _mv_login(ctx, monkeypatch)
    assert blocked.status_code == 403
    assert "desativada" in blocked.json()["detail"]


def test_usuario_reativado_apos_soft_delete_gera_nova_solicitacao(
    ctx: _Context, monkeypatch
) -> None:
    first = _mv_login(ctx, monkeypatch)
    assert first.status_code == 200

    from datetime import UTC, datetime

    with ctx.session_factory() as db:
        user = db.get(PlatformUser, "F000126")
        user.is_active = False
        user.deleted_at = datetime.now(UTC)
        db.commit()

    reactivated = _mv_login(ctx, monkeypatch)
    assert reactivated.status_code == 200
    assert reactivated.json()["usuario"]["pending"] is True

    with ctx.session_factory() as db:
        requests = list(
            db.scalars(
                select(AccessRequest)
                .where(AccessRequest.cd_usuario == "F000126")
                .order_by(AccessRequest.id)
            )
        )
        assert [r.status for r in requests] == ["rejected", "pending"]
        assert "reativado" in requests[0].review_notes


def test_admin_aprova_solicitacao_e_pending_vira_false(
    ctx: _Context, monkeypatch
) -> None:
    login = _mv_login(ctx, monkeypatch)
    user_token = login.json()["access_token"]
    admin_headers = _admin_headers(ctx)

    pending_list = ctx.client.get(
        "/api/v1/admin/access/requests", headers=admin_headers
    )
    assert pending_list.status_code == 200
    assert len(pending_list.json()) == 1
    request_id = pending_list.json()[0]["id"]
    assert pending_list.json()[0]["cd_usuario"] == "F000126"

    approve = ctx.client.post(
        f"/api/v1/admin/access/requests/{request_id}/approve",
        json={"review_notes": "Confirmado com a gestão."},
        headers=admin_headers,
    )
    assert approve.status_code == 200
    assert approve.json()["status"] == "approved"

    me = ctx.client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {user_token}"}
    )
    assert me.json()["pending"] is False

    duplicate = ctx.client.post(
        f"/api/v1/admin/access/requests/{request_id}/approve",
        json={},
        headers=admin_headers,
    )
    assert duplicate.status_code == 409


def test_admin_rejeita_solicitacao_mantem_pending(ctx: _Context, monkeypatch) -> None:
    login = _mv_login(ctx, monkeypatch)
    user_token = login.json()["access_token"]
    admin_headers = _admin_headers(ctx)

    request_id = ctx.client.get(
        "/api/v1/admin/access/requests", headers=admin_headers
    ).json()[0]["id"]

    reject = ctx.client.post(
        f"/api/v1/admin/access/requests/{request_id}/reject",
        json={"review_notes": "Conta não reconhecida pela gestão."},
        headers=admin_headers,
    )
    assert reject.status_code == 200
    assert reject.json()["status"] == "rejected"

    me = ctx.client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {user_token}"}
    )
    assert me.json()["pending"] is True
