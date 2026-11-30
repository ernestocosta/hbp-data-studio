"""Metadados do SQL Lab em outras conexões (fontes_externas): partes sem banco."""

import pytest

from app.services import conexoes_dados as cd
from app.services import fontes_externas as fe


@pytest.mark.parametrize(
    "sql",
    [
        "select * from pacientes",
        "WITH x AS (SELECT 1 AS a) SELECT a FROM x;",
        "-- comentário\nSELECT nome FROM t WHERE obs = 'a;b'",
    ],
)
def test_select_aceito(sql):
    assert fe.validar_select(sql).rstrip().endswith(";") is False


@pytest.mark.parametrize(
    "sql",
    [
        "DELETE FROM pacientes",
        "SELECT 1; DROP TABLE pacientes",
        "SELECT * INTO copia FROM pacientes",
        "COPY pacientes TO '/tmp/x'",
        "SELECT 1; SELECT 2",
        "update t set a = 1",
    ],
)
def test_sql_recusado(sql):
    with pytest.raises(PermissionError):
        fe.validar_select(sql)


def test_drivers_sql_no_catalogo():
    drivers = {d["id"]: d for d in cd.catalogo_drivers()["drivers"]}
    assert drivers["postgresql"]["suporta_sql"] and drivers["csv"]["suporta_sql"]
    assert not drivers["mongodb"]["suporta_sql"] and not drivers["excel"]["suporta_sql"]


def test_truncar_periodos():
    assert fe.truncar("2026-05-14T10:30:00", "month") == "2026-05-01"
    assert fe.truncar("2026-05-14", "quarter") == "2026-04-01"
    assert fe.truncar("2026-05-14", "year") == "2026-01-01"
    assert fe.truncar("2026-05-14", "week") == "2026-05-11"
    assert fe.truncar(None, "month") is None
    assert fe.truncar("não é data", "month") == "não é data"


def test_ordenar_por_data_nulos_no_fim():
    linhas = [{"dt": "2026-02-01"}, {"dt": None}, {"dt": "2026-01-01"}]
    assert [linha["dt"] for linha in fe.ordenar_por_data(linhas, {"dt": "month"})] == ["2026-01-01", "2026-02-01", None]


def test_sqlite_executar_sql(tmp_path, monkeypatch):
    import sqlite3

    from app.services import conectores_arquivo

    monkeypatch.setattr(cd, "diretorio_arquivos", lambda: tmp_path)
    arquivo_id = cd.novo_id_arquivo("base.sqlite")
    banco = sqlite3.connect(tmp_path / arquivo_id)
    banco.executescript("CREATE TABLE at(setor TEXT, qtd INTEGER); INSERT INTO at VALUES ('UTI', 3), ('CC', 4);")
    banco.close()
    conector = conectores_arquivo.ConectorSQLite(
        cd.ConfigConexao("sqlite", "", 0, "", "", "", {"arquivo_id": arquivo_id, "nome_original": "base.sqlite"})
    )
    nomes, linhas = conector.executar_sql("SELECT setor, qtd FROM at ORDER BY qtd", 10)
    assert nomes == ["setor", "qtd"] and linhas == [("UTI", 3), ("CC", 4)]
