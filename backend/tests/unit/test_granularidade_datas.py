"""Hierarquia de data no Eixo (TRUNC no Oracle), contagem de categorias e top N pela
medida — base do "Outros" certo. Só monta o SQL; não fala com o Oracle."""

from dataclasses import dataclass

import pytest

from app.services.sql_agregado import COLUNA_GRUPOS, COLUNA_RANK, montar_consulta


@dataclass
class Campo:
    key: str
    data_type: str
    formula: str | None = None
    derived_from: str | None = None
    date_part: int | None = None
    tipo: str | None = None


CAMPOS = [
    Campo("ds_cen_cir", "string"),
    Campo("cd_cen_cir", "integer"),
    Campo("dt_realizacao", "datetime"),
]
SQL = "SELECT ds_cen_cir, cd_cen_cir, dt_realizacao FROM cirurgias"
CONTAGEM = {"field": "cd_cen_cir", "aggregation": "count", "alias": "qtd"}


def montar(definicao: dict, **kwargs):
    return montar_consulta(SQL, CAMPOS, definicao, [], {}, **kwargs)


def por_data(grao: str) -> dict:
    return {
        "dimensions": ["dt_realizacao"],
        "measures": [CONTAGEM],
        "date_grain": {"dt_realizacao": grao},
    }


@pytest.mark.parametrize(
    ("grao", "mascara"),
    [
        ("year", "YYYY"),
        ("quarter", "Q"),
        ("month", "MM"),
        ("week", "IW"),
        ("day", "DD"),
        ("hour", "HH24"),
    ],
)
def test_data_no_eixo_agrupa_pelo_periodo_no_select_no_group_by_e_na_ordem(grao, mascara) -> None:
    q = montar(por_data(grao))
    expr = f"TRUNC(base.\"DT_REALIZACAO\", '{mascara}')"
    assert f'{expr} AS "c0"' in q.sql
    assert f"GROUP BY {expr}" in q.sql
    assert f"ORDER BY {expr}" in q.sql
    assert q.granularidades == {"dt_realizacao": grao}


def test_drill_da_previa_sobrepoe_a_granularidade_salva() -> None:
    q = montar(por_data("month"), granularidades={"dt_realizacao": "year"})
    assert "'YYYY'" in q.sql
    assert "'MM'" not in q.sql
    assert q.granularidades == {"dt_realizacao": "year"}


def test_granularidade_fora_da_lista_fechada_e_recusada() -> None:
    with pytest.raises(ValueError, match="Granularidade"):
        montar(por_data("MM') FROM dual --"))
    with pytest.raises(ValueError, match="Granularidade"):
        montar(por_data("month"), granularidades={"dt_realizacao": "mes"})


def test_granularidade_em_campo_que_nao_e_data_e_ignorada() -> None:
    q = montar(
        {"dimensions": ["ds_cen_cir"], "measures": [CONTAGEM], "date_grain": {"ds_cen_cir": "month"}}
    )
    assert "TRUNC" not in q.sql
    assert q.granularidades == {}


def test_campo_data_hora_no_eixo_sem_nivel_usa_mes_e_nao_agrupa_pelo_valor_cru() -> None:
    # Visual salvo antes da hierarquia (sem "date_grain"): Mês por padrão.
    campos = [Campo("cd_aviso_cirurgia", "string", tipo="identificador"), Campo("dt_realizacao", "datetime", tipo="data_hora")]
    definicao = {
        "dimensions": ["dt_realizacao"],
        "measures": [{"field": "cd_aviso_cirurgia", "aggregation": "count_distinct", "alias": "qtd"}],
    }
    q = montar_consulta(SQL, campos, definicao, [], {})
    expr = "TRUNC(base.\"DT_REALIZACAO\", 'MM')"
    assert f'{expr} AS "c0"' in q.sql
    assert f"GROUP BY {expr}" in q.sql
    assert f"ORDER BY {expr}" in q.sql
    assert 'GROUP BY base."DT_REALIZACAO"' not in q.sql
    assert 'base."DT_REALIZACAO" AS "c0"' not in q.sql
    assert q.granularidades == {"dt_realizacao": "month"}


