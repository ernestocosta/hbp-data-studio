"""Conexões com bancos de dados externos (tela Administração › Conexões de dados,
no estilo do DBeaver): catálogo de drivers, criptografia da senha salva, arquivos
enviados (SQLite, DuckDB, CSV, Excel) e a base dos conectores, que testam a
conexão e leem os metadados (schemas, tabelas/views, colunas) e uma amostra.

Regras (mesmas do resto do Studio):
- Só leitura. Onde o banco permite, a sessão/transação abre em modo READ ONLY
  (Oracle, PostgreSQL e derivados, MySQL/MariaDB, SQLite, DuckDB, Neo4j, ClickHouse).
  Nos demais, só rodam as consultas de metadados/amostra escritas aqui.
- Nome de schema/tabela chega por bind nas consultas de metadados sempre que o
  banco aceita. Na amostra, o objeto precisa existir (confirmado antes) e o nome
  vai entre aspas/colchetes escapados.
- Senha nunca volta para o front e nunca vai para log.

Conectores: Oracle e PostgreSQL ficam aqui; os outros bancos SQL em
`conectores_sql.py`, arquivos em `conectores_arquivo.py` e NoSQL/HTTP/nuvem em
`conectores_nosql.py`. Para um banco novo: criar o conector, registrar em
`_classe_conector` e incluir no `DRIVERS`.
"""

from __future__ import annotations

import base64
import contextlib
import datetime as dt
import decimal
import hashlib
import json
import re
import uuid
import contextvars
from collections.abc import Iterator
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from app.core.config import get_settings

TIMEOUT_CONEXAO_S = 8
MAX_SCHEMAS = 3000
MAX_OBJETOS = 10000
MAX_AMOSTRA = 200
MAX_ARQUIVO_BYTES = 200 * 1024 * 1024
ID_PADRAO = 0  # Oracle MV do .env (ORACLE_*): conexão embutida, não fica na tabela.


# Timeout da consulta em andamento (fontes_externas.executar usa o da conexão: 60 s no
# TOTVS, por exemplo). Fora disso vale o do Oracle (ORACLE_QUERY_TIMEOUT_SECONDS).
_timeout_da_consulta: contextvars.ContextVar[int | None] = contextvars.ContextVar(
    "timeout_da_consulta", default=None
)


def timeout_consulta_s() -> int:
    especifico = _timeout_da_consulta.get()
    return especifico if especifico else get_settings().oracle_query_timeout_seconds


@contextlib.contextmanager
def timeout_da_consulta(segundos: int | None) -> Iterator[None]:
    token = _timeout_da_consulta.set(int(segundos) if segundos else None)
    try:
        yield
    finally:
        _timeout_da_consulta.reset(token)


# ---------------------------------------------------------------------------
# Catálogo de drivers (grade "Selecione seu banco de dados")
# ---------------------------------------------------------------------------

CATEGORIAS: list[dict[str, str]] = [
    {"id": "todos", "nome": "Todos"},
    {"id": "popular", "nome": "Popular"},
    {"id": "sql", "nome": "SQL"},
    {"id": "nosql", "nome": "NoSQL"},
    {"id": "analitico", "nome": "Analítico"},
    {"id": "arquivos", "nome": "Arquivos"},
    {"id": "incorporado", "nome": "Incorporado"},
    {"id": "timeseries", "nome": "Timeseries"},
    {"id": "bigdata", "nome": "Hadoop / BigData"},
    {"id": "fulltext", "nome": "Pesquisa full-text"},
    {"id": "grafos", "nome": "Bancos de dados gráficos"},
]


def _selecao(chave: str, rotulo: str, opcoes: list[tuple[str, str]], padrao: str, ajuda: str = "") -> dict[str, Any]:
    return {"chave": chave, "rotulo": rotulo, "tipo": "selecao", "opcoes": [list(o) for o in opcoes], "padrao": padrao, "ajuda": ajuda}


def _texto(chave: str, rotulo: str, padrao: str = "", ajuda: str = "", placeholder: str = "") -> dict[str, Any]:
    return {"chave": chave, "rotulo": rotulo, "tipo": "texto", "opcoes": [], "padrao": padrao, "ajuda": ajuda, "placeholder": placeholder}


def _booleano(chave: str, rotulo: str, padrao: bool = False, ajuda: str = "") -> dict[str, Any]:
    return {"chave": chave, "rotulo": rotulo, "tipo": "booleano", "opcoes": [], "padrao": padrao, "ajuda": ajuda}


SSL_PG = _selecao("sslmode", "SSL", [("disable", "disable"), ("prefer", "prefer (padrão)"), ("require", "require")], "prefer")
HTTPS = _booleano("https", "Usar HTTPS")
VERIFICAR_SSL = _booleano("verificar_ssl", "Validar certificado", True)
AUTH_HIVE = _selecao("auth", "Autenticação", [("NONE", "NONE (SASL)"), ("NOSASL", "NOSASL"), ("LDAP", "LDAP"), ("CUSTOM", "CUSTOM")], "NONE")


