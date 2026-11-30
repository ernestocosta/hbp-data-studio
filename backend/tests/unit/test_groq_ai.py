import json
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
import pytest
from fastapi import HTTPException

from app.ai.providers import AIProviderError, GroqProvider
from app.api.dependencies.auth import CurrentUser
from app.api.routes import ai as ai_routes
from app.api.routes.ai import build_governed_context
from app.schemas.ai import AIChatRequest


def test_groq_sem_chave_nao_faz_requisicao() -> None:
    provider = GroqProvider(api_key="")
    with (
        patch("app.ai.providers.httpx.post") as post,
        pytest.raises(AIProviderError, match="não configurada"),
    ):
        provider.chat("O que significa?", "{}")
    post.assert_not_called()


@patch("app.ai.providers.httpx.post")
def test_groq_usa_api_openai_compatible(mock_post) -> None:
    response = MagicMock()
    response.raise_for_status.return_value = None
    response.json.return_value = {
        "choices": [{"message": {"content": "O indicador está acima da meta."}}]
    }
    mock_post.return_value = response
    provider = GroqProvider(
        api_key="token-secreto",
        model="modelo-teste",
        base_url="https://api.groq.com/openai/v1/",
    )

    answer = provider.chat("Interprete", '{"indicators": []}')

    assert answer == "O indicador está acima da meta."
    assert mock_post.call_args.args[0] == (
        "https://api.groq.com/openai/v1/chat/completions"
    )
    request = mock_post.call_args.kwargs
    assert request["headers"]["Authorization"] == "Bearer token-secreto"
    assert request["json"]["model"] == "modelo-teste"
    assert request["json"]["messages"][0]["role"] == "system"


def test_groq_oculta_detalhes_de_falha_e_token() -> None:
    provider = GroqProvider(api_key="token-secreto")
    error = httpx.ConnectError("falha de rede")
    with (
        patch("app.ai.providers.httpx.post", side_effect=error),
        pytest.raises(AIProviderError) as exc_info,
    ):
        provider.chat("Interprete", "{}")
    assert "token-secreto" not in str(exc_info.value)
    assert "falha de rede" not in str(exc_info.value)


def test_contexto_governado_nao_inclui_sql_filtros_ou_linhas_mv() -> None:
    dataset = SimpleNamespace(
        name="Trâmites de prontuário",
        description="Fila agregada por setor",
        domain_slug="assistencial",
        query_identifier="prontuario.tramites",
        default_parameters={"sql": "SELECT * FROM DBAMV.PACIENTE"},
        fields=[
            SimpleNamespace(key="setor_atual", label="Setor", is_visible=True),
            SimpleNamespace(key="cd_paciente", label="Paciente", is_visible=False),
        ],
    )
    indicator = SimpleNamespace(
        id=7,
        name="Fila crítica",
        description="Prontuários com mais de 90 dias",
        status="published",
        dataset=dataset,
        definition={
            "dimensions": ["setor_atual"],
            "measures": [{"field": "*", "aggregation": "count"}],
            "filters": [{"field": "nm_paciente", "value": "MARIA DA SILVA"}],
            "rows": [{"nm_paciente": "MARIA DA SILVA"}],
        },
        visualization={"type": "bar"},
    )

    context = build_governed_context([indicator])
    parsed = json.loads(context)

    assert parsed["indicators"][0]["definition"]["dimensions"] == ["Setor"]
    assert "SELECT" not in context
    assert "DBAMV" not in context
    assert "MARIA DA SILVA" not in context
    assert "prontuario.tramites" not in context
    assert "setor_atual" not in context


def test_status_informa_desativado_e_nao_configurado(monkeypatch) -> None:
    monkeypatch.setattr(
        ai_routes, "get_settings", lambda: SimpleNamespace(ai_enabled=False)
    )
    monkeypatch.setattr(
        ai_routes,
        "GroqProvider",
        lambda: SimpleNamespace(configured=True, model="modelo-teste"),
    )

    result = ai_routes.ai_status(CurrentUser("usuario", "admin"))

    assert result.enabled is False
    assert result.configured is False


def test_chat_desativado_retorna_503_antes_de_consultar_banco(monkeypatch) -> None:
    monkeypatch.setattr(ai_routes, "_ai_enabled", lambda: False)
    monkeypatch.setattr(
        ai_routes,
        "GroqProvider",
        lambda: SimpleNamespace(configured=False, model="modelo-teste"),
    )

    with pytest.raises(HTTPException) as exc_info:
        ai_routes.chat(
            AIChatRequest(question="Explique o indicador"),
            CurrentUser("usuario", "admin"),
            None,
        )

    assert exc_info.value.status_code == 503
    assert "AI_ENABLED=true" in exc_info.value.detail
