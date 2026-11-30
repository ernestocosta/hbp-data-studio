import os
from typing import Protocol

import httpx

from app.core.config import get_settings


class AIProviderError(RuntimeError):
    pass


class AIProvider(Protocol):
    model: str

    def chat(self, question: str, context: str) -> str: ...


class GroqProvider:
    """Cliente mínimo para a API OpenAI-compatible oficial da Groq."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        base_url: str | None = None,
        timeout_seconds: float = 30,
    ) -> None:
        settings = get_settings()
        configured_key = getattr(settings, "groq_api_key", "") or os.getenv(
            "GROQ_API_KEY", ""
        )
        configured_model = getattr(settings, "groq_model", "") or os.getenv(
            "GROQ_MODEL", "llama-3.3-70b-versatile"
        )
        configured_url = getattr(settings, "groq_base_url", "") or os.getenv(
            "GROQ_BASE_URL", "https://api.groq.com/openai/v1"
        )
        self.api_key = api_key if api_key is not None else configured_key
        self.model = model or configured_model
        self.base_url = (base_url or configured_url).rstrip("/")
        self.timeout_seconds = timeout_seconds

    @property
    def configured(self) -> bool:
        return bool(self.api_key)

    def chat(self, question: str, context: str) -> str:
        if not self.configured:
            raise AIProviderError("GROQ_API_KEY não configurada.")
        try:
            response = httpx.post(
                f"{self.base_url}/chat/completions",
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": self.model,
                    "temperature": 0.2,
                    "messages": [
                        {
                            "role": "system",
                            "content": (
                                "Você é o assistente analítico da Beneficente Portuguesa do Pará. "
                                "Responda em português, usando apenas o catálogo governado fornecido. "
                                "Não invente valores, não solicite nem produza SQL, dados pessoais, "
                                "credenciais ou registros de pacientes. Se o contexto não bastar, diga isso."
                            ),
                        },
                        {
                            "role": "user",
                            "content": f"CONTEXTO GOVERNADO:\n{context}\n\nPERGUNTA:\n{question}",
                        },
                    ],
                },
                timeout=self.timeout_seconds,
            )
            response.raise_for_status()
            data = response.json()
            answer = data["choices"][0]["message"]["content"]
            if not isinstance(answer, str) or not answer.strip():
                raise AIProviderError("A Groq retornou uma resposta vazia.")
            return answer.strip()
        except AIProviderError:
            raise
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
            raise AIProviderError("Não foi possível obter resposta da Groq.") from exc
