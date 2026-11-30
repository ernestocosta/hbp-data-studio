from unittest.mock import MagicMock, patch

import pytest

from app.auth.mv_auth import MvAuthError, authenticate


def _client_retornando(
    resultado_login: str,
    perfil: list[dict] | None = None,
    cripto: list[dict] | None = None,
) -> MagicMock:
    client = MagicMock()

    def execute_named(query_name: str, params: dict):
        if query_name == "login_validate":
            return [{"resultado": resultado_login}]
        if query_name == "login_user_profile":
            return perfil if perfil is not None else []
        if query_name == "login_validate_cripto":
            return cripto if cripto is not None else []
        raise AssertionError(f"query inesperada: {query_name}")

    client.execute_named.side_effect = execute_named
    return client


@patch("app.auth.mv_auth.get_oracle_client")
def test_usuario_nao_cadastrado(mock_get_client):
    mock_get_client.return_value = _client_retornando("USUARIO NAO CADASTRADO")
    with pytest.raises(MvAuthError, match="USUARIO NAO CADASTRADO"):
        authenticate("INEXISTENTE", "qualquer")


@patch("app.auth.mv_auth.get_oracle_client")
def test_senha_invalida(mock_get_client):
    mock_get_client.return_value = _client_retornando("SENHA INVALIDA")
    with pytest.raises(MvAuthError, match="SENHA INVALIDA"):
        authenticate("F000126", "senha_errada")


@patch("app.auth.mv_auth.get_oracle_client")
def test_login_bem_sucedido_retorna_perfil(mock_get_client):
    perfil = [
        {
            "cd_usuario": "F000126",
            "nm_usuario": "FULANO DE TAL",
            "ds_email": "fulano@exemplo.org.br",
            "tp_privilegio": "U",
        }
    ]
    mock_get_client.return_value = _client_retornando("", perfil=perfil)
    resultado = authenticate("F000126", "senha_certa")
    assert resultado.cd_usuario == "F000126"
    assert resultado.nm_usuario == "FULANO DE TAL"
    assert resultado.tp_privilegio == "U"


@patch("app.auth.mv_auth.get_oracle_client")
def test_retorno_opaco_nao_e_exposto_ao_usuario(mock_get_client):
    """Regressão: um retorno não-vazio que não parece mensagem legível do MV (ex.:
    string alfanumérica mista, sem espaço) nunca deve ser repassado como está —
    encontrado em produção (2026-09-08) para uma conta com TP_STATUS fora do padrão.
    Cai no fallback via CRIPTO_DESCRIPTO; sem linha correspondente ali, continua
    rejeitando sem nunca vazar o token opaco pro usuário.
    """
    token_opaco = "S2CAICoHwOUQSNesQRkosw0XYZabcd"  # gitleaks:allow (valor ficticio de teste)
    mock_get_client.return_value = _client_retornando(token_opaco)
    with pytest.raises(MvAuthError) as exc_info:
        authenticate("F000126", "senha_certa")
    assert token_opaco not in str(exc_info.value)


@patch("app.auth.mv_auth.get_oracle_client")
def test_retorno_opaco_com_senha_valida_autentica_via_cripto(mock_get_client):
    """Caso real que motivou o fallback: conta com TP_STATUS='R' (ex.: F000126)
    faz a função nativa devolver um retorno opaco mesmo com a senha certa — a
    autenticação só se completa validando via CRIPTO_DESCRIPTO x CD_SENHA."""
    token_opaco = "S2CAICoHwOUQSNesQRkosw0XYZabcd"  # gitleaks:allow (valor ficticio de teste)
    mock_get_client.return_value = _client_retornando(
        token_opaco,
        cripto=[
            {
                "cd_usuario": "F000126",
                "nm_usuario": "FULANO DE TAL",
                "ds_email": "fulano@exemplo.org.br",
                "tp_privilegio": "U",
                "senha_valida": 1,
            }
        ],
    )
    resultado = authenticate("F000126", "senha_certa")
    assert resultado.cd_usuario == "F000126"
    assert token_opaco not in resultado.nm_usuario


@patch("app.auth.mv_auth.get_oracle_client")
def test_usuario_valido_mas_sem_perfil_ativo(mock_get_client):
    mock_get_client.return_value = _client_retornando("", perfil=[])
    with pytest.raises(MvAuthError, match="não encontrado ou inativo"):
        authenticate("F000126", "senha_certa")
