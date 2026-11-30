from dataclasses import dataclass

import pytest

from app.services.sql_agregado import montar_consulta


@dataclass
class Campo:
    key: str
    data_type: str
    formula: str | None = None
    derived_from: str | None = None
    date_part: int | None = None


CAMPOS = [
    Campo("setor", "string"),
    Campo("chv", "string"),
    Campo("qt_leito", "number"),
    Campo("valor", "number"),
    Campo("dt_alta", "datetime"),
    Campo("dt_alta_yearmonth", "string", derived_from="dt_alta", date_part=33),
    Campo("md_leitos", "number", formula='aggDSum("QT_LEITO";"CHV")'),
]
SQL = "SELECT setor, chv, qt_leito, valor, dt_alta FROM t WHERE empresa = :EMPRESA -- fim"


def montar(definicao: dict, filtros: list | None = None, parametros: dict | None = None):
    return montar_consulta(SQL, CAMPOS, definicao, filtros or [], parametros or {})


def test_sql_do_dataset_termina_em_comentario_sem_engolir_o_parentese() -> None:
    q = montar({"measures": [{"field": "*", "aggregation": "count", "alias": "total"}]})
    assert "-- fim\n) base" in q.sql
    assert q.sql.startswith('SELECT\n  COUNT(*) AS "c0"')
    assert "GROUP BY" not in q.sql


def test_parametro_zero_nao_vira_nulo_e_ausente_vira_nulo() -> None:
    assert montar({"columns": ["setor"]}, parametros={"empresa": 0}).binds == {"EMPRESA": 0}
    assert montar({"columns": ["setor"]}).binds == {"EMPRESA": None}


def test_aggdsum_particiona_pelas_dimensoes_e_pela_chave_sem_base_estrela() -> None:
    q = montar(
        {"dimensions": ["setor"], "measures": [{"field": "md_leitos", "aggregation": "sum", "alias": "leitos"}]}
    )
    assert (
        'CASE WHEN ROW_NUMBER() OVER (PARTITION BY base."SETOR", base."CHV" ORDER BY NULL) = 1 '
        'THEN base."QT_LEITO" END AS "__AUX0"'
    ) in q.sql
    assert "base.*" not in q.sql
    assert 'SUM(base."__AUX0") AS "c1"' in q.sql
    assert 'GROUP BY base."SETOR"' in q.sql


def test_dimensao_de_parte_de_data_e_ordenacao() -> None:
    q = montar(
        {
            "dimensions": ["dt_alta_yearmonth"],
            "measures": [{"field": "valor", "aggregation": "sum", "alias": "Total"}],
            "sort": {"field": "Total", "direction": "desc"},
        }
    )
    assert "TO_CHAR(base.\"DT_ALTA\", 'YYYY-MM') AS \"c0\"" in q.sql
    assert 'ORDER BY "c1" DESC NULLS LAST' in q.sql
    assert q.colunas_originais == ["dt_alta_yearmonth", "Total"]


def test_medida_com_o_nome_da_dimensao_nao_entra_no_group_by() -> None:
    """Gráfico de contagem do weKnow: dimensão SETOR e medida count(SETOR). Antes a medida
    ia parar no GROUP BY (ORA-00934)."""
    with pytest.raises(ValueError, match="repetido"):
        montar({"dimensions": ["setor"], "measures": [{"field": "setor", "aggregation": "count", "alias": "setor"}]})
    q = montar(
        {"dimensions": ["setor"], "measures": [{"field": "setor", "aggregation": "count", "alias": "setor_count"}]}
    )
    assert q.sql.count("COUNT(") == 1
    assert 'GROUP BY base."SETOR"\n' in q.sql
    assert q.colunas_originais == ["setor", "setor_count"]


def test_chave_longa_nao_vira_identificador_no_oracle() -> None:
    """Este Oracle limita identificador a 30 caracteres; chave do Studio vai até 80."""
    chave = "total_de_atendimentos_com_alta_no_periodo"
    q = montar({"measures": [{"field": "valor", "aggregation": "sum", "alias": chave}]})
    assert chave not in q.sql
    assert q.colunas_originais == [chave]


def test_filtros_viram_binds() -> None:
    q = montar(
        {"columns": ["setor"]},
        filtros=[
            {"field": "setor", "operator": "in", "value": ["A", "B"]},
            {"field": "valor", "operator": "gte", "value": 10},
            {"field": "chv", "operator": "eq", "value": None},
            {"field": "setor", "operator": "contains", "value": "uti"},
            {"field": "valor", "operator": "in", "value": []},
        ],
    )
    assert (
        'WHERE base."SETOR" IN (:wkf_1, :wkf_2) AND base."VALOR" >= :wkf_3 AND base."CHV" IS NULL '
        "AND UPPER(base.\"SETOR\") LIKE '%' || UPPER(:wkf_4) || '%' AND 1 = 0"
    ) in q.sql
    assert q.binds == {"EMPRESA": None, "wkf_1": "A", "wkf_2": "B", "wkf_3": 10, "wkf_4": "uti"}


@pytest.mark.parametrize(
    ("definicao", "filtros", "erro"),
    [
        ({"columns": ["nao_existe"]}, [], "Campo não disponível"),
        ({"dimensions": ["md_leitos"], "measures": [{"field": "valor", "aggregation": "sum"}]}, [], "dimensão"),
        ({"columns": ["setor"]}, [{"field": "md_leitos", "operator": "gte", "value": 1}], "agregado"),
        ({"measures": [{"field": "valor", "aggregation": "sum", "alias": 'x" FROM dual --'}]}, [], "inválido"),
        ({"columns": ["setor"]}, [{"field": "setor", "operator": "drop", "value": 1}], "Operador"),
    ],
)
def test_definicoes_invalidas_sao_recusadas(definicao: dict, filtros: list, erro: str) -> None:
    with pytest.raises(ValueError, match=erro):
        montar(definicao, filtros)


def test_sql_do_dataset_nao_pode_usar_prefixo_reservado() -> None:
    with pytest.raises(ValueError, match="wkf_"):
        montar_consulta("SELECT setor FROM t WHERE x = :wkf_0", CAMPOS, {"columns": ["setor"]}, [], {})


def test_agregacao_formula_so_vale_para_campo_que_ja_agrega() -> None:
    q = montar({"measures": [{"field": "md_leitos", "aggregation": "formula", "alias": "leitos"}]})
    assert 'SUM(base."__AUX0") AS "c0"' in q.sql
    with pytest.raises(ValueError, match="não agrega sozinho"):
        montar({"measures": [{"field": "valor", "aggregation": "formula", "alias": "v"}]})


def test_mediana_vira_median_no_oracle() -> None:
    q = montar(
        {"dimensions": ["setor"], "measures": [{"field": "valor", "aggregation": "median", "alias": "md"}]}
    )
    assert 'MEDIAN(base."VALOR") AS "c1"' in q.sql
    assert 'GROUP BY base."SETOR"' in q.sql
