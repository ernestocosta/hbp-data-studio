from collections.abc import Callable, Generator
from contextlib import contextmanager
from datetime import UTC, datetime
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes import indicators
from app.database.postgres.session import Base, get_db
from app.models import access, platform  # noqa: F401 - resolve FKs do metadata
from app.models.access import AccessDomain, AccessRole, UserAccessAssignment
from app.models.indicator import DatasetField, Indicator, IndicatorRequest, SemanticDataset
from app.models.platform import PlatformUser
from app.services import indicator_service


@contextmanager
def _client(
    role: str = "admin",
    *,
    override_editor: bool = True,
    extra_setup: Callable[[Session], None] | None = None,
) -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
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
            fields=[
                DatasetField(
                    key="setor",
                    label="Setor",
                    data_type="string",
                    semantic_type="dimension",
                    sort_order=0,
                ),
                DatasetField(
                    key="valor",
                    label="Valor",
                    data_type="number",
                    semantic_type="measure",
                    default_aggregation="sum",
                    sort_order=1,
                ),
            ],
        )
        db.add_all([domain, dataset])
        db.flush()
        db.add(
            Indicator(
                slug="valor-por-setor",
                name="Valor por setor",
                dataset_id=dataset.id,
                definition={
                    "dimensions": ["setor"],
                    "metric": {
                        "field": "valor",
                        "aggregation": "sum",
                        "alias": "total",
                    },
                    "sort": {"field": "total", "direction": "desc"},
                },
                visualization={"type": "bar"},
                status="draft",
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )
        if extra_setup is not None:
            extra_setup(db)
        db.commit()

    app = FastAPI()
    app.include_router(indicators.router, prefix="/api/v1")

    def override_db():
        with test_session() as db:
            yield db

    user = CurrentUser("ADMIN", role)
    app.dependency_overrides[get_db] = override_db
    if override_editor:
        app.dependency_overrides[indicators.editor_required] = lambda: user
    app.dependency_overrides[get_current_user] = lambda: user
    previous = dict(indicator_service.SOURCE_EXECUTORS)
    indicator_service.SOURCE_EXECUTORS["test.contas"] = lambda _: [
        {"setor": "A", "valor": 10},
        {"setor": "B", "valor": 8},
        {"setor": "A", "valor": 5},
    ]
    try:
        yield TestClient(app), test_session
    finally:
        indicator_service.SOURCE_EXECUTORS.clear()
        indicator_service.SOURCE_EXECUTORS.update(previous)
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_catalog_and_aggregated_preview() -> None:
    with _client() as (client, _):
        catalog = client.get("/api/v1/studio/catalog")
        assert catalog.status_code == 200
        assert catalog.json()["datasets"][0]["fields"][0]["key"] == "setor"

        preview = client.post("/api/v1/studio/indicators/1/preview", json={"limit": 10})
        assert preview.status_code == 200
        assert preview.json()["rows"] == [
            {"setor": "A", "total": 15},
            {"setor": "B", "total": 8},
        ]
        assert preview.json()["query_identifier"] == "test.contas"


def test_definition_preview_without_saving() -> None:
    """Builder do Studio: roda uma prévia a partir de dataset_id + definição
    ainda não persistida, sem precisar salvar o indicador antes (ver rota
    `POST /studio/indicators/preview`)."""
    with _client() as (client, _):
        preview = client.post(
            "/api/v1/studio/indicators/preview",
            json={
                "dataset_id": 1,
                "definition": {
                    "dimensions": ["setor"],
                    "measures": [
                        {"field": "valor", "aggregation": "sum", "alias": "total"}
                    ],
                },
                "limit": 10,
            },
        )
        assert preview.status_code == 200
        assert preview.json()["rows"] == [
            {"setor": "A", "total": 15},
            {"setor": "B", "total": 8},
        ]


def test_definition_preview_rejects_unknown_field() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/indicators/preview",
            json={"dataset_id": 1, "definition": {"dimensions": ["campo_inexistente"]}},
        )
        assert response.status_code == 422