@dataclass(frozen=True)
class Driver:
    id: str
    nome: str
    categorias: tuple[str, ...]
    sigla: str
    cor: str
    pontuacao: int
    porta_padrao: int | None = None
    habilitado: bool = True
    descricao: str = ""
    # "servidor" (host/porta/usuário) ou "arquivo" (envio de arquivo para o servidor).
    modo: str = "servidor"
    rotulo_host: str = "Host"
    placeholder_host: str = "10.0.x.x"
    usa_porta: bool = True
    usa_banco: bool = True
    rotulo_banco: str = "Banco de dados"
    banco_obrigatorio: bool = False
    banco_padrao: str = ""
    usa_usuario: bool = True
    usuario_obrigatorio: bool = True
    usuario_padrao: str = ""
    usa_senha: bool = True
    senha_obrigatoria: bool = True
    rotulo_senha: str = "Senha"
    senha_multilinha: bool = False
    extensoes: tuple[str, ...] = ()
    extras: tuple[dict[str, Any], ...] = ()


DRIVERS: list[Driver] = [
    Driver("nfse_api", "NFS-e BP (API de indicadores)", ("popular", "analitico"), "NF", "#087f73", 89, 8081,
           descricao="Indicadores agregados de NFS-e, MV e consulta nacional; somente GET. SELECT * FROM nfse.<tabela>.",
           usa_usuario=False, usuario_obrigatorio=False, rotulo_senha="Token BI",
           rotulo_banco="Competencia (AAAA-MM; vazio = ultima)", extras=(HTTPS,)),
    Driver("oracle", "Oracle Database", ("popular", "sql"), "ORA", "#c74634", 100, 1521,
           descricao="Soul MV e demais bancos Oracle (modo thin, sem Instant Client).",
           rotulo_banco="Service name / SID", banco_obrigatorio=True,
           extras=(_selecao("oracle_modo", "Conectar por", [("service", "Service name"), ("sid", "SID")], "service"),)),
    Driver("postgresql", "PostgreSQL", ("popular", "sql"), "PG", "#336791", 95, 5432,
           descricao="PostgreSQL 10+ (inclui os bancos dos sistemas do HBP).",
           banco_padrao="postgres", usuario_padrao="postgres", extras=(SSL_PG,)),
    Driver("mysql", "MySQL", ("popular", "sql"), "MY", "#00758f", 90, 3306,
           descricao="MySQL 5.7+ e 8.x.", usuario_padrao="root"),
    Driver("mariadb", "MariaDB", ("popular", "sql"), "MDB", "#a2836e", 88, 3306,
           descricao="MariaDB 10+.", usuario_padrao="root"),
    Driver("sqlserver", "SQL Server", ("popular", "sql"), "MS", "#a91d22", 87, 1433,
           descricao="Microsoft SQL Server 2012+ / Azure SQL.", banco_padrao="master", usuario_padrao="sa"),
    Driver("sqlite", "SQLite", ("popular", "sql", "incorporado", "arquivos"), "SQL3", "#0f80cc", 85,
           descricao="Arquivo .db/.sqlite enviado para o servidor (aberto só leitura).",
           modo="arquivo", extensoes=(".db", ".sqlite", ".sqlite3", ".db3")),
    Driver("mongodb", "MongoDB", ("nosql", "popular"), "MGO", "#13aa52", 80, 27017,
           descricao="Bancos › coleções; campos inferidos de uma amostra de documentos.",
           rotulo_banco="Banco de autenticação", banco_padrao="admin",
           usuario_obrigatorio=False, senha_obrigatoria=False,
           extras=(_texto("uri", "URI de conexão (opcional)", ajuda="Se preenchida, substitui host/porta/usuário.",
                          placeholder="mongodb://usuario:senha@host:27017/?authSource=admin"), _booleano("tls", "TLS"))),
    Driver("db2", "IBM Db2", ("sql",), "DB2", "#1f70c1", 70, 50000,
           descricao="Db2 LUW (driver CLI da IBM embutido).", banco_obrigatorio=True,
           extras=(_booleano("ssl", "SSL"),)),
    Driver("redis", "Redis", ("nosql",), "RDS", "#d82c20", 66, 6379,
           descricao="Bancos (db0…) › chaves (até 1.000 por banco, via SCAN).",
           usa_banco=False, usuario_obrigatorio=False, senha_obrigatoria=False, extras=(_booleano("tls", "TLS"),)),
    Driver("duckdb", "DuckDB", ("sql", "analitico", "incorporado", "arquivos"), "DUCK", "#c9a400", 65,
           descricao="Arquivo .duckdb enviado para o servidor (aberto só leitura).",
           modo="arquivo", extensoes=(".duckdb", ".ddb", ".db")),
    Driver("clickhouse", "ClickHouse", ("analitico", "sql"), "CH", "#d6a400", 64, 8123,
           descricao="Interface HTTP (porta 8123/8443), sessão readonly=1.", banco_padrao="default",
           usuario_padrao="default", senha_obrigatoria=False, extras=(HTTPS, VERIFICAR_SSL)),
    Driver("snowflake", "Snowflake", ("analitico", "sql"), "SF", "#29b5e8", 62,
           descricao="Conta Snowflake (usuário e senha).", rotulo_host="Conta (account identifier)",
           placeholder_host="xy12345.sa-east-1.aws", usa_porta=False, banco_obrigatorio=True,
           extras=(_texto("warehouse", "Warehouse"), _texto("role", "Role"))),
    Driver("bigquery", "BigQuery", ("analitico", "bigdata"), "BQ", "#4386fa", 61,
           descricao="Google BigQuery via API REST com conta de serviço (escopo só leitura).",
           rotulo_host="ID do projeto", placeholder_host="meu-projeto-123", usa_porta=False, usa_banco=False,
           usa_usuario=False, usuario_obrigatorio=False, rotulo_senha="JSON da conta de serviço",
           senha_multilinha=True),
    Driver("firebird", "Firebird", ("sql", "incorporado"), "FB", "#f40f02", 60, 3050,
           descricao="Firebird 2.5+ (cliente fbclient no servidor).", rotulo_banco="Caminho ou alias do banco",
           banco_obrigatorio=True, usuario_padrao="SYSDBA"),
    Driver("elasticsearch", "Elasticsearch", ("fulltext", "nosql"), "ES", "#00a9a5", 59, 9200,
           descricao="Índices › campos do mapping; amostra via _search.", usa_banco=False,
           usuario_obrigatorio=False, senha_obrigatoria=False, extras=(HTTPS, VERIFICAR_SSL)),
    Driver("redshift", "Redshift", ("analitico", "sql"), "RS", "#8c4fff", 58, 5439,
           descricao="Amazon Redshift (protocolo PostgreSQL).", banco_padrao="dev", banco_obrigatorio=True,
           extras=(_selecao("sslmode", "SSL", [("require", "require (padrão)"), ("prefer", "prefer"), ("disable", "disable")], "require"),)),
    Driver("csv", "CSV", ("arquivos",), "CSV", "#2e7d32", 57,
           descricao="Arquivo .csv/.tsv enviado para o servidor (lido com DuckDB, tipos detectados).",
           modo="arquivo", extensoes=(".csv", ".tsv", ".txt")),
    Driver("excel", "Planilha Excel", ("arquivos",), "XLS", "#1d6f42", 56,
           descricao="Arquivo .xlsx: cada aba vira uma tabela (1ª linha = cabeçalho).",
           modo="arquivo", extensoes=(".xlsx", ".xlsm")),
    Driver("cassandra", "Cassandra", ("nosql", "bigdata"), "CAS", "#1287b1", 55, 9042,
           descricao="Keyspaces › tabelas (CQL). Host aceita vários nós separados por vírgula.",
           usa_banco=False, usuario_obrigatorio=False, senha_obrigatoria=False),
    Driver("timescaledb", "TimescaleDB", ("timeseries", "sql"), "TS", "#fdb515", 54, 5432,
           descricao="TimescaleDB (protocolo PostgreSQL).", banco_padrao="postgres", usuario_padrao="postgres",
           extras=(SSL_PG,)),
    Driver("influxdb", "InfluxDB", ("timeseries", "nosql"), "IFX", "#9394ff", 53, 8086,
           descricao="InfluxDB 1.x (InfluxQL) ou 2.x pela API de compatibilidade v1. Sem usuário, a senha vira token.",
           usa_banco=False, usuario_obrigatorio=False, senha_obrigatoria=False, rotulo_senha="Senha / token",
           extras=(HTTPS, VERIFICAR_SSL)),
    Driver("hive", "Apache Hive", ("bigdata", "sql"), "HIVE", "#e0a800", 52, 10000,
           descricao="HiveServer2 (Thrift).", banco_padrao="default", usuario_obrigatorio=False,
           senha_obrigatoria=False, extras=(AUTH_HIVE,)),
    Driver("spark", "Spark SQL", ("bigdata", "analitico"), "SPK", "#e25a1c", 51, 10000,
           descricao="Spark Thrift Server (protocolo HiveServer2).", banco_padrao="default",
           usuario_obrigatorio=False, senha_obrigatoria=False, extras=(AUTH_HIVE,)),
    Driver("h2", "H2", ("sql", "incorporado"), "H2", "#1e4f8a", 50, 5435,
           descricao="H2 em modo servidor PostgreSQL (java -cp h2.jar org.h2.tools.Server -pg).",
           rotulo_banco="Banco (caminho/nome)", banco_obrigatorio=True, usuario_padrao="sa",
           senha_obrigatoria=False),
    Driver("neo4j", "Neo4j", ("grafos", "nosql"), "N4J", "#018bff", 50, 7687,
           descricao="Bancos › rótulos (nós) e tipos de relacionamento; sessão só leitura.",
           rotulo_banco="Banco (opcional)", usuario_padrao="neo4j",
           extras=(_selecao("esquema", "Protocolo", [("neo4j", "neo4j://"), ("bolt", "bolt://"), ("neo4j+s", "neo4j+s:// (TLS)"), ("bolt+s", "bolt+s:// (TLS)")], "neo4j"),)),
    Driver("solr", "Apache Solr", ("fulltext",), "SOLR", "#d9411e", 40, 8983,
           descricao="Cores/coleções › campos do schema; amostra via /select.", usa_banco=False,
           usuario_obrigatorio=False, senha_obrigatoria=False,
           extras=(HTTPS, VERIFICAR_SSL, _texto("caminho", "Caminho base", "/solr"))),
]
DRIVERS_POR_ID = {driver.id: driver for driver in DRIVERS}


