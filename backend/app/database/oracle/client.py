import contextlib
import logging
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import oracledb

from app.core.config import get_settings

logger = logging.getLogger(__name__)
SQL_DIRECTORY = Path(__file__).parent / "sql"
FORBIDDEN = re.compile(
    r"\b(INSERT|UPDATE|DELETE|MERGE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|CALL|BEGIN|EXECUTE)\b",
    re.IGNORECASE,
)
# Consulta de leitura começa com SELECT ou com WITH (CTE: WITH x AS (...) SELECT ...).
# O WITH continua protegido pelo FORBIDDEN (bloqueia DML/DDL/PL-SQL em qualquer ponto
# do texto) e pelo SET TRANSACTION READ ONLY na execução.
INICIO_PERMITIDO = re.compile(r"(SELECT|WITH)\b", re.IGNORECASE)
# "2026-08-01" ou "2026-08-01T13:45[:30]" — o que <input type="date"> e o Studio mandam.
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?")
# "01/08/2026" ou "01/08/2026 13:45[:30]" — convertida explicitamente, sem depender do NLS.
DATA_BR = re.compile(r"(\d{2})/(\d{2})/(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?")
# Parece data mas é ambígua: nome de mês ("01-JAN-26", "01-AUG-2026") ou ano com 2 dígitos
# ("01/08/26"). Com NLS DD/MM/YYYY o Oracle aceita calado e lê o ano como 0026 — recusa.
DATA_AMBIGUA = re.compile(
    r"\d{1,2}[-/.](?:[A-Za-z]{3,9}[-/.]\d{2,4}|\d{1,2}[-/.]\d{2})(?:\s.*)?"
)

# Formato das conversoes implicitas DATE <-> texto na sessao. E o que os SQLs herdados do
# weKnow assumem: ele faz bind de :INI/:FIN como DATE e ha SQL com TO_DATE(:P_DTINIC,
# 'DD/MM/YYYY') e TO_DATE(:FIN) sem mascara — ambos so funcionam se DATE -> texto sair em
# DD/MM/YYYY. Os SQLs nativos deste repo nao dependem de NLS (sempre usam mascara explicita).
SESSION_NLS = "ALTER SESSION SET NLS_DATE_FORMAT = 'DD/MM/YYYY'"

# Erros de banco/rede (não do SQL): conexão caiu, tempo esgotado, banco fora. Só estes
# abrem o circuit breaker e fazem a conexão ser descartada em vez de voltar ao pool.
ERROS_DE_INFRAESTRUTURA = re.compile(
    r"\b(?:DPY-(?:1001|1080|4011|4024|6\d{3})"
    r"|ORA-(?:00028|01012|01033|01034|01089|02396|03113|03114|03135|12\d{3}))\b"
)
POOL_OCUPADO = "DPY-4005"


def erro_de_infraestrutura(exc: BaseException) -> bool:
    return bool(ERROS_DE_INFRAESTRUTURA.search(str(exc)))


def _init_session(connection: oracledb.Connection, _requested_tag: str | None) -> None:
    with connection.cursor() as cursor:
        cursor.execute(SESSION_NLS)


def coerce_date_parameters(parameters: dict[str, Any]) -> dict[str, Any]:
    """Converte parametro texto de data (AAAA-MM-DD ou DD/MM/AAAA) para `datetime`, que o
    driver envia como DATE. Sem isso o bind vai como VARCHAR2 e depende do NLS da sessao
    (`2026-08-01` dava ORA-01861). Data ambigua ou invalida levanta ValueError — antes de
    chegar ao Oracle, para nao virar resultado errado calado. O resto passa intacto."""
    return {nome: _iso_para_datetime(valor) for nome, valor in parameters.items()}


