import re
import sqlite3
from types import SimpleNamespace as NS

import pytest
import sqlglot

from app.services import sqlserver_agregado as s


def campos():
    return [
        NS(
            key=k,
            data_type=t,
            tipo=None,
            formula=None,
            derived_from=None,
            date_part=None,
        )
        for k, t in [("setor", "string"), ("qtd", "integer"), ("data", "date")]
    ]


def montar(agg="sum", **kw):
    return s.montar_consulta(
        "SELECT setor, qtd, data FROM atestados ORDER BY data",
        campos(),
        {
            "dimensions": ["setor"],
            "metric": {"field": "qtd", "aggregation": agg, "alias": "valor"},
        },
        [],
        {},
        **kw,
    )


@pytest.mark.parametrize(
    "agg",
    [
        "count",
        "count_distinct",
        "sum",
        "avg",
        "min",
        "max",
        "median",
        "sum_distinct",
        "avg_distinct",
    ],
)
def test_consultas_agregadas_sao_tsql(agg):
    c = montar(agg, incluir_total=True, contar_grupos=True, limite_itens=10)
    # pyformat é do driver, não da gramática T-SQL.
    sql = c.sql.replace("%(wk_limite)s", "11")
    assert sqlglot.parse_one(sql, read="tsql")
    assert c.com_total and c.com_contagem
    assert c.binds == {"wk_limite": 11}
    assert "ORDER BY data" not in sql
    if agg == "avg":
        assert "CAST([m0] AS float)" in sql
    if agg == "median":
        assert "PERCENTILE_CONT(0.5)" in sql and "OVER (PARTITION BY" in sql


@pytest.mark.parametrize(
    "sql",
    [
        "DELETE FROM t",
        "SELECT * INTO x FROM t",
        "SELECT 1; SELECT 2",
        "EXEC p",
        "UPDATE t SET a=1",
        "MERGE t USING x ON 1=1 WHEN MATCHED THEN DELETE;",
    ],
)
def test_recusa_escrita_e_multiplos_comandos(sql):
    with pytest.raises(PermissionError):
        s.fonte(sql)


def test_remove_so_ordem_sem_top():
    assert "ORDER BY" not in s.fonte("SELECT a FROM t ORDER BY a")
    assert "ORDER BY" in s.fonte("SELECT TOP (10) a FROM t ORDER BY a")
    sql = s.fonte("SELECT a, ROW_NUMBER() OVER (ORDER BY b) AS n FROM t ORDER BY a")
    assert sql.count("ORDER BY") == 1


def test_valores_de_usuario_so_em_binds():
    valor = "x'); DELETE FROM t; --"
    binds = {}
    texto = s.filtro("base.[setor]", "in", [valor, None], binds)
    assert valor not in texto and valor in binds.values()
    assert "IS NULL" in texto


def test_like_escapa_curingas_tsql():
    binds = {}
    texto = s.filtro("base.[setor]", "contains", "[a%_~", binds)
    assert binds == {"wkf_0": "%~[a~%~_~~%"}
    assert "ESCAPE '~'" in texto


def test_intervalo_e_relativo_parametrizados():
    binds = {}
    assert "DATEADD(day, 1, CAST(%(wkf_0)s AS date))" in s.filtro(
        "x", "lte", "2026-10-29", binds, True
    )
    sql = s.filtro(
        "x",
        "relative",
        {"n": 6, "unidade": "month", "incluir_atual": True},
        binds,
        True,
    )
    assert "GETDATE()" in sql and "DATETRUNC" not in sql
    assert binds == {"wkf_0": "2026-10-29", "wkf_1": -5, "wkf_2": 1}


@pytest.mark.parametrize("grao", ["year", "quarter", "month", "week", "day", "hour"])
def test_data_sem_datefirst_nem_sql2022(grao):
    sql = s.truncar("base.[data]", grao)
    assert "DATEFIRST" not in sql and "DATETRUNC" not in sql
    assert sqlglot.parse_one("SELECT " + sql, read="tsql")


def test_recurso_sem_suporte_e_identificador_hostil():
    with pytest.raises(s.NaoSuportado, match="Agregação list"):
        montar("list")
    with pytest.raises(ValueError):
        s.Campos(campos()).expressao("setor]; DELETE FROM t")
    with pytest.raises(s.NaoSuportado, match="CTE"):
        s.fonte("WITH x AS (SELECT 1 AS a) SELECT a FROM x")


