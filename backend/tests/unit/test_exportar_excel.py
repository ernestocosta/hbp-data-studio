import io
from datetime import date, datetime

from openpyxl import load_workbook

from app.schemas.indicator import PreviewColumn, PreviewResponse, PublicDashboardTile
from app.services.exportar_excel import gerar_excel, nome_do_arquivo


def _tile(**extra):
    preview = PreviewResponse(
        columns=[
            PreviewColumn(key="paciente", label="Paciente", data_type="string"),
            PreviewColumn(key="dt", label="Data", data_type="string"),
            PreviewColumn(key="situacao", label="Situação", data_type="string"),
            PreviewColumn(key="horas", label="Horas", data_type="number", tipo="decimal"),
            PreviewColumn(key="valor", label="Valor", data_type="number", tipo="moeda"),
        ],
        rows=[
            {"paciente": "ANA", "dt": "2026-11-25T00:00:00", "situacao": "Pendente", "horas": 12.5, "valor": 1500.0},
            {"paciente": "JOAO", "dt": "2026-11-26T14:30:00", "situacao": "Realizado", "horas": 3.0, "valor": None},
        ],
        total_rows=2,
        total={"horas": 15.5, "valor": 1500.0},
        executed_at=datetime(2026, 11, 27, 10, 0),
        query_identifier="x",
    )
    visual = {"type": "planilha", "planilha": {"regrasCor": [{"coluna": "situacao", "valores": {"Pendente": "#d97706"}, "aplicar": "celula"}]}}
    visual.update(extra)
    return PublicDashboardTile(id="t1", title="Pareceres: lista", visualization=visual, size="full", preview=preview)


def test_excel_formatado_com_tipos_cores_total_e_filtros():
    conteudo = gerar_excel(_tile(), "Cirurgia Geral", ["Unidade: A 9", "Período: últimos 90 dias"])
    ws = load_workbook(io.BytesIO(conteudo)).active
    assert ws.title == "Pareceres lista" or ws.title == "Pareceres: lista".replace(":", " ")
    assert ws["A1"].value == "Pareceres: lista"
    assert "Unidade: A 9" in ws["A3"].value
    assert [ws.cell(row=5, column=i).value for i in range(1, 6)] == ["Paciente", "Data", "Situação", "Horas", "Valor"]
    assert ws["B6"].value.date() == date(2026, 11, 25) if isinstance(ws["B6"].value, datetime) else ws["B6"].value == date(2026, 11, 25)
    assert ws["B6"].number_format == "dd/mm/yyyy" or ws["B6"].number_format == "dd/mm/yyyy hh:mm"
    assert ws["D6"].value == 12.5 and "#,##0" in ws["D6"].number_format
    assert ws["E6"].number_format.startswith('"R$"')
    assert ws["C6"].fill.fgColor.rgb.endswith("D97706")
    assert ws["D8"].value == 15.5 and ws["A8"].value == "Total"
    assert ws.freeze_panes == "A6"
    assert ws.auto_filter.ref == "A5:E7"


def test_excel_sem_dados_mostra_aviso():
    tile = PublicDashboardTile(id="t1", title="Lista", visualization={}, size="full", preview=None, preview_error="Indicador nao disponivel.")
    ws = load_workbook(io.BytesIO(gerar_excel(tile, "Painel"))).active
    assert ws["A5"].value == "Indicador nao disponivel."


def test_nome_do_arquivo_sem_caracteres_invalidos():
    nome = nome_do_arquivo("Cirurgia Geral: pacientes", "Pareceres / lista")
    assert nome.endswith(".xlsx") and "/" not in nome and ":" not in nome