def test_runtime_filter_and_dashboard_crud() -> None:
    with _client() as (client, _):
        preview = client.post(
            "/api/v1/studio/indicators/1/preview",
            json={"filters": [{"field": "setor", "operator": "eq", "value": "B"}]},
        )
        assert preview.status_code == 200
        assert preview.json()["rows"] == [{"setor": "B", "total": 8}]

        created = client.post(
            "/api/v1/studio/dashboards",
            json={
                "slug": "painel-piloto",
                "name": "Painel piloto",
                "items": [
                    {"id": "card-1", "indicatorId": 1, "x": 0, "y": 0, "w": 4, "h": 2}
                ],
            },
        )
        assert created.status_code == 201
        dashboard_id = created.json()["id"]
        updated = client.patch(
            f"/api/v1/studio/dashboards/{dashboard_id}",
            json={"layout": {"columns": 12, "rowHeight": 72}},
        )
        assert updated.status_code == 200
        assert updated.json()["layout"]["rowHeight"] == 72


def test_catalog_rejects_unregistered_query_identifier() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/catalog",
            json={
                "slug": "sql-livre",
                "name": "SQL livre",
                "query_identifier": "SELECT * FROM dbamv.paciente",
                "fields": [
                    {
                        "key": "paciente",
                        "label": "Paciente",
                        "data_type": "string",
                    }
                ],
            },
        )
        assert response.status_code == 422
        assert "nao registrada" in response.json()["detail"]


def test_indicator_request_lifecycle() -> None:
    with _client() as (client, _):
        created = client.post(
            "/api/v1/studio/requests",
            json={
                "title": "Tempo medio da alta",
                "business_question": "Quanto tempo decorre entre a alta medica e a alta hospitalar?",
                "domain_slug": "faturamento",
                "priority": "high",
                "desired_date": "2026-09-15",
            },
        )
        assert created.status_code == 201
        assert created.json()["requested_by"] == "ADMIN"
        assert created.json()["status"] == "requested"
        request_id = created.json()["id"]

        listed = client.get("/api/v1/studio/requests")
        assert listed.status_code == 200
        assert listed.json()[0]["title"] == "Tempo medio da alta"

        updated = client.patch(
            f"/api/v1/studio/requests/{request_id}",
            json={
                "status": "discovery",
                "owner": "ANALISTA1",
                "notes": "Validar regra de alta com a area assistencial.",
            },
        )
        assert updated.status_code == 200
        assert updated.json()["status"] == "discovery"
        assert updated.json()["owner"] == "ANALISTA1"


def test_indicator_request_rejects_unknown_domain() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/requests",
            json={
                "title": "Indicador sem dominio",
                "business_question": "Esta pergunta possui tamanho suficiente para validacao.",
                "domain_slug": "nao-existe",
            },
        )
        assert response.status_code == 422
        assert response.json()["detail"] == "Dominio inexistente ou inativo."


def _grant_role(cd_usuario: str, role_slug: str) -> Callable[[Session], None]:
    def setup(db: Session) -> None:
        db.add(PlatformUser(cd_usuario=cd_usuario, nm_usuario=cd_usuario, role="usuario"))
        role = AccessRole(slug=role_slug, name=role_slug)
        db.add(role)
        db.flush()
        db.add(UserAccessAssignment(cd_usuario=cd_usuario, role_id=role.id))

    return setup


def test_creator_assignment_unlocks_editor_routes_without_admin_role() -> None:
    """Regressão: promover alguém a 'creator' pelo painel /admin/accessos
    (uma linha em user_access_assignments) precisa liberar de verdade as rotas
    de edição do Studio — não só platform_users.role == 'admin'.
    """
    with _client(
        "usuario", override_editor=False, extra_setup=_grant_role("ADMIN", "creator")
    ) as (client, _):
        created = client.post(
            "/api/v1/studio/indicators",
            json={
                "slug": "novo-indicador",
                "name": "Novo indicador",
                "dataset_id": 1,
                "definition": {"dimensions": ["setor"]},
            },
        )
        assert created.status_code == 201


