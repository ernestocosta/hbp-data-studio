from collections.abc import Callable, Generator
from contextlib import contextmanager

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes import query_catalog
from app.database.postgres.session import Base, get_db
from app.models import access, platform  # noqa: F401 - resolve FKs do metadata
from app.models.access import AccessDomain, AccessRole, UserAccessAssignment
from app.models.indicator import Dashboard, DatasetField, Indicator, SemanticDataset
from app.services.tipos_campo import ColunaOracle

DEV = CurrentUser("DEV1", "usuario")
GOV = CurrentUser("GOV1", "usuario")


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
        domain = AccessDomain(slug="faturamento", name="Faturamento")
        db.add(domain)
        db.flush()
        db.add(
            SemanticDataset(
                slug="contas",
                name="Contas",
                domain_id=domain.id,
                query_identifier="sql:contas",
                status="active",
                default_parameters={},
                sql_text="SELECT 1 AS um FROM dual",
                created_by="ADMIN",
            )
        )
        dev_role = AccessRole(slug="developer", name="Desenvolvedor")
        gov_role = AccessRole(slug="governance", name="Governanca")
        db.add_all([dev_role, gov_role])
        db.flush()
        db.add(UserAccessAssignment(cd_usuario="DEV1", role_id=dev_role.id))
        db.add(UserAccessAssignment(cd_usuario="GOV1", role_id=gov_role.id))
        if extra_setup is not None:
            extra_setup(db)
        db.commit()

    app = FastAPI()
    app.include_router(query_catalog.router, prefix="/api/v1")

    def override_db():
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: DEV
    try:
        yield TestClient(app), test_session
    finally:
        pass


def _as(client: TestClient, app: FastAPI, user: CurrentUser) -> TestClient:
    app.dependency_overrides[get_current_user] = lambda: user
    return client


def test_submit_draft_does_not_change_active_sql() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/admin/queries/dataset/1/submit",
            json={"sql_text": "SELECT 2 AS dois FROM dual", "justification": "Corrige totalizador."},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["sql_text"] == "SELECT 1 AS um FROM dual"
        assert body["pending_sql_text"] == "SELECT 2 AS dois FROM dual"
        assert body["pending_submitted_by"] == "DEV1"
        assert body["origin"] == "sql_lab"


def test_developer_cannot_approve_own_draft() -> None:
    with _client() as (client, _):
        client.post(
            "/api/v1/admin/queries/dataset/1/submit",
            json={"sql_text": "SELECT 2 AS dois FROM dual", "justification": "Corrige totalizador."},
        )
        response = client.post("/api/v1/admin/queries/dataset/1/approve", json={})
        assert response.status_code == 403


def test_governance_can_approve_pending_draft() -> None:
    with _client() as (client, _):
        app = client.app
        client.post(
            "/api/v1/admin/queries/dataset/1/submit",
            json={"sql_text": "SELECT 2 AS dois FROM dual", "justification": "Corrige totalizador."},
        )
        _as(client, app, GOV)
        response = client.post(
            "/api/v1/admin/queries/dataset/1/approve", json={"note": "Confirmado com o time."}
        )
        assert response.status_code == 200
        body = response.json()
        assert body["sql_text"] == "SELECT 2 AS dois FROM dual"
        assert body["pending_sql_text"] is None
        assert body["pending_submitted_by"] is None
        versions = body["versions"]
        assert versions[0]["change_type"] == "sql_updated"
        assert "Aprovado por GOV1" in versions[0]["justification"]
        assert "Enviado por DEV1" in versions[0]["justification"]


