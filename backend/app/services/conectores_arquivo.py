"""Conectores de arquivo enviado para o servidor: SQLite, DuckDB, CSV e Excel.

O arquivo fica em CONEXOES_ARQUIVOS_DIR (volume do backend) com nome aleatório; a
conexão guarda só o id em options.arquivo_id. Tudo aberto em modo só leitura.
"""

from __future__ import annotations

import contextlib
import datetime as dt
import sqlite3
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from app.services.conexoes_dados import (
    ConectorBase,
    ConexaoErro,
    aspas,
    caminho_arquivo,
    coluna,
    limitar,
    mensagem_de_erro,
    objeto,
    serializar,
)


class _ConectorArquivo(ConectorBase):
    @property
    def caminho(self) -> Path:
        assert self.cfg is not None
        return caminho_arquivo(self.cfg.opcao("arquivo_id"))

    @property
    def nome_arquivo(self) -> str:
        assert self.cfg is not None
        return str(self.cfg.opcao("nome_original") or self.caminho.name)


# ----- SQLite ---------------------------------------------------------------

class ConectorSQLite(_ConectorArquivo):
    @contextlib.contextmanager
    def _conexao(self) -> Iterator[sqlite3.Connection]:
        try:
            conexao = sqlite3.connect(f"{self.caminho.as_uri()}?mode=ro", uri=True, timeout=5)
        except sqlite3.Error as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            conexao.execute("PRAGMA query_only = ON")
            yield conexao
        finally:
            conexao.close()

    def _executar(self, sql, params, max_linhas):
        with self._conexao() as conexao:
            try:
                cursor = conexao.execute(sql, params or {})
            except sqlite3.DatabaseError as exc:
                raise ConexaoErro(mensagem_de_erro(exc)) from exc
            nomes = [item[0] for item in cursor.description]
            return nomes, cursor.fetchmany(max_linhas)

    def testar(self):
        _, linhas = self._executar("SELECT sqlite_version(), (SELECT COUNT(*) FROM sqlite_master)", {}, 1)
        return f"SQLite {linhas[0][0]} — {self.nome_arquivo} ({linhas[0][1]} objetos)"

    def schemas(self):
        _, linhas = self._executar("PRAGMA database_list", {}, 50)
        return [{"nome": str(linha[1]), "sistema": str(linha[1]) == "temp"} for linha in linhas]

    def objetos(self, schema):
        sql = (
            f"SELECT name, type FROM {aspas(schema)}.sqlite_master WHERE type IN ('table', 'view') "
            "AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        _, linhas = self._executar(sql, {}, 10000)
        return [objeto(nome, "VIEW" if tipo == "view" else "TABLE") for nome, tipo in linhas]

    def colunas(self, schema, tabela):
        _, linhas = self._executar(f"PRAGMA {aspas(schema)}.table_info({aspas(tabela)})", {}, 2000)
        return [
            coluna(nome, tipo or "ANY", anulavel=not notnull and not pk, chave_primaria=bool(pk), posicao=cid + 1)
            for cid, nome, tipo, notnull, _padrao, pk in linhas
        ]


# ----- DuckDB ---------------------------------------------------------------

def _duckdb_executar(conexao: Any, sql: str, params: list | None, max_linhas: int) -> tuple[list[str], list[tuple]]:
    try:
        resultado = conexao.execute(sql, params or [])
        nomes = [item[0] for item in resultado.description]
        return nomes, resultado.fetchmany(max_linhas)
    except Exception as exc:
        raise ConexaoErro(mensagem_de_erro(exc)) from exc


class ConectorDuckDB(_ConectorArquivo):
    SISTEMA = frozenset({"information_schema", "pg_catalog"})

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        import duckdb

        try:
            conexao = duckdb.connect(str(self.caminho), read_only=True)
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield conexao
        finally:
            conexao.close()

    def _executar(self, sql, params, max_linhas):
        valores = [params[k] for k in ("schema", "tabela") if k in (params or {})]
        sql = sql.replace(":schema", "?").replace(":tabela", "?")
        with self._conexao() as conexao:
            return _duckdb_executar(conexao, sql, valores, max_linhas)

    def executar_sql(self, sql, limite):
        # SQL livre do SQL Lab: sem acesso a outros arquivos/URLs (read_csv('/etc/...')).
        import duckdb

        try:
            conexao = duckdb.connect(str(self.caminho), read_only=True,
                                     config={"enable_external_access": False})
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            return _duckdb_executar(conexao, sql, None, limite)
        finally:
            conexao.close()

    def testar(self):
        _, linhas = self._executar("SELECT version()", {}, 1)
        return f"DuckDB {linhas[0][0]} — {self.nome_arquivo}"

    def schemas(self):
        _, linhas = self._executar(
            "SELECT DISTINCT schema_name FROM information_schema.schemata WHERE catalog_name = current_database()",
            {}, 3000,
        )
        return [{"nome": str(n), "sistema": self._eh_sistema(str(n))} for (n,) in sorted(linhas)]

    def objetos(self, schema):
        _, linhas = self._executar(
            "SELECT i.table_name, CASE WHEN i.table_type = 'VIEW' THEN 'VIEW' ELSE 'TABLE' END, "
            "t.estimated_size, t.comment FROM information_schema.tables i LEFT JOIN duckdb_tables() t "
            "ON t.database_name = i.table_catalog AND t.schema_name = i.table_schema AND t.table_name = i.table_name "
            "WHERE i.table_catalog = current_database() AND i.table_schema = :schema ORDER BY 1",
            {"schema": schema}, 10000,
        )
        return [objeto(nome, tipo, est, com) for nome, tipo, est, com in linhas]

    def colunas(self, schema, tabela):
        _, linhas = self._executar(
            "SELECT column_name, data_type, is_nullable, ordinal_position FROM information_schema.columns "
            "WHERE table_catalog = current_database() AND table_schema = :schema AND table_name = :tabela "
            "ORDER BY ordinal_position",
            {"schema": schema, "tabela": tabela}, 2000,
        )
        _, chaves = self._executar(
            "SELECT unnest(constraint_column_names) FROM duckdb_constraints() WHERE constraint_type = 'PRIMARY KEY' "
            "AND database_name = current_database() AND schema_name = :schema AND table_name = :tabela",
            {"schema": schema, "tabela": tabela}, 200,
        )
        pk = {c for (c,) in chaves}
        return [coluna(n, t, anulavel=nulo == "YES", chave_primaria=n in pk, posicao=p) for n, t, nulo, p in linhas]


# ----- CSV (lido com DuckDB em memória) ---------------------------------------

class ConectorCSV(_ConectorArquivo):
    ESQUEMA = "arquivo"

    @property
    def tabela(self) -> str:
        return Path(self.nome_arquivo).stem or "dados"

    def _origem(self) -> str:
        caminho = str(self.caminho).replace("'", "''")
        return f"read_csv_auto('{caminho}', sample_size = 20000)"

    def _executar(self, sql, params, max_linhas):
        import duckdb

        conexao = duckdb.connect(":memory:")
        try:
            return _duckdb_executar(conexao, sql, None, max_linhas)
        finally:
            conexao.close()

    def executar_sql(self, sql, limite):
        # SQL Lab: o arquivo vira a tabela "<nome do arquivo>" e, antes do SQL de quem
        # escreveu, o DuckDB perde o acesso a qualquer outro arquivo ou URL.
        import duckdb

        conexao = duckdb.connect(":memory:")
        try:
            try:
                conexao.execute(f"CREATE TEMP TABLE {aspas(self.tabela)} AS SELECT * FROM {self._origem()}")
                conexao.execute("SET enable_external_access = false")
                conexao.execute("SET lock_configuration = true")
            except Exception as exc:
                raise ConexaoErro(mensagem_de_erro(exc)) from exc
            return _duckdb_executar(conexao, sql, None, limite)
        finally:
            conexao.close()

    def testar(self):
        _, linhas = self._executar(f"SELECT COUNT(*) FROM {self._origem()}", {}, 1)
        return f"{self.nome_arquivo}: {linhas[0][0]} linha(s)"

    def schemas(self):
        return [{"nome": self.ESQUEMA, "sistema": False}]

    def objetos(self, schema):
        _, linhas = self._executar(f"SELECT COUNT(*) FROM {self._origem()}", {}, 1)
        return [objeto(self.tabela, "TABLE", linhas[0][0], self.nome_arquivo)]

    def _confere(self, tabela: str) -> None:
        if tabela != self.tabela:
            raise ConexaoErro(f"Tabela {tabela} não existe neste arquivo.")

    def colunas(self, schema, tabela):
        self._confere(tabela)
        _, linhas = self._executar(f"DESCRIBE SELECT * FROM {self._origem()}", {}, 2000)
        return [coluna(linha[0], linha[1], posicao=i) for i, linha in enumerate(linhas, start=1)]

    def amostra(self, schema, tabela, limite):
        self._confere(tabela)
        nomes, linhas = self._executar(f"SELECT * FROM {self._origem()} LIMIT {limitar(limite)}", {}, limitar(limite))
        return {"colunas": nomes, "linhas": [[serializar(v) for v in linha] for linha in linhas]}


# ----- Excel (openpyxl, só leitura) -----------------------------------------

def _tipo_celula(valor: Any) -> str:
    if isinstance(valor, bool):
        return "BOOLEAN"
    if isinstance(valor, int):
        return "INTEGER"
    if isinstance(valor, float):
        return "DOUBLE"
    if isinstance(valor, dt.datetime):
        return "TIMESTAMP"
    if isinstance(valor, dt.date):
        return "DATE"
    if isinstance(valor, dt.time):
        return "TIME"
    return "VARCHAR"


class ConectorExcel(_ConectorArquivo):
    ESQUEMA = "planilha"

    @contextlib.contextmanager
    def _livro(self) -> Iterator[Any]:
        import openpyxl

        try:
            livro = openpyxl.load_workbook(self.caminho, read_only=True, data_only=True)
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield livro
        finally:
            livro.close()

    def _aba(self, livro: Any, tabela: str) -> Any:
        if tabela not in livro.sheetnames:
            raise ConexaoErro(f"Aba {tabela} não existe na planilha.")
        return livro[tabela]

    @staticmethod
    def _cabecalho(primeira: tuple) -> list[str]:
        nomes: list[str] = []
        for i, valor in enumerate(primeira, start=1):
            nome = str(valor).strip() if valor not in (None, "") else f"coluna_{i}"
            base, n = nome, 2
            while nome in nomes:
                nome, n = f"{base}_{n}", n + 1
            nomes.append(nome)
        while nomes and nomes[-1].startswith("coluna_") and all(v in (None, "") for v in primeira[len(nomes) - 1:]):
            nomes.pop()
        return nomes

    def testar(self):
        with self._livro() as livro:
            return f"{self.nome_arquivo}: {len(livro.sheetnames)} aba(s)"

    def schemas(self):
        return [{"nome": self.ESQUEMA, "sistema": False}]

    def objetos(self, schema):
        with self._livro() as livro:
            return [objeto(nome, "TABLE", max((livro[nome].max_row or 1) - 1, 0)) for nome in livro.sheetnames]

    def colunas(self, schema, tabela):
        with self._livro() as livro:
            linhas = list(self._aba(livro, tabela).iter_rows(min_row=1, max_row=51, values_only=True))
        if not linhas:
            return []
        nomes = self._cabecalho(linhas[0])
        resultado = []
        for i, nome in enumerate(nomes):
            valores = [linha[i] for linha in linhas[1:] if i < len(linha) and linha[i] not in (None, "")]
            tipos = {_tipo_celula(v) for v in valores}
            tipo = tipos.pop() if len(tipos) == 1 else ("DOUBLE" if tipos <= {"INTEGER", "DOUBLE"} and tipos else "VARCHAR")
            resultado.append(coluna(nome, tipo, posicao=i + 1))
        return resultado

    def amostra(self, schema, tabela, limite):
        limite = limitar(limite)
        with self._livro() as livro:
            linhas = list(self._aba(livro, tabela).iter_rows(min_row=1, max_row=limite + 1, values_only=True))
        if not linhas:
            return {"colunas": [], "linhas": []}
        nomes = self._cabecalho(linhas[0])
        corpo = [[serializar(linha[i] if i < len(linha) else None) for i in range(len(nomes))] for linha in linhas[1:]]
        return {"colunas": nomes, "linhas": corpo}


CONECTORES = {
    "sqlite": ConectorSQLite,
    "duckdb": ConectorDuckDB,
    "csv": ConectorCSV,
    "excel": ConectorExcel,
}