def test_usuario_sem_assignment_continua_bloqueado_no_editor() -> None:
    with _client(
        "usuario", override_editor=False, extra_setup=_grant_role("ADMIN", "viewer")
    ) as (client, _):
        created = client.post(
            "/api/v1/studio/indicators",
            json={
                "slug": "novo-indicador",
                "name": "Novo indicador",
                "dataset_id": 1,
                "definition": {"dimensions": ["setor"]},
            },
        )
        assert created.status_code == 403


def test_regular_user_can_request_but_cannot_triage() -> None:
    with _client("usuario", override_editor=False) as (client, _):
        created = client.post(
            "/api/v1/studio/requests",
            json={
                "title": "Ocupacao por setor",
                "business_question": "Qual e a ocupacao atual separada por setor assistencial?",
                "domain_slug": "faturamento",
            },
        )
        assert created.status_code == 201
        response = client.patch(
            f"/api/v1/studio/requests/{created.json()['id']}",
            json={"status": "triage"},
        )
        assert response.status_code == 403


def test_regular_user_lists_only_own_requests() -> None:
    def setup(db: Session) -> None:
        db.add(
            IndicatorRequest(
                title="Pedido de outro usuario",
                business_question="Pergunta que pertence a outra pessoa da plataforma.",
                domain_slug="faturamento",
                requested_by="OUTRO",
                status="requested",
            )
        )

    with _client("usuario", override_editor=False, extra_setup=setup) as (client, _):
        own = client.post(
            "/api/v1/studio/requests",
            json={
                "title": "Meu pedido",
                "business_question": "Qual indicador preciso acompanhar no meu setor?",
                "domain_slug": "faturamento",
            },
        )
        assert own.status_code == 201

        listed = client.get("/api/v1/studio/requests")
        assert listed.status_code == 200
        assert [item["requested_by"] for item in listed.json()] == ["ADMIN"]


@patch("app.services.indicator_service.get_oracle_client")
def test_faturamento_realizado_executor_converte_resumo(mock_client) -> None:
    oracle = MagicMock()
    oracle.execute_named.return_value = [
        {
            "competencia": datetime(2026, 9, 1, tzinfo=UTC),
            "origem": "Internacao",
            "cd_convenio": 10,
            "nm_convenio": "Convenio A",
            "valor_faturado": 1234.5,
            "qtd_contas": 7,
        }
    ]
    mock_client.return_value = oracle

    rows = indicator_service.SOURCE_EXECUTORS["faturamento.realizado_resumo"](
        {
            "cd_multi_empresa": 1,
            "dt_inicio": "2026-09-01",
            "dt_fim": "2026-09-30",
        }
    )

    assert rows[0]["competencia"] == "2026-09-01"
    assert rows[0]["valor_faturado"] == 1234.5
    assert rows[0]["qtd_contas"] == 7
    query_name, parameters = oracle.execute_named.call_args.args
    assert query_name == "faturamento_realizado_resumo"
    assert parameters["dt_fim_exclusivo"].isoformat() == "2026-10-01"


@patch("app.services.indicator_service.get_oracle_client")
def test_sql_lab_dataset_full_flow(mock_client) -> None:
    """Dataset criado via SQL Lab (sql_text) roda um SELECT montado por cima do SQL
    dele no Oracle, nunca pelo `SOURCE_EXECUTORS`."""
    oracle = MagicMock()
    oracle.execute_sql_with_columns.return_value = (
        ["c0", "c1"],
        [{"c0": "A", "c1": 12}, {"c0": "B", "c1": 3}],
    )
    mock_client.return_value = oracle

    with _client() as (client, _):
        created = client.post(
            "/api/v1/studio/catalog",
            json={
                "slug": "sql-setor",
                "name": "Setor via SQL",
                "sql_text": "SELECT setor, valor FROM dbamv.alguma_view",
                "fields": [
                    {"key": "setor", "label": "Setor", "data_type": "string"},
                    {
                        "key": "valor",
                        "label": "Valor",
                        "data_type": "number",
                        "semantic_type": "measure",
                        "default_aggregation": "sum",
                    },
                ],
            },
        )
        assert created.status_code == 201
        assert created.json()["query_identifier"] == "sql:sql-setor"
        assert created.json()["sql_text"].startswith("SELECT setor")
        dataset_id = created.json()["id"]

        indicator = client.post(
            "/api/v1/studio/indicators",
            json={
                "slug": "setor-sql",
                "name": "Setor via SQL",
                "dataset_id": dataset_id,
                "definition": {"columns": ["setor", "valor"]},
            },
        )
        assert indicator.status_code == 201
        indicator_id = indicator.json()["id"]

        preview = client.post(
            f"/api/v1/studio/indicators/{indicator_id}/preview", json={"limit": 10}
        )
        assert preview.status_code == 200
        assert preview.json()["rows"] == [
            {"setor": "A", "valor": 12},
            {"setor": "B", "valor": 3},
        ]
        oracle.execute_sql_with_columns.assert_called_once()
        sql, binds = oracle.execute_sql_with_columns.call_args.args
        assert "SELECT setor, valor FROM dbamv.alguma_view" in sql
        assert 'base."SETOR" AS "c0"' in sql
        assert binds == {}
        oracle.execute_named.assert_not_called()


