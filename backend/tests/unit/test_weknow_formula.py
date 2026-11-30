import json
from pathlib import Path

import pytest

from app.services.weknow_formula import FormulaNaoSuportada, parte_de_data, traduzir

FIXTURE = Path(__file__).parent.parent / "fixtures" / "weknow_formulas.json"
COLUNAS = {
    "VALOR": "number",
    "QT_PAC_DIA": "number",
    "QT_LEITO_INST": "number",
    "CHV": "string",
    "CONTA": "integer",
    "DT_ALTA": "datetime",
    "TP_COMPLEXIDADE": "string",
    "QT_AIH": "number",
    "NM_COR": "string",
    "TEMP_ESPERA": "number",
}


def sql(formula: str, **outros: str) -> str:
    return traduzir("F", COLUNAS, {"F": formula, **outros}).sql


def test_agregadores_sem_diferenciar_caixa_e_com_aspas_simples() -> None:
    assert sql('aggSum("VALOR")') == 'SUM(base."VALOR")'
    assert sql('AGGSUM("VALOR")') == 'SUM(base."VALOR")'
    assert sql("aggCnt('CONTA')") == 'COUNT(base."CONTA")'
    assert sql('AggDCnt("CONTA")') == 'COUNT(DISTINCT base."CONTA")'
    assert (
        sql('aggDCnt("CONTA";"CHV")')
        == 'COUNT(DISTINCT base."CONTA" || \'|\' || base."CHV")'
    )
    assert sql('median("VALOR")') == 'MEDIAN(base."VALOR")'


def test_getvar_expande_outro_calculado_e_div_protege_zero() -> None:
    t = traduzir(
        "MD_OCUP",
        COLUNAS,
        {
            "MD_PAC_DIA": 'aggSum("QT_PAC_DIA")',
            "MD_LEITO": 'aggSum("QT_LEITO_INST")',
            "MD_OCUP": 'div(getVar("MD_PAC_DIA"),_GetVar("MD_LEITO"))*100',
        },
    )
    assert (
        t.sql == '(SUM(base."QT_PAC_DIA")) / NULLIF(SUM(base."QT_LEITO_INST"), 0) * 100'
    )
    assert t.agregada


def test_toda_divisao_e_segura_como_no_weknow() -> None:
    assert (
        sql('aggSum("VALOR")/aggCnt("CONTA")')
        == 'SUM(base."VALOR") / NULLIF(COUNT(base."CONTA"), 0)'
    )


def test_aggdsum_vira_coluna_auxiliar_por_chave() -> None:
    t = traduzir("F", COLUNAS, {"F": 'aggDSum("QT_LEITO_INST";"CHV")'})
    assert t.sql == 'SUM(base."__AUX0")'
    assert [(a.valor, a.chave) for a in t.auxiliares] == [
        ('base."QT_LEITO_INST"', 'base."CHV"')
    ]


def test_if_e_case_com_ponto_e_virgula_e_texto_literal() -> None:
    assert (
        sql('If(GetVar("TP_COMPLEXIDADE")="Alta Complexidade";GetVar("QT_AIH");0)')
        == 'CASE WHEN base."TP_COMPLEXIDADE" = \'Alta Complexidade\' THEN base."QT_AIH" ELSE 0 END'
    )
    assert (
        sql('case(aggSum("VALOR")=0,0,aggSum("QT_AIH")/aggSum("VALOR"))')
        == 'CASE WHEN SUM(base."VALOR") = 0 THEN 0 ELSE SUM(base."QT_AIH") / NULLIF(SUM(base."VALOR"), 0) END'
    )


