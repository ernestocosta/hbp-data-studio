"""Conectores SQL além de Oracle/PostgreSQL: MySQL/MariaDB, SQL Server, Snowflake,
IBM Db2, Firebird, Hive/Spark (HiveServer2), H2 (modo servidor PG) e ClickHouse (HTTP).

Todos só leem metadados e amostra (ver regras em conexoes_dados.py). Drivers são
importados dentro do conector: se um não estiver instalado, só aquele banco falha.
"""

from __future__ import annotations

import contextlib
import re
from collections.abc import Iterator
from typing import Any

from app.services.conexoes_dados import (
    TIMEOUT_CONEXAO_S,
    ConectorBase,
    ConexaoErro,
    aspas,
    coluna,
    limitar,
    mensagem_de_erro,
    objeto,
    serializar,
    timeout_consulta_s,
)

_PARAM_NOMEADO = re.compile(r":(schema|tabela)\b")


def _qmark(sql: str, params: dict[str, Any]) -> tuple[str, tuple]:
    """`:schema`/`:tabela` -> `?` na ordem em que aparecem (drivers qmark)."""
    valores: list[Any] = []

    def troca(m: re.Match) -> str:
        valores.append(params[m.group(1)])
        return "?"

    return _PARAM_NOMEADO.sub(troca, sql), tuple(valores)


class _ConectorDbApi(ConectorBase):
    """Executa via DB-API: subclasses implementam `_conexao()` (context manager)."""

    QMARK = False

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        raise NotImplementedError
        yield

    def _preparar(self, cursor: Any) -> None:
        """Ajustes de sessão antes de cada consulta (read only, timeout)."""

    def _executar(self, sql, params, max_linhas):
        if self.QMARK:
            sql, valores = _qmark(sql, params or {})
        else:
            valores = params or None
        with self._conexao() as conexao:
            cursor = conexao.cursor()
            try:
                self._preparar(cursor)
                if valores:
                    cursor.execute(sql, valores)
                else:
                    cursor.execute(sql)
                nomes = [item[0] for item in cursor.description]
                return nomes, [tuple(linha) for linha in cursor.fetchmany(max_linhas)]
            finally:
                with contextlib.suppress(Exception):
                    cursor.close()


# ----- MySQL / MariaDB ------------------------------------------------------

class ConectorMySQL(_ConectorDbApi):
    SQL_VERSAO = "SELECT VERSION() AS versao"
    SQL_SCHEMAS = "SELECT schema_name AS nome FROM information_schema.schemata ORDER BY schema_name"
    SQL_OBJETOS = (
        "SELECT table_name AS nome, CASE WHEN table_type = 'VIEW' THEN 'VIEW' ELSE 'TABLE' END AS tipo, "
        "table_rows AS linhas_estimadas, NULLIF(table_comment, '') AS comentario "
        "FROM information_schema.tables WHERE table_schema = %(schema)s ORDER BY table_name"
    )
    SQL_COLUNAS = (
        "SELECT column_name AS nome, column_type AS tipo, data_type AS tipo_base, "
        "CASE WHEN is_nullable = 'YES' THEN 1 ELSE 0 END AS anulavel, "
        "CASE WHEN column_key = 'PRI' THEN 1 ELSE 0 END AS chave_primaria, "
        "NULLIF(column_comment, '') AS comentario, ordinal_position AS posicao "
        "FROM information_schema.columns WHERE table_schema = %(schema)s AND table_name = %(tabela)s "
        "ORDER BY ordinal_position"
    )
    SISTEMA = frozenset({"information_schema", "mysql", "performance_schema", "sys"})

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        import pymysql

        cfg = self.cfg
        assert cfg is not None
        try:
            conexao = pymysql.connect(
                host=cfg.host, port=int(cfg.port), user=cfg.username, password=cfg.password,
                database=cfg.database or None, connect_timeout=TIMEOUT_CONEXAO_S,
                read_timeout=timeout_consulta_s(), charset="utf8mb4",
            )
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield conexao
        finally:
            with contextlib.suppress(Exception):
                conexao.close()

    def _preparar(self, cursor):
        cursor.execute("SET SESSION TRANSACTION READ ONLY")
        cursor.execute("START TRANSACTION READ ONLY")

    def _sql_amostra(self, schema, tabela, colunas, limite):
        return f"SELECT * FROM {aspas(schema, '`', '`')}.{aspas(tabela, '`', '`')} LIMIT {int(limite)}"