@patch("app.services.indicator_service.get_oracle_client")
def test_sql_lab_agrega_no_oracle_com_campo_calculado(mock_client) -> None:
    """Medidas, filtros e campos calculados do weKnow vão num único SELECT agregado —
    não mais as 500 primeiras linhas somadas em Python."""
    oracle = MagicMock()
    oracle.execute_sql_with_columns.return_value = (["c0", "c1"], [{"c0": "A", "c1": 4.0}])
    mock_client.return_value = oracle

    with _client() as (client, _):
        created = client.post(
            "/api/v1/studio/catalog",
            json={
                "slug": "sql-contas",
                "name": "Contas via SQL",
                "sql_text": "SELECT setor, conta, valor FROM dbamv.contas WHERE dt BETWEEN :INI AND :FIN",
                "fields": [
                    {"key": "setor", "label": "Setor", "data_type": "string"},
                    {"key": "conta", "label": "Conta", "data_type": "integer"},
                    {"key": "valor", "label": "Valor", "data_type": "number", "semantic_type": "measure"},
                    {
                        "key": "md_ticket",
                        "label": "Ticket médio",
                        "data_type": "number",
                        "semantic_type": "measure",
                        "formula": 'div(aggSum("VALOR"), aggDCnt("CONTA"))',
                    },
                ],
            },
        )
        assert created.status_code == 201, created.text
        preview = client.post(
            "/api/v1/studio/indicators/preview",
            json={
                "dataset_id": created.json()["id"],
                "definition": {
                    "dimensions": ["setor"],
                    "measures": [{"field": "md_ticket", "aggregation": "sum", "alias": "md_ticket"}],
                    "filters": [{"field": "setor", "operator": "ne", "value": "X"}],
                },
                "parameters": {"ini": "2026-08-01", "fin": "2026-08-31"},
                "limit": 10,
            },
        )
        assert preview.status_code == 200, preview.text
        assert preview.json()["rows"] == [{"setor": "A", "md_ticket": 4.0}]
        sql, binds = oracle.execute_sql_with_columns.call_args.args
        assert '(SUM(base."VALOR")) / NULLIF(COUNT(DISTINCT base."CONTA"), 0) AS "c1"' in sql
        assert 'GROUP BY base."SETOR"' in sql
        assert binds == {"INI": "2026-08-01", "FIN": "2026-08-31", "wkf_2": "X"}


def test_catalog_recusa_formula_que_nao_traduz() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/catalog",
            json={
                "slug": "sql-formula-ruim",
                "name": "Formula ruim",
                "sql_text": "SELECT valor FROM dual",
                "fields": [
                    {"key": "valor", "label": "Valor", "data_type": "number"},
                    {"key": "md_x", "label": "X", "data_type": "number", "formula": 'aggSum("NAO_EXISTE")'},
                ],
            },
        )
        assert response.status_code == 422
        assert "NAO_EXISTE" in response.text