def test_tipo_do_metadado_vale_mais_que_o_data_type_antigo() -> None:
    # Tipo novo "data_hora" com data_type antigo "string": continua sendo data.
    campos = [Campo("dt_texto", "string", tipo="data_hora"), Campo("qtd", "number")]
    definicao = {"dimensions": ["dt_texto"], "measures": [{"field": "qtd", "aggregation": "sum"}]}
    assert "TRUNC(base.\"DT_TEXTO\", 'MM')" in montar_consulta(SQL, campos, definicao, [], {}).sql
    # Tipo novo "texto" com data_type "datetime": é texto, agrupa pelo valor.
    campos = [Campo("dt_texto", "datetime", tipo="texto"), Campo("qtd", "number")]
    assert "TRUNC" not in montar_consulta(SQL, campos, definicao, [], {}).sql


def test_contagem_de_categorias_antes_do_corte() -> None:
    q = montar({"dimensions": ["ds_cen_cir"], "measures": [CONTAGEM]}, contar_grupos=True)
    assert f'COUNT(*) OVER () AS "{COLUNA_GRUPOS}"' in q.sql
    assert q.com_contagem
    assert not montar({"measures": [CONTAGEM]}, contar_grupos=True).com_contagem


def test_top_n_pela_medida_com_total_e_na_ordem_do_eixo() -> None:
    q = montar(
        {"dimensions": ["ds_cen_cir"], "measures": [CONTAGEM]},
        ordem_medida="desc",
        limite=5,
        incluir_total=True,
    )
    assert (
        'ROW_NUMBER() OVER (ORDER BY GROUPING_ID(base."DS_CEN_CIR") DESC, '
        f'COUNT(base."CD_CEN_CIR") DESC NULLS LAST) AS "{COLUNA_RANK}"'
    ) in q.sql
    assert f'WHERE "{COLUNA_RANK}" <= 6' in q.sql
    assert q.sql.endswith('ORDER BY "tg" DESC, "c0"')
    assert "FETCH FIRST" not in q.sql


def test_com_data_no_eixo_e_ordem_automatica_sem_limite_traz_todos_os_periodos() -> None:
    q = montar(por_data("month"), ordem_medida="auto")
    assert f'"{COLUNA_RANK}"' not in q.sql
    assert "FETCH FIRST 1000 ROWS ONLY" in montar(por_data("month"), ordem_medida="auto", limite=1000).sql
    assert "ORDER BY TRUNC(base.\"DT_REALIZACAO\", 'MM')" in q.sql


# ---------------------------------------------------------------------------
# Limite de itens (como o -1 do weKnow): corte no Oracle, nunca acrescenta itens.

from datetime import date  # noqa: E402

from app.services.sql_agregado import (  # noqa: E402
    intervalo_relativo,
    normalizar_limite_itens,
)

PROIBIDAS = ("INSERT", "UPDATE", "DELETE", "MERGE", "DROP", "ALTER", "CREATE", "TRUNCATE", "GRANT")


def somente_select(sql: str) -> None:
    assert sql.lstrip().upper().startswith("SELECT")
    palavras = set(sql.upper().replace("(", " ").replace(")", " ").replace(",", " ").split())
    assert not palavras & set(PROIBIDAS)


def test_limite_com_data_mantem_os_n_periodos_mais_recentes_em_ordem_cronologica() -> None:
    q = montar(por_data("month"), ordem_medida="auto", limite_itens=5, limite=1000)
    expr = "TRUNC(base.\"DT_REALIZACAO\", 'MM')"
    assert f'DENSE_RANK() OVER (ORDER BY {expr} DESC NULLS LAST) AS "{COLUNA_RANK}"' in q.sql
    assert f'WHERE "{COLUNA_RANK}" <= 5' in q.sql
    # Devolve do mais antigo ao mais recente (jun..out), nunca mais do que 5.
    assert q.sql.endswith('ORDER BY "c0"')
    assert "FETCH FIRST" not in q.sql
    somente_select(q.sql)


def test_limite_com_data_e_ordem_por_valor_mantem_os_n_de_maior_valor() -> None:
    q = montar(por_data("month"), ordem_medida="desc", limite_itens=5)
    assert f'ROW_NUMBER() OVER (ORDER BY COUNT(base."CD_CEN_CIR") DESC NULLS LAST) AS "{COLUNA_RANK}"' in q.sql
    assert f'WHERE "{COLUNA_RANK}" <= 5' in q.sql