# Bancos com SQL de verdade no SQL Lab (NoSQL, busca e Excel ficam só no navegador).
DRIVERS_SQL = frozenset({
    "nfse_api",
    "oracle", "postgresql", "timescaledb", "redshift", "mysql", "mariadb", "sqlserver", "snowflake",
    "db2", "firebird", "hive", "spark", "h2", "clickhouse", "sqlite", "duckdb", "csv",
})


def catalogo_drivers() -> dict[str, Any]:
    drivers = []
    for d in DRIVERS:
        item = asdict(d)
        item["categorias"] = list(d.categorias)
        item["extensoes"] = list(d.extensoes)
        item["extras"] = list(d.extras)
        item["suporta_sql"] = d.id in DRIVERS_SQL
        drivers.append(item)
    return {"categorias": CATEGORIAS, "drivers": drivers}


# ---------------------------------------------------------------------------
# Senha criptografada (Fernet, chave derivada do SECRET_KEY)
# ---------------------------------------------------------------------------

def _fernet():
    from cryptography.fernet import Fernet

    segredo = f"hbp-data-studio/conexoes-dados:{get_settings().secret_key}".encode()
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(segredo).digest()))


def criptografar_senha(senha: str) -> str:
    return _fernet().encrypt(senha.encode("utf-8")).decode("ascii")


