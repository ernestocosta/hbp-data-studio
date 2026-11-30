from collections import Counter, defaultdict
from statistics import mean
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies.access import require_assigned_role
from app.api.dependencies.auth import CurrentUser
from app.database.postgres.session import get_db
from app.models.access import AccessDomain
from app.models.indicator import (
    Indicator,
    IndicatorChangeLog,
    SemanticDataset,
    SemanticDatasetChangeLog,
)
from app.schemas.governance import (
    GovernanceOverview,
    IndicatorAuditItem,
    RecentChangeItem,
)

router = APIRouter(prefix="/governance", tags=["governance"])
governance_required = require_assigned_role("governance")
GovernanceUser = Annotated[CurrentUser, Depends(governance_required)]
DbSession = Annotated[Session, Depends(get_db)]

RECENT_CHANGES_LIMIT = 20


@router.get("/overview", response_model=GovernanceOverview)
def governance_overview(_: GovernanceUser, db: DbSession) -> GovernanceOverview:
    """Painel de auditoria só-leitura pra Administração/Governança — não
    calcula nada que o Studio já não guarde, só agrega pra dar uma visão de
    maturidade sem abrir indicador por indicador. Ver
    docs/GOVERNANCA-DE-DADOS.md, item 2 dos próximos passos."""
    indicators = list(db.scalars(select(Indicator)).all())
    domain_slugs = dict(db.execute(select(AccessDomain.id, AccessDomain.slug)).all())

    by_status = Counter(item.status for item in indicators)
    by_data_classification = Counter(item.data_classification for item in indicators)

    missing_documentation = [
        IndicatorAuditItem(
            id=item.id,
            slug=item.slug,
            name=item.name,
            status=item.status,
            domain_slug=domain_slugs.get(item.domain_id) if item.domain_id else None,
            dataset_id=item.dataset_id,
        )
        for item in indicators
        if item.status in {"approved", "published"}
        and not ((item.objective or "").strip() and (item.formula_description or "").strip())
    ]

    logs = list(
        db.scalars(select(IndicatorChangeLog).order_by(IndicatorChangeLog.changed_at)).all()
    )
    logs_by_indicator: dict[int, list[IndicatorChangeLog]] = defaultdict(list)
    for log in logs:
        logs_by_indicator[log.indicator_id].append(log)

    days_to_publish: list[float] = []
    for indicator in indicators:
        first_published = next(
            (entry for entry in logs_by_indicator.get(indicator.id, []) if entry.new_status == "published"),
            None,
        )
        if first_published is not None:
            delta = first_published.changed_at - indicator.created_at
            days_to_publish.append(max(delta.total_seconds() / 86400, 0.0))

    indicator_names = {item.id: item.name for item in indicators}
    dataset_names = dict(db.execute(select(SemanticDataset.id, SemanticDataset.name)).all())
    dataset_logs = list(
        db.scalars(
            select(SemanticDatasetChangeLog).order_by(SemanticDatasetChangeLog.changed_at)
        ).all()
    )

    recent_entries: list[RecentChangeItem] = [
        RecentChangeItem(
            entity_type="indicator",
            indicator_id=entry.indicator_id,
            indicator_name=indicator_names.get(entry.indicator_id, "Indicador removido"),
            changed_by=entry.changed_by,
            changed_at=entry.changed_at,
            change_type=entry.change_type,
            previous_status=entry.previous_status,
            new_status=entry.new_status,
            justification=entry.justification,
        )
        for entry in logs
    ] + [
        RecentChangeItem(
            entity_type="dataset",
            dataset_id=entry.dataset_id,
            dataset_name=dataset_names.get(entry.dataset_id, "Fonte removida"),
            changed_by=entry.changed_by,
            changed_at=entry.changed_at,
            change_type=entry.change_type,
            justification=entry.justification,
        )
        for entry in dataset_logs
    ]
    recent_changes = sorted(
        recent_entries, key=lambda entry: entry.changed_at, reverse=True
    )[:RECENT_CHANGES_LIMIT]

    return GovernanceOverview(
        total_indicators=len(indicators),
        by_status=dict(by_status),
        by_data_classification=dict(by_data_classification),
        published_missing_documentation=missing_documentation,
        avg_days_to_publish=round(mean(days_to_publish), 1) if days_to_publish else None,
        recent_changes=recent_changes,
    )
