from collections.abc import Generator
from datetime import UTC, datetime, timedelta

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes import indicators
from app.database.postgres.session import Base, get_db
from app.models.indicator import Dashboard
from app.services.dashboard_schedule_service import run_due_dashboard_schedules


def _client() -> tuple[TestClient, sessionmaker[Session]]:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)

    app = FastAPI()
    app.include_router(indicators.router, prefix="/api/v1")
    user = CurrentUser("ADMIN", "admin")

    def override_db() -> Generator[Session, None, None]:
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[indicators.editor_required] = lambda: user
    app.dependency_overrides[get_current_user] = lambda: user
    return TestClient(app), test_session


def test_configura_agendamento_via_api() -> None:
    client, _ = _client()
    created = client.post(
        "/api/v1/studio/dashboards",
        json={"slug": "painel-agendado", "name": "Painel agendado", "items": []},
    )
    dashboard_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/studio/dashboards/{dashboard_id}/schedule",
        json={"enabled": True, "frequency": "weekly", "recipients": ["gestor@exemplo.org.br"]},
    )
    assert response.status_code == 200
    schedule = response.json()["layout"]["schedule"]
    assert schedule == {
        "enabled": True,
        "frequency": "weekly",
        "recipients": ["gestor@exemplo.org.br"],
        "last_sent_at": None,
    }


def test_envio_agendado_marca_last_sent_at_e_gera_link() -> None:
    _, session_factory = _client()
    with session_factory() as db:
        dashboard = Dashboard(
            slug="painel-semanal",
            name="Painel semanal",
            status="published",
            layout={
                "items": [],
                "schedule": {
                    "enabled": True,
                    "frequency": "weekly",
                    "recipients": ["gestor@exemplo.org.br"],
                    "last_sent_at": None,
                },
            },
            items=[],
            filters=[],
            created_by="ADMIN",
            updated_by="ADMIN",
        )
        db.add(dashboard)
        db.commit()
        db.refresh(dashboard)
        dashboard_id = dashboard.id

    with session_factory() as db:
        processed = run_due_dashboard_schedules(db)
    assert processed == 1

    with session_factory() as db:
        refreshed = db.get(Dashboard, dashboard_id)
        assert refreshed is not None
        assert refreshed.share_token is not None
        assert refreshed.layout["schedule"]["last_sent_at"] is not None

    # Rodando de novo imediatamente não reenvia — só passou segundos, não 7 dias.
    with session_factory() as db:
        assert run_due_dashboard_schedules(db) == 0


def test_envio_agendado_ignora_painel_desligado_ou_rascunho() -> None:
    _, session_factory = _client()
    with session_factory() as db:
        db.add_all(
            [
                Dashboard(
                    slug="desligado",
                    name="Desligado",
                    status="published",
                    layout={"items": [], "schedule": {"enabled": False, "frequency": "weekly", "recipients": ["a@exemplo.org.br"]}},
                    items=[],
                    filters=[],
                    created_by="ADMIN",
                    updated_by="ADMIN",
                ),
                Dashboard(
                    slug="rascunho",
                    name="Rascunho",
                    status="draft",
                    layout={"items": [], "schedule": {"enabled": True, "frequency": "weekly", "recipients": ["a@exemplo.org.br"]}},
                    items=[],
                    filters=[],
                    created_by="ADMIN",
                    updated_by="ADMIN",
                ),
            ]
        )
        db.commit()

    with session_factory() as db:
        assert run_due_dashboard_schedules(db) == 0


def test_envio_agendado_respeita_frequencia_mensal_ainda_nao_vencida() -> None:
    _, session_factory = _client()
    recent = (datetime.now(UTC) - timedelta(days=3)).isoformat()
    with session_factory() as db:
        db.add(
            Dashboard(
                slug="painel-mensal",
                name="Painel mensal",
                status="published",
                layout={
                    "items": [],
                    "schedule": {
                        "enabled": True,
                        "frequency": "monthly",
                        "recipients": ["gestor@exemplo.org.br"],
                        "last_sent_at": recent,
                    },
                },
                items=[],
                filters=[],
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )
        db.commit()

    with session_factory() as db:
        assert run_due_dashboard_schedules(db) == 0