# ----- SQL Server -----------------------------------------------------------

class ConectorSqlServer(_ConectorDbApi):
    def executar_parametrizado(self, sql, binds, limite):
        from app.services.fontes_externas import validar_select
        validar_select(sql)
        # pymssql usa pyformat; '%' literal (módulo/LIKE da fonte) precisa escapar.
        if binds:
            sql = sql.replace('%', '%%')
            sql = re.sub(r'%%\((wkf_\d+|wk_limite)\)s', r'%(\1)s', sql)
        return self._executar(sql, binds, limite)

    def diagnostico_leitura(self):
        # Não basta pertencer a db_datareader: db_owner/sysadmin e grants diretos
        # também podem dar escrita. Não concede nem revoga qualquer permissão.
        sql = """SELECT SUSER_SNAME() AS login, USER_NAME() AS usuario,
          CAST(SERVERPROPERTY('ProductMajorVersion') AS int) AS versao,
          (SELECT compatibility_level FROM sys.databases WHERE name = DB_NAME()) AS compatibilidade,
          IS_ROLEMEMBER('db_datareader') AS db_datareader,
          IS_SRVROLEMEMBER('sysadmin') AS sysadmin,
          CASE WHEN EXISTS (
            SELECT 1 FROM sys.fn_my_permissions(NULL, 'DATABASE')
            WHERE permission_name NOT IN ('CONNECT', 'SELECT', 'SHOWPLAN')
              AND permission_name NOT LIKE 'VIEW %'
          ) OR EXISTS (
            SELECT 1 FROM sys.fn_my_permissions(NULL, 'SERVER')
            WHERE permission_name NOT IN ('CONNECT SQL', 'CONNECT ANY DATABASE', 'SELECT ALL USER SECURABLES')
              AND permission_name NOT LIKE 'VIEW %'
          ) OR EXISTS (
            SELECT 1 FROM sys.objects o
            CROSS APPLY sys.fn_my_permissions(QUOTENAME(OBJECT_SCHEMA_NAME(o.object_id)) + '.' + QUOTENAME(o.name), 'OBJECT') p
            WHERE o.is_ms_shipped = 0 AND p.permission_name IN
              ('INSERT', 'UPDATE', 'DELETE', 'ALTER', 'CONTROL', 'TAKE OWNERSHIP', 'EXECUTE')
          ) THEN 1 ELSE 0 END AS privilegios_adicionais"""
        nomes, linhas = self._executar(sql, {}, 1)
        if not linhas:
            raise ConexaoErro('Não foi possível verificar as permissões do SQL Server.')
        return dict(zip(nomes, linhas[0], strict=True))

    SQL_VERSAO = "SELECT @@VERSION AS versao"
    SQL_SCHEMAS = "SELECT name AS nome FROM sys.schemas ORDER BY name"
    SQL_OBJETOS = (
        "SELECT o.name AS nome, CASE o.type WHEN 'V' THEN 'VIEW' ELSE 'TABLE' END AS tipo, "
        "(SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = o.object_id AND p.index_id IN (0, 1)) "
        "AS linhas_estimadas, CAST(ep.value AS NVARCHAR(4000)) AS comentario "
        "FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id "
        "LEFT JOIN sys.extended_properties ep ON ep.major_id = o.object_id AND ep.minor_id = 0 "
        "AND ep.class = 1 AND ep.name = 'MS_Description' "
        "WHERE s.name = %(schema)s AND o.type IN ('U', 'V') ORDER BY o.name"
    )
    SQL_COLUNAS = (
        "SELECT c.name AS nome, "
        "t.name + CASE WHEN t.name IN ('varchar', 'char', 'varbinary', 'binary') "
        "THEN '(' + CASE WHEN c.max_length = -1 THEN 'max' ELSE CAST(c.max_length AS VARCHAR(10)) END + ')' "
        "WHEN t.name IN ('nvarchar', 'nchar') "
        "THEN '(' + CASE WHEN c.max_length = -1 THEN 'max' ELSE CAST(c.max_length / 2 AS VARCHAR(10)) END + ')' "
        "WHEN t.name IN ('decimal', 'numeric') "
        "THEN '(' + CAST(c.precision AS VARCHAR(10)) + ',' + CAST(c.scale AS VARCHAR(10)) + ')' ELSE '' END AS tipo, "
        "t.name AS tipo_base, c.is_nullable AS anulavel, "
        "CASE WHEN EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i "
        "ON i.object_id = ic.object_id AND i.index_id = ic.index_id "
        "WHERE i.is_primary_key = 1 AND ic.object_id = c.object_id AND ic.column_id = c.column_id) "
        "THEN 1 ELSE 0 END AS chave_primaria, "
        "CAST(ep.value AS NVARCHAR(4000)) AS comentario, c.column_id AS posicao "
        "FROM sys.columns c JOIN sys.objects o ON o.object_id = c.object_id "
        "JOIN sys.schemas s ON s.schema_id = o.schema_id "
        "JOIN sys.types t ON t.user_type_id = c.user_type_id "
        "LEFT JOIN sys.extended_properties ep ON ep.major_id = c.object_id AND ep.minor_id = c.column_id "
        "AND ep.class = 1 AND ep.name = 'MS_Description' "
        "WHERE s.name = %(schema)s AND o.name = %(tabela)s ORDER BY c.column_id"
    )
    SISTEMA = frozenset({"sys", "INFORMATION_SCHEMA", "information_schema", "guest", "db_owner", "db_accessadmin",
                         "db_securityadmin", "db_ddladmin", "db_backupoperator", "db_datareader",
                         "db_datawriter", "db_denydatareader", "db_denydatawriter"})

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        import pymssql

        cfg = self.cfg
        assert cfg is not None
        try:
            conexao = pymssql.connect(
                server=cfg.host, port=str(cfg.port), user=cfg.username, password=cfg.password,
                database=cfg.database or "master", login_timeout=TIMEOUT_CONEXAO_S,
                timeout=timeout_consulta_s(), appname="hbp-data-studio",
            )
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield conexao
        finally:
            with contextlib.suppress(Exception):
                conexao.close()

    def _sql_amostra(self, schema, tabela, colunas, limite):
        return f"SELECT TOP {int(limite)} * FROM {aspas(schema, '[', ']')}.{aspas(tabela, '[', ']')}"


