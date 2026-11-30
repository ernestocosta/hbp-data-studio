from datetime import date
from types import SimpleNamespace

import pytest

from app.services import filtros_painel as fp
from app.services.sql_agregado import _filtro, validar_top


def _campo(key, tipo="texto", filtravel=True):
    return SimpleNamespace(key=key, tipo=tipo, data_type="date" if tipo in ("data", "data_hora") else "string", is_filterable=filtravel)


def _fonte(ident, *campos):
    return SimpleNamespace(id=ident, fields=list(campos))


CIRURGIAS = _fonte(
    7,
    _campo("DT_REALIZACAO", "data"),
    _campo("NM_CONVENIO"),
    _campo("DS_CIRURGIA"),
    _campo("SITUACAO"),
    _campo("CD_AVISO", "identificador"),
)


def _config():
    return fp.normalizar_config(
        {
            "permitir_extras": False,
            "barra": ["dt", "conv", "cir"],
            "itens": [
                {"id": "dt", "nivel": "painel", "dataset": "7", "campo": "DT_REALIZACAO", "tipo": "data", "visivel": True,
                 "padrao": {"modo": "relativo", "relativo": {"n": 1, "unidade": "year", "incluir_atual": True}}},
                {"id": "conv", "nivel": "painel", "dataset": "7", "campo": "NM_CONVENIO", "tipo": "lista", "visivel": True, "padrao": {"valores": []}},
                {"id": "cir", "nivel": "painel", "dataset": "7", "campo": "DS_CIRURGIA", "tipo": "lista", "visivel": True, "travado": True, "padrao": {"valores": []}},
                {"id": "sit", "nivel": "painel", "dataset": "7", "campo": "SITUACAO", "tipo": "avancado", "visivel": False,
                 "padrao": {"operador": "eq", "valor": "REALIZADA"}},
                {"id": "pg", "nivel": "pagina", "secao": "Detalhe", "dataset": "7", "campo": "CD_AVISO", "tipo": "avancado", "padrao": {"operador": "not_empty"}},
                {"id": "card", "nivel": "visual", "tile_id": "t1", "dataset": None, "campo": "NM_CONVENIO", "tipo": "topn",
                 "padrao": {"n": 5, "direcao": "top", "por": "*"}},
            ],
        }
    )


def test_resolve_niveis_e_oculto():
    config = _config()
    filtros, periodo = fp.resolver_tile(config, tile_id="t1", secao="Geral", dataset=CIRURGIAS, modelo=None)
    ops = [(f["field"], f["operator"]) for f in filtros]
    assert ("DT_REALIZACAO", "relative") in ops
    assert ("SITUACAO", "eq") in ops  # oculto vale sempre
    assert ("NM_CONVENIO", "top") in ops  # filtro deste visual
    assert ("CD_AVISO", "not_empty") not in ops  # outra página
    assert periodo == "Este ano"
    outro, _ = fp.resolver_tile(config, tile_id="t2", secao="Detalhe", dataset=CIRURGIAS, modelo=None)
    assert ("CD_AVISO", "not_empty") in [(f["field"], f["operator"]) for f in outro]
    assert all(f["operator"] != "top" for f in outro)


def test_escolhas_respeitam_travado_e_oculto():
    config = _config()
    escolhas = fp.normalizar_escolhas(
        config,
        {
            "conv": {"valores": ["SUS"]},
            "cir": {"valores": ["X"]},  # travado: ignorado
            "sit": {"operador": "eq", "valor": "CANCELADA"},  # oculto: ignorado
            "nao_existe": {"valores": [1]},
        },
    )
    assert set(escolhas) == {"conv"}
    filtros, _ = fp.resolver_tile(config, tile_id="t2", secao="Geral", dataset=CIRURGIAS, modelo=None, escolhas=escolhas)
    assert {"field": "NM_CONVENIO", "operator": "in", "value": ["SUS"]} in filtros
    assert {"field": "SITUACAO", "operator": "eq", "value": "REALIZADA"} in filtros


