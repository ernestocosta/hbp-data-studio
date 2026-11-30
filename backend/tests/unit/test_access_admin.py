from collections.abc import Generator
from contextlib import contextmanager

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser
from app.api.routes import access_admin
from app.database.postgres.session import Base, get_db
from app.main import app
from app.models.access import (
    AccessAuditEvent,
    AccessDomain,
    AccessRole,
    UserAccessAssignment,
)
from app.models.platform import PlatformUser


@contextmanager
def _client() -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)

    with test_session() as db:
        db.add_all(
            [
                PlatformUser(
                    cd_usuario="ADMIN",
                    nm_usuario="Administrador",
                    ds_email=None,
                    tp_privilegio_mv=None,
                    role="admin",
                ),
                PlatformUser(
                    cd_usuario="GESTOR1",
                    nm_usuario="Gestor de teste",
                    ds_email="gestor@example.org",
                    tp_privilegio_mv=None,
                    role="usuario",
                ),
                AccessRole(
                    slug="manager", name="Gestor", description="Consulta indicadores."
                ),
                AccessDomain(slug="faturamento", name="Faturamento", description=None),
            ]
        )
        db.commit()

    def override_db():
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[access_admin.admin_required] = lambda: CurrentUser(
        "ADMIN", "admin"
    )
    try:
        yield TestClient(app), test_session
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_overview_and_assignment_lifecycle():
    with _client() as (client, test_session):
        overview = client.get("/api/v1/admin/access/overview")
        assert overview.status_code == 200
        assert overview.json()["roles"][0]["slug"] == "manager"
        assert len(overview.json()["users"]) == 2

        created = client.post(
            "/api/v1/admin/access/users/GESTOR1/assignments",
            json={"role_slug": "manager", "domain_slug": "faturamento"},
        )
        assert created.status_code == 201
        assignment_id = created.json()["id"]
        assert created.json()["domain_slug"] == "faturamento"

        duplicate = client.post(
            "/api/v1/admin/access/users/GESTOR1/assignments",
            json={"role_slug": "manager", "domain_slug": "faturamento"},
        )
        assert duplicate.status_code == 409

        revoked = client.delete(f"/api/v1/admin/access/assignments/{assignment_id}")
        assert revoked.status_code == 204

        with test_session() as db:
            assignment = db.get(UserAccessAssignment, assignment_id)
            assert assignment is not None and assignment.is_active is False
            actions = db.scalars(
                select(AccessAuditEvent.action).order_by(AccessAuditEvent.id)
            ).all()
            assert actions == ["access.granted", "access.revoked"]

        audit = client.get("/api/v1/admin/access/audit-events")
        assert audit.status_code == 200
        events = audit.json()
        assert [event["action"] for event in events] == [
            "access.revoked",
            "access.granted",
        ]
        assert events[1]["target_id"] == str(assignment_id)

        filtered = client.get(
            "/api/v1/admin/access/audit-events", params={"action": "access.granted"}
        )
        assert [event["action"] for event in filtered.json()] == ["access.granted"]