# ----- Snowflake ------------------------------------------------------------

class ConectorSnowflake(_ConectorDbApi):
    SQL_VERSAO = "SELECT CURRENT_VERSION() AS versao"
    SQL_SCHEMAS = "SELECT schema_name AS nome FROM information_schema.schemata ORDER BY schema_name"
    SQL_OBJETOS = (
        "SELECT table_name AS nome, CASE WHEN table_type = 'VIEW' THEN 'VIEW' ELSE 'TABLE' END AS tipo, "
        "row_count AS linhas_estimadas, comment AS comentario "
        "FROM information_schema.tables WHERE table_schema = %(schema)s ORDER BY table_name"
    )
    SQL_COLUNAS = (
        "SELECT column_name AS nome, data_type AS tipo, data_type AS tipo_base, "
        "CASE WHEN is_nullable = 'YES' THEN 1 ELSE 0 END AS anulavel, 0 AS chave_primaria, "
        "comment AS comentario, ordinal_position AS posicao "
        "FROM information_schema.columns WHERE table_schema = %(schema)s AND table_name = %(tabela)s "
        "ORDER BY ordinal_position"
    )
    SISTEMA = frozenset({"INFORMATION_SCHEMA"})

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        import snowflake.connector

        cfg = self.cfg
        assert cfg is not None
        extra = {k: cfg.opcao(k) for k in ("warehouse", "role") if cfg.opcao(k)}
        try:
            conexao = snowflake.connector.connect(
                account=cfg.host, user=cfg.username, password=cfg.password, database=cfg.database,
                login_timeout=TIMEOUT_CONEXAO_S, network_timeout=timeout_consulta_s(),
                application="hbp-data-studio", **extra,
            )
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield conexao
        finally:
            with contextlib.suppress(Exception):
                conexao.close()