def descriptografar_senha(token: str | None) -> str:
    if not token:
        return ""
    from cryptography.fernet import InvalidToken

    try:
        return _fernet().decrypt(token.encode("ascii")).decode("utf-8")
    except InvalidToken as exc:
        raise ConexaoErro(
            "Não foi possível ler a senha salva (o SECRET_KEY do servidor mudou?). Edite a conexão e digite a senha de novo."
        ) from exc


# ---------------------------------------------------------------------------
# Arquivos enviados (SQLite, DuckDB, CSV, Excel)
# ---------------------------------------------------------------------------

_ID_ARQUIVO = re.compile(r"^[0-9a-f]{32}\.[a-z0-9]{1,8}$")


def diretorio_arquivos() -> Path:
    pasta = Path(get_settings().conexoes_arquivos_dir)
    pasta.mkdir(parents=True, exist_ok=True)
    return pasta


def novo_id_arquivo(nome_original: str) -> str:
    extensao = Path(nome_original).suffix.lower().lstrip(".")
    extensao = re.sub(r"[^a-z0-9]", "", extensao)[:8] or "bin"
    return f"{uuid.uuid4().hex}.{extensao}"


def caminho_arquivo(arquivo_id: str | None) -> Path:
    if not arquivo_id or not _ID_ARQUIVO.match(arquivo_id):
        raise ConexaoErro("Arquivo da conexão não informado. Envie o arquivo de novo.")
    caminho = diretorio_arquivos() / arquivo_id
    if not caminho.is_file():
        raise ConexaoErro("Arquivo da conexão não encontrado no servidor. Envie o arquivo de novo.")
    return caminho


def remover_arquivo(arquivo_id: str | None) -> None:
    if arquivo_id and _ID_ARQUIVO.match(arquivo_id):
        with contextlib.suppress(OSError):
            (diretorio_arquivos() / arquivo_id).unlink()


# ---------------------------------------------------------------------------
# Base dos conectores
# ---------------------------------------------------------------------------

class ConexaoErro(Exception):
    """Erro mostrado ao usuário (mensagem já tratada)."""


@dataclass
class ConfigConexao:
    db_type: str
    host: str
    port: int
    database: str
    username: str
    password: str
    options: dict[str, Any] = field(default_factory=dict)

    def opcao(self, chave: str, padrao: Any = None) -> Any:
        valor = (self.options or {}).get(chave)
        return padrao if valor in (None, "") else valor

    def opcao_bool(self, chave: str, padrao: bool = False) -> bool:
        valor = (self.options or {}).get(chave)
        if valor is None or valor == "":
            return padrao
        if isinstance(valor, str):
            return valor.strip().lower() in ("1", "true", "sim", "s", "yes", "on")
        return bool(valor)


def mensagem_de_erro(exc: BaseException) -> str:
    texto = str(exc).strip() or exc.__class__.__name__
    # Erros do driver vêm em várias linhas (ex.: DPY-6005 + causa): junta as úteis.
    linhas = [linha.strip() for linha in texto.splitlines() if linha.strip() and not linha.strip().startswith("Help:")]
    return " — ".join(linhas)[:480]


def serializar(valor: Any) -> Any:
    """Valor de célula -> algo que vira JSON sem surpresa no front."""
    if valor is None or isinstance(valor, (bool, int, str)):
        if isinstance(valor, int) and not isinstance(valor, bool) and abs(valor) >= 2**53:
            return str(valor)
        return valor
    if isinstance(valor, float):
        return valor if valor == valor and valor not in (float("inf"), float("-inf")) else str(valor)
    if isinstance(valor, decimal.Decimal):
        if not valor.is_finite():
            return str(valor)
        return int(valor) if valor == valor.to_integral_value() and abs(valor) < 2**53 else float(valor)
    if isinstance(valor, (dt.datetime, dt.date, dt.time)):
        return valor.isoformat()
    if isinstance(valor, dt.timedelta):
        return str(valor)
    if isinstance(valor, (bytes, bytearray, memoryview)):
        return f"<{len(bytes(valor))} bytes>"
    if isinstance(valor, (dict, list, tuple, set)):
        return json.dumps(valor if not isinstance(valor, set) else sorted(valor, key=str), default=str, ensure_ascii=False)[:500]
    return str(valor)[:500]


def aspas(identificador: str, abre: str = '"', fecha: str = '"') -> str:
    return abre + identificador.replace(fecha, fecha + fecha) + fecha


def limitar(limite: int) -> int:
    return max(1, min(int(limite), MAX_AMOSTRA))


def linhas_para_dicts(nomes: list[str], linhas: list[Any]) -> list[dict[str, Any]]:
    chaves = [str(n).lower() for n in nomes]
    return [dict(zip(chaves, tuple(linha), strict=True)) for linha in linhas]


