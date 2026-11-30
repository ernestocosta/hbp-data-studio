from collections.abc import Generator
from contextlib import contextmanager
from typing import Callable

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes import indicators
from app.database.postgres.session import Base, get_db
from app.models.access import AccessDomain
from app.models.platform import PlatformUser


@contextmanager
def _harness() -> Generator[Callable[[str, str], TestClient], None, None]:
    """Um cliente por usuário simulado, todos apontando pro mesmo banco sqlite em
    memória — precisa de mais de um usuário porque o convite de colaborador só
    faz sentido testado do ponto de vista de quem convida E de quem foi convidado."""
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)
    with test_session() as db:
        db.add_all(
            [
                AccessDomain(slug="faturamento", name="Faturamento"),
                PlatformUser(cd_usuario="ADMIN", nm_usuario="Admin", role="admin"),
                PlatformUser(cd_usuario="F000126", nm_usuario="Fulano de Tal", role="usuario"),
            ]
        )
        db.commit()

    def make_client(cd_usuario: str, role: str) -> TestClient:
        app = FastAPI()
        app.include_router(indicators.router, prefix="/api/v1")
        user = CurrentUser(cd_usuario, role)

        def override_db() -> Generator[Session, None, None]:
            with test_session() as db:
                yield db

        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[indicators.editor_required] = lambda: user
        app.dependency_overrides[get_current_user] = lambda: user
        return TestClient(app)

    try:
        yield make_client
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_colaborador_convidado_ve_painel_publicado_fora_do_dominio() -> None:
    with _harness() as make_client:
        admin = make_client("ADMIN", "admin")
        viewer = make_client("F000126", "usuario")

        created = admin.post(
            "/api/v1/studio/dashboards",
            json={"slug": "painel-exec", "name": "Painel executivo", "items": []},
        )
        assert created.status_code == 201
        dashboard_id = created.json()["id"]

        # Sem convite ainda: o viewer (sem nenhum domínio atribuído) não vê o
        # painel em rascunho nem na listagem.
        assert viewer.get(f"/api/v1/studio/dashboards/{dashboard_id}").status_code == 404
        assert viewer.get("/api/v1/studio/dashboards").json() == []

        published = admin.patch(
            f"/api/v1/studio/dashboards/{dashboard_id}", json={"status": "published"}
        )
        assert published.status_code == 200

        # Publicado, mas sem convite: ainda invisível pro viewer (fora do domínio).
        assert viewer.get(f"/api/v1/studio/dashboards/{dashboard_id}").status_code == 404

        invite = admin.post(
            f"/api/v1/studio/dashboards/{dashboard_id}/collaborators",
            json={"cd_usuario": "f000126"},
        )
        assert invite.status_code == 200
        assert invite.json()["layout"]["collaborators"][0]["cd_usuario"] == "F000126"

        detail = viewer.get(f"/api/v1/studio/dashboards/{dashboard_id}")
        assert detail.status_code == 200
        assert detail.json()["name"] == "Painel executivo"

        listing = viewer.get("/api/v1/studio/dashboards").json()
        assert [item["id"] for item in listing] == [dashboard_id]

        removed = admin.delete(
            f"/api/v1/studio/dashboards/{dashboard_id}/collaborators/F000126"
        )
        assert removed.status_code == 200
        assert removed.json()["layout"]["collaborators"] == []

        assert viewer.get(f"/api/v1/studio/dashboards/{dashboard_id}").status_code == 404
        assert viewer.get("/api/v1/studio/dashboards").json() == []


def test_convite_rejeita_usuario_nunca_logado() -> None:
    with _harness() as make_client:
        admin = make_client("ADMIN", "admin")
        created = admin.post(
            "/api/v1/studio/dashboards",
            json={"slug": "painel-exec-2", "name": "Painel 2", "items": []},
        )
        dashboard_id = created.json()["id"]
        response = admin.post(
            f"/api/v1/studio/dashboards/{dashboard_id}/collaborators",
            json={"cd_usuario": "NAOEXISTE"},
        )
        assert response.status_code == 404