# ----- IBM Db2 --------------------------------------------------------------

class ConectorDb2(_ConectorDbApi):
    QMARK = True
    SQL_VERSAO = "SELECT service_level AS versao FROM TABLE(sysproc.env_get_inst_info()) AS t"
    SQL_SCHEMAS = "SELECT RTRIM(schemaname) AS nome FROM syscat.schemata ORDER BY schemaname"
    SQL_OBJETOS = (
        "SELECT RTRIM(tabname) AS nome, CASE type WHEN 'V' THEN 'VIEW' WHEN 'M' THEN 'MATERIALIZED VIEW' "
        "ELSE 'TABLE' END AS tipo, CASE WHEN card >= 0 THEN card END AS linhas_estimadas, remarks AS comentario "
        "FROM syscat.tables WHERE tabschema = :schema AND type IN ('T', 'V', 'M') ORDER BY tabname"
    )
    SQL_COLUNAS = (
        "SELECT RTRIM(colname) AS nome, RTRIM(typename) || CASE "
        "WHEN typename IN ('VARCHAR', 'CHARACTER', 'VARGRAPHIC', 'GRAPHIC') THEN '(' || length || ')' "
        "WHEN typename = 'DECIMAL' THEN '(' || length || ',' || scale || ')' ELSE '' END AS tipo, "
        "RTRIM(typename) AS tipo_base, CASE WHEN nulls = 'Y' THEN 1 ELSE 0 END AS anulavel, "
        "CASE WHEN keyseq IS NOT NULL THEN 1 ELSE 0 END AS chave_primaria, remarks AS comentario, "
        "colno + 1 AS posicao FROM syscat.columns WHERE tabschema = :schema AND tabname = :tabela "
        "ORDER BY colno"
    )
    SISTEMA_PREFIXOS = ("SYS", "NULLID", "SQLJ")

    def testar(self):
        try:
            return "Db2 " + super().testar()
        except ConexaoErro:
            raise
        except Exception:
            self._executar("SELECT 1 FROM sysibm.sysdummy1", {}, 1)
            return "Conectado (versão do Db2 não disponível para este usuário)"

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        import ibm_db_dbi

        cfg = self.cfg
        assert cfg is not None
        partes = [
            f"DATABASE={cfg.database}", f"HOSTNAME={cfg.host}", f"PORT={cfg.port}", "PROTOCOL=TCPIP",
            f"UID={cfg.username}", f"PWD={cfg.password}", f"CONNECTTIMEOUT={TIMEOUT_CONEXAO_S}",
            f"QUERYTIMEOUT={timeout_consulta_s()}",
        ]
        if cfg.opcao_bool("ssl"):
            partes.append("SECURITY=SSL")
        try:
            conexao = ibm_db_dbi.connect(";".join(partes) + ";", "", "")
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield conexao
        finally:
            with contextlib.suppress(Exception):
                conexao.close()

    def _sql_amostra(self, schema, tabela, colunas, limite):
        return f"SELECT * FROM {aspas(schema)}.{aspas(tabela)} FETCH FIRST {int(limite)} ROWS ONLY"


# ----- Firebird -------------------------------------------------------------

_FB_TIPOS = {7: "SMALLINT", 8: "INTEGER", 10: "FLOAT", 12: "DATE", 13: "TIME", 14: "CHAR", 16: "BIGINT",
             23: "BOOLEAN", 24: "DECFLOAT(16)", 25: "DECFLOAT(34)", 26: "INT128", 27: "DOUBLE PRECISION",
             28: "TIME WITH TIME ZONE", 29: "TIMESTAMP WITH TIME ZONE", 35: "TIMESTAMP", 37: "VARCHAR",
             261: "BLOB"}


