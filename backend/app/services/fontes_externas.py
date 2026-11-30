"""Metadados (fontes do SQL Lab) de outras conexões — tela Conexões de dados.

Fonte do Oracle MV (connection_id vazio) continua no caminho de sempre: o SELECT
agregado é montado e roda no próprio Oracle (sql_agregado). Fonte de outra conexão
(PostgreSQL, MySQL, SQL Server, SQLite…) roda o SQL dela como está, só leitura e com
limite de linhas, e a agregação/filtros/períodos dos visuais são feitos em Python
(mesmo caminho das fontes nativas de executor fechado). As linhas ficam em cache
(cache_consultas.linhas: padrão 60 s, ou o cache_seconds da fonte), consultas iguais ao
mesmo tempo viram uma só, e cada conexão tem fila (max_consultas, padrão 4) e timeout
próprio (timeout_s, padrão 60 s). As linhas brutas nunca saem do backend: filtros
ocultos e permissões de cada usuário são aplicados depois, em cima delas.
"""

from __future__ import annotations

import datetime as dt
import decimal
import hashlib
import re
import sys
import threading
import time
from typing import Any

from app.core.config import get_settings
from app.database.oracle.client import FORBIDDEN, INICIO_PERMITIDO
from app.services import cache_consultas
from app.services import conexoes_dados as cd
from app.services import tipos_campo
from app.services.sql_agregado import normalizar_colunas

# Cache padrão de uma fonte; cada fonte pode ter o seu (semantic_datasets.cache_seconds).
CACHE_SEGUNDOS = 60
CACHE_MAX_SEGUNDOS = 24 * 60 * 60
_CACHE_MAX = 50

DRIVERS_SQL = cd.DRIVERS_SQL

# Além do que o client do Oracle já recusa (DML/DDL/PL-SQL): comandos de sessão, leitura
# e escrita de arquivo e SELECT ... INTO (cria tabela no PostgreSQL/SQL Server).
_PROIBIDO_EXTRA = re.compile(
    r"\b(COPY|ATTACH|DETACH|PRAGMA|INSTALL|LOAD|EXPORT|IMPORT|SET|USE|VACUUM|UPSERT|LOCK|UNLOCK|KILL|"
    r"SHUTDOWN|INTO|OUTFILE|DUMPFILE|HANDLER|RENAME|REINDEX|ANALYZE|OPTIMIZE|REFRESH|NOTIFY|LISTEN)\b",
    re.IGNORECASE,
)

# Compatibilidade: os testes limpam com fe._cache.clear().
_cache = cache_consultas.linhas


def max_linhas() -> int:
    """Teto de linhas de uma fonte de outra conexão (EXTERNAL_MAX_ROWS no .env)."""
    return max(1, int(get_settings().external_max_rows))


def cache_segundos(dataset: Any) -> int:
    """Tempo de cache da fonte: o da própria fonte (0 = sem cache) ou o padrão."""
    valor = getattr(dataset, "cache_seconds", None)
    if valor is None or isinstance(valor, bool):
        return CACHE_SEGUNDOS
    return max(0, min(int(valor), CACHE_MAX_SEGUNDOS))


def suporta_sql(db_type: str) -> bool:
    return db_type in DRIVERS_SQL


def validar_select(sql: str) -> str:
    """SQL da fonte -> texto pronto para rodar. Só um SELECT/WITH, sem comandos de
    escrita, sessão ou arquivo. Levanta PermissionError (mesma superfície do Oracle)."""
    sem_comentarios = re.sub(r"--.*?$|/\*.*?\*/", "", sql, flags=re.MULTILINE | re.DOTALL).strip()
    sem_comentarios = sem_comentarios.rstrip().rstrip(";").rstrip()
    if not INICIO_PERMITIDO.match(sem_comentarios) or FORBIDDEN.search(sem_comentarios):
        raise PermissionError("Somente SELECT é permitido.")
    if _PROIBIDO_EXTRA.search(sem_comentarios):
        raise PermissionError("Somente SELECT é permitido (comando de sessão, arquivo ou INTO recusado).")
    if ";" in _sem_textos(sem_comentarios):
        raise PermissionError("Envie uma consulta só (sem ';' no meio).")
    return sql.strip().rstrip(";").strip()


def _sem_textos(sql: str) -> str:
    return re.sub(r"'(?:[^']|'')*'", "''", sql)


def _inteiro(valor: Any, padrao: int, minimo: int, maximo: int) -> int:
    try:
        numero = int(valor)
    except (TypeError, ValueError):
        return padrao
    return max(minimo, min(numero, maximo))


def limites_da_conexao(opcoes: dict[str, Any] | None) -> tuple[int, int]:
    """(máximo de consultas simultâneas, timeout em segundos) da conexão: o das opções
    (max_consultas, timeout_s) ou o padrão do .env (EXTERNAL_MAX_CONSULTAS,
    EXTERNAL_QUERY_TIMEOUT_SECONDS)."""
    settings = get_settings()
    opcoes = opcoes or {}
    maximo = _inteiro(opcoes.get("max_consultas"), int(settings.external_max_consultas), 1, 32)
    timeout = _inteiro(opcoes.get("timeout_s"), int(settings.external_query_timeout_seconds), 5, 600)
    return maximo, timeout


