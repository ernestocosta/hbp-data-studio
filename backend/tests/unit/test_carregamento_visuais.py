"""Carregamento por visual: estrutura sem dados, um visual por vez, cache de 30 min,
botão atualizar (forçar) e isolamento de filtros ocultos / perfis no cache."""

from collections.abc import Generator
from contextlib import contextmanager

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.routes import public
from app.database.postgres.session import Base, get_db
from app.models import access, platform  # noqa: F401 - resolve FKs do metadata
from app.models.indicator import Dashboard, DatasetField, Indicator, SemanticDataset
from app.schemas.indicator import PreviewRequest
from app.services import cache_consultas, fontes_externas, indicator_service

LINHAS_TOTVS = [("A", 10), ("B", 8), ("A", 5)]


def _filtro_oculto(setor: str) -> dict:
    return {
        "versao": 1,
        "itens": [
            {
                "id": "oculto",
                "nivel": "painel",
                "dataset": "1",
                "campo": "setor",
                "tipo": "lista",
                "visivel": False,
                "padrao": {"valores": [setor]},
            }
        ],
    }


def _item(tile_id: str, dados: dict | None = None) -> dict:
    item = {"id": tile_id, "indicatorId": 1, "title": "Atestados por setor", "visualization": "bar", "x": 0, "y": 0, "w": 6, "h": 6, "order": 0}
    if dados is not None:
        item["dados"] = dados
    return item