class ConectorFirebird(_ConectorDbApi):
    QMARK = True
    ESQUEMA_UNICO = "(banco)"
    SQL_VERSAO = "SELECT rdb$get_context('SYSTEM', 'ENGINE_VERSION') AS versao FROM rdb$database"
    SQL_OBJETOS = (
        "SELECT TRIM(rdb$relation_name) AS nome, CASE WHEN rdb$view_blr IS NULL THEN 'TABLE' ELSE 'VIEW' END "
        "AS tipo, CAST(rdb$description AS VARCHAR(2000)) AS comentario FROM rdb$relations "
        "WHERE COALESCE(rdb$system_flag, 0) = 0 ORDER BY rdb$relation_name"
    )
    SQL_COLUNAS = (
        "SELECT TRIM(rf.rdb$field_name) AS nome, f.rdb$field_type AS tipo_codigo, "
        "f.rdb$field_sub_type AS subtipo, f.rdb$character_length AS tamanho, "
        "f.rdb$field_precision AS precisao, f.rdb$field_scale AS escala, "
        "CASE WHEN COALESCE(rf.rdb$null_flag, f.rdb$null_flag, 0) = 1 THEN 0 ELSE 1 END AS anulavel, "
        "CASE WHEN EXISTS (SELECT 1 FROM rdb$relation_constraints rc JOIN rdb$index_segments s "
        "ON s.rdb$index_name = rc.rdb$index_name WHERE rc.rdb$relation_name = rf.rdb$relation_name "
        "AND rc.rdb$constraint_type = 'PRIMARY KEY' AND s.rdb$field_name = rf.rdb$field_name) "
        "THEN 1 ELSE 0 END AS chave_primaria, CAST(rf.rdb$description AS VARCHAR(2000)) AS comentario, "
        "rf.rdb$field_position + 1 AS posicao FROM rdb$relation_fields rf "
        "JOIN rdb$fields f ON f.rdb$field_name = rf.rdb$field_source "
        "WHERE rf.rdb$relation_name = :tabela ORDER BY rf.rdb$field_position"
    )

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        from firebird.driver import connect

        cfg = self.cfg
        assert cfg is not None
        try:
            conexao = connect(f"{cfg.host}/{cfg.port}:{cfg.database}", user=cfg.username, password=cfg.password)
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield conexao
        finally:
            with contextlib.suppress(Exception):
                conexao.rollback()
            with contextlib.suppress(Exception):
                conexao.close()

    def schemas(self):
        # Firebird (até a versão 5) não tem schemas: um nó só com o banco inteiro.
        return [{"nome": self.ESQUEMA_UNICO, "sistema": False}]

    def colunas(self, schema, tabela):
        _, linhas = self._consultar(self.SQL_COLUNAS, {"tabela": tabela}, 2000)
        resultado = []
        for r in linhas:
            codigo = int(r.get("tipo_codigo") or 0)
            base = _FB_TIPOS.get(codigo, f"TIPO {codigo}")
            escala = int(r.get("escala") or 0)
            if codigo in (7, 8, 16, 26) and escala < 0:
                base = "NUMERIC"
                tipo = f"NUMERIC({r.get('precisao') or 18},{-escala})"
            elif codigo in (14, 37):
                tipo = f"{base}({r.get('tamanho') or ''})"
            elif codigo == 261:
                tipo = "BLOB SUB_TYPE TEXT" if r.get("subtipo") == 1 else "BLOB"
            else:
                tipo = base
            resultado.append(coluna(r["nome"], tipo, tipo_base=base, anulavel=bool(r["anulavel"]),
                                    chave_primaria=bool(r["chave_primaria"]), comentario=r.get("comentario"),
                                    posicao=r.get("posicao")))
        return resultado

    def amostra(self, schema, tabela, limite):
        colunas = self.colunas(schema, tabela)
        if not colunas:
            raise ConexaoErro(f"Tabela {tabela} não encontrada.")
        limite = limitar(limite)
        expressoes = [
            f"'(BLOB)' AS {aspas(c['nome'])}" if c["tipo"] == "BLOB" else aspas(c["nome"]) for c in colunas
        ]
        sql = f"SELECT FIRST {int(limite)} {', '.join(expressoes)} FROM {aspas(tabela)}"
        nomes, linhas = self._executar(sql, {}, limite)
        return {"colunas": nomes, "linhas": [[serializar(_ler_blob(v)) for v in linha] for linha in linhas]}


def _ler_blob(valor: Any) -> Any:
    if hasattr(valor, "read"):
        with contextlib.suppress(Exception):
            return valor.read(300)
    return valor


