"""Fonte de outra conexão: teto de linhas, cache por fonte e campos calculados agregados."""

from types import SimpleNamespace

import pytest

from app.services import fontes_externas as fe
from app.services import indicator_service as svc


def _fonte(**extra):
    base = {"id": 991, "connection_id": 7, "name": "Teste", "sql_text": "SELECT 1 AS A", "cache_seconds": None}
    base.update(extra)
    return SimpleNamespace(**base)


@pytest.fixture(autouse=True)
def _limpa_cache():
    fe._cache.clear()
    yield
    fe._cache.clear()


def test_teto_de_linhas_da_erro_explicito(monkeypatch):
    monkeypatch.setattr(fe, "max_linhas", lambda: 3)
    pedidos = []

    def executar(connection_id, sql, limite):
        pedidos.append(limite)
        return ["A"], [(i,) for i in range(limite)]

    monkeypatch.setattr(fe, "executar", executar)
    with pytest.raises(ValueError, match="mais de 3 linhas"):
        fe.linhas_do_dataset(_fonte())
    assert pedidos == [4]


def test_dentro_do_teto_traz_tudo(monkeypatch):
    monkeypatch.setattr(fe, "max_linhas", lambda: 3)
    monkeypatch.setattr(fe, "executar", lambda c, s, l: (["A"], [(1,), (2,), (3,)]))
    assert [linha["a"] for linha in fe.linhas_do_dataset(_fonte())] == [1, 2, 3]


def test_cache_por_fonte(monkeypatch):
    chamadas = []

    def executar(connection_id, sql, limite):
        chamadas.append(1)
        return ["A"], [(1,)]

    monkeypatch.setattr(fe, "executar", executar)
    fonte = _fonte(cache_seconds=3600)
    fe.linhas_do_dataset(fonte)
    fe.linhas_do_dataset(fonte)
    assert len(chamadas) == 1
    sem_cache = _fonte(id=992, cache_seconds=0)
    fe.linhas_do_dataset(sem_cache)
    fe.linhas_do_dataset(sem_cache)
    assert len(chamadas) == 3


def test_cache_segundos_padrao_e_teto():
    assert fe.cache_segundos(_fonte()) == fe.CACHE_SEGUNDOS
    assert fe.cache_segundos(_fonte(cache_seconds=3600)) == 3600
    assert fe.cache_segundos(_fonte(cache_seconds=10**9)) == fe.CACHE_MAX_SEGUNDOS


def _campo(key, formula=None):
    return SimpleNamespace(key=key, formula=formula, derived_from=None)


LINHAS = [
    {"setor": "UTI", "tipo_linha": "ATESTADO", "atestado_medico": 1, "dias_taxa": 3, "denominador": 0},
    {"setor": "UTI", "tipo_linha": "QUADRO", "atestado_medico": 0, "dias_taxa": 0, "denominador": 100},
    {"setor": "CC", "tipo_linha": "ATESTADO", "atestado_medico": 1, "dias_taxa": 1, "denominador": 0},
    {"setor": "CC", "tipo_linha": "QUADRO", "atestado_medico": 0, "dias_taxa": 0, "denominador": 50},
]


def test_build_rows_avalia_formula_por_grupo_somando_antes():
    fonte = SimpleNamespace(
        fields=[
            _campo("setor"),
            _campo("tipo_linha"),
            _campo("atestado_medico"),
            _campo("dias_taxa"),
            _campo("denominador"),
            _campo("taxa", "SUM(DIAS_TAXA) * 100.0 / NULLIF(SUM(DENOMINADOR), 0)"),
        ]
    )
    formulas = svc._formulas_externas(fonte)
    definicao = {"dimensions": ["setor"], "measures": [{"field": "taxa", "aggregation": "sum"}]}
    linhas = {r["setor"]: r for r in svc._build_rows(LINHAS, definicao, formulas)}
    assert linhas["UTI"]["sum_taxa"] == pytest.approx(3.0)
    assert linhas["CC"]["sum_taxa"] == pytest.approx(2.0)
    total = svc._build_rows(LINHAS, {**definicao, "dimensions": []}, formulas)[0]
    assert total["sum_taxa"] == pytest.approx(4 * 100 / 150)


def test_formula_nao_suportada_vira_erro_legivel():
    fonte = SimpleNamespace(fields=[_campo("a"), _campo("ruim", "A / 2")])
    with pytest.raises(ValueError, match="ruim"):
        svc._formulas_externas(fonte)


def test_ordenacao_por_varios_campos_com_vazio_no_fim():
    linhas = [
        {"n": "a", "at": 2, "dias": 1},
        {"n": "b", "at": 3, "dias": 1},
        {"n": "c", "at": 2, "dias": 5},
        {"n": "d", "at": None, "dias": 9},
    ]
    svc._ordenar_linhas(linhas, svc._criterios_de_ordem([{"field": "at", "direction": "desc"}, {"field": "dias", "direction": "desc"}]))
    assert [linha["n"] for linha in linhas] == ["b", "c", "a", "d"]
    assert svc._criterios_de_ordem({"field": "at"}) == [{"field": "at"}]
    assert svc._criterios_de_ordem(None) == []


def test_rotulo_proprio_por_coluna_na_lista():
    campos = [
        SimpleNamespace(key="dt_referencia", label="Data de início", data_type="date", tipo="data", is_visible=True, is_filterable=True),
        SimpleNamespace(key="setor", label="Setor", data_type="string", tipo="texto", is_visible=True, is_filterable=True),
    ]
    fonte = SimpleNamespace(fields=campos)
    definicao = {"columns": ["dt_referencia", "setor"], "rotulos": {"dt_referencia": "Início"}}
    svc.validate_definition(fonte, definicao)
    assert [c.label for c in svc._columns(fonte, definicao)] == ["Início", "Setor"]
    with pytest.raises(ValueError, match="Rótulo inválido"):
        svc.validate_definition(fonte, {"columns": ["setor"], "rotulos": {"nao_existe": "X"}})