def test_driver_recebe_binds_sem_interpolacao_e_escapa_modulo(monkeypatch):
    from app.services.conectores_sql import ConectorSqlServer

    con = object.__new__(ConectorSqlServer)
    recebido = []
    con._executar = lambda sql, binds, limite: (
        recebido.append((sql, binds, limite)) or ([], [])
    )
    binds = {"wkf_0": "'; DELETE FROM t; --"}
    con.executar_parametrizado("SELECT %(wkf_0)s, 8 % 7", binds, 1)
    assert recebido == [("SELECT %(wkf_0)s, 8 %% 7", binds, 1)]


@pytest.mark.parametrize(
    "dim,valor,esperado",
    [("setor", "A", "A"), ("data", "2026-10-01", "2026-10-01T00:00:00")],
)
@pytest.mark.parametrize("somente_leitura", [True, False])
def test_preview_nao_busca_linhas_brutas(
    monkeypatch, dim, valor, esperado, somente_leitura
):
    from app.schemas.indicator import PreviewRequest
    from app.services import fontes_externas as fe

    fs = campos()
    for c in fs:
        c.label = c.key
    ds = NS(
        id=99,
        connection_id=7,
        sql_text="SELECT setor, qtd, data FROM atestados",
        fields=fs,
        query_identifier="teste",
    )
    chamadas = []

    class Con:
        cfg = NS(db_type="sqlserver")

        def diagnostico_leitura(self):
            return {
                "db_datareader": int(somente_leitura),
                "sysadmin": 0,
                "privilegios_adicionais": int(not somente_leitura),
                "versao": 15,
                "compatibilidade": 150,
            }

        def executar_parametrizado(self, sql, binds, limite):
            chamadas.append((sql, binds))
            if "TOP (0)" in sql:
                return ["SETOR", "QTD", "DATA"], []
            return ["c0", "c1", "tg", "ng", "rk"], [(valor, 15, 0, 1, 1)]

    monkeypatch.setattr(
        fe,
        "_conector_e_opcoes",
        lambda ident: (Con(), "TOTVS", {"timeout_s": 60, "max_consultas": 4}),
    )
    monkeypatch.setattr(
        fe, "linhas_do_dataset", lambda *a, **k: pytest.fail("buscou linhas brutas")
    )
    with s.modo("sqlserver"):
        resposta = s.tentar_preview(
            ds,
            {
                "dimensions": [dim],
                "metric": {"field": "qtd", "aggregation": "sum", "alias": "valor"},
            },
            PreviewRequest(granularidades={"data": "hour"}),
            [],
            {},
        )
    assert resposta.rows == [{dim: esperado, "valor": 15}]
    assert resposta.total_rows == 1 and len(chamadas) == 2
    assert "AS [setor]" in chamadas[-1][0]


def test_nao_ativa_sem_opt_in(monkeypatch):
    monkeypatch.delenv("SQLSERVER_AGREGACAO", raising=False)
    assert s.tentar_preview(None, None, None, None, None) is None


def test_ordem_multipla_so_por_campos_do_resultado():
    definition = {
        "dimensions": ["setor"],
        "metric": {"field": "qtd", "aggregation": "sum", "alias": "valor"},
        "sort": [
            {"field": "valor", "direction": "desc"},
            {"field": "setor", "direction": "asc"},
        ],
    }
    consulta = s.montar_consulta(
        "SELECT setor,qtd FROM atestados", campos(), definition, [], {}
    )
    assert (
        "[c1] DESC, CASE WHEN [c0] IS NULL THEN 1 ELSE 0 END, REPLACE(" in consulta.sql
    )
    assert "COLLATE Latin1_General_100_BIN2 ASC, DATALENGTH([c0]) ASC" in consulta.sql
    assert sqlglot.parse_one(consulta.sql.replace("%(wk_limite)s", "100"), read="tsql")