# ----- Hive / Spark SQL (HiveServer2) ---------------------------------------

class ConectorHive(_ConectorDbApi):
    SQL_VERSAO = "SELECT 1 AS ok"

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        from pyhive import hive

        cfg = self.cfg
        assert cfg is not None
        auth = str(cfg.opcao("auth", "NONE")).upper()
        kwargs: dict[str, Any] = {
            "host": cfg.host, "port": int(cfg.port), "database": cfg.database or "default", "auth": auth,
        }
        if cfg.username:
            kwargs["username"] = cfg.username
        if auth in ("LDAP", "CUSTOM"):
            kwargs["password"] = cfg.password
        try:
            conexao = hive.Connection(**kwargs)
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield conexao
        finally:
            with contextlib.suppress(Exception):
                conexao.close()

    def testar(self):
        nomes, linhas = self._executar("SELECT version()", {}, 1)
        return str(linhas[0][0]) if linhas else "Conectado"

    def schemas(self):
        _, linhas = self._executar("SHOW DATABASES", {}, 3000)
        return [{"nome": str(linha[0]), "sistema": False} for linha in linhas]

    def objetos(self, schema):
        nomes, linhas = self._executar(f"SHOW TABLES IN {aspas(schema, '`', '`')}", {}, 10000)
        # Hive: (tab_name); Spark: (namespace/database, tableName, isTemporary).
        indice = 1 if len(nomes) >= 2 else 0
        return [objeto(str(linha[indice]), "TABLE") for linha in linhas]

    def colunas(self, schema, tabela):
        _, linhas = self._executar(f"DESCRIBE {aspas(schema, '`', '`')}.{aspas(tabela, '`', '`')}", {}, 2000)
        resultado = []
        for posicao, linha in enumerate(linhas, start=1):
            nome = str(linha[0] or "").strip()
            if not nome or nome.startswith("#"):
                break  # depois vem "# Partition Information" etc.
            tipo = str(linha[1] or "").strip()
            resultado.append(coluna(nome, tipo, comentario=(linha[2] if len(linha) > 2 else None) or None,
                                    posicao=posicao))
        return resultado

    def _sql_amostra(self, schema, tabela, colunas, limite):
        return f"SELECT * FROM {aspas(schema, '`', '`')}.{aspas(tabela, '`', '`')} LIMIT {int(limite)}"

    def amostra(self, schema, tabela, limite):
        resultado = super().amostra(schema, tabela, limite)
        # Hive devolve "tabela.coluna" no cabeçalho.
        resultado["colunas"] = [c.split(".", 1)[-1] for c in resultado["colunas"]]
        return resultado


# ----- H2 (servidor em modo PostgreSQL) -------------------------------------

class ConectorH2(ConectorBase):
    SQL_VERSAO = "SELECT H2VERSION() AS versao"
    SQL_SCHEMAS = "SELECT schema_name AS nome FROM information_schema.schemata"
    SQL_OBJETOS = (
        "SELECT table_name AS nome, CASE WHEN table_type = 'VIEW' THEN 'VIEW' ELSE 'TABLE' END AS tipo, "
        "remarks AS comentario FROM information_schema.tables WHERE table_schema = %(schema)s ORDER BY table_name"
    )
    SQL_COLUNAS = (
        "SELECT c.column_name AS nome, c.data_type AS tipo, c.data_type AS tipo_base, "
        "CASE WHEN c.is_nullable = 'YES' THEN 1 ELSE 0 END AS anulavel, "
        "CASE WHEN EXISTS (SELECT 1 FROM information_schema.table_constraints tc "
        "JOIN information_schema.key_column_usage k ON k.constraint_name = tc.constraint_name "
        "AND k.constraint_schema = tc.constraint_schema WHERE tc.constraint_type = 'PRIMARY KEY' "
        "AND tc.table_schema = c.table_schema AND tc.table_name = c.table_name "
        "AND k.column_name = c.column_name) THEN 1 ELSE 0 END AS chave_primaria, "
        "c.remarks AS comentario, c.ordinal_position AS posicao FROM information_schema.columns c "
        "WHERE c.table_schema = %(schema)s AND c.table_name = %(tabela)s ORDER BY c.ordinal_position"
    )
    SISTEMA = frozenset({"INFORMATION_SCHEMA", "information_schema", "pg_catalog", "PG_CATALOG"})

    def _executar(self, sql, params, max_linhas):
        import psycopg

        cfg = self.cfg
        assert cfg is not None
        try:
            conexao = psycopg.connect(
                host=cfg.host, port=cfg.port, dbname=cfg.database, user=cfg.username, password=cfg.password,
                connect_timeout=TIMEOUT_CONEXAO_S, sslmode="disable", autocommit=True,
            )
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            # H2 não aceita parâmetros do lado do servidor como o PostgreSQL: usa os do cliente.
            with conexao.cursor() as cursor:
                cursor.execute(sql, params or None, prepare=False)
                nomes = [item.name for item in cursor.description]
                return nomes, cursor.fetchmany(max_linhas)
        finally:
            with contextlib.suppress(Exception):
                conexao.close()