def test_patch_catalog_ignores_sql_text_field() -> None:
    """`sql_text` saiu de `DatasetUpdate` de proposito: mudar o SQL de uma
    fonte que ja existe passa pelo fluxo de aprovacao em query_catalog.py
    (.../submit + .../approve), nunca por PATCH direto — ver
    test_query_catalog.py. Um payload antigo com `sql_text` nao deve mais
    conseguir trocar o SQL ativo, mesmo silenciosamente."""
    with _client() as (client, _):
        response = client.patch(
            "/api/v1/studio/catalog/1",
            json={"sql_text": "SELECT 999 AS burlado FROM dual"},
        )
        assert response.status_code == 200
        assert response.json()["query_identifier"] == "test.contas"
        assert response.json()["sql_text"] is None


def test_create_dataset_rejects_both_identifier_and_sql() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/catalog",
            json={
                "slug": "ambiguo",
                "name": "Ambiguo",
                "query_identifier": "test.contas",
                "sql_text": "SELECT 1 AS um FROM dual",
                "fields": [{"key": "um", "label": "Um", "data_type": "integer"}],
            },
        )
        assert response.status_code == 422
        assert "apenas um" in response.json()["detail"]


def test_create_dataset_requires_identifier_or_sql() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/catalog",
            json={
                "slug": "vazio",
                "name": "Vazio",
                "fields": [{"key": "a", "label": "A", "data_type": "string"}],
            },
        )
        assert response.status_code == 422
        assert "Informe query_identifier ou sql_text" in response.json()["detail"]


@patch("app.services.indicator_service.get_oracle_client")
def test_sql_preview_route_returns_columns_even_with_rows(mock_client) -> None:
    oracle = MagicMock()
    oracle.execute_sql_with_columns.return_value = (
        ["setor", "valor"],
        [{"setor": "A", "valor": 12}],
    )
    mock_client.return_value = oracle

    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/catalog/sql-preview",
            json={"sql_text": "SELECT setor, valor FROM dbamv.alguma_view"},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["rows"] == [{"setor": "A", "valor": 12}]
        assert [column["key"] for column in body["columns"]] == ["setor", "valor"]
        assert body["columns"][1]["data_type"] == "integer"


@patch("app.services.indicator_service.get_oracle_client")
def test_sql_preview_route_rejects_non_select(mock_client) -> None:
    oracle = MagicMock()
    oracle.execute_sql_with_columns.side_effect = PermissionError(
        "Somente SELECT e permitido no Oracle MV"
    )
    mock_client.return_value = oracle

    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/catalog/sql-preview",
            json={"sql_text": "DELETE FROM dbamv.alguma_view WHERE 1=1"},
        )
        assert response.status_code == 422


def test_publish_requires_objective_and_formula_description() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/indicators",
            json={
                "slug": "sem-documentacao",
                "name": "Sem documentacao",
                "dataset_id": 1,
                "definition": {"dimensions": ["setor"]},
                "status": "published",
            },
        )
        assert response.status_code == 422
        assert "objetivo" in response.json()["detail"]
        assert "memoria de calculo" in response.json()["detail"]


def test_draft_indicator_does_not_require_documentation() -> None:
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/indicators",
            json={
                "slug": "rascunho-sem-doc",
                "name": "Rascunho sem doc",
                "dataset_id": 1,
                "definition": {"dimensions": ["setor"]},
            },
        )
        assert response.status_code == 201


def test_create_indicator_with_documentation_and_publish() -> None:
    with _client() as (client, _):
        created = client.post(
            "/api/v1/studio/indicators",
            json={
                "slug": "com-documentacao",
                "name": "Com documentacao",
                "dataset_id": 1,
                "definition": {"dimensions": ["setor"]},
                "objective": "Acompanhar valor total por setor.",
                "formula_description": "Soma de valor agrupada por setor, sem filtro de periodo.",
                "business_owner": "Coordenacao de Faturamento",
                "update_frequency": "mensal",
                "data_classification": "interno",
                "status": "published",
            },
        )
        assert created.status_code == 201
        body = created.json()
        assert body["objective"] == "Acompanhar valor total por setor."
        assert body["status"] == "published"

        history = client.get(f"/api/v1/studio/indicators/{body['id']}/history")
        assert history.status_code == 200
        entries = history.json()
        assert len(entries) == 1
        assert entries[0]["change_type"] == "created"
        assert entries[0]["justification"] == "Criacao inicial do indicador."


