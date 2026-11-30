import json
import time
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.oracle.client import get_oracle_client
from app.models.indicator import Indicator, SemanticDataset
from app.schemas.indicator import (
    OracleSchemaResponse,
    PreviewColumn,
    PreviewRequest,
    PreviewResponse,
    SchemaColumn,
    SchemaTable,
    SqlPreviewRequest,
    SqlPreviewResponse,
)
from app.services import cache_consultas, faturamento_service, fontes_externas, formula_python, prontuario_service, tipos_campo
from app.services.sql_agregado import (
    COLUNA_GRUPOS,
    COLUNA_TOTAL,
    COLUNAS_INTERNAS,
    GRANULARIDADES,
    LIMITE_GRUPOS,
    LIMITE_PERIODOS,
    LIMITE_VALORES,
    binds_do_sql,
    intervalo_relativo,
    montar_consulta,
    montar_distintos,
    normalizar_colunas,
    sql_com_colunas_normalizadas,
)

SourceExecutor = Callable[[dict[str, Any]], list[dict[str, Any]]]


def _executar_no_mv(sql: str, binds: dict[str, Any], max_rows: int) -> tuple[list[str], list[dict[str, Any]]]:
    """SELECT no Oracle MV esperando a vez na fila do MV (MV_MAX_CONSULTAS, padrão 4 —
    o mesmo tamanho do pool): sem fila, o 5º visual ao mesmo tempo esperava 5 s pelo pool
    e caía em "Oracle ocupado". Timeout continua o ORACLE_QUERY_TIMEOUT_SECONDS (20 s)."""
    settings = get_settings()
    fila = cache_consultas.limitador("mv", int(settings.mv_max_consultas), "Oracle MV")
    inicio = time.perf_counter()
    with fila.vaga(float(settings.fila_espera_max_seconds)):
        resultado = get_oracle_client().execute_sql_with_columns(sql, binds, max_rows=max_rows)
    cache_consultas.registrar(
        "consulta_banco", conexao="Oracle MV", ms=int((time.perf_counter() - inicio) * 1000), linhas=len(resultado[1])
    )
    cache_consultas.marcar_momento(time.time())
    return resultado


def _as_date(value: Any) -> date | None:
    if value in (None, ""):
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value))


