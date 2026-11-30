from types import SimpleNamespace

from app.services.filtros_painel import descrever_filtros


def _fonte():
    campo = lambda key, label, data_type="string": SimpleNamespace(key=key, label=label, data_type=data_type, tipo=None)  # noqa: E731
    return SimpleNamespace(fields=[campo("especialidade", "Especialidade pedida"), campo("respondido_por_equipe", "Respondido pela equipe"),
                                   campo("dt_internacao", "Data da internação", "date"), campo("idade", "Idade", "integer")])


def test_regras_e_filtros_em_texto():
    filtros = [
        {"field": "especialidade", "operator": "eq", "value": "CIRURGIA GERAL"},
        {"field": "respondido_por_equipe", "operator": "not_in", "value": ["Outro médico"]},
        {"field": "idade", "operator": "gte", "value": 60},
        {"field": "dt_internacao", "operator": "gte", "value": "2026-09-01"},
    ]
    assert descrever_filtros(filtros, _fonte()) == [
        "Especialidade pedida: CIRURGIA GERAL",
        "Respondido pela equipe: exceto Outro médico",
        "Idade: a partir de 60",
        "Data da internação: a partir de 01/09/2026",
    ]


def test_pula_datas_quando_o_periodo_ja_aparece():
    filtros = [
        {"field": "dt_internacao", "operator": "relative", "value": {"n": 3, "unidade": "month", "incluir_atual": True}},
        {"field": "especialidade", "operator": "in", "value": ["A", "B"]},
    ]
    assert descrever_filtros(filtros, _fonte(), pular_datas=True) == ["Especialidade pedida: A, B"]
    assert descrever_filtros(filtros[:1], _fonte())[0].startswith("Data da internação: Últimos 3")


def test_nome_do_paciente_abreviado_no_link_sem_permissao():
    from datetime import datetime

    from app.api.routes.public import abreviar_nome, anonimizar_nomes
    from app.schemas.indicator import PreviewColumn, PreviewResponse

    assert abreviar_nome("JOSE RICARDO DE SOUZA CARNEIRO") == "JOSE R. S. C."
    assert abreviar_nome("FLORIPES") == "FLORIPES"
    assert abreviar_nome(None) is None
    preview = PreviewResponse(
        columns=[PreviewColumn(key="paciente", label="Paciente", data_type="string"), PreviewColumn(key="cirurgiao", label="Cirurgião", data_type="string")],
        rows=[{"paciente": "MARIA DAS GRACAS LIMA", "cirurgiao": "RAISSA NORAT VANETTA"}],
        total_rows=1, executed_at=datetime(2026, 11, 27), query_identifier="x",
    )
    saida = anonimizar_nomes(preview)
    assert saida.rows == [{"paciente": "MARIA G. L.", "cirurgiao": "RAISSA NORAT VANETTA"}]
    assert preview.rows[0]["paciente"] == "MARIA DAS GRACAS LIMA"  # o original (cache) não muda