def test_update_indicator_blocked_from_publishing_without_documentation() -> None:
    with _client() as (client, _):
        response = client.patch(
            "/api/v1/studio/indicators/1",
            json={"status": "approved"},
        )
        assert response.status_code == 422

        client.patch(
            "/api/v1/studio/indicators/1",
            json={
                "objective": "Explicar o indicador existente.",
                "formula_description": "Soma de valor por setor.",
            },
        )
        approved = client.patch(
            "/api/v1/studio/indicators/1",
            json={"status": "approved", "change_justification": "Validado com a area de negocio."},
        )
        assert approved.status_code == 200

        history = client.get("/api/v1/studio/indicators/1/history")
        entries = history.json()
        assert entries[0]["change_type"] == "status_changed"
        assert entries[0]["justification"] == "Validado com a area de negocio."
        assert entries[0]["previous_status"] == "draft"
        assert entries[0]["new_status"] == "approved"


def test_update_indicator_requires_justification_to_change_status() -> None:
    with _client() as (client, _):
        client.patch(
            "/api/v1/studio/indicators/1",
            json={
                "objective": "Explicar o indicador existente.",
                "formula_description": "Soma de valor por setor.",
            },
        )
        without_justification = client.patch(
            "/api/v1/studio/indicators/1",
            json={"status": "approved"},
        )
        assert without_justification.status_code == 422
        assert "justificativa" in without_justification.json()["detail"]

        editing_without_status_change = client.patch(
            "/api/v1/studio/indicators/1",
            json={"business_owner": "Coordenacao de Faturamento"},
        )
        assert editing_without_status_change.status_code == 200


def _grant_role_and_sensitive_indicator(role_slug: str) -> Callable[[Session], None]:
    def setup(db: Session) -> None:
        db.add(PlatformUser(cd_usuario="ADMIN", nm_usuario="ADMIN", role="usuario"))
        role = AccessRole(slug=role_slug, name=role_slug)
        db.add(role)
        db.flush()
        db.add(UserAccessAssignment(cd_usuario="ADMIN", role_id=role.id))
        db.add(
            Indicator(
                slug="indicador-sensivel",
                name="Indicador sensivel",
                dataset_id=1,
                definition={"dimensions": ["setor"]},
                status="published",
                data_classification="sensivel_lgpd",
                objective="Teste.",
                formula_description="Teste.",
                created_by="ADMIN",
                updated_by="ADMIN",
            )
        )

    return setup


def test_sensitive_indicator_hidden_from_creator_without_governance() -> None:
    with _client(
        "usuario", override_editor=False, extra_setup=_grant_role_and_sensitive_indicator("creator")
    ) as (client, _):
        detail = client.get("/api/v1/studio/indicators/2")
        assert detail.status_code == 404

        listed = client.get("/api/v1/studio/indicators")
        assert all(item["id"] != 2 for item in listed.json())

        preview = client.post("/api/v1/studio/indicators/2/preview", json={})
        assert preview.status_code == 404


def test_sensitive_indicator_visible_to_governance() -> None:
    with _client(
        "usuario", override_editor=False, extra_setup=_grant_role_and_sensitive_indicator("governance")
    ) as (client, _):
        detail = client.get("/api/v1/studio/indicators/2")
        assert detail.status_code == 200
        assert detail.json()["data_classification"] == "sensivel_lgpd"

        listed = client.get("/api/v1/studio/indicators")
        assert any(item["id"] == 2 for item in listed.json())


def test_sensitive_indicator_visible_to_admin() -> None:
    with _client(extra_setup=_grant_role_and_sensitive_indicator("viewer")) as (client, _):
        detail = client.get("/api/v1/studio/indicators/2")
        assert detail.status_code == 200