def _iso_para_datetime(valor: Any) -> Any:
    if not isinstance(valor, str):
        return valor
    texto = valor.strip()
    try:
        if ISO_DATE.fullmatch(texto):
            return datetime.fromisoformat(texto)
        if m := DATA_BR.fullmatch(texto):
            dia, mes, ano, hora, minuto, segundo = (int(g) if g else 0 for g in m.groups())
            return datetime(ano, mes, dia, hora, minuto, segundo)
    except ValueError as exc:  # "2026-13-01", "31/02/2026"
        raise ValueError(f"Data inválida: {valor!r}.") from exc
    if DATA_AMBIGUA.fullmatch(texto):
        raise ValueError(
            f"Data em formato ambíguo: {valor!r}. Use AAAA-MM-DD (ex.: 2026-08-01) ou DD/MM/AAAA."
        )
    return valor


class OracleReadOnlyClient:
    """Executor fail-closed do Oracle MV: só roda SELECT, com bind variables."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self.pool: oracledb.ConnectionPool | None = None
        self.consecutive_failures = 0
        self.last_failure_at: float | None = None

    def connect(self) -> None:
        if not all(
            (
                self.settings.oracle_user,
                self.settings.oracle_password,
                self.settings.oracle_dsn,
            )
        ):
            raise RuntimeError("Credenciais Oracle não configuradas")
        self.pool = oracledb.create_pool(
            user=self.settings.oracle_user,
            password=self.settings.oracle_password,
            dsn=self.settings.oracle_dsn,
            min=1,
            max=4,
            increment=1,
            getmode=oracledb.POOL_GETMODE_TIMEDWAIT,
            wait_timeout=5000,
            session_callback=_init_session,
        )

    def execute_named(
        self, query_name: str, parameters: dict[str, Any]
    ) -> list[dict[str, Any]]:
        """Executa um arquivo `.sql` nomeado do diretório whitelisted."""
        if not re.fullmatch(r"[a-z0-9_]+", query_name):
            raise ValueError("Nome de query inválido")
        sql_path = SQL_DIRECTORY / f"{query_name}.sql"
        sql = sql_path.read_text(encoding="utf-8")
        _, rows = self._execute(sql, parameters, label=query_name)
        return rows

    def execute_sql(
        self, sql: str, parameters: dict[str, Any], *, max_rows: int = 500
    ) -> list[dict[str, Any]]:
        """Como `execute_named`, mas o SQL vem direto do chamador (SQL Lab do
        Studio) em vez de um arquivo whitelisted em disco. Mesma validação
        SELECT-only/READ ONLY/circuit breaker — o que muda é só a origem do
        texto, nunca o nível de confiança da execução. Quem chama isso já
        passou por `require_assigned_role("creator", "governance")` na rota;
        ainda assim, o texto nunca é interpolado em outro SQL nem concatenado
        — só os binds de `parameters` chegam ao driver.
        """
        _, rows = self._execute(
            sql, coerce_date_parameters(parameters), label="sql_lab", max_rows=max_rows
        )
        return rows

    def execute_sql_with_columns(
        self,
        sql: str,
        parameters: dict[str, Any],
        *,
        max_rows: int = 50,
        nomes_originais: bool = False,
        descricao: list[Any] | None = None,
    ) -> tuple[list[str], list[dict[str, Any]]]:
        """Igual `execute_sql`, mas também devolve os nomes de coluna — usado
        no "testar antes de salvar" do SQL Lab, onde precisamos saber as
        colunas mesmo se a consulta devolver zero linhas. Com `nomes_originais`, as
        colunas (e as chaves das linhas) vêm como o Oracle devolveu, sem passar para
        minúsculas — o SQL Lab precisa do nome exato pra renomear apelido entre aspas."""
        return self._execute(
            sql,
            coerce_date_parameters(parameters),
            label="sql_lab_preview",
            max_rows=max_rows,
            nomes_originais=nomes_originais,
            descricao=descricao,
        )

    def _execute(
        self,
        sql: str,
        parameters: dict[str, Any],
        *,
        label: str,
        max_rows: int | None = None,
        nomes_originais: bool = False,
        descricao: list[Any] | None = None,
    ) -> tuple[list[str], list[dict[str, Any]]]:
        sanitized = re.sub(
            r"--.*?$|/\*.*?\*/", "", sql, flags=re.MULTILINE | re.DOTALL
        ).strip()
        if not INICIO_PERMITIDO.match(sanitized) or FORBIDDEN.search(sanitized):
            raise PermissionError("Somente SELECT é permitido no Oracle MV")
        # ";" no fim (comum ao colar do SQL Developer) dá ORA-00933/ORA-00911 no driver.
        sql = sql.rstrip().rstrip(";").rstrip()
        if self.consecutive_failures >= 3:
            elapsed = (
                time.monotonic() - self.last_failure_at
                if self.last_failure_at is not None
                else float("inf")
            )
            if elapsed < self.settings.oracle_circuit_breaker_reset_seconds:
                raise RuntimeError("Circuit breaker Oracle aberto")
            # Janela de cooldown passou: libera uma tentativa half-open. Se
            # falhar de novo, o except abaixo reabre o breaker e reinicia a
            # contagem do cooldown.
        if self.pool is None:
            self.connect()
        started = time.perf_counter()
        connection = None
        descartada = False
        try:
            assert self.pool is not None
            connection = self.pool.acquire()
            connection.call_timeout = self.settings.oracle_query_timeout_seconds * 1000
            with connection.cursor() as cursor:
                cursor.execute("SET TRANSACTION READ ONLY")
                cursor.execute(sql, parameters)
                if descricao is not None:
                    # Tipo/precisão/escala de cada coluna (python-oracledb) — usado pra
                    # detectar o tipo dos campos do SQL Lab (app.services.tipos_campo).
                    descricao.extend(cursor.description)
                columns = [
                    item[0] if nomes_originais else item[0].lower()
                    for item in cursor.description
                ]
                fetched = cursor.fetchmany(max_rows) if max_rows else cursor.fetchall()
                rows = [dict(zip(columns, row, strict=True)) for row in fetched]
            self.consecutive_failures = 0
            self.last_failure_at = None
            logger.info(
                "oracle_query_completed",
                extra={
                    "oracle_query_name": label,
                    "duration_ms": int((time.perf_counter() - started) * 1000),
                },
            )
            return columns, rows
        except Exception as exc:
            infraestrutura = erro_de_infraestrutura(exc)
            if infraestrutura and connection is not None:
                # Conexão que estourou o tempo ou caiu não volta para o pool: devolvida,
                # ela ficava presa e o pool (4 conexões) esgotava (DPY-4005) até reiniciar.
                with contextlib.suppress(Exception):
                    self.pool.drop(connection)  # type: ignore[union-attr]
                descartada = True
            if infraestrutura:
                # Só problema de banco/rede abre o circuit breaker. Erro do próprio SQL
                # (tabela inexistente, sintaxe…) ou pool ocupado não derruba o Oracle
                # para todos os usuários.
                self.consecutive_failures += 1
                self.last_failure_at = time.monotonic()
            logger.exception("oracle_query_failed", extra={"oracle_query_name": label})
            if POOL_OCUPADO in str(exc):
                raise RuntimeError(
                    "Oracle ocupado: todas as conexões estão em uso. Tente de novo em instantes."
                ) from exc
            raise
        finally:
            if connection is not None and not descartada:
                with contextlib.suppress(Exception):
                    self.pool.release(connection)  # type: ignore[union-attr]

    def health(self) -> dict[str, Any]:
        try:
            rows = self.execute_named("health", {})
            return {
                "status": "healthy",
                "read_only": True,
                "result": rows[0] if rows else {},
            }
        except Exception as exc:
            return {"status": "degraded", "read_only": True, "detail": str(exc)}


_client: OracleReadOnlyClient | None = None


def get_oracle_client() -> OracleReadOnlyClient:
    global _client
    if _client is None:
        _client = OracleReadOnlyClient()
    return _client