def _conector(connection_id: int) -> tuple[cd.ConectorBase, str]:
    conector, nome, _ = _conector_e_opcoes(connection_id)
    return conector, nome


def _conector_e_opcoes(connection_id: int) -> tuple[cd.ConectorBase, str, dict[str, Any]]:
    from app.database.postgres.session import SessionLocal
    from app.models.conexao import DataConnection

    with SessionLocal() as db:
        conexao = db.get(DataConnection, connection_id)
        if conexao is None:
            raise ValueError("A conexão desta fonte foi excluída.")
        if not conexao.is_active:
            raise ValueError(f"A conexão {conexao.name} está desativada.")
        if not suporta_sql(conexao.db_type):
            driver = cd.DRIVERS_POR_ID.get(conexao.db_type)
            raise ValueError(f"{driver.nome if driver else conexao.db_type} não aceita SQL no SQL Lab.")
        cfg = cd.ConfigConexao(
            db_type=conexao.db_type,
            host=conexao.host,
            port=conexao.port,
            database=conexao.database,
            username=conexao.username,
            password=cd.descriptografar_senha(conexao.password_encrypted),
            options=dict(conexao.options or {}),
        )
        nome = conexao.name
    return cd.conector(cfg), nome, dict(conexao.options or {})


def executar(connection_id: int, sql: str, limite: int) -> tuple[list[str], list[tuple]]:
    """Roda o SELECT na conexão: espera a vez na fila dela (máximo de consultas
    simultâneas) e usa o timeout dela. Só SELECT (validar_select)."""
    conector, nome, opcoes = _conector_e_opcoes(connection_id)
    texto = validar_select(sql)
    maximo, timeout = limites_da_conexao(opcoes)
    fila = cache_consultas.limitador(f"conexao:{connection_id}", maximo, nome)
    espera = max(int(get_settings().fila_espera_max_seconds), timeout)
    inicio = time.perf_counter()
    try:
        with fila.vaga(espera), cd.timeout_da_consulta(timeout):
            resultado = conector.executar_sql(texto, max(1, min(int(limite), max_linhas() + 1)))
    except (PermissionError, ValueError, cd.ConexaoErro):
        raise
    except Exception as exc:
        raise ValueError(cd.mensagem_de_erro(exc)) from exc
    cache_consultas.registrar(
        "consulta_banco", conexao=nome, ms=int((time.perf_counter() - inicio) * 1000), linhas=len(resultado[1])
    )
    return resultado


# ---------------------------------------------------------------------------
# Valores e tipos
# ---------------------------------------------------------------------------

def _valor(valor: Any) -> Any:
    if valor is None or isinstance(valor, (bool, int, float, str)):
        return valor
    if isinstance(valor, decimal.Decimal):
        if not valor.is_finite():
            return None
        return int(valor) if valor == valor.to_integral_value() else float(valor)
    if isinstance(valor, dt.datetime):
        return valor.replace(tzinfo=None).isoformat() if valor.time() != dt.time(0) else valor.date().isoformat()
    if isinstance(valor, dt.date):
        return valor.isoformat()
    return cd.serializar(valor)


def _tipo_bruto(valores: list[Any]) -> str:
    """data_type pelo primeiro valor não nulo da coluna."""
    for valor in valores:
        if valor is None:
            continue
        if isinstance(valor, bool):
            return "boolean"
        if isinstance(valor, int):
            return "integer"
        if isinstance(valor, decimal.Decimal):
            return "integer" if valor == valor.to_integral_value() and abs(valor) < 2**53 else "number"
        if isinstance(valor, float):
            return "number"
        if isinstance(valor, dt.datetime):
            return "datetime" if valor.time() != dt.time(0) else "date"
        if isinstance(valor, dt.date):
            return "date"
        return "string"
    return "string"


_TIPO_DO_LEGADO = {"string": "texto", "integer": "inteiro", "number": "decimal", "date": "data",
                   "datetime": "data_hora", "boolean": "booleano"}


def tipar_campos(fields: list[Any]) -> None:
    """Fonte nova de outra conexão: tipo pelo data_type escolhido no SQL Lab e número
    (que não seja código) já nasce como medida — mesma regra das fontes do Oracle."""
    for field in fields:
        if field.formula or field.derived_from or field.tipo:
            continue
        tipo = _TIPO_DO_LEGADO.get(field.data_type, "texto")
        field.tipo = tipo
        field.semantic_type = tipos_campo.semantica_de_campo_novo(field.key.upper(), tipo, field.semantic_type)
        if field.semantic_type == "measure" and not field.default_aggregation:
            field.default_aggregation = "sum" if tipo in tipos_campo.NUMERICOS else "count"