def coluna(nome: str, tipo: str, *, tipo_base: str | None = None, anulavel: bool = True,
           chave_primaria: bool = False, comentario: str | None = None, posicao: Any = None) -> dict[str, Any]:
    return {
        "nome": str(nome),
        "tipo": str(tipo or ""),
        "tipo_base": str(tipo_base or tipo or ""),
        "anulavel": bool(anulavel),
        "chave_primaria": bool(chave_primaria),
        "comentario": comentario,
        "posicao": serializar(posicao),
    }


def objeto(nome: str, tipo: str, linhas_estimadas: Any = None, comentario: str | None = None) -> dict[str, Any]:
    return {"nome": str(nome), "tipo": tipo, "linhas_estimadas": serializar(linhas_estimadas), "comentario": comentario}


def _verdadeiro(valor: Any) -> bool:
    if isinstance(valor, str):
        return valor.strip().upper() in ("1", "Y", "YES", "TRUE", "T", "S", "SIM", "PRI")
    return bool(valor)


class ConectorBase:
    """Interface comum. Conector SQL implementa só `_executar` (devolve nomes de coluna
    e tuplas) e os textos de SQL; NoSQL/HTTP sobrescrevem os métodos públicos.

    Parâmetros nos SQL: o conector escolhe o estilo do driver (:nome, %(nome)s…).
    Os valores chegam sempre como {"schema": ..., "tabela": ...}.
    """

    SQL_VERSAO = ""
    SQL_SCHEMAS = ""
    SQL_OBJETOS = ""
    SQL_COLUNAS = ""
    SISTEMA: frozenset[str] = frozenset()
    SISTEMA_PREFIXOS: tuple[str, ...] = ()

    def __init__(self, cfg: ConfigConexao | None = None) -> None:
        self.cfg = cfg

    # -- primitivas -----------------------------------------------------------
    def _executar(self, sql: str, params: dict[str, Any], max_linhas: int) -> tuple[list[str], list[tuple]]:
        raise NotImplementedError

    def _consultar(self, sql: str, params: dict[str, Any], max_linhas: int) -> tuple[list[str], list[dict[str, Any]]]:
        nomes, linhas = self._executar(sql, params, max_linhas)
        return [str(n).lower() for n in nomes], linhas_para_dicts(nomes, linhas)

    # -- API pública -----------------------------------------------------------
    def testar(self) -> str:
        _, linhas = self._consultar(self.SQL_VERSAO, {}, 1)
        if not linhas:
            return "Conectado"
        return str(next(iter(linhas[0].values())) or "Conectado")[:300]

    def schemas(self) -> list[dict[str, Any]]:
        _, linhas = self._consultar(self.SQL_SCHEMAS, {}, MAX_SCHEMAS)
        nomes = sorted({str(r["nome"]).strip() for r in linhas if r.get("nome") is not None}, key=str.lower)
        return [{"nome": n, "sistema": self._eh_sistema(n)} for n in nomes]

    def objetos(self, schema: str) -> list[dict[str, Any]]:
        _, linhas = self._consultar(self.SQL_OBJETOS, {"schema": schema}, MAX_OBJETOS)
        return [
            objeto(str(r["nome"]).strip(), str(r["tipo"]).strip(), r.get("linhas_estimadas"), r.get("comentario"))
            for r in linhas
        ]

    def colunas(self, schema: str, tabela: str) -> list[dict[str, Any]]:
        _, linhas = self._consultar(self.SQL_COLUNAS, {"schema": schema, "tabela": tabela}, 2000)
        return [
            coluna(
                str(r["nome"]).strip(),
                str(r["tipo"]).strip(),
                tipo_base=(str(r.get("tipo_base")).strip() if r.get("tipo_base") else None),
                anulavel=_verdadeiro(r.get("anulavel")),
                chave_primaria=_verdadeiro(r.get("chave_primaria")),
                comentario=r.get("comentario"),
                posicao=r.get("posicao"),
            )
            for r in linhas
        ]

    def amostra(self, schema: str, tabela: str, limite: int) -> dict[str, Any]:
        colunas = self.colunas(schema, tabela)
        if not colunas:
            raise ConexaoErro(f"Objeto {schema}.{tabela} não encontrado (ou sem permissão de leitura).")
        limite = limitar(limite)
        nomes, linhas = self._executar(self._sql_amostra(schema, tabela, colunas, limite), {}, limite)
        return {"colunas": [str(n) for n in nomes], "linhas": [[serializar(v) for v in linha] for linha in linhas]}

    def _sql_amostra(self, schema: str, tabela: str, colunas: list[dict[str, Any]], limite: int) -> str:
        return f"SELECT * FROM {aspas(schema)}.{aspas(tabela)} LIMIT {int(limite)}"

    def executar_sql(self, sql: str, limite: int) -> tuple[list[str], list[tuple]]:
        """SQL do SQL Lab (já validado como SELECT em fontes_externas), até `limite` linhas."""
        nomes, linhas = self._executar(sql, {}, limite)
        return [str(n) for n in nomes], [tuple(linha) for linha in linhas]

    def _eh_sistema(self, nome: str) -> bool:
        return nome in self.SISTEMA or nome.lower() in self.SISTEMA or nome.startswith(self.SISTEMA_PREFIXOS)


# ----- Oracle ---------------------------------------------------------------

