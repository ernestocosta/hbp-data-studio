import json
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.ai.providers import AIProviderError, GroqProvider
from app.api.dependencies.auth import CurrentUser, get_current_user
from app.core.config import get_settings
from app.database.postgres.session import get_db
from app.models.access import UserAccessAssignment
from app.models.indicator import Indicator, SemanticDataset
from app.schemas.ai import AIChatRequest, AIChatResponse, AIStatusResponse

router = APIRouter(prefix="/ai", tags=["ai"])
AuthenticatedUser = Annotated[CurrentUser, Depends(get_current_user)]
DbSession = Annotated[Session, Depends(get_db)]


def _ai_enabled() -> bool:
    return bool(get_settings().ai_enabled)


def _authorized_indicator_query(db: Session, user: CurrentUser):
    query = select(Indicator).options(
        selectinload(Indicator.dataset).selectinload(SemanticDataset.fields)
    )
    # `sensivel_lgpd` nunca entra no contexto da IA, nem pra admin — não é o mesmo
    # portão de "quem pode ver no Studio" (esse é papel-based, ver
    # `_can_view_sensitive_data` em routes/indicators.py); aqui é uma restrição a mais
    # porque o texto sai da plataforma pro provedor Groq. Ver docs/GOVERNANCA-DE-DADOS.md.
    query = query.where(Indicator.data_classification != "sensivel_lgpd")
    # Admin não pula o filtro de status aqui: esse catálogo alimenta o assistente de
    # IA (conversa sobre o catálogo governado), não a edição no Studio. Um indicador
    # de teste/rascunho criado por um admin pra validar o Studio não deve aparecer
    # como fonte pro copiloto só porque quem está logado tem papel admin — isso é o
    # que vazava indicadores "Teste ..."/"Reproducao crash ..." pro Assistente de
    # dados (achado em QA de 17/09). Admin ainda vê tudo sem restrição de domínio.
    if user.role == "admin":
        return query.where(Indicator.status == "published")

    assignments = db.scalars(
        select(UserAccessAssignment).where(
            UserAccessAssignment.cd_usuario == user.cd_usuario,
            UserAccessAssignment.is_active.is_(True),
            or_(
                UserAccessAssignment.expires_at.is_(None),
                UserAccessAssignment.expires_at > datetime.now(UTC),
            ),
        )
    ).all()
    if not assignments:
        return query.where(Indicator.id.is_(None))

    global_access = any(item.domain_id is None for item in assignments)
    if not global_access:
        domain_ids = {
            item.domain_id for item in assignments if item.domain_id is not None
        }
        query = query.where(Indicator.domain_id.in_(domain_ids))
    # Papel real vem dos assignments concedidos em /admin/accessos, não do
    # platform_users.role legado — ver app/api/dependencies/access.py.
    role_slugs = {item.role.slug for item in assignments}
    if not role_slugs & {"creator", "governance"}:
        query = query.where(Indicator.status == "published")
    return query


def _field_label(dataset: SemanticDataset, key: str) -> str:
    labels = {field.key: field.label for field in dataset.fields if field.is_visible}
    return labels.get(key, "Campo governado")


def _safe_definition(indicator: Indicator) -> dict[str, Any]:
    definition = indicator.definition or {}
    dataset = indicator.dataset
    measures = definition.get("measures") or (
        [definition["metric"]] if definition.get("metric") else []
    )
    return {
        "dimensions": [
            _field_label(dataset, key) for key in definition.get("dimensions", [])
        ],
        "measures": [
            {
                "field": "Linhas"
                if item.get("field") == "*"
                else _field_label(dataset, item.get("field", "")),
                "aggregation": item.get("aggregation", "count"),
                "label": item.get("label") or item.get("alias"),
            }
            for item in measures
        ],
        "visualization": (indicator.visualization or {}).get("type", "kpi"),
        "has_filters": bool(definition.get("filters")),
    }


def build_governed_context(indicators: list[Indicator]) -> str:
    catalog = [
        {
            "id": indicator.id,
            "name": indicator.name,
            "description": indicator.description,
            "status": indicator.status,
            "domain": indicator.dataset.domain_slug,
            "dataset": {
                "name": indicator.dataset.name,
                "description": indicator.dataset.description,
            },
            "definition": _safe_definition(indicator),
        }
        for indicator in indicators
    ]
    return json.dumps({"indicators": catalog}, ensure_ascii=False)


@router.get("/status", response_model=AIStatusResponse)
def ai_status(_: AuthenticatedUser) -> AIStatusResponse:
    provider = GroqProvider()
    enabled = _ai_enabled()
    return AIStatusResponse(
        enabled=enabled,
        configured=enabled and provider.configured,
        model=provider.model,
    )


@router.post("/chat", response_model=AIChatResponse)
def chat(
    payload: AIChatRequest,
    user: AuthenticatedUser,
    db: DbSession,
) -> AIChatResponse:
    provider = GroqProvider()
    if not _ai_enabled():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Assistente de IA desativado. Configure AI_ENABLED=true.",
        )
    if not provider.configured:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Assistente de IA indisponível: GROQ_API_KEY não configurada.",
        )

    query = _authorized_indicator_query(db, user)
    if payload.indicator_ids is not None:
        query = query.where(Indicator.id.in_(set(payload.indicator_ids)))
    indicators = list(
        db.scalars(query.order_by(Indicator.name).limit(20)).unique().all()
    )
    authorized_ids = {indicator.id for indicator in indicators}
    if payload.indicator_ids and authorized_ids != set(payload.indicator_ids):
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "Um ou mais indicadores não existem ou não estão autorizados para este usuário.",
        )

    try:
        answer = provider.chat(payload.question, build_governed_context(indicators))
    except AIProviderError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    return AIChatResponse(
        answer=answer,
        model=provider.model,
        indicator_ids=sorted(authorized_ids),
    )