@pytest.mark.parametrize(
    "formula",
    [
        "SUM(DIAS_TAXA) * 100.0 / NULLIF(SUM(DENOMINADOR), 0)",
        "SUM(DIAS_TAXA) * 1.0 / NULLIF(SUM(ATESTADO_MEDICO), 0)",
        "SUM(ATESTADO_MEDICO) * 1.0 / NULLIF(COUNT(DISTINCT DT_REFERENCIA), 0)",
        "COUNT(DISTINCT CHAPA_MEDICO)",
        "MAX(FUNC_ATIVOS)",
        "COUNT(*)",
    ],
)
def test_formulas_do_painel_78_mesmo_resultado_python(formula):
    from app.services import formula_python

    keys = [
        "dias_taxa",
        "denominador",
        "atestado_medico",
        "dt_referencia",
        "chapa_medico",
        "func_ativos",
    ]
    fs = [
        NS(
            key=k,
            data_type="integer",
            tipo=None,
            formula=None,
            derived_from=None,
            date_part=None,
        )
        for k in keys
    ]
    fs.append(
        NS(
            key="calculado",
            data_type="number",
            tipo=None,
            formula=formula,
            derived_from=None,
            date_part=None,
        )
    )
    consulta = s.montar_consulta(
        "SELECT * FROM dados",
        fs,
        {"metric": {"field": "calculado", "aggregation": "formula", "alias": "valor"}},
        [],
        {},
    )
    values = [(3, 20, 1, 1, 1, 10), (2, 20, 1, 1, 1, 10), (1, 20, 1, 2, 2, 10)]
    rows = [dict(zip(keys, v, strict=True)) for v in values]
    expected = formula_python.compilar(formula, keys)(rows)
    with sqlite3.connect(":memory:") as db:
        db.execute(
            "CREATE TABLE dados (" + ", ".join(k + " INTEGER" for k in keys) + ")"
        )
        db.executemany("INSERT INTO dados VALUES (?,?,?,?,?,?)", values)
        sql = re.sub(r"%\((\w+)\)s", r":\1", consulta.sql)
        actual = db.execute(sql, consulta.binds).fetchone()[0]
    assert actual == expected


@pytest.mark.parametrize(
    "formula",
    [
        "SUM(qtd); DELETE FROM dados",
        "(SELECT 1)",
        "EXEC(foo)",
        "SUM(qtd) + SUSER_SNAME()",
        "qtd + 1",
    ],
)
def test_formula_nao_aceita_sql_arbitrario(formula):
    with pytest.raises(s.NaoSuportado):
        s.compilar_formula(formula, s.Campos(campos()), {}, "f0_")


def test_paridade_nao_toleres_diferenca_numerica_nem_perda_de_duplicatas():
    from app.services.paridade_sqlserver import _linhas_iguais

    assert _linhas_iguais(
        [{"k": "A", "v": 1}, {"k": "B", "v": 2}],
        [{"k": "B", "v": 2}, {"k": "A", "v": 1.0}],
    )
    assert not _linhas_iguais([{"v": 1}], [{"v": 1.000000000001}])
    assert not _linhas_iguais([{"v": 1}, {"v": 1}], [{"v": 1}])


@pytest.mark.parametrize("direcao", ["asc", "desc", "auto"])
def test_desempate_valor_rotulo_chave_independe_da_ordem_de_entrada(direcao):
    from app.services.ordenacao_visual import ordenar, plano

    definicao = {
        "dimensions": ["categoria"],
        "metric": {"field": "qtd", "aggregation": "sum", "alias": "valor"},
    }
    rows = [
        {"categoria": "Zulu", "valor": 10},
        {"categoria": "Água", "valor": 10},
        {"categoria": "agua", "valor": 10},
        {"categoria": None, "valor": 10},
        {"categoria": "Beta", "valor": 20},
    ]
    criterios = plano(
        definicao, ["categoria", "valor"], {"categoria"}, ordem_medida=direcao
    )
    a, b = list(rows), list(reversed(rows))
    ordenar(a, criterios)
    ordenar(b, criterios)
    assert a == b
    empatadas = [r["categoria"] for r in a if r["valor"] == 10]
    assert empatadas == ["agua", "Água", "Zulu", None]
    assert a[0]["valor"] == (10 if direcao == "asc" else 20)


@pytest.mark.parametrize("sufixo", ["consulta", "visual/t1"])
def test_medicao_de_rascunho_exige_admin_sem_ampliar_acesso(monkeypatch, sufixo):
    from contextlib import nullcontext

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api.dependencies.auth import CurrentUser, get_current_user
    from app.api.routes import system

    app = FastAPI()
    app.include_router(system.router, prefix="/api/v1")
    monkeypatch.setattr(
        system, "SessionLocal", lambda: nullcontext(NS(get=lambda *a: None))
    )
    with TestClient(app) as client:
        url = "/api/v1/system/medicao/paineis/78/" + sufixo
        assert client.post(url, json={}).status_code == 401
        app.dependency_overrides[get_current_user] = lambda: CurrentUser(
            "teste", "viewer"
        )
        assert client.post(url, json={}).status_code == 403
        app.dependency_overrides[get_current_user] = lambda: CurrentUser(
            "teste", "admin"
        )
        assert client.post(url, json={}).status_code == 404