def _faturamento_contas(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    allowed = {
        "cd_multi_empresa",
        "bucket",
        "cd_convenio",
        "dt_inicio",
        "dt_fim",
    }
    unknown = set(parameters) - allowed
    if unknown:
        raise ValueError(f"Parametros nao permitidos: {', '.join(sorted(unknown))}.")
    values = dict(parameters)
    values["dt_inicio"] = _as_date(values.get("dt_inicio"))
    values["dt_fim"] = _as_date(values.get("dt_fim"))
    rows = faturamento_service.listar_contas_retidas(**values)
    return [row.model_dump(mode="json") for row in rows]


def _faturamento_realizado(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    allowed = {"cd_multi_empresa", "dt_inicio", "dt_fim"}
    unknown = set(parameters) - allowed
    if unknown:
        raise ValueError(f"Parametros nao permitidos: {', '.join(sorted(unknown))}.")
    today = datetime.now(UTC).date()
    default_start = (today.replace(day=1) - timedelta(days=365)).replace(day=1)
    dt_inicio = _as_date(parameters.get("dt_inicio")) or default_start
    dt_fim = _as_date(parameters.get("dt_fim")) or today
    if dt_inicio > dt_fim:
        raise ValueError("dt_inicio deve ser anterior ou igual a dt_fim.")
    rows = get_oracle_client().execute_named(
        "faturamento_realizado_resumo",
        {
            "cd_multi_empresa": int(parameters.get("cd_multi_empresa") or 1),
            "dt_inicio": dt_inicio,
            "dt_fim_exclusivo": dt_fim + timedelta(days=1),
        },
    )
    return [
        {
            **row,
            "competencia": row["competencia"].date().isoformat(),
            "valor_faturado": float(row["valor_faturado"] or 0),
            "qtd_contas": int(row["qtd_contas"] or 0),
        }
        for row in rows
    ]


def _prontuario_tramites(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    allowed = {"cd_multi_empresa", "bucket", "setor"}
    unknown = set(parameters) - allowed
    if unknown:
        raise ValueError(f"Parametros nao permitidos: {', '.join(sorted(unknown))}.")
    rows = prontuario_service.listar_tramites(**parameters)
    return [row.model_dump(mode="json") for row in rows]


def _faturamento_situacao_contas(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    allowed = {"cd_multi_empresa", "cd_convenio", "situacao", "dt_inicio", "dt_fim"}
    unknown = set(parameters) - allowed
    if unknown:
        raise ValueError(f"Parametros nao permitidos: {', '.join(sorted(unknown))}.")
    values = dict(parameters)
    values["dt_inicio"] = _as_date(values.get("dt_inicio"))
    values["dt_fim"] = _as_date(values.get("dt_fim"))
    rows = faturamento_service.listar_situacao_contas(**values)
    return [row.model_dump(mode="json") for row in rows]


def _faturamento_contas_sem_fatura(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    allowed = {"cd_multi_empresa", "dt_inicio"}
    unknown = set(parameters) - allowed
    if unknown:
        raise ValueError(f"Parametros nao permitidos: {', '.join(sorted(unknown))}.")
    values = dict(parameters)
    values["dt_inicio"] = _as_date(values.get("dt_inicio"))
    rows = faturamento_service.listar_contas_sem_fatura(**values)
    return [row.model_dump(mode="json") for row in rows]


def _faturamento_cauda(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    allowed = {"cd_multi_empresa", "cd_convenio", "tipo_cauda", "dt_inicio", "dt_fim"}
    unknown = set(parameters) - allowed
    if unknown:
        raise ValueError(f"Parametros nao permitidos: {', '.join(sorted(unknown))}.")
    values = dict(parameters)
    values["dt_inicio"] = _as_date(values.get("dt_inicio"))
    values["dt_fim"] = _as_date(values.get("dt_fim"))
    rows = faturamento_service.listar_cauda_faturamento(**values)
    return [row.model_dump(mode="json") for row in rows]


def _serializar_valor(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if hasattr(value, "as_tuple"):  # Decimal
        return float(value)
    return value


def _consulta_nomeada(
    query_name: str, parameters: dict[str, Any], *, periodo: bool
) -> list[dict[str, Any]]:
    """Executor genérico das consultas de qualidade/BPA/internados: só binds fixos,
    nunca texto livre. `periodo=True` aceita dt_inicio/dt_fim (padrão: 12 meses)."""
    allowed = {"cd_multi_empresa", "dt_inicio", "dt_fim"} if periodo else {"cd_multi_empresa"}
    unknown = set(parameters) - allowed
    if unknown:
        raise ValueError(f"Parametros nao permitidos: {', '.join(sorted(unknown))}.")
    binds: dict[str, Any] = {"cd_multi_empresa": int(parameters.get("cd_multi_empresa") or 1)}
    if periodo:
        today = datetime.now(UTC).date()
        default_start = (today.replace(day=1) - timedelta(days=365)).replace(day=1)
        dt_inicio = _as_date(parameters.get("dt_inicio")) or default_start
        dt_fim = _as_date(parameters.get("dt_fim")) or today
        if dt_inicio > dt_fim:
            raise ValueError("dt_inicio deve ser anterior ou igual a dt_fim.")
        binds["dt_inicio"] = dt_inicio
        binds["dt_fim_exclusivo"] = dt_fim + timedelta(days=1)
    rows = get_oracle_client().execute_named(query_name, binds)
    return [{k: _serializar_valor(v) for k, v in row.items()} for row in rows]


def _qualidade_competencias(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("faturamento_qualidade_competencias", parameters, periodo=False)


def _bpa_resumo(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("bpa_resumo", parameters, periodo=True)


def _bpa_qualidade_pacientes(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("bpa_qualidade_pacientes", parameters, periodo=True)


def _bpa_pacientes_pendentes(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("bpa_pacientes_pendentes", parameters, periodo=True)


def _bpa_criticas(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("bpa_criticas", parameters, periodo=True)


def _internados_resumo(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("internacao_internados_resumo", parameters, periodo=False)


def _sus_aih_lista(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("sus_aih_lista", parameters, periodo=True)


def _sus_aih_criticas(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("sus_aih_criticas", parameters, periodo=True)


def _sus_apac_lista(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("sus_apac_lista", parameters, periodo=True)


def _sus_bpa_procedimentos(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("sus_bpa_procedimentos", parameters, periodo=True)


def _sus_oci_producao(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("sus_oci_producao", parameters, periodo=True)


def _sus_sespa_producao(parameters: dict[str, Any]) -> list[dict[str, Any]]:
    return _consulta_nomeada("sus_sespa_producao", parameters, periodo=True)


# Lista fechada: adicionar uma fonte exige deploy/revisao de codigo. O navegador
# envia somente a chave; nunca SQL, nome de tabela ou fragmento de WHERE.
SOURCE_EXECUTORS: dict[str, SourceExecutor] = {
    "faturamento.contas_retidas": _faturamento_contas,
    "faturamento.realizado_resumo": _faturamento_realizado,
    "faturamento.situacao_contas": _faturamento_situacao_contas,
    "faturamento.contas_sem_fatura_localizacao": _faturamento_contas_sem_fatura,
    "faturamento.cauda": _faturamento_cauda,
    "faturamento.qualidade_competencias": _qualidade_competencias,
    "bpa.resumo": _bpa_resumo,
    "bpa.qualidade_pacientes": _bpa_qualidade_pacientes,
    "bpa.pacientes_pendentes": _bpa_pacientes_pendentes,
    "bpa.criticas": _bpa_criticas,
    "internacao.internados_resumo": _internados_resumo,
    "sus.aih_lista": _sus_aih_lista,
    "sus.aih_criticas": _sus_aih_criticas,
    "sus.apac_lista": _sus_apac_lista,
    "sus.bpa_procedimentos": _sus_bpa_procedimentos,
    "sus.oci_producao": _sus_oci_producao,
    "sus.sespa_producao": _sus_sespa_producao,
    "prontuario.tramites": _prontuario_tramites,
}


def registered_query_identifiers() -> set[str]:
    return set(SOURCE_EXECUTORS)


def validate_query_identifier(query_identifier: str) -> None:
    if query_identifier not in SOURCE_EXECUTORS:
        raise ValueError("Consulta nao registrada no backend.")


def _dataset_rows(dataset: SemanticDataset, parameters: dict[str, Any]) -> list[dict[str, Any]]:
    """Linhas-fonte de um dataset de executor fechado (`SOURCE_EXECUTORS`). Datasets do SQL
    Lab (`dataset.sql_text`) não passam por aqui: agregam no Oracle (`_linhas_agregadas_sql`)."""
    if getattr(dataset, "connection_id", None):
        # SQL Lab em outra conexão: roda o SQL lá (só leitura, com limite) e agrega aqui.
        return fontes_externas.linhas_do_dataset(dataset)
    validate_query_identifier(dataset.query_identifier)
    return SOURCE_EXECUTORS[dataset.query_identifier](parameters)


def _linhas_agregadas_sql(
    dataset: SemanticDataset,
    definition: dict[str, Any],
    filters: list[dict[str, Any]],
    parameters: dict[str, Any],
    validate_only: bool = False,
) -> list[dict[str, Any]]:
    """Dataset do SQL Lab: dimensões, medidas, campos calculados e filtros viram um único
    SELECT agregado no Oracle por cima do SQL do dataset (ver "sql_agregado"). Antes eram
    as 500 primeiras linhas agregadas em Python — total errado em SQL de detalhe."""
    return _consulta_agregada_sql(dataset, definition, filters, parameters, validate_only).linhas


@dataclass
class _ResultadoAgregado:
    linhas: list[dict[str, Any]]
    total: dict[str, Any] | None
    # Categorias do GROUP BY antes do corte (None quando a consulta não contou).
    total_grupos: int | None
    # Granularidade aplicada (TRUNC) por dimensão de data.
    granularidades: dict[str, str]


def _consulta_agregada_sql(
    dataset: SemanticDataset,
    definition: dict[str, Any],
    filters: list[dict[str, Any]],
    parameters: dict[str, Any],
    validate_only: bool = False,
    incluir_total: bool = False,
    granularidades: dict[str, str] | None = None,
    ordem_medida: str | None = None,
    limite: int = LIMITE_GRUPOS,
    contar_grupos: bool = False,
    limite_itens: int | None = None,
) -> _ResultadoAgregado:
    """Linhas por categoria e, com "incluir_total", a linha de total geral — as duas na
    mesma consulta (GROUPING SETS). Com "contar_grupos", também o total de categorias
    antes do corte (COUNT(*) OVER ()). Só SELECT no Oracle."""
    sql = dataset.sql_text or ""
    if validate_only:
        sql = f"SELECT * FROM (\n{sql}\n) WHERE 1 = 0"
    consulta = montar_consulta(
        sql,
        list(dataset.fields),
        definition,
        filters,
        parameters,
        limite=limite,
        incluir_total=incluir_total,
        granularidades=granularidades,
        ordem_medida=ordem_medida,
        contar_grupos=contar_grupos,
        limite_itens=limite_itens,
    )
    _, rows = _executar_no_mv(consulta.sql, consulta.binds, max_rows=int(limite) + 1)
    # A consulta usa apelidos c0, c1… (limite de 30 caracteres do Oracle); volta para a
    # chave pedida na definição, pela ordem.
    originais = {f"c{i}": chave for i, chave in enumerate(consulta.colunas_originais)}
    linhas: list[dict[str, Any]] = []
    total: dict[str, Any] | None = None
    total_grupos: int | None = None
    for row in rows:
        if consulta.com_contagem and total_grupos is None and row.get(COLUNA_GRUPOS) is not None:
            # COUNT(*) OVER () conta também a linha de total geral do GROUPING SETS.
            total_grupos = max(0, int(row[COLUNA_GRUPOS]) - (1 if consulta.com_total else 0))
        marca = row.get(COLUNA_TOTAL) if consulta.com_total else None
        convertida = {
            originais.get(k, k): v for k, v in row.items() if k not in COLUNAS_INTERNAS
        }
        if marca:
            total = convertida
        else:
            linhas.append(convertida)
    return _ResultadoAgregado(linhas, total, total_grupos, consulta.granularidades)


def _como_data(valor: Any) -> date | None:
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    try:
        return date.fromisoformat(str(valor)[:10])
    except ValueError:
        return None


def _matches(row: dict[str, Any], field: str, operator: str, expected: Any) -> bool:
    actual = row.get(field)
    if operator == "relative":
        # Fonte sem SQL (executor fechado): mesmo intervalo do Oracle, calculado aqui.
        inicio, fim = intervalo_relativo(expected, date.today())
        dia = _como_data(actual) if actual not in (None, "") else None
        return dia is not None and inicio <= dia < fim
    if operator == "top":
        raise ValueError("Top N só vale para fontes do SQL Lab.")
    if operator == "is_empty":
        return actual in (None, "")
    if operator == "not_empty":
        return actual not in (None, "")
    if operator == "eq":
        return actual == expected
    if operator == "ne":
        return actual != expected
    if operator == "in":
        return actual in expected if isinstance(expected, list) else False
    if operator == "not_in":
        return actual not in expected if isinstance(expected, list) else True
    if operator == "contains":
        return str(expected).casefold() in str(actual or "").casefold()
    if operator == "starts_with":
        return str(actual or "").casefold().startswith(str(expected).casefold())
    if actual is None:
        return False
    if operator == "gte":
        return actual >= expected
    if operator == "lte":
        return actual <= expected
    if operator == "gt":
        return actual > expected
    if operator == "lt":
        return actual < expected
    return False


def _aggregate(values: list[Any], aggregation: str) -> int | float | Any:
    present = [value for value in values if value is not None]
    if aggregation == "list":
        return ", ".join(sorted(str(value) for value in present))
    if aggregation == "list_distinct":
        return ", ".join(sorted({str(value) for value in present}))
    if aggregation == "count":
        return len(values)
    if aggregation == "count_distinct":
        return len(set(present))
    if not present:
        return 0
    if aggregation == "sum":
        return sum(present)
    if aggregation == "avg":
        return sum(present) / len(present)
    if aggregation == "min":
        return min(present)
    if aggregation == "max":
        return max(present)
    if aggregation == "sum_distinct":
        return sum(set(present))
    if aggregation == "avg_distinct":
        distintos = set(present)
        return sum(distintos) / len(distintos)
    if aggregation == "median":
        from statistics import median

        return median(present)
    raise ValueError(f"Agregacao nao suportada: {aggregation}.")


def _measures(definition: dict[str, Any]) -> list[dict[str, Any]]:
    measures = definition.get("measures")
    if measures is not None:
        return measures
    metric = definition.get("metric")
    return [metric] if metric else []


def validate_definition(dataset: SemanticDataset, definition: dict[str, Any]) -> None:
    available = {field.key for field in dataset.fields if field.is_visible}
    filterable = {field.key for field in dataset.fields if field.is_filterable}
    dimensions = definition.get("dimensions", [])
    columns = definition.get("columns", [])
    measures = _measures(definition)
    for chave in [*dimensions, *columns]:
        if not isinstance(chave, str) or not chave:
            raise ValueError("Dimensões e colunas devem ser nomes de campo do dataset.")
    for measure in measures:
        if not isinstance(measure, dict):
            raise ValueError("Cada medida deve ser um objeto com 'field' e 'aggregation'.")
        if "formula" in measure:
            raise ValueError(
                "Medida com 'formula' não é aceita: cadastre a fórmula como campo do dataset "
                "(campo com 'formula' em /studio/catalog) e use a chave dele em 'field'."
            )
        if not isinstance(measure.get("field"), str) or not measure["field"]:
            raise ValueError("Cada medida precisa de 'field' (chave de um campo do dataset ou '*').")
    requested = set(dimensions) | set(columns)
    requested |= {
        measure.get("field") for measure in measures if measure.get("field") != "*"
    }
    unknown = requested - available
    if unknown:
        raise ValueError(f"Campos nao disponiveis: {', '.join(sorted(unknown))}.")
    graos = definition.get("date_grain")
    if graos is not None:
        if not isinstance(graos, dict):
            raise ValueError("date_grain deve ser um objeto campo -> nível de data.")
        for chave, grao in graos.items():
            if grao not in GRANULARIDADES:
                raise ValueError(f"Granularidade de data inválida para {chave}: {grao}.")
    rotulos = definition.get("rotulos")
    if rotulos is not None:
        if not isinstance(rotulos, dict) or len(rotulos) > 200:
            raise ValueError("rotulos deve ser um objeto campo -> cabeçalho.")
        for chave, rotulo in rotulos.items():
            if chave not in available or not isinstance(rotulo, str) or len(rotulo) > 120:
                raise ValueError(f"Rótulo inválido para a coluna {chave}.")
    for item in definition.get("filters", []):
        if item.get("field") not in filterable:
            raise ValueError(f"Filtro nao permitido: {item.get('field')}.")


def _alias_da_medida(measure: dict[str, Any]) -> str:
    field = measure.get("field", "*")
    aggregation = measure.get("aggregation", "count")
    return measure.get("alias") or f"{aggregation}_{field.replace('*', 'rows')}"


def _formulas_externas(dataset: SemanticDataset, definition: dict[str, Any] | None = None) -> dict[str, Callable[[Any], Any]]:
    """Campos calculados de uma fonte de outra conexão, avaliados em Python sobre as
    linhas de cada grupo (soma primeiro, divide depois) — ver formula_python."""
    try:
        somente = None
        if definition is not None:
            somente = {str(m.get("field", "")).lower() for m in _measures(definition)}
        return formula_python.compilar_campos(dataset.fields, somente)
    except formula_python.FormulaNaoSuportada as exc:
        raise ValueError(f"Fórmula não suportada nesta fonte — {exc}.") from exc


def _criterios_de_ordem(sort: Any) -> list[dict[str, Any]]:
    """definition.sort: {"field", "direction"} ou lista deles (desempate na ordem)."""
    itens = sort if isinstance(sort, list) else [sort] if isinstance(sort, dict) else []
    return [item for item in itens if isinstance(item, dict) and isinstance(item.get("field"), str) and item["field"]]


def _ordenar_linhas(rows: list[dict[str, Any]], criterios: list[dict[str, Any]]) -> None:
    """Ordena no lugar por vários campos; vazio sempre por último."""
    for criterio in reversed(criterios):
        campo = criterio["field"]
        desc = criterio.get("direction") == "desc"
        rows.sort(
            key=lambda row, c=campo, d=desc: (row.get(c) is not None, row.get(c)) if d else (row.get(c) is None, row.get(c)),
            reverse=desc,
        )


def _build_rows(
    source_rows: list[dict[str, Any]],
    definition: dict[str, Any],
    formulas: dict[str, Callable[[Any], Any]] | None = None,
) -> list[dict[str, Any]]:
    dimensions: list[str] = definition.get("dimensions", [])
    measures = _measures(definition)
    if not measures:
        columns = definition.get("columns") or dimensions
        return [{key: row.get(key) for key in columns} for row in source_rows]

    grouped: dict[tuple[Any, ...], list[dict[str, Any]]] = defaultdict(list)
    for row in source_rows:
        grouped[tuple(row.get(key) for key in dimensions)].append(row)

    result = []
    for group_key, group_rows in grouped.items():
        output = dict(zip(dimensions, group_key, strict=True))
        for measure in measures:
            field = measure.get("field", "*")
            aggregation = measure.get("aggregation", "count")
            alias = (
                measure.get("alias") or f"{aggregation}_{field.replace('*', 'rows')}"
            )
            avaliador = formulas.get(field.lower()) if formulas and field != "*" else None
            if avaliador is not None:
                output[alias] = avaliador(group_rows)
                continue
            values = (
                [row.get(field) for row in group_rows]
                if field != "*"
                else [1] * len(group_rows)
            )
            output[alias] = _aggregate(values, aggregation)
        result.append(output)
    return result


def _rotulos_das_colunas(definition: dict[str, Any]) -> dict[str, str]:
    """definition.rotulos: {campo: cabeçalho} só deste indicador (ex.: "Início" para
    dt_referencia numa lista) — o rótulo do metadado continua o mesmo nos outros visuais."""
    bruto = definition.get("rotulos")
    if not isinstance(bruto, dict):
        return {}
    return {str(k): str(v).strip()[:120] for k, v in bruto.items() if isinstance(v, str) and v.strip()}


def _columns(
    dataset: SemanticDataset,
    definition: dict[str, Any],
    granularidades: dict[str, str] | None = None,
) -> list[PreviewColumn]:
    fields = {field.key: field for field in dataset.fields}
    dimensions = definition.get("dimensions", [])
    measures = _measures(definition)
    graos = granularidades or {}
    rotulos = _rotulos_das_colunas(definition)
    if not measures:
        return [
            PreviewColumn(
                key=key,
                label=rotulos.get(key) or fields[key].label,
                data_type=fields[key].data_type,
                tipo=fields[key].tipo,
            )
            for key in (definition.get("columns") or dimensions)
        ]
    columns = [
        PreviewColumn(
            key=key,
            label=rotulos.get(key) or fields[key].label,
            data_type=fields[key].data_type,
            tipo=fields[key].tipo,
            papel="dimensao",
            # Data agrupada por período: o valor é o início do período (jan/2026 = 01/01).
            granularidade=graos.get(key),
        )
        for key in dimensions
    ]
    for measure in measures:
        field = measure.get("field", "*")
        aggregation = measure.get("aggregation", "count")
        alias = measure.get("alias") or f"{aggregation}_{field.replace('*', 'rows')}"
        default_label = "Quantidade" if field == "*" else fields[field].label
        # Campo calculado: a agregação é a da fórmula (não dá para somar categorias).
        formula = field != "*" and bool(getattr(fields[field], "formula", None))
        columns.append(
            PreviewColumn(
                key=alias,
                papel="medida",
                label=measure.get("label") or default_label,
                agregacao="formula" if formula else aggregation,
                # Contagem é sempre inteiro; Mín./Máx. de texto ou data mantêm o tipo do campo.
                tipo=(
                    "inteiro"
                    if aggregation.startswith("count")
                    else fields[field].tipo
                    if aggregation in ("min", "max") and field != "*"
                    else None
                ),
                data_type=(
                    "integer"
                    if aggregation.startswith("count")
                    else "string"
                    if aggregation.startswith("list")
                    # Mínimo/máximo de texto ou data (Mín./Máx. A–Z, Mais antiga/recente)
                    # devolve o próprio tipo do campo, não número.
                    else fields[field].data_type
                    if aggregation in ("min", "max")
                    and field != "*"
                    and fields[field].data_type not in ("integer", "number")
                    else "number"
                ),
            )
        )
    return columns


def _preview_from_dataset(
    dataset: SemanticDataset, definition: dict[str, Any], request: PreviewRequest
) -> PreviewResponse:
    if dataset.status != "active":
        raise ValueError("Dataset inativo.")
    validate_definition(dataset, definition)

    parameters = {**(dataset.default_parameters or {}), **request.parameters}
    filterable = {field.key for field in dataset.fields if field.is_filterable}
    all_filters = [
        *definition.get("filters", []),
        *[item.model_dump() for item in request.filters],
    ]
    for item in all_filters:
        if item["field"] not in filterable:
            raise ValueError(f"Filtro nao permitido: {item['field']}.")

    if dataset.sql_text and getattr(dataset, "connection_id", None):
        from app.services.sqlserver_agregado import tentar_preview
        resposta = tentar_preview(dataset, definition, request, all_filters, parameters)
        if resposta is not None:
            return resposta

    # Total geral (cartão "Total" do visual Cartão com Eixo): só faz sentido com
    # dimensão e medida.
    incluir_total = bool(
        request.incluir_total and definition.get("dimensions") and _measures(definition)
    )
    total: dict[str, Any] | None = None
    total_grupos: int | None = None
    granularidades: dict[str, str] = {}
    limite = request.limit
    if dataset.sql_text and not getattr(dataset, "connection_id", None):
        dimensoes_def = list(definition.get("dimensions", []))
        # Drill no visual: só para dimensões do próprio indicador.
        pedidas = {k: v for k, v in request.granularidades.items() if k in dimensoes_def}
        campos = {campo.key.lower(): campo for campo in dataset.fields}
        # Campo de data no Eixo (pelo tipo do metadado, com fallback no data_type) agrupa
        # sempre por período — padrão Mês, inclusive em visual salvo antes da hierarquia.
        tem_data = bool(_measures(definition)) and any(
            tipos_campo.eh_data(campos.get(str(chave).lower())) for chave in dimensoes_def
        )
        # Com data no Eixo vêm todos os períodos (datas são contínuas: nada de "Outros").
        limite = LIMITE_PERIODOS if tem_data else request.limit
        resultado = _consulta_agregada_sql(
            dataset,
            definition,
            all_filters,
            parameters,
            validate_only=request.validate_only,
            incluir_total=incluir_total,
            granularidades=pedidas,
            ordem_medida=request.ordem_medida,
            limite=limite,
            contar_grupos=True,
            limite_itens=request.limite_itens,
        )
        rows, total = resultado.linhas, resultado.total
        total_grupos = resultado.total_grupos
        granularidades = resultado.granularidades
    elif request.validate_only:
        rows = []
    else:
        source_rows = _dataset_rows(dataset, parameters)
        for item in all_filters:
            source_rows = [
                row
                for row in source_rows
                if _matches(row, item["field"], item.get("operator", "eq"), item.get("value"))
            ]
        if getattr(dataset, "connection_id", None):
            # Fonte de outra conexão: data no Eixo agrupa por período (padrão Mês), como no Oracle.
            dimensoes_def = list(definition.get("dimensions", []))
            pedidas = {k: v for k, v in request.granularidades.items() if k in dimensoes_def}
            source_rows, granularidades = fontes_externas.aplicar_granularidade(
                dataset, definition, pedidas, source_rows
            )
            if granularidades:
                limite = LIMITE_PERIODOS
        externa = bool(getattr(dataset, "connection_id", None))
        formulas = _formulas_externas(dataset, definition) if externa else None
        rows = _build_rows(source_rows, definition, formulas)
        if incluir_total and source_rows:
            total = _build_rows(source_rows, {**definition, "dimensions": []}, formulas)[0]
        if externa and not granularidades:
            # Mesma regra do Oracle (ordem da medida e limite de itens do visual), aqui
            # em Python. Ordem explícita do indicador (definition.sort) vale mais.
            medidas = _measures(definition)
            if medidas and not _criterios_de_ordem(definition.get("sort")) and request.ordem_medida in ("desc", "asc"):
                _ordenar_linhas(rows, [{"field": _alias_da_medida(medidas[0]), "direction": request.ordem_medida}])
            if request.limite_itens:
                limite = min(limite, request.limite_itens)
    criterios = _criterios_de_ordem(definition.get("sort"))
    if getattr(dataset, 'connection_id', None):
        from app.services.ordenacao_visual import ordenar, plano
        chaves = list(rows[0]) if rows else []
        textos = {c.key for c in dataset.fields if c.data_type == 'string'}
        ordenar(rows, plano(definition, chaves, textos, granularidades, request.ordem_medida, request.limite_itens))
    elif criterios and all(all(c["field"] in row for c in criterios) for row in rows):
        _ordenar_linhas(rows, criterios)
    elif granularidades and getattr(dataset, "connection_id", None):
        rows = fontes_externas.ordenar_por_data(rows, granularidades)
    # Total real de categorias (contado no banco antes do corte), não só as que vieram.
    total_rows = total_grupos if total_grupos is not None else len(rows)
    if total is not None:
        dimensoes = set(definition.get("dimensions", []))
        total = {chave: valor for chave, valor in total.items() if chave not in dimensoes}
    return PreviewResponse(
        columns=_columns(dataset, definition, granularidades),
        rows=rows[:limite],
        total_rows=total_rows,
        total=total,
        executed_at=datetime.now(UTC),
        query_identifier=dataset.query_identifier,
    )


def preview_indicator(
    db: Session, indicator_id: int, request: PreviewRequest
) -> PreviewResponse:
    indicator = db.get(Indicator, indicator_id)
    if indicator is None:
        raise LookupError("Indicador nao encontrado.")
    return _preview_from_dataset(indicator.dataset, indicator.definition, request)


def preview_definition(
    dataset: SemanticDataset, definition: dict[str, Any], request: PreviewRequest
) -> PreviewResponse:
    """Roda uma prévia a partir de uma definição de indicador ainda não salva —
    usado pelo builder do Studio pra testar antes de persistir (ver
    `_preview_from_dataset`, compartilhada com `preview_indicator`)."""
    validar_agregacoes(dataset, definition)
    return _preview_from_dataset(dataset, definition, request)


def validar_agregacoes(dataset: SemanticDataset, definition: dict[str, Any]) -> None:
    """Soma/média/mediana só em campo numérico, pelo tipo detectado (`tipo`). Chamada ao
    salvar ou testar um indicador — nunca ao executar um indicador já salvo, para não
    barrar o que já está publicado. Campo sem tipo (fonte antiga) não é bloqueado."""
    tipos = {field.key: field.tipo for field in dataset.fields}
    for measure in _measures(definition):
        field = measure.get("field", "*")
        if field == "*":
            continue
        tipos_campo.validar_agregacao(tipos.get(field), measure.get("aggregation", "count"), field)


def descrever_colunas_do_sql(sql_text: str) -> list[tipos_campo.ColunaOracle]:
    """Tipo real de cada coluna de uma fonte, sem trazer linhas: SELECT * FROM (...)
    WHERE 1 = 0. Só leitura — passa pela mesma validação SELECT-only / READ ONLY do
    client Oracle de todas as consultas."""
    sql_limpo = sql_text.strip().rstrip(";").strip()
    descricao: list[Any] = []
    get_oracle_client().execute_sql_with_columns(
        f"SELECT * FROM (\n{sql_limpo}\n) WHERE 1 = 0",
        binds_do_sql(sql_limpo, {}),
        max_rows=1,
        nomes_originais=True,
        descricao=descricao,
    )
    return tipos_campo.colunas_da_descricao(descricao)


def planejar_redeteccao(dataset: SemanticDataset) -> list[tipos_campo.MudancaDeTipo]:
    """Campo -> tipo antigo -> tipo novo de uma fonte do SQL Lab (não grava nada)."""
    if not dataset.sql_text:
        raise ValueError("Só fontes do SQL Lab têm tipos redetectáveis.")
    if getattr(dataset, "connection_id", None):
        raise ValueError("Redetecção de tipos só existe nas fontes do Oracle MV.")
    return tipos_campo.planejar(list(dataset.fields), descrever_colunas_do_sql(dataset.sql_text))


def tipar_campos_novos(fields: list[Any], colunas: list[tipos_campo.ColunaOracle]) -> None:
    """Fonte nova do SQL Lab: tipo real de cada coluna (Oracle) no lugar do palpite pela
    primeira linha da prévia. Número que não é código já nasce como medida (Soma).
    Campo calculado ou com tipo marcado como manual fica como veio."""
    por_nome = {coluna.nome.lower(): coluna for coluna in colunas}
    for field in fields:
        if field.formula or field.derived_from or field.tipo_manual:
            continue
        coluna = por_nome.get(field.key.lower())
        if coluna is None:
            continue
        tipo = tipos_campo.detectar_tipo(
            coluna.nome, coluna.tipo_oracle, coluna.precisao, coluna.escala
        )
        field.tipo = tipo
        field.data_type = tipos_campo.tipo_legado(tipo)
        field.semantic_type = tipos_campo.semantica_de_campo_novo(
            coluna.nome, tipo, field.semantic_type
        )
        if field.semantic_type == "measure" and not field.default_aggregation:
            field.default_aggregation = "sum" if tipo in tipos_campo.NUMERICOS else "count"
        elif (
            field.semantic_type == "dimension"
            and field.default_aggregation in tipos_campo.AGREGACOES_SO_NUMERICAS
        ):
            field.default_aggregation = None


def _guess_data_type(value: Any) -> str:
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, datetime):
        return "datetime"
    if isinstance(value, date):
        return "date"
    return "string"


def preview_sql(request: SqlPreviewRequest) -> SqlPreviewResponse:
    """Testa um SQL antes de salva-lo como dataset (SQL Lab do Studio). A
    validacao SELECT-only/READ ONLY e feita pelo client Oracle; aqui so
    montamos colunas (mesmo com zero linhas) e aplicamos o limite pedido.

    So repassa pro driver os binds que o texto realmente usa: o formulario de
    teste manda o conjunto "logico" de parametros da fonte (os nomes que o
    executor nativo em Python aceita), que pode nao bater 1:1 com os nomes de
    bind do SQL cru — o driver oracledb rejeita (DPY-4008) qualquer parametro
    que nao apareca no texto. O nome casa sem diferenciar caixa (:INI <- ini), como
    na consulta agregada dos indicadores."""
    if request.connection_id:
        return SqlPreviewResponse(
            **fontes_externas.preview_sql(request.connection_id, request.sql_text, request.limit),
            executed_at=datetime.now(UTC),
        )
    binds = binds_do_sql(request.sql_text, request.parameters)
    descricao: list[Any] = []
    originais, linhas = get_oracle_client().execute_sql_with_columns(
        request.sql_text, binds, max_rows=request.limit, nomes_originais=True, descricao=descricao
    )
    # Tipo real da coluna (Oracle) por nome original; o palpite pelo valor da primeira
    # linha só fica de reserva (coluna nula ali virava texto — ex.: DT_CANCELAMENTO).
    pelo_oracle = {coluna.nome: coluna for coluna in tipos_campo.colunas_da_descricao(descricao)}
    # Chave = nome normalizado (CD_AVISO), o mesmo que normalizar_sql_dataset grava ao
    # salvar; o rótulo fica com o apelido original ("CD Aviso").
    chaves = [nome.lower() for nome in normalizar_colunas(originais)]
    rows = [
        {chave: linha.get(original) for chave, original in zip(chaves, originais, strict=True)}
        for linha in linhas
    ]
    sample = rows[0] if rows else {}
    preview_columns = []
    for chave, original in zip(chaves, originais, strict=True):
        coluna = pelo_oracle.get(original)
        tipo = (
            tipos_campo.detectar_tipo(
                chave.upper(), coluna.tipo_oracle, coluna.precisao, coluna.escala
            )
            if coluna
            else None
        )
        preview_columns.append(
            PreviewColumn(
                key=chave,
                label=original,
                data_type=(
                    tipos_campo.tipo_legado(tipo) if tipo else _guess_data_type(sample.get(chave))
                ),
                tipo=tipo,
            )
        )
    return SqlPreviewResponse(
        columns=preview_columns,
        rows=rows,
        total_rows=len(rows),
        executed_at=datetime.now(UTC),
    )



def normalizar_sql_dataset(sql_text: str) -> str:
    """SQL Lab, ao salvar: renomeia as colunas cujo apelido não é identificador simples
    ("CD Aviso" -> CD_AVISO). Sem isso a consulta agregada procurava base."CD AVISO" e o
    Oracle não achava a coluna. Fonte com nomes já no padrão volta intacta."""
    sql_limpo = sql_text.strip().rstrip(";").strip()
    colunas, _ = get_oracle_client().execute_sql_with_columns(
        f"SELECT * FROM (\n{sql_limpo}\n) WHERE 1 = 0",
        binds_do_sql(sql_limpo, {}),
        max_rows=1,
        nomes_originais=True,
    )
    normalizado = sql_com_colunas_normalizadas(sql_limpo, colunas)
    return sql_text if normalizado == sql_limpo else normalizado


def oracle_schema_catalog() -> OracleSchemaResponse:
    """Catálogo de tabelas/colunas do MV pro painel lateral do SQL Lab — quem for
    escrever um SELECT novo já vê os nomes em vez de ter que perguntar pro DBA. Mesma
    whitelist de tabelas usada pelos executores fixos (ver catalogo_colunas.sql)."""
    owner = get_settings().oracle_dbamv_schema
    linhas = get_oracle_client().execute_named("catalogo_colunas", {"owner": owner})

    colunas_por_tabela: dict[str, list[SchemaColumn]] = defaultdict(list)
    for linha in linhas:
        colunas_por_tabela[linha["table_name"]].append(
            SchemaColumn(
                name=linha["column_name"],
                data_type=linha["data_type"],
                nullable=linha["nullable"] == "Y",
            )
        )
    return OracleSchemaResponse(
        owner=owner,
        tables=[
            SchemaTable(name=nome, columns=colunas)
            for nome, colunas in colunas_por_tabela.items()
        ],
    )


# ---------------------------------------------------------------------------
# Lista de valores dos filtros (caixas de seleção): SELECT DISTINCT sob demanda, com
# limite e cache curto. Só SELECT — passa pela mesma trava somente leitura do client.

CACHE_VALORES_SEGUNDOS = 60
_CACHE_VALORES: dict[str, tuple[float, dict[str, Any]]] = {}
_CACHE_VALORES_MAX = 300


def _valor_json(valor: Any) -> Any:
    if isinstance(valor, datetime):
        return valor.isoformat()
    if isinstance(valor, date):
        return valor.isoformat()
    if isinstance(valor, Decimal):
        return int(valor) if valor == valor.to_integral_value() else float(valor)
    return valor


def _ordem_identificador(valor: Any) -> tuple[int, Any]:
    texto = str(valor)
    return (0, int(texto)) if texto.isdigit() else (1, texto)


def valores_distintos(
    dataset: SemanticDataset,
    campo: str,
    *,
    busca: str | None = None,
    filtros: list[dict[str, Any]] | None = None,
    parametros: dict[str, Any] | None = None,
    limite: int = LIMITE_VALORES,
) -> dict[str, Any]:
    """Valores distintos de um campo filtrável da fonte (até "limite"), já com os
    filtros fixos (ocultos/travados) aplicados. Resultado em cache por 60 s."""
    if dataset.status != "active":
        raise ValueError("Dataset inativo.")
    campos = {field.key.lower(): field for field in dataset.fields}
    definicao = campos.get(str(campo).lower())
    if definicao is None or not definicao.is_filterable:
        raise ValueError(f"Filtro nao permitido: {campo}.")
    filtros = list(filtros or [])
    for item in filtros:
        alvo = campos.get(str(item.get("field")).lower())
        if alvo is None or not alvo.is_filterable:
            raise ValueError(f"Filtro nao permitido: {item.get('field')}.")
    limite = max(1, min(int(limite), LIMITE_VALORES))
    busca = (busca or "").strip()[:100] or None
    valores_parametros = {**(dataset.default_parameters or {}), **(parametros or {})}
    chave = json.dumps(
        [dataset.id, str(dataset.updated_at), definicao.key, busca, filtros, valores_parametros, limite],
        sort_keys=True,
        default=str,
    )
    agora = time.monotonic()
    em_cache = _CACHE_VALORES.get(chave)
    if em_cache and agora - em_cache[0] < CACHE_VALORES_SEGUNDOS:
        return em_cache[1]
    identificador = definicao.tipo == "identificador"
    if dataset.sql_text and not getattr(dataset, "connection_id", None):
        consulta = montar_distintos(
            dataset.sql_text,
            list(dataset.fields),
            definicao.key,
            filtros,
            valores_parametros,
            busca=busca,
            limite=limite,
            identificador=identificador,
        )
        _, linhas = _executar_no_mv(consulta.sql, consulta.binds, max_rows=limite + 1)
        valores = [linha.get("v") for linha in linhas]
    else:
        linhas = _dataset_rows(dataset, valores_parametros)
        for item in filtros:
            linhas = [
                linha
                for linha in linhas
                if _matches(linha, definicao_chave(campos, item["field"]), item.get("operator", "eq"), item.get("value"))
            ]
        vistos: list[Any] = []
        for linha in linhas:
            valor = linha.get(definicao.key, linha.get(definicao.key.lower()))
            if busca and busca.casefold() not in str(valor or "").casefold():
                continue
            if valor not in vistos:
                vistos.append(valor)
            if len(vistos) > limite:
                break
        valores = sorted(vistos, key=lambda v: (v is not None, str(v)))
    valores = [_valor_json(valor) for valor in valores]
    if identificador:
        nulos = [v for v in valores if v is None]
        valores = nulos + sorted((v for v in valores if v is not None), key=_ordem_identificador)
    resultado = {"campo": definicao.key, "valores": valores[:limite], "mais": len(valores) > limite}
    if len(_CACHE_VALORES) >= _CACHE_VALORES_MAX:
        _CACHE_VALORES.clear()
    _CACHE_VALORES[chave] = (agora, resultado)
    return resultado


def definicao_chave(campos: dict[str, Any], chave: Any) -> str:
    definicao = campos.get(str(chave).lower())
    return definicao.key if definicao is not None else str(chave)


# ---------------------------------------------------------------------------
# Cache do resultado de cada visual (aba "Dados" do visual no Studio)
# ---------------------------------------------------------------------------

def ttl_padrao_da_fonte(dataset: SemanticDataset) -> int:
    """Cache padrão da fonte para o resultado do visual: o cache_seconds dela (ex.: 30 min
    no RH/TOTVS, 5 min nas fontes do MV de tempo real). Sem ele: 60 s nas fontes de outra
    conexão (o mesmo das linhas) e sem cache no Oracle MV e nas fontes de executor
    fechado — o comportamento de antes."""
    valor = getattr(dataset, "cache_seconds", None)
    if valor is not None and not isinstance(valor, bool):
        return max(0, min(int(valor), fontes_externas.CACHE_MAX_SEGUNDOS))
    return fontes_externas.CACHE_SEGUNDOS if getattr(dataset, "connection_id", None) else 0


def _cache_desligado(cache_visual: Any) -> bool:
    return isinstance(cache_visual, dict) and cache_visual.get("ligado") is False


def ttl_do_visual(dataset: SemanticDataset, cache_visual: Any) -> int:
    """{"ligado": bool, "minutos": int} da aba Dados. Desligado = 0 (sempre consulta);
    minutos 0/vazio = padrão da fonte."""
    if _cache_desligado(cache_visual):
        return 0
    if isinstance(cache_visual, dict):
        try:
            minutos = int(cache_visual.get("minutos") or 0)
        except (TypeError, ValueError):
            minutos = 0
        if minutos > 0:
            return min(minutos * 60, fontes_externas.CACHE_MAX_SEGUNDOS)
    return ttl_padrao_da_fonte(dataset)


def preview_indicator_em_cache(
    db: Session,
    indicator_id: int,
    request: PreviewRequest,
    *,
    perfil: str,
    cache_visual: Any = None,
    forcar: bool = False,
) -> PreviewResponse:
    """preview_indicator com cache do resultado. A chave leva tudo o que muda o resultado:
    definição do indicador, SQL e versão da fonte, o pedido já com os filtros resolvidos
    (inclusive os ocultos, que nunca vêm do navegador do visualizador) e o perfil de quem
    pediu (papel, domínios, LGPD/rascunho) — perfis diferentes nunca dividem resultado.
    "forcar" (botão atualizar) ignora este cache e o das linhas brutas da fonte."""
    indicator = db.get(Indicator, indicator_id)
    if indicator is None:
        raise LookupError("Indicador nao encontrado.")
    dataset = indicator.dataset
    if request.validate_only:
        return _preview_from_dataset(dataset, indicator.definition, request)
    ttl = ttl_do_visual(dataset, cache_visual)
    forcar_linhas = forcar or _cache_desligado(cache_visual)
    chave = cache_consultas.chave_de(
        "visual",
        indicator.id,
        indicator.definition,
        str(getattr(indicator, "updated_at", "")),
        dataset.id,
        getattr(dataset, "connection_id", None),
        dataset.sql_text or dataset.query_identifier,
        str(getattr(dataset, "updated_at", "")),
        request.model_dump(mode="json"),
        perfil,
    )

    def calcular() -> PreviewResponse:
        cache_consultas.iniciar_momento()
        with cache_consultas.forcando_linhas(forcar_linhas):
            resposta = _preview_from_dataset(dataset, indicator.definition, request)
        momento = cache_consultas.momento()
        dados_de = datetime.fromtimestamp(momento, UTC) if momento else resposta.executed_at
        return resposta.model_copy(update={"dados_de": dados_de})

    resposta, _, status = cache_consultas.visuais.obter(
        chave,
        calcular,
        ttl=ttl,
        tags=(f"dataset:{dataset.id}", f"conexao:{getattr(dataset, 'connection_id', None)}", f"indicador:{indicator.id}"),
        forcar=forcar,
        espera_max=float(get_settings().fila_espera_max_seconds) + 600,
        rotulo=f"indicador={indicator.id} fonte={dataset.id}",
    )
    minimo = getattr(dataset, "min_refresh_seconds", None)
    recarga_minima = max(30, int(minimo)) if isinstance(minimo, int) and not isinstance(minimo, bool) else 30
    return resposta.model_copy(update={"cache_status": status, "cache_ttl_s": ttl, "recarga_minima_s": recarga_minima})
