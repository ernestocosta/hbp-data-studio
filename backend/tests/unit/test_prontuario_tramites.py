from datetime import datetime
from unittest.mock import patch

import pytest

from app.services.prontuario_service import bucket_tramite_de, resumo_tramites


@pytest.mark.parametrize(
    "dias,esperado",
    [
        (0, "0-30"),
        (30, "0-30"),
        (31, "31-90"),
        (90, "31-90"),
        (91, "90+"),
        (1700, "90+"),
    ],
)
def test_bucket_tramite_de(dias, esperado):
    assert bucket_tramite_de(dias) == esperado


def _linha(setor, dias, dt_recebimento=None):
    return {
        "cd_atendimento": 1,
        "setor_atual": setor,
        "dt_envio": datetime(2026, 1, 1),
        "dt_recebimento": dt_recebimento,
        "dias_parado": dias,
    }


@patch("app.services.prontuario_service.get_oracle_client")
def test_resumo_tramites_agrega_por_setor_e_bucket(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = [
        _linha("SECRETARIA DA AUDITORIA", 10),
        _linha("SECRETARIA DA AUDITORIA", 500),
        _linha("AUDITORIA E GLOSA", 45),
    ]

    resumo = resumo_tramites()

    assert resumo.qtd_total == 3
    assert resumo.qtd_atencao == 1  # 45 dias
    assert resumo.qtd_critico == 1  # 500 dias

    por_setor = {s.setor_atual: s for s in resumo.por_setor}
    assert por_setor["SECRETARIA DA AUDITORIA"].qtd == 2
    assert por_setor["SECRETARIA DA AUDITORIA"].max_dias == 500
    # maior qtd primeiro
    assert resumo.por_setor[0].setor_atual == "SECRETARIA DA AUDITORIA"