def test_coluna_solta_ao_lado_de_agregado_e_agregada_implicitamente() -> None:
    t = traduzir(
        "F", COLUNAS, {"F": '("MD_QT")-("DT_ALTA")', "MD_QT": 'aggCnt("CONTA")'}
    )
    assert t.sql == '(COUNT(base."CONTA")) - (COUNT(base."DT_ALTA"))'
    assert t.implicita
    t = traduzir(
        "F",
        COLUNAS,
        {"F": 'getVar("MD_QT")+getVar("QT_AIH")', "MD_QT": 'aggCnt("CONTA")'},
    )
    assert t.sql == 'COUNT(base."CONTA") + SUM(base."QT_AIH")'


def test_data_comparada_com_numero_vira_serial_do_weknow() -> None:
    assert sql('if(getVar("DT_ALTA")>0,1,0)') == (
        "CASE WHEN (base.\"DT_ALTA\" - DATE '1899-12-30') > 0 THEN 1 ELSE 0 END"
    )


def test_sql_direto_com_percentual_e_colunas_soltas() -> None:
    assert sql("MEDIAN(%TEMP_ESPERA%)") == 'MEDIAN ( base."TEMP_ESPERA" )'
    assert sql(
        "AVG(CASE WHEN NM_COR NOT IN ('VERMELHO','LARANJA') THEN TEMP_ESPERA/60 END)"
    ) == (
        "AVG ( CASE WHEN base.\"NM_COR\" NOT IN ( 'VERMELHO' , 'LARANJA' ) THEN base.\"TEMP_ESPERA\" / 60 END )"
    )


def test_comentarios_sao_ignorados() -> None:
    assert (
        sql('// antiga: aggCnt("CONTA")\naggSum("VALOR") /* soma */')
        == 'SUM(base."VALOR")'
    )


def test_partes_de_data_derivadas_e_por_rotulo() -> None:
    derivadas = {"DT_ALTA_yearMonth": ("DT_ALTA", 33)}
    t = traduzir("F", COLUNAS, {"F": 'aggDCnt("DT_ALTA_yearMonth")'}, derivadas)
    assert t.sql == "COUNT(DISTINCT TO_CHAR(base.\"DT_ALTA\", 'YYYY-MM'))"
    assert (
        sql('aggMax("DT_ALTA.Minuto (da hora)")')
        == "MAX(TO_NUMBER(TO_CHAR(base.\"DT_ALTA\", 'MI')))"
    )
    assert parte_de_data("x", 10) == "(TRUNC(x) - TRUNC(x, 'IW') + 1)"


@pytest.mark.parametrize(
    ("formula", "motivo"),
    [
        ('aggSum("NAO_EXISTE")', "campo inexistente"),
        ('("MD")/("CD_DIGITADO_ERRADO")*100', "campo inexistente"),
        ("SELECT COUNT(*) FROM AVISO_CIRURGIA", "SELECT"),
        ("if SAIDAS == 0:\n    return None", "caractere inesperado"),
        ('aggSum("VALOR") > 0', "comparação"),
        ("DROP_TABLE(VALOR)", "identificador desconhecido"),
        ('getVar("F")', "circular"),
    ],
)
def test_formulas_invalidas_viram_nao_suportada(formula: str, motivo: str) -> None:
    with pytest.raises(FormulaNaoSuportada, match=motivo):
        traduzir("F", COLUNAS, {"F": formula, "MD": 'aggCnt("CONTA")'})


def test_formulas_reais_do_export() -> None:
    """411 fórmulas de 87 metadados do export real. As que não traduzem estão quebradas na
    origem (campo que não existe no SQL, subconsulta SELECT, código Python colado…)."""
    metadados = json.loads(FIXTURE.read_text(encoding="utf-8"))
    total = traduzidas = 0
    for m in metadados:
        derivadas = {k: (p, t) for k, (p, t) in m["derivadas"].items()}
        for nome in m["calculados"]:
            total += 1
            try:
                traduzir(nome, m["colunas"], m["calculados"], derivadas)
                traduzidas += 1
            except FormulaNaoSuportada:
                pass
    assert total == 411
    assert traduzidas >= 377