def test_sem_ocultos_nao_vaza():
    publico = fp.config_sem_ocultos(_config())
    assert all(item["visivel"] for item in publico["itens"])
    assert "sit" not in str(publico)


def test_campo_inexistente_nao_se_aplica_e_modelo_liga():
    outra = _fonte(9, _campo("CONVENIO"), _campo("DATA_CIR", "data"))
    modelo = {"relacoes": [{"origem": {"dataset": "7", "campo": "DT_REALIZACAO"}, "destino": {"dataset": "9", "campo": "DATA_CIR"}}]}
    filtros, _ = fp.resolver_tile(_config(), tile_id="x", secao="Geral", dataset=outra, modelo=modelo)
    assert [f["field"] for f in filtros] == ["DATA_CIR"]


def test_extras_so_com_opcao_ligada():
    config = _config()
    extra = [{"dataset": "7", "campo": "DS_CIRURGIA", "tipo": "lista", "valor": {"valores": ["A"]}}]
    assert fp.normalizar_extras(config, extra, {"7"}) == []
    config["permitir_extras"] = True
    itens = fp.normalizar_extras(config, extra, {"7"})
    assert len(itens) == 1
    assert fp.normalizar_extras(config, [{**extra[0], "dataset": "99"}], {"7"}) == []
    with pytest.raises(fp.FiltroInvalido):
        fp.normalizar_extras(config, [{**extra[0], "campo": "X; DROP TABLE"}], {"7"})


def test_cruzado_periodo_e_valor():
    cruzado = fp.normalizar_cruzado({"tile_id": "t9", "dataset": "7", "campo": "DT_REALIZACAO", "valor": "2026-04-01T00:00:00", "granularidade": "month"})
    filtros, _ = fp.resolver_tile(fp.config_vazia(), tile_id="t1", secao="Geral", dataset=CIRURGIAS, modelo=None, cruzado=cruzado)
    assert filtros == [
        {"field": "DT_REALIZACAO", "operator": "gte", "value": "2026-04-01T00:00:00"},
        {"field": "DT_REALIZACAO", "operator": "lt", "value": "2026-05-01T00:00:00"},
    ]
    origem, _ = fp.resolver_tile(fp.config_vazia(), tile_id="t9", secao="Geral", dataset=CIRURGIAS, modelo=None, cruzado=cruzado)
    assert origem == []


def test_validacao_lista_fechada():
    with pytest.raises(fp.FiltroInvalido):
        fp.normalizar_valor("avancado", {"operador": "LIKE '%' OR 1=1", "valor": "x"})
    with pytest.raises(fp.FiltroInvalido):
        fp.normalizar_valor("data", {"modo": "relativo", "relativo": {"n": 3, "unidade": "seculo"}})
    with pytest.raises(fp.FiltroInvalido):
        fp.normalizar_item({"id": "a", "nivel": "painel", "campo": 'X" OR 1=1 --', "tipo": "lista"})
    with pytest.raises(fp.FiltroInvalido):
        fp.normalizar_valor("lista", {"valores": [{"a": 1}]})


def test_legado_mesmos_filtros():
    layout = {
        "periodo": {"campo": {"dataset": "7", "campo": "DT_REALIZACAO"}, "relativo": None},
        "items": [{"id": "t1", "indicatorId": 3, "filters": [{"field": "cd_convenio", "operator": "eq", "value": "5"}]}],
    }
    filters = [
        {"field": "dt_inicio", "operator": "gte", "value": "2026-04-01"},
        {"field": "dt_fim", "operator": "lte", "value": "2026-10-23"},
        {"field": "SITUACAO", "operator": "eq", "value": "R"},
    ]
    config = fp.config_legada(layout, filters)
    por_id = {i["id"]: i for i in config["itens"]}
    assert por_id["periodo"]["visivel"] is True
    assert por_id["periodo"]["padrao"] == {"modo": "absoluto", "de": "2026-04-01", "ate": "2026-10-23"}
    assert config["barra"] == ["periodo"]
    assert por_id["painel_0"]["visivel"] is False
    card = next(i for i in config["itens"] if i["nivel"] == "visual")
    assert card["tile_id"] == "t1" and card["padrao"] == {"operador": "eq", "valor": "5"}
    assert fp.parametros_do_painel(config) == {"dt_inicio": "2026-04-01", "dt_fim": "2026-10-23"}
    assert fp.resumo_visivel(por_id["periodo"], por_id["periodo"]["padrao"]) == "01/04/2026 – 23/10/2026"