# ----- ClickHouse (HTTP) ----------------------------------------------------

class ConectorClickHouse(ConectorBase):
    SQL_VERSAO = "SELECT version() AS versao"
    SQL_SCHEMAS = "SELECT name AS nome FROM system.databases"
    SQL_OBJETOS = (
        "SELECT name AS nome, if(engine LIKE '%View', 'VIEW', 'TABLE') AS tipo, total_rows AS linhas_estimadas, "
        "nullIf(comment, '') AS comentario FROM system.tables WHERE database = {schema:String} ORDER BY name"
    )
    SQL_COLUNAS = (
        "SELECT name AS nome, type AS tipo, type AS tipo_base, startsWith(type, 'Nullable') AS anulavel, "
        "is_in_primary_key AS chave_primaria, nullIf(comment, '') AS comentario, position AS posicao "
        "FROM system.columns WHERE database = {schema:String} AND table = {tabela:String} ORDER BY position"
    )
    SISTEMA = frozenset({"system", "INFORMATION_SCHEMA", "information_schema"})
    transporte: Any = None  # testes injetam httpx.MockTransport

    def _executar(self, sql, params, max_linhas):
        import httpx

        cfg = self.cfg
        assert cfg is not None
        esquema = "https" if cfg.opcao_bool("https") else "http"
        consulta = {
            "database": cfg.database or "default",
            "readonly": "1",
            "max_execution_time": str(timeout_consulta_s()),
            "max_result_rows": str(max_linhas),
            "result_overflow_mode": "break",
        }
        for chave, valor in (params or {}).items():
            consulta[f"param_{chave}"] = str(valor)
        cabecalhos = {"X-ClickHouse-User": cfg.username or "default"}
        if cfg.password:
            cabecalhos["X-ClickHouse-Key"] = cfg.password
        try:
            with httpx.Client(timeout=httpx.Timeout(timeout_consulta_s() + 5, connect=TIMEOUT_CONEXAO_S),
                              verify=cfg.opcao_bool("verificar_ssl", True), transport=self.transporte) as cliente:
                resposta = cliente.post(f"{esquema}://{cfg.host}:{cfg.port}/", params=consulta,
                                        headers=cabecalhos, content=f"{sql} FORMAT JSONCompact")
        except httpx.HTTPError as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        if resposta.status_code != 200:
            raise ConexaoErro(resposta.text.strip()[:480] or f"HTTP {resposta.status_code}")
        corpo = resposta.json()
        nomes = [m["name"] for m in corpo.get("meta", [])]
        return nomes, [tuple(linha) for linha in corpo.get("data", [])[:max_linhas]]

    def _sql_amostra(self, schema, tabela, colunas, limite):
        return f"SELECT * FROM {aspas(schema, '`', '`')}.{aspas(tabela, '`', '`')} LIMIT {int(limite)}"


CONECTORES = {
    "mysql": ConectorMySQL,
    "mariadb": ConectorMySQL,
    "sqlserver": ConectorSqlServer,
    "snowflake": ConectorSnowflake,
    "db2": ConectorDb2,
    "firebird": ConectorFirebird,
    "hive": ConectorHive,
    "spark": ConectorHive,
    "h2": ConectorH2,
    "clickhouse": ConectorClickHouse,
}