@patch("app.services.indicator_service.get_oracle_client")
def test_preview_recusa_medida_sem_field_com_mensagem_clara(mock_client) -> None:
    """Antes: 422 com o erro cru do Python ("sequence item 0: expected str instance,
    NoneType found")."""
    with _client() as (client, _):
        created = client.post(
            "/api/v1/studio/catalog",
            json={
                "slug": "sql-medida-sem-field",
                "name": "Medida sem field",
                "sql_text": "SELECT valor FROM dual",
                "fields": [{"key": "valor", "label": "Valor", "data_type": "number"}],
            },
        )
        dataset_id = created.json()["id"]
        casos = [
            ({"formula": 'aggSum("VALOR")', "alias": "x"}, "cadastre a fórmula como campo"),
            ({"aggregation": "sum"}, "precisa de 'field'"),
            ("valor", "objeto com 'field'"),
        ]
        for medida, mensagem in casos:
            response = client.post(
                "/api/v1/studio/indicators/preview",
                json={"dataset_id": dataset_id, "definition": {"measures": [medida]}},
            )
            assert response.status_code == 422
            assert mensagem in response.json()["detail"]
        mock_client.return_value.execute_sql_with_columns.assert_not_called()


def test_validate_fields_diz_quais_formulas_passam_sem_salvar_nada() -> None:
    """Uma fórmula ruim recusa a fonte inteira no POST /catalog; esta rota deixa o
    importador descobrir antes quais mandar."""
    fields = [
        {"key": "conta", "label": "Conta", "data_type": "integer"},
        {"key": "valor", "label": "Valor", "data_type": "number"},
        {"key": "dt_alta", "label": "Alta", "data_type": "datetime"},
        {"key": "dt_alta_ano", "label": "Ano", "data_type": "integer", "derived_from": "dt_alta", "date_part": 4},
        {"key": "md_ticket", "label": "Ticket", "data_type": "number", "formula": 'div(aggSum("VALOR"),aggDCnt("CONTA"))'},
        {"key": "md_orfa", "label": "Órfã", "data_type": "number", "formula": 'aggSum("LEITOS_ATIVOS")'},
        {"key": "md_sql", "label": "SQL", "data_type": "number", "formula": "SELECT COUNT(*) FROM aviso_cirurgia"},
        {"key": "md_sem_alta", "label": "Sem alta", "data_type": "number", "formula": '("MD_QT")-("DT_ALTA")'},
        {"key": "md_qt", "label": "Qt", "data_type": "number", "formula": 'aggCnt("CONTA")'},
    ]
    with _client() as (client, _):
        response = client.post("/api/v1/studio/catalog/validate-fields", json={"fields": fields})
        assert response.status_code == 200, response.text
        por_chave = {r["key"]: r for r in response.json()}
        assert por_chave["dt_alta_ano"]["ok"]
        assert por_chave["md_ticket"]["sql"] == '(SUM(base."VALOR")) / NULLIF(COUNT(DISTINCT base."CONTA"), 0)'
        assert "LEITOS_ATIVOS" in por_chave["md_orfa"]["motivo"]
        assert "SELECT" in por_chave["md_sql"]["motivo"]
        assert por_chave["md_sem_alta"]["agregacao_implicita"]

        criado = client.post(
            "/api/v1/studio/catalog",
            json={"slug": "sql-varias-ruins", "name": "Várias ruins", "sql_text": "SELECT 1 FROM dual", "fields": fields},
        )
        assert criado.status_code == 422
        assert "2 campo(s) calculado(s) não suportado(s)" in criado.json()["detail"]
        assert "md_orfa" in criado.json()["detail"] and "md_sql" in criado.json()["detail"]


@patch("app.services.indicator_service.get_oracle_client")
def test_sql_preview_casa_parametro_sem_diferenciar_caixa(mock_client) -> None:
    """SQL do weKnow usa :INI; o Studio manda `ini`. Antes o bind ia nulo, calado."""
    oracle = MagicMock()
    oracle.execute_sql_with_columns.return_value = (["total"], [{"total": 1}])
    mock_client.return_value = oracle
    with _client() as (client, _):
        response = client.post(
            "/api/v1/studio/catalog/sql-preview",
            json={
                "sql_text": "SELECT COUNT(*) total FROM t WHERE dt BETWEEN :INI AND :FIN AND e = :EMPRESA",
                "parameters": {"ini": "2026-08-01", "FIN": "2026-08-31", "empresa": 0, "sobra": 1},
                "limit": 5,
            },
        )
        assert response.status_code == 200, response.text
        _, binds = oracle.execute_sql_with_columns.call_args.args
        assert binds == {"INI": "2026-08-01", "FIN": "2026-08-31", "EMPRESA": 0}