_ORACLE_SISTEMA = frozenset({
    "SYS", "SYSTEM", "XDB", "OUTLN", "MDSYS", "CTXSYS", "ORDSYS", "ORDDATA", "ORDPLUGINS",
    "OLAPSYS", "WMSYS", "EXFSYS", "DBSNMP", "APPQOSSYS", "ANONYMOUS", "GSMADMIN_INTERNAL",
    "LBACSYS", "DVSYS", "DVF", "AUDSYS", "OJVMSYS", "ORACLE_OCM", "XS$NULL", "SI_INFORMTN_SCHEMA",
    "MDDATA", "DIP", "SYSBACKUP", "SYSDG", "SYSKM", "SYSRAC", "REMOTE_SCHEDULER_AGENT",
    "DBSFWUSER", "GGSYS", "GSMCATUSER", "GSMUSER", "GSMROOTUSER", "SYS$UMF", "PUBLIC",
    "OWBSYS", "OWBSYS_AUDIT", "SPATIAL_CSW_ADMIN_USR", "SPATIAL_WFS_ADMIN_USR", "TSMSYS",
    "MGMT_VIEW", "SYSMAN", "SCOTT", "HR", "OE", "PM", "SH", "IX", "BI", "WK_TEST", "WKSYS", "WKPROXY",
})

# Tipos que dá pra mostrar direto na amostra; LOB vira trecho/rótulo.
_ORACLE_ESCALARES = (
    "VARCHAR2", "NVARCHAR2", "CHAR", "NCHAR", "NUMBER", "FLOAT", "BINARY_FLOAT", "BINARY_DOUBLE",
    "DATE", "TIMESTAMP", "INTERVAL", "RAW", "LONG", "ROWID", "UROWID", "INTEGER",
)


class ConectorOracleBase(ConectorBase):
    SQL_VERSAO = "SELECT banner AS versao FROM v$version WHERE ROWNUM = 1"
    # Só quem é dono de tabela/view (ALL_USERS no MV traz milhares de contas de usuário).
    SQL_SCHEMAS = (
        "SELECT owner AS nome FROM (SELECT owner FROM all_tables UNION SELECT owner FROM all_views) "
        "ORDER BY owner"
    )
    SQL_OBJETOS = (
        "SELECT o.nome, o.tipo, o.linhas_estimadas, c.comments AS comentario "
        "FROM (SELECT t.table_name AS nome, 'TABLE' AS tipo, t.num_rows AS linhas_estimadas "
        "FROM all_tables t WHERE t.owner = :schema "
        "UNION ALL SELECT v.view_name, 'VIEW', NULL FROM all_views v WHERE v.owner = :schema "
        "UNION ALL SELECT m.mview_name, 'MATERIALIZED VIEW', NULL FROM all_mviews m WHERE m.owner = :schema) o "
        "LEFT JOIN all_tab_comments c ON c.owner = :schema AND c.table_name = o.nome "
        "ORDER BY o.nome, o.tipo"
    )
    # Colunas, comentários e PK em 3 consultas simples: o EXISTS correlacionado em
    # ALL_CONSTRAINTS por coluna estourava o timeout (20 s) no Oracle 12c do MV.
    SQL_COLUNAS = (
        "SELECT column_name AS nome, "
        "data_type || CASE "
        "WHEN data_type IN ('VARCHAR2', 'NVARCHAR2', 'CHAR', 'NCHAR') THEN '(' || char_length || ')' "
        "WHEN data_type = 'RAW' THEN '(' || data_length || ')' "
        "WHEN data_type = 'NUMBER' AND data_precision IS NOT NULL "
        "THEN '(' || data_precision || ',' || NVL(data_scale, 0) || ')' END AS tipo, "
        "data_type AS tipo_base, CASE nullable WHEN 'Y' THEN 1 ELSE 0 END AS anulavel, "
        "column_id AS posicao "
        "FROM all_tab_columns WHERE owner = :schema AND table_name = :tabela ORDER BY column_id"
    )
    SQL_COMENTARIOS_COLUNAS = (
        "SELECT column_name AS nome, comments AS comentario FROM all_col_comments "
        "WHERE owner = :schema AND table_name = :tabela AND comments IS NOT NULL"
    )
    SQL_CHAVE_PRIMARIA = (
        "SELECT kc.column_name AS nome FROM all_cons_columns kc "
        "WHERE kc.owner = :schema AND kc.table_name = :tabela AND kc.constraint_name IN "
        "(SELECT k.constraint_name FROM all_constraints k WHERE k.owner = :schema "
        "AND k.table_name = :tabela AND k.constraint_type = 'P')"
    )
    SISTEMA = _ORACLE_SISTEMA
    SISTEMA_PREFIXOS = ("APEX_", "FLOWS_", "C##", "OPS$")

    def colunas(self, schema: str, tabela: str) -> list[dict[str, Any]]:
        params = {"schema": schema, "tabela": tabela}
        _, linhas = self._consultar(self.SQL_COLUNAS, params, 2000)
        if not linhas:
            return []
        _, comentarios = self._consultar(self.SQL_COMENTARIOS_COLUNAS, params, 2000)
        _, chaves = self._consultar(self.SQL_CHAVE_PRIMARIA, params, 200)
        comentario_por_coluna = {r["nome"]: r["comentario"] for r in comentarios}
        chave_primaria = {r["nome"] for r in chaves}
        return [
            coluna(
                r["nome"],
                r["tipo"],
                tipo_base=r.get("tipo_base"),
                anulavel=bool(r["anulavel"]),
                chave_primaria=r["nome"] in chave_primaria,
                comentario=comentario_por_coluna.get(r["nome"]),
                posicao=r.get("posicao"),
            )
            for r in linhas
        ]

    def testar(self) -> str:
        try:
            return super().testar()
        except ConexaoErro:
            raise
        except Exception:
            # Sem grant em V$VERSION: a conexão funciona, só não dá pra ler a versão.
            self._consultar("SELECT 1 AS ok FROM dual", {}, 1)
            return "Conectado (versão do Oracle não disponível para este usuário)"

    def _eh_sistema(self, nome: str) -> bool:
        return nome in _ORACLE_SISTEMA or nome.startswith(self.SISTEMA_PREFIXOS)

    def _sql_amostra(self, schema: str, tabela: str, colunas: list[dict[str, Any]], limite: int) -> str:
        expressoes = []
        for item in colunas:
            nome = aspas(item["nome"])
            tipo = str(item["tipo_base"]).upper()
            if tipo in ("CLOB", "NCLOB"):
                expressoes.append(f"DBMS_LOB.SUBSTR({nome}, 300, 1) AS {nome}")
            elif tipo.startswith(_ORACLE_ESCALARES) and tipo != "LONG RAW":
                expressoes.append(nome)
            else:
                rotulo = re.sub(r"[^A-Za-z0-9_ ()]", "", tipo)[:30] or "OBJETO"
                expressoes.append(f"'({rotulo})' AS {nome}")
        return (
            f"SELECT {', '.join(expressoes)} FROM {aspas(schema)}.{aspas(tabela)} "
            f"WHERE ROWNUM <= {int(limite)}"
        )


