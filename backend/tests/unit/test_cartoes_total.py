"""Cartão com Eixo: total geral na mesma consulta (GROUPING SETS) e filtro de data
"até" o dia inteiro. Só monta o SQL — nada é executado."""

from dataclasses import dataclass

from app.services.sql_agregado import COLUNA_TOTAL, montar_consulta


@dataclass
class Campo:
    key: str
    data_type: str = "string"
    formula: str | None = None
    derived_from: str | None = None
    date_part: int | None = None


CAMPOS = [Campo("ds_cen_cir"), Campo("cd_aviso_cirurgia"), Campo("dt_realizacao", "datetime")]
DEFINICAO = {
    "dimensions": ["ds_cen_cir"],
    "measures": [{"field": "cd_aviso_cirurgia", "aggregation": "count_distinct", "alias": "qtd"}],
}


def test_sem_total_continua_group_by_simples():
    consulta = montar_consulta("SELECT * FROM t", CAMPOS, DEFINICAO, [], {})
    assert "GROUP BY base.\"DS_CEN_CIR\"" in consulta.sql
    assert "GROUPING" not in consulta.sql
    assert consulta.com_total is False


def test_total_na_mesma_consulta_com_grouping_sets():
    consulta = montar_consulta("SELECT * FROM t", CAMPOS, DEFINICAO, [], {}, incluir_total=True)
    assert consulta.com_total is True
    assert 'GROUP BY GROUPING SETS ((base."DS_CEN_CIR"), ())' in consulta.sql
    assert f'GROUPING_ID(base."DS_CEN_CIR") AS "{COLUNA_TOTAL}"' in consulta.sql
    assert f'ORDER BY "{COLUNA_TOTAL}" DESC' in consulta.sql
    assert consulta.sql.lstrip().upper().startswith("SELECT")
    assert consulta.colunas_originais == ["ds_cen_cir", "qtd"]


def test_total_sem_dimensao_nao_muda_nada():
    definicao = {"dimensions": [], "measures": [{"field": "*", "aggregation": "count"}]}
    consulta = montar_consulta("SELECT * FROM t", CAMPOS, definicao, [], {}, incluir_total=True)
    assert consulta.com_total is False
    assert "GROUP BY" not in consulta.sql


def test_filtro_de_data_ate_inclui_o_dia_inteiro():
    filtros = [
        {"field": "dt_realizacao", "operator": "gte", "value": "2026-04-01"},
        {"field": "dt_realizacao", "operator": "lte", "value": "2026-10-19"},
    ]
    consulta = montar_consulta("SELECT * FROM t", CAMPOS, DEFINICAO, filtros, {})
    assert 'base."DT_REALIZACAO" >= :wkf_0' in consulta.sql
    assert 'base."DT_REALIZACAO" < :wkf_1 + 1' in consulta.sql
    assert "TO_DATE" not in consulta.sql
    assert consulta.binds == {"wkf_0": "2026-04-01", "wkf_1": "2026-10-19"}


def test_filtro_de_texto_continua_igual():
    filtros = [{"field": "ds_cen_cir", "operator": "lte", "value": "2026-10-19"}]
    consulta = montar_consulta("SELECT * FROM t", CAMPOS, DEFINICAO, filtros, {})
    assert 'base."DS_CEN_CIR" <= :wkf_0' in consulta.sql