def test_governance_reject_requires_note_and_keeps_active_sql() -> None:
    with _client() as (client, _):
        app = client.app
        client.post(
            "/api/v1/admin/queries/dataset/1/submit",
            json={"sql_text": "SELECT 2 AS dois FROM dual", "justification": "Corrige totalizador."},
        )
        _as(client, app, GOV)

        empty_note = client.post("/api/v1/admin/queries/dataset/1/reject", json={"note": "  "})
        assert empty_note.status_code == 422

        response = client.post(
            "/api/v1/admin/queries/dataset/1/reject", json={"note": "SQL nao bate com R_FAT_CONV."}
        )
        assert response.status_code == 200
        body = response.json()
        assert body["sql_text"] == "SELECT 1 AS um FROM dual"
        assert body["pending_sql_text"] is None
        assert body["versions"][0]["change_type"] == "sql_rejected"


def test_approve_without_pending_draft_is_404() -> None:
    with _client() as (client, _):
        app = client.app
        _as(client, app, GOV)
        response = client.post("/api/v1/admin/queries/dataset/1/approve", json={})
        assert response.status_code == 404


def test_governance_cannot_submit_draft() -> None:
    with _client() as (client, _):
        app = client.app
        _as(client, app, GOV)
        response = client.post(
            "/api/v1/admin/queries/dataset/1/submit",
            json={"sql_text": "SELECT 2 AS dois FROM dual", "justification": "Corrige totalizador."},
        )
        assert response.status_code == 403


# ---------------------------------------------------------------------------
# Edição de fonte sem aprovação: salvar grava na hora e cria versão no histórico.
# ---------------------------------------------------------------------------
SQL_1 = "SELECT 1 AS um FROM dual"
SQL_2 = "SELECT 2 AS dois FROM dual"
SQL_3 = "SELECT 3 AS tres FROM dual"


