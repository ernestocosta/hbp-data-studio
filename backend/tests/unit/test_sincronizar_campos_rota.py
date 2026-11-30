"""Rota do botão "Atualizar campos" do modal Editar metadado:
POST /studio/catalog/{id}/campos/sincronizar (app/api/routes/indicators.py).

Sem Oracle: as colunas que o SQL devolveria vêm de um dublê de
indicator_service.descrever_colunas_do_sql (o mesmo SELECT ... WHERE 1 = 0 da produção)."""

from collections.abc import Callable, Generator
from contextlib import contextmanager

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes import indicators
from app.database.postgres.session import Base, get_db
from app.models import access, platform  # noqa: F401 - resolve FKs do metadata
from app.models.conexao import DataConnection
from app.models.indicator import Dashboard, DatasetField, Indicator, SemanticDataset
from app.services import indicator_service
from app.services.tipos_campo import ColunaOracle

SQL_ORACLE = "select setor, valor  FROM dbamv.contas WHERE dt < :DT_FIM -- fonte de teste"
ORACLE = 1
TOTVS = 2


def _setup(db: Session) -> None:
    conexao = DataConnection(
        name="TOTVS RM", db_type="sqlserver", host="totvs", port=1433, database="rm", username="leitura"
    )
    db.add(conexao)
    db.flush()
    oracle = SemanticDataset(
        slug="contas",
        name="Contas",
        query_identifier="sql:contas",
        status="active",
        default_parameters={},
        sql_text=SQL_ORACLE,
        created_by="ADMIN",
        fields=[
            DatasetField(
                key="setor",
                label="Setor do atendimento",
                data_type="string",
                semantic_type="dimension",
                tipo="texto",
                is_filterable=False,
                rotulo_manual=True,
                sort_order=0,
            ),
            DatasetField(
                key="valor",
                label="Valor faturado",
                data_type="number",
                semantic_type="measure",
                default_aggregation="avg",
                tipo="decimal",
                rotulo_manual=True,
                sort_order=1,
            ),
        ],
    )
    totvs = SemanticDataset(
        slug="atestados",
        name="Atestados",
        query_identifier="sql:atestados",
        status="active",
        default_parameters={},
        sql_text="SELECT setor FROM dbo.atestados",
        connection_id=conexao.id,
        source="sqlserver",
        created_by="ADMIN",
        fields=[DatasetField(key="setor", label="Setor", data_type="string", sort_order=0)],
    )
    db.add_all([oracle, totvs])
    db.flush()
    indicador = Indicator(
        slug="valor-por-setor",
        name="Valor por setor",
        dataset_id=oracle.id,
        definition={"dimensions": ["setor"], "measures": [{"field": "valor", "aggregation": "avg"}]},
        visualization={"type": "bar"},
        status="draft",
        created_by="ADMIN",
        updated_by="ADMIN",
    )
    db.add(indicador)
    db.flush()
    db.add(
        Dashboard(
            slug="painel-contas",
            name="Painel de contas",
            items=[],
            layout={"items": [{"indicatorId": indicador.id}]},
            filters=[],
            created_by="ADMIN",
            updated_by="ADMIN",
        )
    )


@contextmanager
def _client(
    extra_setup: Callable[[Session], None] | None = None,
) -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)
    with test_session() as db:
        _setup(db)
        if extra_setup is not None:
            extra_setup(db)
        db.commit()

    app = FastAPI()
    app.include_router(indicators.router, prefix="/api/v1")

    def override_db():
        with test_session() as db:
            yield db

    user = CurrentUser("ADMIN", "admin")
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[indicators.dataset_editor_required] = lambda: user
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        yield TestClient(app), test_session
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def _colunas(monkeypatch: pytest.MonkeyPatch, *colunas: ColunaOracle) -> list[str]:
    """Dublê do describe do Oracle; devolve os SQLs que chegaram nele."""
    recebidos: list[str] = []

    def _descrever(sql_text: str) -> list[ColunaOracle]:
        recebidos.append(sql_text)
        return list(colunas)

    monkeypatch.setattr(indicator_service, "descrever_colunas_do_sql", _descrever)
    return recebidos


def _texto(nome: str) -> ColunaOracle:
    return ColunaOracle(nome, "DB_TYPE_VARCHAR", None, None)


def _numero(nome: str) -> ColunaOracle:
    return ColunaOracle(nome, "DB_TYPE_NUMBER", 0, -127)


def _sincronizar(client: TestClient, dataset_id: int, **corpo: object):
    return client.post(f"/api/v1/studio/catalog/{dataset_id}/campos/sincronizar", json=corpo)


def _campos(sessao: sessionmaker[Session], dataset_id: int = ORACLE) -> list[tuple]:
    with sessao() as db:
        return [
            (
                campo.key,
                campo.label,
                campo.tipo,
                campo.semantic_type,
                campo.default_aggregation,
                campo.is_filterable,
                campo.sort_order,
            )
            for campo in db.get(SemanticDataset, dataset_id).fields
        ]


