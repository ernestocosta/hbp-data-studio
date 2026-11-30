from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.api.routes import auth
from app.schemas.auth import LoginRequest


def _settings(*, environment: str = "development") -> SimpleNamespace:
    return SimpleNamespace(
        app_env=environment,
        local_admin_user="admin.bp",
        local_admin_password="senha-de-teste",
        local_admin_name="Administrador BP",
        local_faturamento_user="faturamento.bp",
        local_faturamento_password="senha-faturamento",
        local_faturamento_name="Equipe de Faturamento",
        local_bi_user="bi.bp",
        local_bi_password="senha-bi",
        local_bi_name="Equipe de BI",
    )


def test_local_admin_so_e_aceito_em_desenvolvimento(monkeypatch) -> None:
    monkeypatch.setattr(auth, "get_settings", lambda: _settings())

    perfil = auth._authenticate_local_admin(
        LoginRequest(usuario="ADMIN.BP", senha="senha-de-teste")
    )

    assert perfil is not None
    assert perfil.cd_usuario == "admin.bp"
    assert perfil.nm_usuario == "Administrador BP"


def test_local_admin_rejeita_senha_incorreta(monkeypatch) -> None:
    monkeypatch.setattr(auth, "get_settings", lambda: _settings())

    with pytest.raises(HTTPException) as exc_info:
        auth._authenticate_local_admin(
            LoginRequest(usuario="admin.bp", senha="incorreta")
        )

    assert exc_info.value.status_code == 401


def test_local_admin_fica_desativado_em_producao(monkeypatch) -> None:
    monkeypatch.setattr(
        auth, "get_settings", lambda: _settings(environment="production")
    )

    perfil = auth._authenticate_local_admin(
        LoginRequest(usuario="admin.bp", senha="senha-de-teste")
    )

    assert perfil is None


def test_usuario_local_faturamento_so_existe_em_desenvolvimento(monkeypatch) -> None:
    monkeypatch.setattr(auth, "get_settings", lambda: _settings())
    perfil = auth._authenticate_local_faturamento(
        LoginRequest(usuario="FATURAMENTO.BP", senha="senha-faturamento")
    )
    assert perfil is not None
    assert perfil.cd_usuario == "faturamento.bp"
    assert perfil.nm_usuario == "Equipe de Faturamento"

    monkeypatch.setattr(
        auth, "get_settings", lambda: _settings(environment="production")
    )
    assert (
        auth._authenticate_local_faturamento(
            LoginRequest(usuario="faturamento.bp", senha="senha-faturamento")
        )
        is None
    )


def test_usuario_local_bi_so_existe_em_desenvolvimento(monkeypatch) -> None:
    monkeypatch.setattr(auth, "get_settings", lambda: _settings())
    perfil = auth._authenticate_local_bi(
        LoginRequest(usuario="BI.BP", senha="senha-bi")
    )
    assert perfil is not None
    assert perfil.cd_usuario == "bi.bp"
    assert perfil.nm_usuario == "Equipe de BI"

    monkeypatch.setattr(
        auth, "get_settings", lambda: _settings(environment="production")
    )
    assert (
        auth._authenticate_local_bi(
            LoginRequest(usuario="bi.bp", senha="senha-bi")
        )
        is None
    )