@pytest.fixture(autouse=True)
def _sem_oracle(monkeypatch: pytest.MonkeyPatch) -> None:
    """A redetecção de tipos consulta o Oracle; nos testes ela só falha (e a gravação
    segue, como em produção quando o Oracle não responde)."""

    def _falha(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("sem Oracle nos testes")

    monkeypatch.setattr(query_catalog.indicator_service, "planejar_redeteccao", _falha)
    # Leitura das colunas para a sincronização de campos: sem Oracle, o SQL é salvo e a
    # resposta traz o aviso (os testes que precisam das colunas trocam este dublê).
    monkeypatch.setattr(query_catalog.indicator_service, "descrever_colunas_do_sql", _falha)


def _salvar(client: TestClient, sql: str, base: int | None, **extra: object):
    return client.post(
        "/api/v1/admin/queries/dataset/1/save",
        json={"sql_text": sql, "versao_base_id": base, **extra},
    )


def test_save_aplica_na_hora_e_registra_versao() -> None:
    with _client() as (client, _):
        response = _salvar(client, SQL_2, None, observacao="Corrige totalizador.")
        assert response.status_code == 200
        body = response.json()
        assert body["sql_text"] == SQL_2
        assert body["pending_sql_text"] is None
        versao = body["versions"][0]
        assert versao["change_type"] == "sql_saved"
        assert versao["changed_by"] == "DEV1"
        assert versao["previous_sql_text"] == SQL_1
        assert versao["new_sql_text"] == SQL_2
        assert versao["previous_connection_id"] == 0
        assert versao["new_connection_id"] == 0
        assert versao["justification"] == "Corrige totalizador."
        assert body["ultima_versao_id"] == versao["id"]


def test_save_observacao_e_opcional() -> None:
    with _client() as (client, _):
        response = _salvar(client, SQL_2, None)
        assert response.status_code == 200
        assert response.json()["versions"][0]["justification"] is None


def test_save_sem_alteracao_nao_gera_versao() -> None:
    with _client() as (client, _):
        response = _salvar(client, SQL_1, None)
        assert response.status_code == 422
        assert "Nada mudou" in response.json()["detail"]
        assert client.get("/api/v1/admin/queries/dataset/1").json()["versions"] == []


def test_save_edicao_simultanea_responde_409_sem_gravar() -> None:
    with _client() as (client, _):
        # Duas pessoas abriram o editor com a fonte sem histórico (base None).
        primeiro = _salvar(client, SQL_2, None)
        assert primeiro.status_code == 200
        segundo = _salvar(client, SQL_3, None)
        assert segundo.status_code == 409
        detalhe = segundo.json()["detail"]
        assert "alterada por DEV1" in detalhe
        assert "Recarregue antes de salvar" in detalhe
        body = client.get("/api/v1/admin/queries/dataset/1").json()
        assert body["sql_text"] == SQL_2
        assert len(body["versions"]) == 1


def test_restaurar_versao_cria_nova_entrada() -> None:
    with _client() as (client, _):
        v1 = _salvar(client, SQL_2, None).json()["ultima_versao_id"]
        v2 = _salvar(client, SQL_3, v1).json()["ultima_versao_id"]
        response = _salvar(client, SQL_2, v2, restaurada_de=v1, observacao="Volta o totalizador.")
        assert response.status_code == 200
        body = response.json()
        assert body["sql_text"] == SQL_2
        assert len(body["versions"]) == 3
        versao = body["versions"][0]
        assert versao["change_type"] == "sql_restored"
        assert versao["previous_sql_text"] == SQL_3
        assert versao["justification"].startswith("Restaurada a versão de ")
        assert f"(#{v1})" in versao["justification"]
        assert versao["justification"].endswith("Volta o totalizador.")


def test_restaurar_versao_inexistente_404() -> None:
    with _client() as (client, _):
        response = _salvar(client, SQL_2, None, restaurada_de=999)
        assert response.status_code == 404


def test_governanca_nao_salva() -> None:
    with _client() as (client, _):
        _as(client, client.app, GOV)
        response = _salvar(client, SQL_2, None)
        assert response.status_code == 403


def _com_dependentes(db: Session) -> None:
    db.flush()
    db.add_all(
        [
            DatasetField(dataset_id=1, key="um", label="Um", data_type="integer"),
            DatasetField(dataset_id=1, key="valor", label="Valor", data_type="number"),
            DatasetField(
                dataset_id=1, key="valor_dobro", label="Dobro", data_type="number", formula="[valor] * 2"
            ),
        ]
    )
    indicador = Indicator(
        slug="teste-ind",
        name="TESTE indicador (apagar)",
        dataset_id=1,
        definition={"measures": [{"field": "valor", "aggregation": "sum"}], "dimensions": []},
        visualization={},
        created_by="DEV1",
        updated_by="DEV1",
    )
    db.add(indicador)
    db.flush()
    db.add(
        Dashboard(
            slug="teste-painel",
            name="TESTE painel (apagar)",
            items=[{"indicatorId": indicador.id}],
            layout={},
            filters=[],
            created_by="DEV1",
            updated_by="DEV1",
        )
    )


def test_detalhe_lista_dependentes_colunas_e_campos_usados() -> None:
    with _client(_com_dependentes) as (client, _):
        body = client.get("/api/v1/admin/queries/dataset/1").json()
        assert [campo["key"] for campo in body["campos"]] == ["um", "valor"]
        assert len(body["dependent_indicators"]) == 1
        assert body["dependent_indicators"][0]["campos_usados"] == ["valor"]
        assert [painel["name"] for painel in body["dependent_dashboards"]] == ["TESTE painel (apagar)"]
        assert body["ultima_versao_id"] is None


def _paineis_varios_formatos(db: Session) -> None:
    db.flush()
    outra = SemanticDataset(
        slug="outra",
        name="Outra",
        query_identifier="sql:outra",
        status="active",
        default_parameters={},
        sql_text="SELECT 2 AS dois FROM dual",
        created_by="ADMIN",
    )
    db.add(outra)
    db.flush()
    indicador = Indicator(
        slug="ind-fonte",
        name="Indicador da fonte",
        dataset_id=1,
        definition={"measures": [{"field": "valor", "aggregation": "sum"}], "dimensions": []},
        visualization={},
        created_by="DEV1",
        updated_by="DEV1",
    )
    indicador_outra = Indicator(
        slug="ind-outra",
        name="Indicador de outra fonte",
        dataset_id=outra.id,
        definition={"measures": [{"field": "dois", "aggregation": "sum"}], "dimensions": []},
        visualization={},
        created_by="DEV1",
        updated_by="DEV1",
    )
    db.add_all([indicador, indicador_outra])
    db.flush()

    def painel(slug: str, name: str, items: list | None = None, layout: dict | None = None) -> Dashboard:
        return Dashboard(
            slug=slug,
            name=name,
            items=items or [],
            layout=layout or {},
            filters=[],
            created_by="DEV1",
            updated_by="DEV1",
        )

    db.add_all(
        [
            # Formato do Studio: visuais em layout.items.
            painel("p-layout", "A painel em layout.items", layout={"items": [{"id": "t1", "indicatorId": indicador.id}]}),
            # Formato antigo/API: visuais em dashboard.items.
            painel("p-items", "B painel em items", items=[{"indicatorId": indicador.id}]),
            # Nos dois lugares e repetido: conta uma vez só.
            painel(
                "p-ambos",
                "C painel nos dois formatos",
                items=[{"indicatorId": indicador.id}],
                layout={"items": [{"indicatorId": indicador.id}, {"indicatorId": str(indicador.id)}]},
            ),
            # Sem visual ainda, mas com a fonte nos metadados do painel.
            painel("p-metadados", "D painel so com a fonte nos metadados", layout={"metadados": ["1"], "items": []}),
            # Outra fonte: não pode aparecer.
            painel(
                "p-outra",
                "E painel de outra fonte",
                layout={"items": [{"indicatorId": indicador_outra.id}], "metadados": [str(outra.id)]},
            ),
        ]
    )


def test_paineis_dependentes_le_layout_items_items_e_metadados_sem_duplicar() -> None:
    with _client(_paineis_varios_formatos) as (client, _):
        body = client.get("/api/v1/admin/queries/dataset/1").json()
        assert [painel["name"] for painel in body["dependent_dashboards"]] == [
            "A painel em layout.items",
            "B painel em items",
            "C painel nos dois formatos",
            "D painel so com a fonte nos metadados",
        ]
        assert [indicador["name"] for indicador in body["dependent_indicators"]] == ["Indicador da fonte"]


# ---------------------------------------------------------------------------
# Sincronização de campos ao salvar o SQL (e prévia antes de salvar).
# ---------------------------------------------------------------------------
CAMPOS_145 = [
    ("medico", "Médico", "dimension", None, "texto"),
    ("atendimentos", "Atendimentos", "measure", "max", "decimal"),
    ("horas_com_atendimento", "Horas com atendimento", "measure", "max", "decimal"),
    ("atendimentos_por_hora", "Atendimentos por hora", "measure", "max", "decimal"),
    ("turno_principal", "Turno principal", "dimension", None, "texto"),
    ("pct_amarelo_ou_mais_grave", "% amarelo ou mais grave", "measure", "max", "decimal"),
    ("espera_apos_cadastro_min", "Espera após cadastro (min)", "measure", "max", "decimal"),
    ("porta_medico_min", "Porta-médico (min)", "measure", "max", "decimal"),
    ("pct_com_exame", "% com exame", "measure", "max", "decimal"),
    ("medico_ate_saida_min", "Médico até saída (min)", "measure", "max", "decimal"),
    ("retornos_pos_laboratorio", "Retornos pós-laboratório", "measure", "max", "decimal"),
    ("resultado_ate_retorno_min", "Resultado até retorno (min)", "measure", "max", "decimal"),
]
NOVAS_145 = [
    "OBSERVACAO",
    "PCT_COM_LABORATORIO",
    "SAIDA_SEM_LAB_MIN",
    "SAIDA_COM_LAB_MIN",
    "ALTAS_ANTES_DO_RESULTADO",
    "RESULT_APOS_ALTA_MIN",
]
# SQL com caixa mista, espaços e comentário: tem que ser gravado exatamente assim.
SQL_145 = "select  Medico, atendimentos -- 18 colunas no SELECT real\n  FROM dbamv.atendime WHERE dt_atendimento < :DT_FIM  "


def _colunas_145() -> list[ColunaOracle]:
    antigas = [
        ColunaOracle(key.upper(), "DB_TYPE_VARCHAR" if tipo == "texto" else "DB_TYPE_NUMBER", 0, -127)
        for key, _, _, _, tipo in CAMPOS_145
    ]
    novas = [
        ColunaOracle(nome, "DB_TYPE_VARCHAR" if nome == "OBSERVACAO" else "DB_TYPE_NUMBER", 0, -127)
        for nome in NOVAS_145
    ]
    return antigas + novas


def _campos_145_no_banco(db: Session) -> None:
    db.flush()
    db.add_all(
        DatasetField(
            dataset_id=1,
            key=key,
            label=label,
            data_type="number" if tipo == "decimal" else "string",
            semantic_type=papel,
            default_aggregation=agregacao,
            tipo=tipo,
            sort_order=ordem,
            rotulo_manual=True,
            is_filterable=ordem % 2 == 0,
        )
        for ordem, (key, label, papel, agregacao, tipo) in enumerate(CAMPOS_145)
    )


def _com_colunas(monkeypatch: pytest.MonkeyPatch, colunas: list[ColunaOracle]) -> list[str]:
    """Simula o describe do Oracle e devolve os SQLs que chegaram nele."""
    recebidos: list[str] = []

    def _descrever(sql_text: str) -> list[ColunaOracle]:
        recebidos.append(sql_text)
        return list(colunas)

    monkeypatch.setattr(query_catalog.indicator_service, "descrever_colunas_do_sql", _descrever)
    return recebidos


def _campos_no_banco(sessao: sessionmaker[Session]) -> list[DatasetField]:
    with sessao() as db:
        return list(db.get(SemanticDataset, 1).fields)


def test_save_metadado_145_adiciona_6_campos_e_mantem_os_12(monkeypatch: pytest.MonkeyPatch) -> None:
    recebidos = _com_colunas(monkeypatch, _colunas_145())
    with _client(_campos_145_no_banco) as (client, sessao):
        antes = [
            (c.key, c.label, c.tipo, c.semantic_type, c.default_aggregation, c.is_filterable)
            for c in _campos_no_banco(sessao)
        ]
        response = _salvar(client, SQL_145, None)
        assert response.status_code == 200, response.text
        body = response.json()
        resumo = body["resumo_campos"]
        assert (resumo["novos"], resumo["sem_mudanca"], resumo["ausentes"]) == (6, 12, 0)
        assert resumo["aplicado"] is True
        assert body["aviso_campos"] is None
        # sql_text salvo exatamente como digitado; o describe recebeu o mesmo texto.
        assert body["sql_text"] == SQL_145
        assert recebidos == [SQL_145]

        campos = _campos_no_banco(sessao)
        assert len(campos) == 18
        assert [
            (c.key, c.label, c.tipo, c.semantic_type, c.default_aggregation, c.is_filterable)
            for c in campos[:12]
        ] == antes
        assert [(c.key, c.label) for c in campos[12:]] == [
            ("observacao", "Observacao"),
            ("pct_com_laboratorio", "Com laboratorio (%)"),
            ("saida_sem_lab_min", "Saida sem lab (min)"),
            ("saida_com_lab_min", "Saida com lab (min)"),
            ("altas_antes_do_resultado", "Altas antes do resultado"),
            ("result_apos_alta_min", "Result apos alta (min)"),
        ]
        assert [c.sort_order for c in campos] == list(range(18))
        assert all(c.default_aggregation == "max" for c in campos[13:])


def test_save_sem_oracle_grava_o_sql_e_avisa_que_os_campos_nao_mudaram() -> None:
    with _client(_campos_145_no_banco) as (client, sessao):
        response = _salvar(client, SQL_145, None)
        assert response.status_code == 200
        body = response.json()
        assert body["resumo_campos"] is None
        assert "Atualizar campos" in body["aviso_campos"]
        assert len(_campos_no_banco(sessao)) == 12


def test_save_ora_00972_nao_grava_e_explica(monkeypatch: pytest.MonkeyPatch) -> None:
    def _nome_longo(_sql: str) -> list[ColunaOracle]:
        raise RuntimeError("ORA-00972: identifier is too long")

    monkeypatch.setattr(query_catalog.indicator_service, "descrever_colunas_do_sql", _nome_longo)
    with _client() as (client, _):
        response = _salvar(client, "SELECT 1 AS tempo_medio_entre_resultado_e_retorno FROM dual", None)
        assert response.status_code == 422
        assert "30 caracteres" in response.json()["detail"]
        assert "tempo_medio_entre_resultado_e_retorno (37)" in response.json()["detail"]
        body = client.get("/api/v1/admin/queries/dataset/1").json()
        assert body["sql_text"] == SQL_1
        assert body["versions"] == []


def _com_campo_antigo_em_uso(db: Session) -> None:
    db.flush()
    db.add_all(
        [
            DatasetField(dataset_id=1, key="setor", label="Setor", data_type="string", sort_order=0),
            DatasetField(
                dataset_id=1, key="antiga", label="Antiga", data_type="number",
                semantic_type="measure", default_aggregation="sum", sort_order=1,
            ),
        ]
    )
    indicador = Indicator(
        slug="usa-antiga",
        name="Bloco que usa antiga",
        dataset_id=1,
        definition={"measures": [{"field": "antiga", "aggregation": "sum"}], "dimensions": ["setor"]},
        visualization={},
        created_by="DEV1",
        updated_by="DEV1",
    )
    db.add(indicador)
    db.flush()
    db.add(
        Dashboard(
            slug="painel-antiga",
            name="Painel com a antiga",
            items=[],
            layout={"items": [{"indicatorId": indicador.id}]},
            filters=[],
            created_by="DEV1",
            updated_by="DEV1",
        )
    )


def test_previa_marca_ausente_com_quem_usa_e_nao_grava(monkeypatch: pytest.MonkeyPatch) -> None:
    _com_colunas(monkeypatch, [ColunaOracle("SETOR", "DB_TYPE_VARCHAR", None, None)])
    with _client(_com_campo_antigo_em_uso) as (client, sessao):
        response = client.post(
            "/api/v1/admin/queries/dataset/1/campos/previa", json={"sql_text": "SELECT setor FROM dual"}
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert (body["novos"], body["sem_mudanca"], body["ausentes"], body["aplicado"]) == (0, 1, 1, False)
        [ausente] = [campo for campo in body["campos"] if campo["situacao"] == "ausente"]
        assert ausente["key"] == "antiga"
        assert ausente["uso"] == {"indicadores": ["Bloco que usa antiga"], "paineis": ["Painel com a antiga"]}
        assert [c.key for c in _campos_no_banco(sessao)] == ["setor", "antiga"]


def test_save_mantem_ausente_e_so_remove_quando_pedido(monkeypatch: pytest.MonkeyPatch) -> None:
    _com_colunas(monkeypatch, [ColunaOracle("SETOR", "DB_TYPE_VARCHAR", None, None)])
    with _client(_com_campo_antigo_em_uso) as (client, sessao):
        primeiro = _salvar(client, "SELECT setor FROM dual", None)
        assert primeiro.status_code == 200
        assert [c.key for c in _campos_no_banco(sessao)] == ["setor", "antiga"]

        recusado = _salvar(client, "SELECT setor, 1 AS x FROM dual", primeiro.json()["ultima_versao_id"], remover_campos=["setor"])
        assert recusado.status_code == 422

        segundo = _salvar(
            client, "SELECT setor, 2 AS y FROM dual", primeiro.json()["ultima_versao_id"], remover_campos=["antiga"]
        )
        assert segundo.status_code == 200, segundo.text
        assert segundo.json()["resumo_campos"]["removidos"] == ["antiga"]
        assert [c.key for c in _campos_no_banco(sessao)] == ["setor"]