def test_sem_aplicar_so_devolve_o_resumo(monkeypatch: pytest.MonkeyPatch) -> None:
    recebidos = _colunas(
        monkeypatch, _texto("SETOR"), _numero("VALOR"), _texto("OBSERVACAO"), _numero("PCT_COM_LABORATORIO")
    )
    with _client() as (client, sessao):
        antes = _campos(sessao)
        response = _sincronizar(client, ORACLE)
        assert response.status_code == 200, response.text
        body = response.json()
        assert (body["aplicado"], body["novos"], body["sem_mudanca"], body["ausentes"]) == (False, 2, 2, 0)
        assert body["removidos"] == []
        novos = [campo for campo in body["campos"] if campo["situacao"] == "novo"]
        assert [(c["key"], c["label"], c["tipo"], c["semantic_type"], c["default_aggregation"]) for c in novos] == [
            ("observacao", "Observacao", "texto", "dimension", None),
            # Agregação mais usada nas medidas do metadado (aqui, Média).
            ("pct_com_laboratorio", "Com laboratorio (%)", "decimal", "measure", "avg"),
        ]
        # Nada gravado; o describe recebeu o sql_text salvo, sem nenhuma reescrita.
        assert _campos(sessao) == antes
        assert recebidos == [SQL_ORACLE]


def test_com_aplicar_grava_os_novos_e_nao_mexe_nos_existentes(monkeypatch: pytest.MonkeyPatch) -> None:
    _colunas(monkeypatch, _texto("SETOR"), _texto("OBSERVACAO"), _numero("VALOR"), _numero("SAIDA_SEM_LAB_MIN"))
    with _client() as (client, sessao):
        antes = {campo[0]: campo[:6] for campo in _campos(sessao)}
        response = _sincronizar(client, ORACLE, aplicar=True)
        assert response.status_code == 200, response.text
        body = response.json()
        assert (body["aplicado"], body["novos"], body["sem_mudanca"]) == (True, 2, 2)

        depois = _campos(sessao)
        # Ordem do SELECT; existentes com rótulo, tipo, papel, agregação e filtro intactos.
        assert [campo[0] for campo in depois] == ["setor", "observacao", "valor", "saida_sem_lab_min"]
        assert [campo[6] for campo in depois] == [0, 1, 2, 3]
        assert {campo[0]: campo[:6] for campo in depois if campo[0] in antes} == antes
        novos = {campo[0]: campo[1:6] for campo in depois if campo[0] not in antes}
        assert novos == {
            "observacao": ("Observacao", "texto", "dimension", None, True),
            "saida_sem_lab_min": ("Saida sem lab (min)", "decimal", "measure", "avg", True),
        }

        # Rodar de novo não muda nada.
        segundo = _sincronizar(client, ORACLE, aplicar=True).json()
        assert (segundo["novos"], segundo["sem_mudanca"], segundo["ausentes"]) == (0, 4, 0)
        assert _campos(sessao) == depois


def test_ausente_fica_com_aviso_de_uso_e_so_sai_com_remover(monkeypatch: pytest.MonkeyPatch) -> None:
    _colunas(monkeypatch, _texto("SETOR"))
    with _client() as (client, sessao):
        # Sem remover: o ausente continua cadastrado, com quem o usa.
        resumo = _sincronizar(client, ORACLE, aplicar=True).json()
        assert (resumo["novos"], resumo["sem_mudanca"], resumo["ausentes"]) == (0, 1, 1)
        [ausente] = [campo for campo in resumo["campos"] if campo["situacao"] == "ausente"]
        assert ausente["key"] == "valor"
        assert ausente["uso"] == {"indicadores": ["Valor por setor"], "paineis": ["Painel de contas"]}
        assert [campo[0] for campo in _campos(sessao)] == ["setor", "valor"]

        # Remover campo que ainda vem no SQL: recusado, nada muda.
        recusado = _sincronizar(client, ORACLE, aplicar=True, remover=["setor"])
        assert recusado.status_code == 422
        assert "ausentes no SQL" in recusado.json()["detail"]
        assert [campo[0] for campo in _campos(sessao)] == ["setor", "valor"]

        # Sem aplicar, remover não grava.
        assert _sincronizar(client, ORACLE, remover=["valor"]).status_code == 200
        assert [campo[0] for campo in _campos(sessao)] == ["setor", "valor"]

        # Com aplicar + remover (sem diferenciar maiúsculas): sai.
        removido = _sincronizar(client, ORACLE, aplicar=True, remover=["VALOR"])
        assert removido.status_code == 200, removido.text
        assert removido.json()["removidos"] == ["valor"]
        assert [campo[0] for campo in _campos(sessao)] == ["setor"]


def test_fonte_nao_oracle_recusa_com_aviso_sem_consultar_nada(monkeypatch: pytest.MonkeyPatch) -> None:
    recebidos = _colunas(monkeypatch, _texto("SETOR"), _texto("NOVA"))
    with _client() as (client, sessao):
        antes = _campos(sessao, TOTVS)
        for corpo in ({}, {"aplicar": True}):
            response = _sincronizar(client, TOTVS, **corpo)
            assert response.status_code == 422
            assert "só existe nas fontes do Oracle MV" in response.json()["detail"]
        assert recebidos == []
        assert _campos(sessao, TOTVS) == antes


def test_ora_00972_vira_mensagem_clara(monkeypatch: pytest.MonkeyPatch) -> None:
    def _nome_longo(_sql: str) -> list[ColunaOracle]:
        raise RuntimeError("ORA-00972: identifier is too long")

    monkeypatch.setattr(indicator_service, "descrever_colunas_do_sql", _nome_longo)
    with _client() as (client, sessao):
        antes = _campos(sessao)
        response = _sincronizar(client, ORACLE, aplicar=True)
        assert response.status_code == 422
        assert "30 caracteres" in response.json()["detail"]
        assert _campos(sessao) == antes