@contextmanager
def _client(monkeypatch) -> Generator[tuple[TestClient, list[int], sessionmaker[Session]], None, None]:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)
    with test_session() as db:
        dataset = SemanticDataset(
            slug="totvs-atestados",
            name="TOTVS RM - Atestados",
            query_identifier="sql_lab.totvs_atestados",
            sql_text="SELECT SETOR, QTD FROM ATESTADOS",
            connection_id=7,
            cache_seconds=1800,
            min_refresh_seconds=60,
            status="active",
            default_parameters={},
            created_by="ADMIN",
            fields=[
                DatasetField(key="setor", label="Setor", data_type="string", semantic_type="dimension", sort_order=0),
                DatasetField(key="qtd", label="Qtd", data_type="number", semantic_type="measure", default_aggregation="sum", sort_order=1),
            ],
        )
        db.add(dataset)
        db.flush()
        db.add(
            Indicator(
                slug="atestados-por-setor",
                name="Atestados por setor",
                dataset_id=dataset.id,
                definition={"dimensions": ["setor"], "metric": {"field": "qtd", "aggregation": "sum", "alias": "total"}},
                visualization={"type": "bar"},
                status="published",
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )
        cache_30 = {"carregamento": "visivel", "cache": {"ligado": True, "minutos": 30}, "recarga": {"ligada": True, "segundos": 60}}
        for slug, token, layout in (
            ("painel-a", "token-a", {"items": [_item("t1", cache_30)], "filtros": _filtro_oculto("A")}),
            ("painel-b", "token-b", {"items": [_item("t1", cache_30)], "filtros": _filtro_oculto("B")}),
            ("painel-sem-cache", "token-sem-cache", {"items": [_item("t1", {"cache": {"ligado": False}})]}),
        ):
            db.add(
                Dashboard(
                    slug=slug, name=slug, status="published", layout=layout, filters=[],
                    share_token=token, created_by="ADMIN", updated_by="ADMIN",
                )
            )
        db.commit()

    chamadas: list[int] = []

    def executar(connection_id, sql, limite):
        # Dublê do TOTVS (SQL Server): só SELECT, conta quantas vezes o banco foi consultado.
        chamadas.append(connection_id)
        return ["SETOR", "QTD"], list(LINHAS_TOTVS)

    monkeypatch.setattr(fontes_externas, "executar", executar)
    cache_consultas.limpar()

    app = FastAPI()
    app.include_router(public.router, prefix="/api/v1")

    def override_db():
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    try:
        yield TestClient(app), chamadas, test_session
    finally:
        cache_consultas.limpar()
        Base.metadata.drop_all(engine)
        engine.dispose()


def _total_por_setor(tile: dict) -> dict:
    return {linha["setor"]: linha["total"] for linha in tile["preview"]["rows"]}


def test_estrutura_sem_dados_nao_consulta_o_banco(monkeypatch):
    with _client(monkeypatch) as (client, chamadas, _):
        resposta = client.post("/api/v1/public/dashboards/token-a/consulta", json={"sem_dados": True})
        assert resposta.status_code == 200
        tile = resposta.json()["tiles"][0]
        assert tile["pendente"] is True and tile["preview"] is None
        assert tile["dados"]["carregamento"] == "visivel"
        assert tile["recarga_minima_s"] == 60
        assert chamadas == []


def test_visual_carrega_sozinho_e_o_segundo_vem_do_cache(monkeypatch):
    with _client(monkeypatch) as (client, chamadas, _):
        primeiro = client.post("/api/v1/public/dashboards/token-a/visual/t1", json={})
        segundo = client.post("/api/v1/public/dashboards/token-a/visual/t1", json={})
        assert primeiro.status_code == 200 and segundo.status_code == 200
        assert primeiro.json()["preview"]["cache_status"] == cache_consultas.MISS
        assert segundo.json()["preview"]["cache_status"] == cache_consultas.HIT
        assert segundo.json()["preview"]["cache_ttl_s"] == 30 * 60
        assert segundo.json()["preview"]["dados_de"] == primeiro.json()["preview"]["dados_de"]
        assert chamadas == [7]  # o TOTVS foi consultado uma vez só


def test_visual_inexistente_da_404(monkeypatch):
    with _client(monkeypatch) as (client, _, _):
        assert client.post("/api/v1/public/dashboards/token-a/visual/nao-existe", json={}).status_code == 404


def test_filtros_ocultos_diferentes_nunca_dividem_resultado(monkeypatch):
    with _client(monkeypatch) as (client, chamadas, _):
        a = client.post("/api/v1/public/dashboards/token-a/visual/t1", json={}).json()
        b = client.post("/api/v1/public/dashboards/token-b/visual/t1", json={}).json()
        assert _total_por_setor(a) == {"A": 15}
        assert _total_por_setor(b) == {"B": 8}
        assert b["preview"]["cache_status"] == cache_consultas.MISS
        # As linhas brutas do TOTVS são as mesmas (nunca saem do backend): uma consulta só.
        assert chamadas == [7]


def test_link_publico_nao_forca(monkeypatch):
    with _client(monkeypatch) as (client, chamadas, _):
        client.post("/api/v1/public/dashboards/token-a/visual/t1", json={})
        forcado = client.post("/api/v1/public/dashboards/token-a/visual/t1", json={"forcar": True}).json()
        assert forcado["preview"]["cache_status"] == cache_consultas.HIT
        assert chamadas == [7]


def test_cache_desligado_no_visual_sempre_consulta(monkeypatch):
    with _client(monkeypatch) as (client, chamadas, _):
        client.post("/api/v1/public/dashboards/token-sem-cache/visual/t1", json={})
        segundo = client.post("/api/v1/public/dashboards/token-sem-cache/visual/t1", json={}).json()
        assert segundo["preview"]["cache_status"] == cache_consultas.SEM_CACHE
        assert chamadas == [7, 7]


def test_forcar_ignora_cache_do_visual_e_das_linhas(monkeypatch):
    with _client(monkeypatch) as (_, chamadas, sessao):
        with sessao() as db:
            pedido = PreviewRequest()
            cache = {"ligado": True, "minutos": 30}
            p1 = indicator_service.preview_indicator_em_cache(db, 1, pedido, perfil="u1", cache_visual=cache)
            p2 = indicator_service.preview_indicator_em_cache(db, 1, pedido, perfil="u1", cache_visual=cache, forcar=True)
            assert (p1.cache_status, p2.cache_status) == (cache_consultas.MISS, cache_consultas.FORCADO)
            assert chamadas == [7, 7]


def test_perfis_diferentes_nao_dividem_resultado(monkeypatch):
    with _client(monkeypatch) as (_, chamadas, sessao):
        with sessao() as db:
            pedido = PreviewRequest()
            cache = {"ligado": True, "minutos": 30}
            u1 = indicator_service.preview_indicator_em_cache(db, 1, pedido, perfil="studio|user|dom=[1]", cache_visual=cache)
            u2 = indicator_service.preview_indicator_em_cache(db, 1, pedido, perfil="studio|user|dom=[2]", cache_visual=cache)
            u1_de_novo = indicator_service.preview_indicator_em_cache(db, 1, pedido, perfil="studio|user|dom=[1]", cache_visual=cache)
            assert u1.cache_status == cache_consultas.MISS
            assert u2.cache_status == cache_consultas.MISS
            assert u1_de_novo.cache_status == cache_consultas.HIT


def test_mudar_a_fonte_invalida_o_cache(monkeypatch):
    with _client(monkeypatch) as (client, chamadas, _):
        client.post("/api/v1/public/dashboards/token-a/visual/t1", json={})
        assert cache_consultas.invalidar("dataset:1") >= 2  # linhas + visual
        de_novo = client.post("/api/v1/public/dashboards/token-a/visual/t1", json={}).json()
        assert de_novo["preview"]["cache_status"] == cache_consultas.MISS
        assert chamadas == [7, 7]


@pytest.mark.parametrize(
    ("cache_visual", "esperado"),
    [(None, 1800), ({"ligado": False}, 0), ({"ligado": True, "minutos": 0}, 1800), ({"ligado": True, "minutos": 5}, 300)],
)
def test_ttl_do_visual(cache_visual, esperado):
    fonte = SemanticDataset(cache_seconds=1800, connection_id=7)
    assert indicator_service.ttl_do_visual(fonte, cache_visual) == esperado


def test_ttl_padrao_mv_sem_cache_e_outra_conexao_60s():
    assert indicator_service.ttl_padrao_da_fonte(SemanticDataset(cache_seconds=None, connection_id=None)) == 0
    assert indicator_service.ttl_padrao_da_fonte(SemanticDataset(cache_seconds=None, connection_id=7)) == 60
    assert indicator_service.ttl_padrao_da_fonte(SemanticDataset(cache_seconds=300, connection_id=None)) == 300