@patch("app.services.indicator_service.get_oracle_client")
def test_preview_validate_only_confere_sem_ler_linhas(mock_client) -> None:
    """O importador do weKnow valida centenas de indicadores: a prévia real esgotava o pool."""
    oracle = MagicMock()
    oracle.execute_sql_with_columns.return_value = (["c0", "c1"], [])
    mock_client.return_value = oracle
    with _client() as (client, _):
        dataset_id = client.post(
            "/api/v1/studio/catalog",
            json={
                "slug": "sql-validar",
                "name": "Validar",
                "sql_text": "SELECT setor, valor FROM dbamv.pesada -- fim",
                "fields": [
                    {"key": "setor", "label": "Setor", "data_type": "string"},
                    {"key": "valor", "label": "Valor", "data_type": "number"},
                ],
            },
        ).json()["id"]
        indicador = client.post(
            "/api/v1/studio/indicators",
            json={
                "slug": "validar",
                "name": "Validar",
                "dataset_id": dataset_id,
                "definition": {"dimensions": ["setor"], "measures": [{"field": "valor", "aggregation": "sum", "alias": "total"}]},
            },
        ).json()["id"]
        preview = client.post(f"/api/v1/studio/indicators/{indicador}/preview", json={"validate_only": True})
        assert preview.status_code == 200, preview.text
        assert preview.json()["rows"] == []
        sql, _ = oracle.execute_sql_with_columns.call_args.args
        assert "SELECT * FROM (\nSELECT setor, valor FROM dbamv.pesada -- fim\n) WHERE 1 = 0" in sql


@patch("app.services.indicator_service.get_oracle_client")
def test_bpa_resumo_serializa_datas_e_decimais(mock_client) -> None:
    from decimal import Decimal

    oracle = MagicMock()
    oracle.execute_named.return_value = [
        {"competencia": datetime(2026, 9, 1), "tipo_fatura": "BPA", "valor_total": Decimal("864331.27")}
    ]
    mock_client.return_value = oracle

    rows = indicator_service.SOURCE_EXECUTORS["bpa.resumo"](
        {"cd_multi_empresa": 1, "dt_inicio": "2026-09-01", "dt_fim": "2026-09-30"}
    )

    assert rows[0]["competencia"] == "2026-09-01"
    assert rows[0]["valor_total"] == 864331.27
    query_name, parameters = oracle.execute_named.call_args.args
    assert query_name == "bpa_resumo"
    assert parameters["dt_fim_exclusivo"].isoformat() == "2026-10-01"


@patch("app.services.indicator_service.get_oracle_client")
def test_qualidade_competencias_nao_aceita_periodo(mock_client) -> None:
    import pytest

    mock_client.return_value = MagicMock()
    with pytest.raises(ValueError, match="nao permitidos"):
        indicator_service.SOURCE_EXECUTORS["faturamento.qualidade_competencias"](
            {"cd_multi_empresa": 1, "dt_inicio": "2026-01-01"}
        )


def test_fontes_sus_registradas_e_com_sql_existente() -> None:
    from app.database.oracle.client import SQL_DIRECTORY
    from app.services.query_catalog import NATIVE_QUERY_SOURCES

    for key in (
        "sus.aih_lista",
        "sus.aih_criticas",
        "sus.apac_lista",
        "sus.bpa_procedimentos",
        "sus.oci_producao",
        "sus.sespa_producao",
    ):
        assert key in indicator_service.SOURCE_EXECUTORS
        assert (SQL_DIRECTORY / NATIVE_QUERY_SOURCES[key].sql_filename).exists()