def test_parametros_relativo():
    valor = {"modo": "relativo", "relativo": {"n": 1, "unidade": "year", "incluir_atual": True}}
    assert fp.parametros_do_valor_data(valor, date(2026, 10, 23)) == {"dt_inicio": "2026-01-01", "dt_fim": "2026-12-31"}


def test_sql_filtros_novos_com_bind():
    binds: dict = {}
    assert _filtro('base."A"', "in", ["SUS", None], binds) == '(base."A" IN (:wkf_0) OR base."A" IS NULL)'
    assert _filtro('base."A"', "not_in", ["SUS"], binds) == '(NOT (base."A" IN (:wkf_1)) OR base."A" IS NULL)'
    sql = _filtro('base."A"', "starts_with", "50%_x", binds)
    assert "ESCAPE" in sql and binds["wkf_2"] == "50\\%\\_x"
    assert _filtro('base."D"', "gt", "2026-10-19", binds, data=True) == 'base."D" >= :wkf_3 + 1'
    assert _filtro('base."N"', "lt", 10, binds) == 'base."N" < :wkf_4'
    assert _filtro('base."N"', "is_empty", None, binds) == 'base."N" IS NULL'
    with pytest.raises(ValueError):
        _filtro('base."N"', "drop", 1, binds)
    with pytest.raises(ValueError):
        validar_top({"n": "10; DELETE"})


# ---------------------------------------------------------------------------
# "Aplicar a" (alvo do filtro) e "Editar interações"

ATESTADOS = _fonte(
    11,
    _campo("DT_REFERENCIA", "data"),
    _campo("NM_SETOR"),
)
FUNCIONARIOS = _fonte(
    12,
    _campo("DT_ADMISSAO", "data"),
    _campo("NM_SETOR"),
)
RELATIVO_MES = {"modo": "relativo", "relativo": {"n": 1, "unidade": "month", "incluir_atual": True}}


def _config_rh(**extra):
    item = {"id": "periodo", "nivel": "painel", "dataset": None, "campo": "DT_REFERENCIA", "tipo": "data", "visivel": True, "padrao": RELATIVO_MES}
    item.update(extra)
    return fp.normalizar_config({"barra": ["periodo"], "itens": [item]})


def _ops(filtros):
    return [(f["field"], f["operator"]) for f in filtros]


def test_alvo_padrao_todos_nao_grava_chaves():
    config = _config_rh()
    item = config["itens"][0]
    assert "alvo" not in item and "visuais" not in item and "ignorar" not in item
    assert "interacoes" not in config
    assert fp.aplica_ao_tile(item, "qualquer")


def test_alvo_selecionados_so_nos_visuais_escolhidos():
    config = _config_rh(alvo="selecionados", visuais=["atestados"])
    filtros, periodo = fp.resolver_tile(config, tile_id="atestados", secao="Geral", dataset=ATESTADOS, modelo=None)
    assert ("DT_REFERENCIA", "relative") in _ops(filtros)
    assert periodo == "Este mês"
    # Cartão novo/outro: não recebe o filtro (alvo = selecionados).
    outro, periodo_outro = fp.resolver_tile(config, tile_id="cartao", secao="Geral", dataset=ATESTADOS, modelo=None)
    assert outro == [] and periodo_outro is None
    assert fp.parametros_do_tile(config, "cartao") is None
    assert fp.parametros_do_tile(config, "atestados")


