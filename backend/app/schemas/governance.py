from datetime import datetime

from pydantic import BaseModel


class IndicatorAuditItem(BaseModel):
    """Indicador publicado/aprovado sem objetivo ou memoria de calculo — nao
    deveria existir depois do portao de 2026-09-19, mas serve de auditoria
    pra indicadores criados antes dessa exigencia entrar em vigor."""

    id: int
    slug: str
    name: str
    status: str
    domain_slug: str | None
    dataset_id: int


class RecentChangeItem(BaseModel):
    # `entity_type` distingue mudanca de indicador (status) de mudanca de SQL
    # de dataset (SQL Lab) — os dois compartilham a mesma trilha "Mudancas
    # recentes" da Governanca, mas so um dos pares indicator_*/dataset_* vem
    # preenchido conforme o tipo.
    entity_type: str = "indicator"
    indicator_id: int | None = None
    indicator_name: str | None = None
    dataset_id: int | None = None
    dataset_name: str | None = None
    changed_by: str
    changed_at: datetime
    change_type: str
    previous_status: str | None = None
    new_status: str | None = None
    justification: str | None = None


class GovernanceOverview(BaseModel):
    total_indicators: int
    by_status: dict[str, int]
    by_data_classification: dict[str, int]
    published_missing_documentation: list[IndicatorAuditItem]
    avg_days_to_publish: float | None
    recent_changes: list[RecentChangeItem]
