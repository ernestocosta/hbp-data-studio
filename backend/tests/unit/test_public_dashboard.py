from collections.abc import Generator
from contextlib import contextmanager

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes import indicators, public
from app.database.postgres.session import Base, get_db
from app.models import access, platform  # noqa: F401 - resolve FKs do metadata
from app.models.indicator import Dashboard, DatasetField, Indicator, SemanticDataset
from app.services import indicator_service


@contextmanager
def _client() -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)
    with test_session() as db:
        dataset = SemanticDataset(
            slug="contas",
            name="Contas",
            domain_id=None,
            query_identifier="test.contas",
            status="active",
            default_parameters={},
            created_by="ADMIN",
            fields=[
                DatasetField(key="setor", label="Setor", data_type="string", semantic_type="dimension", sort_order=0),
                DatasetField(key="valor", label="Valor", data_type="number", semantic_type="measure", default_aggregation="sum", sort_order=1),
            ],
        )
        db.add(dataset)
        db.flush()
        db.add(
            Indicator(
                slug="valor-por-setor",
                name="Valor por setor",
                dataset_id=dataset.id,
                definition={
                    "dimensions": ["setor"],
                    "metric": {"field": "valor", "aggregation": "sum", "alias": "total"},
                },
                visualization={"type": "bar"},
                status="published",
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )
        db.add(
            Dashboard(
                slug="painel-publico",
                name="Painel publico",
                status="published",
                layout={"items": [{"id": "t1", "indicatorId": 1, "title": "Valor por setor", "visualization": {"type": "bar"}, "size": "wide", "order": 0}]},
                filters=[],
                share_token="token-valido",
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )
        db.add(
            Indicator(
                slug="indicador-sensivel",
                name="Indicador sensivel",
                dataset_id=dataset.id,
                definition={"dimensions": ["setor"]},
                status="published",
                data_classification="sensivel_lgpd",
                objective="Teste.",
                formula_description="Teste.",
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )
        db.add(
            Dashboard(
                slug="painel-lgpd",
                name="Painel com indicador sensivel",
                status="published",
                layout={"items": [{"id": "t1", "indicatorId": 2, "title": "Indicador sensivel", "visualization": {"type": "bar"}, "size": "wide", "order": 0}]},
                filters=[],
                share_token="token-lgpd",
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )
        db.add(
            Dashboard(
                slug="painel-rascunho",
                name="Painel rascunho",
                status="draft",
                layout={"items": []},
                filters=[],
                share_token="token-rascunho",
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )
        db.commit()

    app = FastAPI()
    app.include_router(indicators.router, prefix="/api/v1")
    app.include_router(public.router, prefix="/api/v1")

    def override_db():
        with test_session() as db:
            yield db

    user = CurrentUser("ADMIN", "admin")
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[indicators.editor_required] = lambda: user
    app.dependency_overrides[get_current_user] = lambda: user
    previous = dict(indicator_service.SOURCE_EXECUTORS)
    indicator_service.SOURCE_EXECUTORS["test.contas"] = lambda _: [
        {"setor": "A", "valor": 10},
        {"setor": "B", "valor": 8},
    ]
    try:
        yield TestClient(app), test_session
    finally:
        indicator_service.SOURCE_EXECUTORS.clear()
        indicator_service.SOURCE_EXECUTORS.update(previous)
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_public_dashboard_returns_resolved_tiles_without_auth() -> None:
    with _client() as (client, _):
        response = client.get("/api/v1/public/dashboards/token-valido")
        assert response.status_code == 200
        body = response.json()
        assert body["name"] == "Painel publico"
        assert len(body["tiles"]) == 1
        tile = body["tiles"][0]
        assert tile["preview_error"] is None
        assert tile["preview"]["rows"] == [{"setor": "A", "total": 10}, {"setor": "B", "total": 8}]


def test_public_dashboard_rejects_unknown_token() -> None:
    with _client() as (client, _):
        response = client.get("/api/v1/public/dashboards/token-que-nao-existe")
        assert response.status_code == 404


def test_public_dashboard_hides_sensitive_lgpd_indicator() -> None:
    with _client() as (client, _):
        response = client.get("/api/v1/public/dashboards/token-lgpd")
        assert response.status_code == 200
        tile = response.json()["tiles"][0]
        assert tile["preview"] is None
        assert tile["preview_error"] == "Indicador nao disponivel publicamente."


def test_public_dashboard_rejects_unpublished_dashboard() -> None:
    with _client() as (client, _):
        response = client.get("/api/v1/public/dashboards/token-rascunho")
        assert response.status_code == 404


def test_share_and_revoke_dashboard_link() -> None:
    with _client() as (client, test_session):
        shared = client.post("/api/v1/studio/dashboards/1/share")
        assert shared.status_code == 200
        token = shared.json()["share_token"]
        assert token and token != "token-valido"

        public_view = client.get(f"/api/v1/public/dashboards/{token}")
        assert public_view.status_code == 200

        revoked = client.delete("/api/v1/studio/dashboards/1/share")
        assert revoked.status_code == 200
        assert revoked.json()["share_token"] is None

        gone = client.get(f"/api/v1/public/dashboards/{token}")
        assert gone.status_code == 404


def test_pagina_fixa_publica_posicao_camada_e_disposicao() -> None:
    # Página fixa (estilo Power BI): o visualizador recebe a página e a posição em px.
    assert public._pagina_do_item({"pagina": {"x": 10.4, "y": 20, "w": 300, "h": 120}}) == {"x": 10, "y": 20, "w": 300, "h": 120}
    assert public._pagina_do_item({"pagina": {"x": 10, "y": 20, "w": 0, "h": 120}}) is None
    assert public._pagina_do_item({"pagina": {"x": True, "y": 20, "w": 30, "h": 120}}) is None
    assert public._pagina_do_item({}) is None
    assert public._disposicao_publica({"disposicao": {"modo": "livre"}}) is None
    assert public._disposicao_publica({}) is None
    assert public._disposicao_publica({"disposicao": {"modo": "fixo", "largura": 1920, "altura": 1080, "telasPequenas": "empilhar"}}) == {
        "modo": "fixo",
        "largura": 1920,
        "altura": 1080,
        "telasPequenas": "empilhar",
    }
    assert public._disposicao_publica({"disposicao": {"modo": "fixo", "largura": "x"}})["largura"] == 1920
