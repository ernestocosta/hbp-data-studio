"""Campos calculados com agregação em fontes de outras conexões (formula_python)."""

from types import SimpleNamespace

import pytest

from app.services import formula_python as fp

COLUNAS = ["tipo_linha", "dt_referencia", "atestado_medico", "dias_taxa", "denominador", "chapa_medico", "func_ativos"]

LINHAS = [
    {"tipo_linha": "ATESTADO", "dt_referencia": "2026-10-01", "atestado_medico": 1, "dias_taxa": 2, "denominador": 0, "chapa_medico": "A", "func_ativos": 0},
    {"tipo_linha": "ATESTADO", "dt_referencia": "2026-10-01", "atestado_medico": 1, "dias_taxa": 1, "denominador": 0, "chapa_medico": "A", "func_ativos": 0},
    {"tipo_linha": "ATESTADO", "dt_referencia": "2026-10-02", "atestado_medico": 0, "dias_taxa": 0, "denominador": 0, "chapa_medico": None, "func_ativos": 0},
    {"tipo_linha": "QUADRO", "dt_referencia": "2026-10-01", "atestado_medico": 0, "dias_taxa": 0, "denominador": 100, "chapa_medico": None, "func_ativos": 100},
    {"tipo_linha": "QUADRO", "dt_referencia": "2026-10-02", "atestado_medico": 0, "dias_taxa": 0, "denominador": 100, "chapa_medico": None, "func_ativos": 100},
    {"tipo_linha": "QUADRO", "dt_referencia": "2026-10-03", "atestado_medico": 0, "dias_taxa": 0, "denominador": 100, "chapa_medico": None, "func_ativos": 90},
]


def avaliar(formula: str, linhas=LINHAS):
    return fp.compilar(formula, COLUNAS)(linhas)


def test_taxa_soma_antes_de_dividir():
    assert avaliar("SUM(DIAS_TAXA) * 100.0 / NULLIF(SUM(DENOMINADOR), 0)") == pytest.approx(1.0)


def test_duracao_media_e_media_por_dia():
    assert avaliar("SUM(DIAS_TAXA) * 1.0 / NULLIF(SUM(ATESTADO_MEDICO), 0)") == pytest.approx(1.5)
    assert avaliar("SUM(ATESTADO_MEDICO) * 1.0 / NULLIF(COUNT(DISTINCT DT_REFERENCIA), 0)") == pytest.approx(2 / 3)


def test_contagem_distinta_ignora_nulo_e_max():
    assert avaliar("COUNT(DISTINCT CHAPA_MEDICO)") == 1
    assert avaliar("MAX(FUNC_ATIVOS)") == 100
    assert avaliar("COUNT(*)") == 6
    assert avaliar("COUNT(CHAPA_MEDICO)") == 2


def test_divisao_por_zero_e_grupo_vazio_viram_nulo():
    assert avaliar("SUM(DIAS_TAXA) / NULLIF(SUM(DENOMINADOR), 0)", LINHAS[:3]) is None
    assert avaliar("SUM(DIAS_TAXA) / SUM(DENOMINADOR)", LINHAS[:3]) is None
    assert avaliar("SUM(DIAS_TAXA)", []) is None
    assert avaliar("COUNT(DISTINCT CHAPA_MEDICO)", []) == 0


def test_estilos_weknow_e_percentual():
    assert avaliar('div(aggSum("DIAS_TAXA"), aggSum("ATESTADO_MEDICO"))') == pytest.approx(1.5)
    assert avaliar("aggCountDistinct(%CHAPA_MEDICO%)") == 1
    assert avaliar("ROUND(SUM(DIAS_TAXA) * 100.0 / SUM(DENOMINADOR), 2)") == 1.0
    assert avaliar("COALESCE(SUM(DIAS_TAXA) / NULLIF(0, 0), -1)") == -1


def test_expressao_por_linha_dentro_da_agregacao():
    assert avaliar("SUM(DIAS_TAXA * 2 + 1)") == 12


def test_campo_calculado_referencia_outro():
    campos = [SimpleNamespace(key=c, formula=None, derived_from=None) for c in COLUNAS] + [
        SimpleNamespace(key="dias", formula="SUM(DIAS_TAXA)", derived_from=None),
        SimpleNamespace(key="media", formula="DIAS / NULLIF(SUM(ATESTADO_MEDICO), 0)", derived_from=None),
    ]
    avaliadores = fp.compilar_campos(campos)
    assert avaliadores["media"](LINHAS) == pytest.approx(1.5)


@pytest.mark.parametrize(
    "formula",
    ["DIAS_TAXA / 2", "SUM(SUM(DIAS_TAXA))", "SUM(NAO_EXISTE)", "CASE WHEN 1 THEN 2 END", "SUM(DIAS_TAXA", "SUM(DIAS_TAXA)) "],
)
def test_formula_nao_suportada_explica(formula):
    with pytest.raises(fp.FormulaNaoSuportada):
        avaliar(formula)