def test_limite_no_eixo_de_texto_mantem_os_n_de_maior_valor_com_total_para_o_outros() -> None:
    q = montar(
        {"dimensions": ["ds_cen_cir"], "measures": [CONTAGEM]},
        ordem_medida="auto",
        limite_itens=3,
        incluir_total=True,
        contar_grupos=True,
    )
    assert "GROUPING SETS" in q.sql
    assert 'COUNT(base."CD_CEN_CIR") DESC NULLS LAST) AS "rk"' in q.sql
    # 3 categorias + a linha de total geral (base do "Outros" = total − exibidas).
    assert f'WHERE "{COLUNA_RANK}" <= 4' in q.sql
    somente_select(q.sql)


def test_sem_limite_menos_um_e_zero_sao_sem_limite() -> None:
    assert normalizar_limite_itens(-1) is None
    assert normalizar_limite_itens(0) is None
    assert normalizar_limite_itens(None) is None
    assert normalizar_limite_itens(5) == 5
    for invalido in (-2, 501, "5", 2.5, True):
        with pytest.raises(ValueError):
            normalizar_limite_itens(invalido)
    q = montar(por_data("month"), ordem_medida="auto", limite_itens=-1, limite=1000)
    assert f'"{COLUNA_RANK}"' not in q.sql


# ---------------------------------------------------------------------------
# Período relativo ("Data relativa" do Power BI): calculado no Oracle a partir de SYSDATE.


def relativo(n: int, unidade: str, incluir: bool = True) -> dict:
    return {"field": "dt_realizacao", "operator": "relative", "value": {"n": n, "unidade": unidade, "incluir_atual": incluir}}


def test_periodo_relativo_vira_sysdate_com_binds() -> None:
    q = montar_consulta(SQL, CAMPOS, por_data("month"), [relativo(6, "month")], {})
    assert (
        "(base.\"DT_REALIZACAO\" >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), :wkf_0) "
        "AND base.\"DT_REALIZACAO\" < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), :wkf_1))"
    ) in q.sql
    assert q.binds == {"wkf_0": -5, "wkf_1": 1}
    somente_select(q.sql)
    dias = montar_consulta(SQL, CAMPOS, por_data("day"), [relativo(7, "day")], {})
    assert "(TRUNC(SYSDATE, 'DD') + :wkf_0)" in dias.sql
    assert dias.binds == {"wkf_0": -6, "wkf_1": 1}
    passado = montar_consulta(SQL, CAMPOS, por_data("month"), [relativo(1, "month", False)], {})
    assert passado.binds == {"wkf_0": -1, "wkf_1": 0}


def test_periodo_relativo_recusa_unidade_fora_da_lista_e_campo_que_nao_e_data() -> None:
    with pytest.raises(ValueError):
        montar_consulta(SQL, CAMPOS, por_data("month"), [relativo(6, "MM') --")], {})
    with pytest.raises(ValueError):
        montar_consulta(SQL, CAMPOS, por_data("month"), [relativo(0, "month")], {})
    with pytest.raises(ValueError, match="data"):
        montar_consulta(
            SQL, CAMPOS, por_data("month"), [{"field": "ds_cen_cir", "operator": "relative", "value": {"n": 1, "unidade": "month"}}], {}
        )


def test_intervalo_relativo_em_python_igual_ao_do_oracle() -> None:
    hoje = date(2026, 10, 21)
    assert intervalo_relativo({"n": 6, "unidade": "month", "incluir_atual": True}, hoje) == (date(2026, 5, 1), date(2026, 11, 1))
    assert intervalo_relativo({"n": 1, "unidade": "month", "incluir_atual": False}, hoje) == (date(2026, 9, 1), date(2026, 10, 1))
    assert intervalo_relativo({"n": 7, "unidade": "day", "incluir_atual": True}, hoje) == (date(2026, 10, 15), date(2026, 10, 22))
    assert intervalo_relativo({"n": 1, "unidade": "year", "incluir_atual": False}, hoje) == (date(2025, 1, 1), date(2026, 1, 1))
    assert intervalo_relativo({"n": 1, "unidade": "quarter", "incluir_atual": True}, hoje) == (date(2026, 10, 1), date(2027, 1, 1))
    assert intervalo_relativo({"n": 2, "unidade": "week", "incluir_atual": True}, hoje) == (date(2026, 10, 12), date(2026, 10, 26))