def test_ignorar_desmarca_um_visual_e_mostra_aviso():
    config = _config_rh(ignorar=["cartao"])
    assert fp.resolver_tile(config, tile_id="cartao", secao="Geral", dataset=ATESTADOS, modelo=None)[0] == []
    assert _ops(fp.resolver_tile(config, tile_id="grafico", secao="Geral", dataset=ATESTADOS, modelo=None)[0]) == [("DT_REFERENCIA", "relative")]
    ignorados = fp.ignorados_do_tile(config, "cartao", "Geral", dataset=ATESTADOS, modelo=None)
    assert [i["id"] for i in ignorados] == ["periodo"]
    # Fonte sem o campo: o filtro já não valeria, então não há aviso.
    assert fp.ignorados_do_tile(config, "cartao", "Geral", dataset=FUNCIONARIOS, modelo=None) == []


def test_dois_filtros_de_data_cada_um_com_seu_alvo():
    config = fp.normalizar_config(
        {
            "barra": ["atest", "adm"],
            "itens": [
                {"id": "atest", "nivel": "painel", "dataset": "11", "campo": "DT_REFERENCIA", "tipo": "data", "rotulo": "Período dos atestados",
                 "alvo": "selecionados", "visuais": ["g1"], "padrao": RELATIVO_MES},
                {"id": "adm", "nivel": "painel", "dataset": "12", "campo": "DT_ADMISSAO", "tipo": "data", "rotulo": "Período de admissão",
                 "alvo": "selecionados", "visuais": ["c1"], "padrao": {"modo": "absoluto", "de": "2026-01-01", "ate": None}},
            ],
        }
    )
    g1, _ = fp.resolver_tile(config, tile_id="g1", secao="Geral", dataset=ATESTADOS, modelo=None)
    c1, _ = fp.resolver_tile(config, tile_id="c1", secao="Geral", dataset=FUNCIONARIOS, modelo=None)
    assert _ops(g1) == [("DT_REFERENCIA", "relative")]
    assert _ops(c1) == [("DT_ADMISSAO", "gte")]
    assert fp.parametros_do_tile(config, "c1") == {"dt_inicio": "2026-01-01"}


def test_interacoes_cruzado_nao_filtra_destino_marcado_nenhum():
    config = fp.normalizar_config({"itens": [], "interacoes": {"grafico": ["cartao", "cartao", ""], "vazio": []}})
    assert config["interacoes"] == {"grafico": ["cartao"]}
    cruzado = fp.normalizar_cruzado({"tile_id": "grafico", "dataset": "11", "campo": "NM_SETOR", "valor": "UTI"})
    cartao, _ = fp.resolver_tile(config, tile_id="cartao", secao="Geral", dataset=ATESTADOS, modelo=None, cruzado=cruzado)
    outro, _ = fp.resolver_tile(config, tile_id="tabela", secao="Geral", dataset=ATESTADOS, modelo=None, cruzado=cruzado)
    assert cartao == []
    assert _ops(outro) == [("NM_SETOR", "eq")]
    # Quem visualiza recebe as interações (não são filtro oculto).
    assert fp.config_sem_ocultos(config)["interacoes"] == {"grafico": ["cartao"]}


def test_alvo_invalido_e_rejeitado():
    with pytest.raises(fp.FiltroInvalido):
        _config_rh(alvo="alguns")


def test_cruzado_outros_exclui_categorias_exibidas():
    cruzado = fp.normalizar_cruzado({"tile_id": "t9", "dataset": "7", "campo": "NM_CONVENIO", "valor": "__outros__", "excluir": ["A", "B", 3]})
    filtros, _ = fp.resolver_tile(fp.config_vazia(), tile_id="t1", secao="Geral", dataset=CIRURGIAS, modelo=None, cruzado=cruzado)
    assert {"field": "NM_CONVENIO", "operator": "not_in", "value": ["A", "B", 3]} in filtros
