from collections.abc import Generator
from types import SimpleNamespace

import pyotp
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.routes import auth
from app.database.postgres.session import Base, get_db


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
        secret_key="chave-de-teste",
        jwt_algorithm="HS256",
        jwt_access_expire_minutes=480,
    )


@pytest.fixture
def client(monkeypatch) -> Generator[TestClient, None, None]:
    monkeypatch.setattr(auth, "get_settings", _settings)
    monkeypatch.setattr("app.auth.security.get_settings", _settings)

    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)

    app = FastAPI()
    app.include_router(auth.router, prefix="/api/v1")

    def override_db() -> Generator[Session, None, None]:
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    try:
        yield TestClient(app)
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def _login(client: TestClient) -> dict:
    response = client.post(
        "/api/v1/auth/login", json={"usuario": "admin.bp", "senha": "senha-de-teste"}
    )
    assert response.status_code == 200
    return response.json()


def test_login_sem_mfa_configurado_retorna_token_direto(client: TestClient) -> None:
    body = _login(client)
    assert body.get("mfa_required", False) is False
    assert body["access_token"]
    assert body["usuario"]["mfa_enabled"] is False


def test_fluxo_completo_de_configuracao_e_verificacao_de_mfa(client: TestClient) -> None:
    body = _login(client)
    token = body["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    setup = client.post("/api/v1/auth/mfa/setup", headers=headers)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert "otpauth://" in setup.json()["otpauth_url"]

    wrong_enable = client.post(
        "/api/v1/auth/mfa/enable", json={"code": "000000"}, headers=headers
    )
    assert wrong_enable.status_code == 401

    valid_code = pyotp.TOTP(secret).now()
    enable = client.post(
        "/api/v1/auth/mfa/enable", json={"code": valid_code}, headers=headers
    )
    assert enable.status_code == 204

    # Login de novo já com MFA habilitado: senha certa não basta mais.
    second_login = client.post(
        "/api/v1/auth/login", json={"usuario": "admin.bp", "senha": "senha-de-teste"}
    )
    assert second_login.status_code == 200
    pending = second_login.json()
    assert pending["mfa_required"] is True
    assert "access_token" not in pending
    mfa_token = pending["mfa_token"]

    wrong_verify = client.post(
        "/api/v1/auth/mfa/verify", json={"mfa_token": mfa_token, "code": "111111"}
    )
    assert wrong_verify.status_code == 401

    verify = client.post(
        "/api/v1/auth/mfa/verify",
        json={"mfa_token": mfa_token, "code": pyotp.TOTP(secret).now()},
    )
    assert verify.status_code == 200
    verified = verify.json()
    assert verified["mfa_required"] is False
    assert verified["access_token"]
    assert verified["usuario"]["mfa_enabled"] is True

    # Um token de acesso normal não serve pra "provar" o MFA.
    reuse_access_token = client.post(
        "/api/v1/auth/mfa/verify", json={"mfa_token": token, "code": pyotp.TOTP(secret).now()}
    )
    assert reuse_access_token.status_code == 401

    new_headers = {"Authorization": f"Bearer {verified['access_token']}"}
    disable = client.post("/api/v1/auth/mfa/disable", headers=new_headers)
    assert disable.status_code == 204

    third_login = _login(client)
    assert third_login.get("mfa_required", False) is False