def preview_sql(connection_id: int, sql_text: str, limite: int) -> dict[str, Any]:
    """Prévia do SQL Lab numa conexão: colunas (mesmo com zero linhas) e até `limite` linhas."""
    nomes, linhas = executar(connection_id, sql_text, limite)
    chaves = [nome.lower() for nome in normalizar_colunas([str(n) for n in nomes])]
    colunas = []
    for indice, (chave, original) in enumerate(zip(chaves, nomes, strict=True)):
        data_type = _tipo_bruto([linha[indice] for linha in linhas])
        colunas.append({"key": chave, "label": str(original), "data_type": data_type,
                        "tipo": _TIPO_DO_LEGADO.get(data_type)})
    rows = [{chave: _valor(valor) for chave, valor in zip(chaves, linha, strict=True)} for linha in linhas]
    return {"columns": colunas, "rows": rows, "total_rows": len(rows)}


# ---------------------------------------------------------------------------
# Linhas do dataset (com cache) e períodos
# ---------------------------------------------------------------------------

def _compactar(valor: Any) -> Any:
    # Mesmo texto (setor, função, CID…) repetido em milhares de linhas: uma cópia só
    # na memória enquanto a fonte fica em cache.
    return sys.intern(valor) if isinstance(valor, str) and len(valor) <= 200 else valor


def linhas_do_dataset(dataset: Any, forcar: bool | None = None) -> list[dict[str, Any]]:
    """Linhas brutas da fonte (todas, até EXTERNAL_MAX_ROWS). Compartilhadas entre
    usuários só aqui dentro do backend: nunca vão para o navegador — cada visual aplica
    os filtros (inclusive os ocultos) de quem pediu em cima delas."""
    sql = dataset.sql_text or ""
    if not sql:
        raise ValueError("Fonte sem SQL.")
    validade = cache_segundos(dataset)
    chave = f"{dataset.id}|{dataset.connection_id}|{hashlib.sha256(sql.encode()).hexdigest()}"
    nome_fonte = getattr(dataset, "name", dataset.id)

    def consultar() -> list[dict[str, Any]]:
        teto = max_linhas()
        nomes, linhas = executar(dataset.connection_id, sql, teto + 1)
        if len(linhas) > teto:
            raise ValueError(
                f'A fonte "{nome_fonte}" devolveu mais de {teto:,} linhas '.replace(",", ".")
                + "(limite EXTERNAL_MAX_ROWS do .env). Nada foi cortado: aumente o limite ou filtre a consulta."
            )
        chaves = [nome.lower() for nome in normalizar_colunas([str(n) for n in nomes])]
        return [{c: _compactar(_valor(v)) for c, v in zip(chaves, linha, strict=True)} for linha in linhas]

    resultado, guardado_em, _ = cache_consultas.linhas.obter(
        chave,
        consultar,
        ttl=validade,
        tags=(f"dataset:{dataset.id}", f"conexao:{dataset.connection_id}"),
        forcar=cache_consultas.forcar_linhas() if forcar is None else forcar,
        espera_max=float(get_settings().fila_espera_max_seconds) + 600,
        rotulo=f"fonte={dataset.id} ({nome_fonte})",
    )
    cache_consultas.marcar_momento(guardado_em)
    return resultado


def _como_datahora(valor: Any) -> dt.datetime | None:
    if valor in (None, ""):
        return None
    if isinstance(valor, dt.datetime):
        return valor
    if isinstance(valor, dt.date):
        return dt.datetime(valor.year, valor.month, valor.day)
    try:
        return dt.datetime.fromisoformat(str(valor)[:19])
    except ValueError:
        return None


def truncar(valor: Any, grao: str) -> Any:
    momento = _como_datahora(valor)
    if momento is None:
        return valor
    if grao == "year":
        return dt.date(momento.year, 1, 1).isoformat()
    if grao == "quarter":
        return dt.date(momento.year, (momento.month - 1) // 3 * 3 + 1, 1).isoformat()
    if grao == "month":
        return dt.date(momento.year, momento.month, 1).isoformat()
    if grao == "week":
        dia = momento.date()
        return (dia - dt.timedelta(days=dia.weekday())).isoformat()
    if grao == "hour":
        return momento.replace(minute=0, second=0, microsecond=0).isoformat()
    return momento.date().isoformat()


def aplicar_granularidade(
    dataset: Any, definition: dict[str, Any], pedidas: dict[str, str], linhas: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """Data no Eixo agrupa por período (padrão: mês), como o SELECT agregado do Oracle faz."""
    medidas = definition.get("measures") or ([definition["metric"]] if definition.get("metric") else [])
    if not medidas:
        return linhas, {}
    campos = {campo.key.lower(): campo for campo in dataset.fields}
    graos_definicao = definition.get("date_grain") or {}
    graos: dict[str, str] = {}
    for chave in definition.get("dimensions", []):
        if tipos_campo.eh_data(campos.get(str(chave).lower())):
            graos[chave] = pedidas.get(chave) or graos_definicao.get(chave) or "month"
    if not graos:
        return linhas, {}
    return [{**linha, **{k: truncar(linha.get(k), g) for k, g in graos.items()}} for linha in linhas], graos


def ordenar_por_data(linhas: list[dict[str, Any]], graos: dict[str, str]) -> list[dict[str, Any]]:
    chave = next(iter(graos))
    return sorted(linhas, key=lambda linha: (linha.get(chave) is None, str(linha.get(chave) or "")))