class ConectorOracle(ConectorOracleBase):
    """Oracle cadastrado na tela (não o MV do .env): conexão própria, aberta por chamada."""

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        import oracledb

        cfg = self.cfg
        assert cfg is not None
        if cfg.opcao("oracle_modo", "service") == "sid":
            dsn = oracledb.makedsn(cfg.host, cfg.port, sid=cfg.database)
        else:
            dsn = oracledb.makedsn(cfg.host, cfg.port, service_name=cfg.database)
        try:
            conexao = oracledb.connect(
                user=cfg.username, password=cfg.password, dsn=dsn, tcp_connect_timeout=TIMEOUT_CONEXAO_S
            )
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            conexao.call_timeout = timeout_consulta_s() * 1000
            yield conexao
        finally:
            with contextlib.suppress(Exception):
                conexao.close()

    def _executar(self, sql, params, max_linhas):
        with self._conexao() as conexao, conexao.cursor() as cursor:
            cursor.execute("SET TRANSACTION READ ONLY")
            cursor.execute(sql, params)
            nomes = [item[0] for item in cursor.description]
            return nomes, cursor.fetchmany(max_linhas)


class ConectorOraclePadrao(ConectorOracleBase):
    """Oracle MV do .env — reaproveita o pool/circuit breaker/validação SELECT-only do
    `OracleReadOnlyClient` em vez de abrir conexão nova."""

    def _executar(self, sql, params, max_linhas):
        from app.database.oracle.client import get_oracle_client

        cliente = get_oracle_client()
        if not all((cliente.settings.oracle_user, cliente.settings.oracle_password, cliente.settings.oracle_dsn)):
            raise ConexaoErro("Oracle MV não configurado no .env do servidor (ORACLE_USER/PASSWORD/DSN).")
        colunas, linhas = cliente.execute_sql_with_columns(sql, params, max_rows=max_linhas, nomes_originais=True)
        return colunas, [tuple(linha.get(c) for c in colunas) for linha in linhas]


# ----- PostgreSQL (e TimescaleDB / Redshift) ----------------------------------

class ConectorPostgres(ConectorBase):
    SQL_VERSAO = "SELECT version() AS versao"
    SQL_SCHEMAS = (
        "SELECT nspname AS nome FROM pg_namespace "
        "WHERE nspname !~ '^pg_temp_' AND nspname !~ '^pg_toast_temp_' ORDER BY nspname"
    )
    SQL_OBJETOS = (
        "SELECT c.relname AS nome, "
        "CASE c.relkind WHEN 'r' THEN 'TABLE' WHEN 'p' THEN 'TABLE' WHEN 'v' THEN 'VIEW' "
        "WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'f' THEN 'FOREIGN TABLE' END AS tipo, "
        "CASE WHEN c.reltuples >= 0 THEN c.reltuples::bigint END AS linhas_estimadas, "
        "obj_description(c.oid, 'pg_class') AS comentario "
        "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
        "WHERE n.nspname = %(schema)s AND c.relkind IN ('r', 'p', 'v', 'm', 'f') "
        "ORDER BY c.relname"
    )
    SQL_COLUNAS = (
        "SELECT a.attname AS nome, format_type(a.atttypid, a.atttypmod) AS tipo, "
        "t.typname AS tipo_base, NOT a.attnotnull AS anulavel, "
        "col_description(a.attrelid, a.attnum) AS comentario, a.attnum AS posicao, "
        "EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = a.attrelid AND i.indisprimary "
        "AND a.attnum = ANY(i.indkey)) AS chave_primaria "
        "FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid "
        "JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_type t ON t.oid = a.atttypid "
        "WHERE n.nspname = %(schema)s AND c.relname = %(tabela)s AND a.attnum > 0 "
        "AND NOT a.attisdropped ORDER BY a.attnum"
    )
    SISTEMA = frozenset({"information_schema", "pg_catalog", "pg_toast", "pg_internal", "_timescaledb_catalog",
                         "_timescaledb_internal", "_timescaledb_config", "_timescaledb_cache", "timescaledb_information",
                         "timescaledb_experimental"})
    SISTEMA_PREFIXOS = ("pg_",)
    # Sessão só leitura + timeout na abertura. Redshift não aceita essas opções.
    OPCOES_SESSAO = True
    SSL_PADRAO = "prefer"

    @contextlib.contextmanager
    def _conexao(self) -> Iterator[Any]:
        import psycopg

        cfg = self.cfg
        assert cfg is not None
        extra: dict[str, Any] = {}
        if self.OPCOES_SESSAO:
            extra["options"] = (
                f"-c default_transaction_read_only=on -c statement_timeout={timeout_consulta_s() * 1000}"
            )
        try:
            conexao = psycopg.connect(
                host=cfg.host,
                port=cfg.port,
                dbname=cfg.database or None,
                user=cfg.username,
                password=cfg.password,
                connect_timeout=TIMEOUT_CONEXAO_S,
                sslmode=cfg.opcao("sslmode", self.SSL_PADRAO),
                application_name="hbp-data-studio",
                autocommit=True,
                **extra,
            )
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield conexao
        finally:
            with contextlib.suppress(Exception):
                conexao.close()

    def _executar(self, sql, params, max_linhas):
        with self._conexao() as conexao, conexao.cursor() as cursor:
            if not self.OPCOES_SESSAO:
                with contextlib.suppress(Exception):
                    cursor.execute(f"SET statement_timeout TO {timeout_consulta_s() * 1000}")
            cursor.execute(sql, params or None)
            nomes = [item.name for item in cursor.description]
            return nomes, cursor.fetchmany(max_linhas)


