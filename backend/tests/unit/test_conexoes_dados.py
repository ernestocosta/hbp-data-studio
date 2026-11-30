"""Conexões de dados (tela estilo DBeaver): partes que não precisam de banco."""

import datetime as dt
import decimal

from app.services import conexoes_dados as cd


def test_senha_criptografada_ida_e_volta():
    token = cd.criptografar_senha("s3nh@ forte")
    assert "s3nh@" not in token
    assert cd.descriptografar_senha(token) == "s3nh@ forte"
    assert cd.descriptografar_senha(None) == ""


def test_catalogo_todos_os_drivers_tem_conector():
    catalogo = cd.catalogo_drivers()
    categorias = {c["id"] for c in catalogo["categorias"]}
    assert len(catalogo["drivers"]) >= 26
    for driver in catalogo["drivers"]:
        assert driver["habilitado"]
        assert set(driver["categorias"]) <= categorias
        assert driver["modo"] in ("servidor", "arquivo")
        assert cd._classe_conector(driver["id"]) is not None, driver["id"]


def test_tipo_desconhecido_recusado():
    cfg = cd.ConfigConexao("banco-que-nao-existe", "h", 1, "db", "u", "p")
    try:
        cd.conector(cfg)
    except cd.ConexaoErro as exc:
        assert "desconhecido" in str(exc)
    else:
        raise AssertionError("tipo desconhecido deveria ser recusado")


def test_validar_campos_por_driver():
    pg = cd.DRIVERS_POR_ID["postgresql"]
    base = {"host": "h", "port": 5432, "database": "", "username": "u", "options": {}, "tem_senha": True}
    assert cd.validar_campos(pg, **base) is None
    assert "Host" in cd.validar_campos(pg, **{**base, "host": ""})
    assert "porta" in cd.validar_campos(pg, **{**base, "port": 0})
    bq = cd.DRIVERS_POR_ID["bigquery"]
    assert cd.validar_campos(bq, **{**base, "port": 0, "username": ""}) is None
    assert "JSON" in cd.validar_campos(bq, **{**base, "tem_senha": False})
    sqlite = cd.DRIVERS_POR_ID["sqlite"]
    assert "Arquivo" in cd.validar_campos(sqlite, **{**base, "options": {"arquivo_id": "../../etc/passwd"}})
    mongo = cd.DRIVERS_POR_ID["mongodb"]
    assert cd.validar_campos(mongo, **{**base, "host": "", "options": {"uri": "mongodb://x"}}) is None


def test_amostra_oracle_trata_lob_e_aspas():
    sql = cd.ConectorOracleBase()._sql_amostra(
        "DBAMV",
        'TAB"X',
        [
            {"nome": "A", "tipo_base": "VARCHAR2"},
            {"nome": "B", "tipo_base": "CLOB"},
            {"nome": "C", "tipo_base": "BLOB"},
            {"nome": "D", "tipo_base": "TIMESTAMP(6)"},
        ],
        50,
    )
    assert sql == (
        'SELECT "A", DBMS_LOB.SUBSTR("B", 300, 1) AS "B", \'(BLOB)\' AS "C", "D" '
        'FROM "DBAMV"."TAB""X" WHERE ROWNUM <= 50'
    )


def test_serializar_valores():
    assert cd.serializar(decimal.Decimal("10.50")) == 10.5
    assert cd.serializar(decimal.Decimal("7")) == 7
    assert cd.serializar(dt.date(2026, 10, 27)) == "2026-10-27"
    assert cd.serializar(b"\x01\x02") == "<2 bytes>"
    assert cd.serializar({"a": 1}) == '{"a": 1}'
    assert cd.serializar(None) is None


def test_schemas_de_sistema():
    assert cd.ConectorOracleBase()._eh_sistema("SYS")
    assert cd.ConectorOracleBase()._eh_sistema("APEX_040000")
    assert not cd.ConectorOracleBase()._eh_sistema("DBAMV")


def test_sqlite_por_arquivo(tmp_path, monkeypatch):
    import sqlite3

    from app.services import conectores_arquivo

    monkeypatch.setattr(cd, "diretorio_arquivos", lambda: tmp_path)
    arquivo_id = cd.novo_id_arquivo("base.sqlite")
    banco = sqlite3.connect(tmp_path / arquivo_id)
    banco.executescript("CREATE TABLE pac(id INTEGER PRIMARY KEY, nome TEXT NOT NULL); INSERT INTO pac VALUES (1, 'Ana');")
    banco.close()
    conector = conectores_arquivo.ConectorSQLite(
        cd.ConfigConexao("sqlite", "", 0, "", "", "", {"arquivo_id": arquivo_id, "nome_original": "base.sqlite"})
    )
    assert "base.sqlite" in conector.testar()
    assert conector.schemas() == [{"nome": "main", "sistema": False}]
    assert [o["nome"] for o in conector.objetos("main")] == ["pac"]
    colunas = conector.colunas("main", "pac")
    assert colunas[0]["chave_primaria"] and not colunas[1]["anulavel"]
    assert conector.amostra("main", "pac", 5) == {"colunas": ["id", "nome"], "linhas": [[1, "Ana"]]}
    try:
        conector._executar("INSERT INTO pac VALUES (2, 'Bia')", {}, 1)
    except cd.ConexaoErro:
        pass
    else:
        raise AssertionError("SQLite deveria abrir só leitura")


def test_clickhouse_http_readonly():
    import httpx

    from app.services import conectores_sql

    vistos = []

    def responder(request):
        vistos.append(dict(request.url.params))
        corpo = request.content.decode()
        if "system.tables" in corpo:
            return httpx.Response(200, json={"meta": [{"name": "nome"}, {"name": "tipo"}], "data": [["eventos", "TABLE"]]})
        return httpx.Response(200, json={"meta": [{"name": "versao"}], "data": [["24.3"]]})

    conector = conectores_sql.ConectorClickHouse(cd.ConfigConexao("clickhouse", "h", 8123, "default", "default", ""))
    conector.transporte = httpx.MockTransport(responder)
    assert conector.testar() == "24.3"
    assert conector.objetos("default")[0]["nome"] == "eventos"
    assert all(p["readonly"] == "1" for p in vistos)
    assert vistos[-1]["param_schema"] == "default"


def test_inferencia_de_campos_nosql():
    from app.services import conectores_nosql as cn

    colunas = cn._inferir_colunas([{"_id": 1, "a": {"b": 2}}, {"_id": 2, "c": "x"}], "_id")
    assert [c["nome"] for c in colunas] == ["_id", "a.b", "c"]
    assert colunas[0]["chave_primaria"] and colunas[1]["anulavel"]
    assert cn._bq_valor([{"v": "1"}, {"v": "2"}]) == ["1", "2"]
