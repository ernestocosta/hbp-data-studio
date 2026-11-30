from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes import governance
from app.database.postgres.session import Base, get_db
from app.models import access, platform  # noqa: F401 - resolve FKs do metadata
from app.models.access import AccessDomain
from app.models.indicator import (
    DatasetField,
    Indicator,
    IndicatorChangeLog,
    SemanticDataset,
)


@contextmanager
def _client(role: str = "admin") -> Generator[TestClient, None, None]:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)
    with test_session() as db:
        domain = AccessDomain(slug="faturamento", name="Faturamento")
        dataset = SemanticDataset(
            slug="contas",
            name="Contas",
            domain_id=None,
            query_identifier="test.contas",
            status="active",
            default_parameters={},
            created_by="ADMIN",
            fields=[DatasetField(key="setor", label="Setor", data_type="string", sort_order=0)],
        )
        db.add_all([domain, dataset])
        db.flush()

        created_at = datetime.now(UTC) - timedelta(days=10)
        documented = Indicator(
            slug="documentado",
            name="Documentado",
            dataset_id=dataset.id,
            domain_id=domain.id,
            definition={"columns": ["setor"]},
            status="published",
            data_classification="interno",
            objective="Objetivo.",
            formula_description="Formula.",
            created_by="ADMIN",
            updated_by="ADMIN",
            created_at=created_at,
        )
        undocumented = Indicator(
            slug="sem-documentacao",
            name="Sem documentacao",
            dataset_id=dataset.id,
            domain_id=domain.id,
            definition={"columns": ["setor"]},
            status="published",
            data_classification="sensivel_lgpd",
            created_by="ADMIN",
            updated_by="ADMIN",
        )
        draft = Indicator(
            slug="rascunho",
            name="Rascunho",
            dataset_id=dataset.id,
            definition={"columns": ["setor"]},
            status="draft",
            created_by="ADMIN",
            updated_by="ADMIN",
        )
        db.add_all([documented, undocumented, draft])
        db.flush()

        db.add(
            IndicatorChangeLog(
                indicator_id=documented.id,
                changed_by="ADMIN",
                change_type="created",
                previous_status=None,
                new_status="draft",
                justification="Criacao inicial do indicador.",
                changed_at=created_at,
            )
        )
        db.add(
            IndicatorChangeLog(
                indicator_id=documented.id,
                changed_by="ADMIN",
                change_type="status_changed",
                previous_status="draft",
                new_status="published",
                justification="Validado.",
                changed_at=created_at + timedelta(days=4),
            )
        )
        db.commit()

    app = FastAPI()
    app.include_router(governance.router, prefix="/api/v1")

    def override_db():
        with test_session() as db:
            yield db

    user = CurrentUser("ADMIN", role)
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        yield TestClient(app)
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_governance_overview_aggregates_status_and_classification() -> None:
    with _client() as client:
        response = client.get("/api/v1/governance/overview")
        assert response.status_code == 200
        body = response.json()
        assert body["total_indicators"] == 3
        assert body["by_status"] == {"published": 2, "draft": 1}
        assert body["by_data_classification"] == {"interno": 2, "sensivel_lgpd": 1}


def test_governance_overview_flags_published_without_documentation() -> None:
    with _client() as client:
        body = client.get("/api/v1/governance/overview").json()
        slugs = {item["slug"] for item in body["published_missing_documentation"]}
        assert slugs == {"sem-documentacao"}


def test_governance_overview_computes_avg_days_to_publish() -> None:
    with _client() as client:
        body = client.get("/api/v1/governance/overview").json()
        assert body["avg_days_to_publish"] == 4.0


def test_governance_overview_lists_recent_changes_newest_first() -> None:
    with _client() as client:
        body = client.get("/api/v1/governance/overview").json()
        entries = body["recent_changes"]
        assert len(entries) == 2
        assert entries[0]["change_type"] == "status_changed"
        assert entries[1]["change_type"] == "created"


def test_governance_overview_requires_governance_role() -> None:
    with _client("usuario") as client:
        response = client.get("/api/v1/governance/overview")
        assert response.status_code == 403
