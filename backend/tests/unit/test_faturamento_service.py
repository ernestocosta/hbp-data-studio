from datetime import date, datetime
from unittest.mock import patch

import pytest

from app.services.faturamento_service import (
    bucket_de,
    listar_cauda_faturamento,
    listar_contas_sem_fatura,
    listar_situacao_contas,
    resumo_contas_retidas,
)


@pytest.mark.parametrize(
    "dias,esperado",
    [
        (0, "0-30"),
        (30, "0-30"),
        (31, "31-60"),
        (60, "31-60"),
        (61, "61-90"),
        (90, "61-90"),
        (91, "90+"),
        (6280, "90+"),
    ],
)
def test_bucket_de(dias, esperado):
    assert bucket_de(dias) == esperado


def _linha(cd_conta, cd_convenio, nm_convenio, valor, dias):
    return {
        "origem": "internacao",
        "cd_conta": cd_conta,
        "cd_convenio": cd_convenio,
        "nm_convenio": nm_convenio,
        "vl_total_conta": valor,
        "dt_referencia": datetime(2026, 1, 1),
        "dias_retida": dias,
    }


@patch("app.services.faturamento_service.get_oracle_client")
def test_resumo_agrega_por_bucket_e_convenio(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = [
        _linha(1, 10, "UNIMED", 1000.0, 10),  # 0-30, dentro do prazo
        _linha(2, 10, "UNIMED", 2000.0, 45),  # 31-60, fora do prazo
        _linha(3, 20, "BRADESCO", 500.0, 120),  # 90+, fora do prazo
    ]

    resumo = resumo_contas_retidas(dias_prazo=30)

    assert resumo.qtd_contas == 3
    assert resumo.valor_total == pytest.approx(3500.0)
    assert resumo.qtd_fora_prazo == 2
    assert resumo.valor_fora_prazo == pytest.approx(2500.0)

    buckets = {b.bucket: b for b in resumo.por_bucket}
    assert buckets["0-30"].qtd_contas == 1
    assert buckets["31-60"].qtd_contas == 1
    assert buckets["90+"].qtd_contas == 1
    assert buckets["61-90"].qtd_contas == 0

    convenios = {c.nm_convenio: c for c in resumo.por_convenio}
    assert convenios["UNIMED"].qtd_contas == 2
    assert convenios["UNIMED"].qtd_vencidas == 1
    assert convenios["BRADESCO"].valor_vencido == pytest.approx(500.0)
    # ordenado por valor_vencido desc
    assert resumo.por_convenio[0].nm_convenio == "UNIMED"


@patch("app.services.faturamento_service.get_oracle_client")
def test_resumo_contas_retidas_aplica_default_de_anos_vigentes(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = []

    resumo_contas_retidas()

    _, parametros = mock_get_client.return_value.execute_named.call_args.args
    assert parametros["dt_inicio"] == date(date.today().year - 1, 1, 1)


@patch("app.services.faturamento_service.get_oracle_client")
def test_listar_situacao_contas_converte_linhas(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = [
        {
            "origem": "internacao",
            "situacao": "paga",
            "cd_convenio": 10,
            "nm_convenio": "UNIMED",
            "competencia": datetime(2026, 9, 1),
            "qtd_contas": 5,
            "valor_total": 12345.6,
        }
    ]

    resultado = listar_situacao_contas()

    assert len(resultado) == 1
    item = resultado[0]
    assert item.origem == "internacao"
    assert item.situacao == "paga"
    assert item.competencia == date(2026, 9, 1)
    assert item.qtd_contas == 5
    assert item.valor_total == pytest.approx(12345.6)

    _, parametros = mock_get_client.return_value.execute_named.call_args.args
    assert parametros["dt_inicio"] == date(date.today().year - 1, 1, 1)


@patch("app.services.faturamento_service.get_oracle_client")
def test_listar_cauda_faturamento_converte_linhas(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = [
        {
            "origem": "internacao",
            "tipo_cauda": "confirmada",
            "cd_convenio": 9,
            "nm_convenio": "IASEP",
            "competencia_origem": datetime(2026, 9, 1),
            "qtd_contas": 90,
            "valor_total": 1824374.94,
        }
    ]

    resultado = listar_cauda_faturamento()

    assert len(resultado) == 1
    item = resultado[0]
    assert item.origem == "internacao"
    assert item.tipo_cauda == "confirmada"
    assert item.nm_convenio == "IASEP"
    assert item.competencia_origem == date(2026, 9, 1)
    assert item.qtd_contas == 90
    assert item.valor_total == pytest.approx(1824374.94)

    _, parametros = mock_get_client.return_value.execute_named.call_args.args
    assert parametros["dt_inicio"] == date(date.today().year - 1, 1, 1)


@patch("app.services.faturamento_service.get_oracle_client")
def test_listar_contas_sem_fatura_converte_linhas(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = [
        {
            "cd_atendimento": 123,
            "dt_atendimento": datetime(2026, 4, 1),
            "dt_alta": datetime(2026, 4, 3),
            "sn_internado": "N",
            "origem_localizacao": "ala_de_alta_sem_protocolo",
            "ala_ou_setor": "ALA LAURO MAGALHAES",
            "leito": "ENF-240A1",
            "dt_ultima_movimentacao": None,
            "dias_sem_fatura": 180,
        }
    ]

    resultado = listar_contas_sem_fatura()

    assert len(resultado) == 1
    item = resultado[0]
    assert item.cd_atendimento == 123
    assert item.origem_localizacao == "ala_de_alta_sem_protocolo"
    assert item.ala_ou_setor == "ALA LAURO MAGALHAES"
    assert item.dias_sem_fatura == 180

    _, parametros = mock_get_client.return_value.execute_named.call_args.args
    assert parametros["dt_inicio"] == date(date.today().year - 1, 1, 1)
