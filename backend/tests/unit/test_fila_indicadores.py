"""Fila de indicadores: regras de fase, datas no fuso de Belém e isolamento por dono."""

from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, date, datetime

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser
from app.api.routes import fila_indicadores as rota
from app.database.postgres.session import Base, get_db
from app.main import app
from app.models.fila_indicadores import FilaHistorico, FilaPedido
from app.services import fila_indicadores as fila

URL = "/api/v1/fila-indicadores"


@contextmanager
def _client() -> Generator[tuple[TestClient, sessionmaker[Session], dict], None, None]:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)
    logado = {"user": CurrentUser("F000123", "admin")}

    def override_db():
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[rota.admin_required] = lambda: logado["user"]
    try:
        yield TestClient(app), test_session, logado
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(engine)
        engine.dispose()


def _novo(client: TestClient, **extra) -> dict:
    corpo = {"titulo": "Taxa de ocupação", "solicitante": "Maria", "setor": "UTI", **extra}
    resposta = client.post(URL, json=corpo)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def test_criacao_gera_codigo_e_historico_inicial():
    with _client() as (client, test_session, _):
        pedido = _novo(client, prioridade="alta", fonte="GLPI")
        assert pedido["codigo"] == f"IND-{pedido['id']:03d}"
        assert pedido["fase"] == "recebido"
        assert [h["fase"] for h in pedido["historico"]] == ["recebido"]
        assert pedido["historico"][0]["atual"] is True
        with test_session() as db:
            assert db.scalar(select(FilaPedido.dono)) == "F000123"


def test_regras_de_fase_entregue():
    with _client() as (client, test_session, _):
        pedido = _novo(client, travado=True, motivo="Aguardando DBA")
        assert pedido["travado"] is True and pedido["motivo"] == "Aguardando DBA"

        url = f"{URL}/{pedido['id']}"
        avancado = client.post(f"{url}/fase", json={"fase": "levantamento"}).json()
        assert avancado["fase"] == "levantamento"
        assert avancado["travado"] is True  # travado só é limpo ao entrar em Entregue

        # Mesma fase não grava histórico novo.
        client.post(f"{url}/fase", json={"fase": "levantamento"})

        entregue = client.post(f"{url}/fase", json={"fase": "entregue"}).json()
        assert entregue["entregue_em"] is not None
        assert entregue["travado"] is False and entregue["motivo"] is None
        assert entregue["entregue_no_mes"] is True

        # PUT em Entregue com travado marcado: continua limpo.
        corpo = {"titulo": "Taxa de ocupação", "fase": "entregue", "travado": True, "motivo": "x"}
        ainda = client.put(url, json=corpo).json()
        assert ainda["travado"] is False and ainda["entregue_em"] is not None

        voltou = client.post(f"{url}/fase", json={"fase": "validacao"}).json()
        assert voltou["entregue_em"] is None
        assert [h["fase"] for h in voltou["historico"]] == ["recebido", "levantamento", "entregue", "validacao"]

        with test_session() as db:
            assert len(db.scalars(select(FilaHistorico)).all()) == 4


def test_fase_invalida_e_titulo_vazio():
    with _client() as (client, _, _):
        pedido = _novo(client)
        assert client.post(f"{URL}/{pedido['id']}/fase", json={"fase": "pronto"}).status_code == 422
        assert client.post(URL, json={"titulo": "   "}).status_code == 422


def test_usuario_nao_acessa_pedido_de_outro_dono():
    with _client() as (client, _, logado):
        meu = _novo(client)
        url = f"{URL}/{meu['id']}"

        logado["user"] = CurrentUser("OUTRO_ADMIN", "admin")
        assert client.get(URL).json()["itens"] == []
        assert client.get(url).status_code == 404
        assert client.put(url, json={"titulo": "invadido"}).status_code == 404
        assert client.post(f"{url}/fase", json={"fase": "entregue"}).status_code == 404
        assert client.delete(url).status_code == 404

        logado["user"] = CurrentUser("F000123", "admin")
        intacto = client.get(url).json()
        assert intacto["titulo"] == "Taxa de ocupação" and intacto["fase"] == "recebido"
        assert client.delete(url).status_code == 204
        assert client.get(url).status_code == 404


def test_hoje_e_mes_no_fuso_de_belem():
    # 02:30 UTC de 01/12 ainda é 30/11 23:30 em Belém.
    referencia = datetime(2026, 12, 1, 2, 30, tzinfo=UTC)
    hoje = fila.hoje_belem(referencia)
    assert hoje == date(2026, 11, 30)

    no_prazo = FilaPedido(fase="desenvolvimento", prazo=date(2026, 11, 30), travado=False)
    assert fila.situacao(no_prazo, hoje)["atrasado"] is False
    assert fila.situacao(no_prazo, hoje)["prazo_hoje"] is True

    vencido = FilaPedido(fase="desenvolvimento", prazo=date(2026, 11, 27), travado=True)
    sit = fila.situacao(vencido, hoje)
    assert sit["atrasado"] is True and sit["dias_atraso"] == 3

    # Entregue 01/12 01:00 UTC = 30/11 22:00 em Belém → conta em novembro.
    entregue = FilaPedido(fase="entregue", prazo=date(2026, 11, 1), travado=False,
                          entregue_em=datetime(2026, 12, 1, 1, 0, tzinfo=UTC))
    assert fila.situacao(entregue, hoje)["entregue_no_mes"] is True
    assert fila.situacao(entregue, hoje)["atrasado"] is False
    assert fila.situacao(entregue, date(2026, 12, 1))["entregue_no_mes"] is False

    resumo = fila.resumo([no_prazo, vencido, entregue], hoje)
    assert resumo == {"pendentes": 2, "atrasados": 1, "aguardando": 1, "entregues_mes": 1}


def test_dias_em_cada_fase():
    pedido = FilaPedido(fase="validacao", historico=[])
    fila.aplicar_fase(pedido, "recebido", datetime(2026, 11, 2, 12, tzinfo=UTC), inicial=True)
    fila.aplicar_fase(pedido, "desenvolvimento", datetime(2026, 11, 5, 12, tzinfo=UTC))
    fila.aplicar_fase(pedido, "validacao", datetime(2026, 11, 6, 2, tzinfo=UTC))  # 05/11 23h em Belém
    tempos = fila.tempos_por_fase(pedido, referencia=datetime(2026, 11, 9, 12, tzinfo=UTC))
    assert [(t["fase"], t["dias"], t["atual"]) for t in tempos] == [
        ("recebido", 3, False),
        ("desenvolvimento", 0, False),
        ("validacao", 4, True),
    ]