class ConectorRedshift(ConectorPostgres):
    OPCOES_SESSAO = False
    SSL_PADRAO = "require"
    SISTEMA = ConectorPostgres.SISTEMA | {"pg_automv", "catalog_history"}


def _classe_conector(db_type: str):
    if db_type == "nfse_api":
        from app.services.conector_nfse import ConectorNFSe

        return ConectorNFSe
    if db_type == "oracle":
        return ConectorOracle
    if db_type in ("postgresql", "timescaledb"):
        return ConectorPostgres
    if db_type == "redshift":
        return ConectorRedshift
    if db_type in ("mysql", "mariadb", "sqlserver", "snowflake", "db2", "firebird", "hive", "spark", "h2", "clickhouse"):
        from app.services import conectores_sql

        return conectores_sql.CONECTORES[db_type]
    if db_type in ("sqlite", "duckdb", "csv", "excel"):
        from app.services import conectores_arquivo

        return conectores_arquivo.CONECTORES[db_type]
    if db_type in ("mongodb", "redis", "cassandra", "neo4j", "elasticsearch", "solr", "influxdb", "bigquery"):
        from app.services import conectores_nosql

        return conectores_nosql.CONECTORES[db_type]
    return None


def conector(cfg: ConfigConexao) -> ConectorBase:
    driver = DRIVERS_POR_ID.get(cfg.db_type)
    if driver is None:
        raise ConexaoErro(f"Tipo de banco desconhecido: {cfg.db_type}.")
    if not driver.habilitado:
        raise ConexaoErro(f"{driver.nome} ainda não é suportado — em breve.")
    try:
        classe = _classe_conector(cfg.db_type)
    except ImportError as exc:
        raise ConexaoErro(f"Driver de {driver.nome} não instalado no servidor: {exc}") from exc
    if classe is None:
        raise ConexaoErro(f"{driver.nome} ainda não é suportado — em breve.")
    return classe(cfg)


def conector_padrao() -> ConectorBase:
    return ConectorOraclePadrao()


def validar_campos(driver: Driver, *, host: str, port: int, database: str, username: str,
                   options: dict[str, Any], tem_senha: bool) -> str | None:
    """Mensagem de erro de preenchimento (ou None) conforme os campos do driver."""
    if driver.modo == "arquivo":
        try:
            caminho_arquivo((options or {}).get("arquivo_id"))
        except ConexaoErro as exc:
            return str(exc)
        return None
    uri = str((options or {}).get("uri") or "").strip()
    if driver.id == "mongodb" and uri:
        return None
    if not host.strip():
        return f"Informe o campo {driver.rotulo_host}."
    if driver.usa_porta and not (1 <= int(port or 0) <= 65535):
        return "Informe uma porta entre 1 e 65535."
    if driver.usa_banco and driver.banco_obrigatorio and not database.strip():
        return f"Informe o campo {driver.rotulo_banco}."
    if driver.usa_usuario and driver.usuario_obrigatorio and not username.strip():
        return "Informe o usuário."
    if driver.usa_senha and driver.senha_obrigatoria and not tem_senha:
        return f"Informe o campo {driver.rotulo_senha}."
    return None


def dsn_padrao_resumido() -> dict[str, Any] | None:
    """Host/porta/serviço do Oracle MV do .env, só para exibir (sem usuário/senha)."""
    settings = get_settings()
    if not settings.oracle_dsn:
        return None
    m = re.match(r"^\s*([^:/]+)(?::(\d+))?(?:/(.+))?\s*$", settings.oracle_dsn)
    if not m:
        return {"host": settings.oracle_dsn, "port": 1521, "database": ""}
    return {"host": m.group(1), "port": int(m.group(2) or 1521), "database": m.group(3) or ""}
