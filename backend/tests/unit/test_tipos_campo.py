from dataclasses import dataclass
from types import SimpleNamespace

import pytest

from app.services import tipos_campo as tc


@pytest.mark.parametrize(
    ("nome", "tipo", "precisao", "escala", "esperado"),
    [
        # NUMBER sem precisão (coluna calculada / NUMBER sem tamanho): decimal.
        ("VL_TOTAL", "DB_TYPE_NUMBER", 0, -127, "decimal"),
        ("QT_CALC", "DB_TYPE_NUMBER", None, None, "decimal"),
        ("QT_CIRURGIAS", "DB_TYPE_NUMBER", 10, 0, "inteiro"),
        ("VL_FATURADO", "DB_TYPE_NUMBER", 12, 2, "decimal"),
        ("DT_CANCELAMENTO", "DB_TYPE_DATE", 0, 0, "data_hora"),
        ("DT_REGISTRO", "DB_TYPE_TIMESTAMP", 0, 6, "data_hora"),
        ("DS_CIRURGIA", "DB_TYPE_VARCHAR", 0, 0, "texto"),
        ("SG_UF", "DB_TYPE_CHAR", 0, 0, "texto"),
        ("DS_OBS_AVISO", "DB_TYPE_CLOB", 0, 0, "texto_longo"),
        ("FL", "DB_TYPE_BINARY_DOUBLE", 0, 0, "decimal"),
        # sem o prefixo DB_TYPE_ também funciona
        ("NUM", "NUMBER", 10, 0, "inteiro"),
    ],
)
def test_tipo_pelo_oracle(nome, tipo, precisao, escala, esperado) -> None:
    assert tc.detectar_tipo(nome, tipo, precisao, escala) == esperado


@pytest.mark.parametrize(
    ("nome", "tipo_oracle", "precisao", "escala", "esperado"),
    [
        ("CD_AVISO_CIRURGIA", "DB_TYPE_NUMBER", 10, 0, "identificador"),
        ("NR_ATENDIMENTO", "DB_TYPE_NUMBER", 0, -127, "identificador"),
        ("ID_PACIENTE", "DB_TYPE_NUMBER", 10, 0, "identificador"),
        ("ID", "DB_TYPE_NUMBER", 10, 0, "identificador"),
        ("cd_convenio", "DB_TYPE_VARCHAR", 0, 0, "identificador"),
        # IDADE não é identificador
        ("IDADE", "DB_TYPE_NUMBER", 3, 0, "inteiro"),
        # SN_ e TP_: dimensão de texto, mesmo sendo NUMBER
        ("SN_ATIVO", "DB_TYPE_CHAR", 0, 0, "texto"),
        ("TP_SITUACAO", "DB_TYPE_NUMBER", 1, 0, "texto"),
        # data com prefixo de código continua data
        ("CD_DATA", "DB_TYPE_DATE", 0, 0, "data_hora"),
    ],
)
def test_regras_de_nome(nome, tipo_oracle, precisao, escala, esperado) -> None:
    assert tc.detectar_tipo(nome, tipo_oracle, precisao, escala) == esperado


def test_tipo_legado_mantem_valores_antigos() -> None:
    assert {tc.tipo_legado(t) for t in tc.TIPOS} <= {"string", "integer", "number", "date", "datetime", "boolean"}
    assert tc.tipo_legado("data_hora") == "datetime"
    assert tc.tipo_legado("identificador") == "string"
    assert tc.tipo_legado("moeda") == "number"


def test_validar_agregacao() -> None:
    tc.validar_agregacao("decimal", "sum", "vl")
    tc.validar_agregacao(None, "sum", "antigo")  # sem tipo: não bloqueia
    tc.validar_agregacao("texto", "count_distinct", "ds")
    tc.validar_agregacao("data_hora", "max", "dt")
    for tipo in ("texto", "identificador", "data_hora", "booleano"):
        for agg in ("sum", "avg", "median"):
            with pytest.raises(ValueError):
                tc.validar_agregacao(tipo, agg, "x")


def test_semantica_de_campo_novo() -> None:
    assert tc.semantica_de_campo_novo("QT_X", "inteiro", "dimension") == "measure"
    assert tc.semantica_de_campo_novo("CD_X", "identificador", "measure") == "dimension"
    assert tc.semantica_de_campo_novo("TP_X", "texto", "measure") == "dimension"
    assert tc.semantica_de_campo_novo("DS_X", "texto", "dimension") == "dimension"


@dataclass
class _Tipo:
    name: str


def test_colunas_da_descricao() -> None:
    desc = [("VL", _Tipo("DB_TYPE_NUMBER"), 10, 22, 0, -127, True)]
    assert tc.colunas_da_descricao(desc) == [tc.ColunaOracle("VL", "DB_TYPE_NUMBER", 0, -127)]


def _campo(key, data_type="string", semantic="dimension", tipo=None, manual=False, formula=None, agg=None):
    return SimpleNamespace(key=key, label=key.upper(), data_type=data_type, semantic_type=semantic,
                           default_aggregation=agg, formula=formula, derived_from=None,
                           tipo=tipo, tipo_manual=manual)


def test_planejar_e_aplicar_respeita_manual_e_nao_mexe_em_rotulo() -> None:
    campos = [
        _campo("dt_cancelamento"),                                     # string -> data_hora
        _campo("cd_aviso", "integer", "measure", agg="sum"),           # -> identificador/dimension
        _campo("vl_total", "number", "measure", tipo="decimal"),       # sem mudança
        _campo("ds_manual", "date", tipo="data", manual=True),         # manual: fica
        _campo("calc", "number", formula="aggSum(X)"),                 # calculado
        _campo("sumiu"),                                               # não veio do Oracle
    ]
    colunas = [
        tc.ColunaOracle("DT_CANCELAMENTO", "DB_TYPE_DATE", 0, 0),
        tc.ColunaOracle("CD_AVISO", "DB_TYPE_NUMBER", 10, 0),
        tc.ColunaOracle("VL_TOTAL", "DB_TYPE_NUMBER", 0, -127),
        tc.ColunaOracle("DS_MANUAL", "DB_TYPE_VARCHAR", 0, 0),
    ]
    plano = {p.key: p for p in tc.planejar(campos, colunas)}
    assert plano["dt_cancelamento"].tipo_novo == "data_hora" and plano["dt_cancelamento"].muda
    assert plano["cd_aviso"].tipo_novo == "identificador" and plano["cd_aviso"].semantic_type_novo == "dimension"
    assert not plano["vl_total"].muda
    assert plano["ds_manual"].situacao == "manual" and not plano["ds_manual"].muda
    assert plano["calc"].situacao == "calculado"
    assert plano["sumiu"].situacao == "sem_coluna"
    assert plano["dt_cancelamento"].tipo_oracle == "DATE"

    alterados = tc.aplicar(campos, list(plano.values()))
    assert alterados == 2
    dt, cd, _, manual, *_ = campos
    assert (dt.tipo, dt.data_type, dt.label) == ("data_hora", "datetime", "DT_CANCELAMENTO")
    assert (cd.tipo, cd.data_type, cd.semantic_type, cd.default_aggregation) == ("identificador", "string", "dimension", "count")
    assert (manual.tipo, manual.data_type) == ("data", "date")
