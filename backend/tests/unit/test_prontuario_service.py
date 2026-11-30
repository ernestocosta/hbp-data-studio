from datetime import datetime
from unittest.mock import patch

from app.services.prontuario_service import historico_movimentacao


def _linha(setor_origem, setor_destino, dt_envio, dt_recebimento=None):
    return {
        "cd_protocolo_doc": 1,
        "setor_origem": setor_origem,
        "setor_destino": setor_destino,
        "dt_envio": dt_envio,
        "nm_usuario_envio": "F00001",
        "dt_recebimento": dt_recebimento,
        "nm_usuario_recebimento": "F00002" if dt_recebimento else None,
        "dt_devolucao": None,
        "nm_usuario_devolucao": None,
    }


@patch("app.services.prontuario_service.get_oracle_client")
def test_localizacao_atual_e_o_ultimo_envio_recebido(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = [
        _linha(
            "ALA A", "AUDITORIA E GLOSA", datetime(2024, 1, 1), datetime(2024, 1, 1, 10)
        ),
        _linha(
            "AUDITORIA E GLOSA",
            "ARQUIVOTECA",
            datetime(2024, 4, 4),
            datetime(2024, 4, 4, 14),
        ),
    ]

    historico = historico_movimentacao(123)

    assert historico.localizacao_atual == "ARQUIVOTECA"
    assert historico.recebido_na_localizacao_atual is True
    assert len(historico.movimentacoes) == 2


@patch("app.services.prontuario_service.get_oracle_client")
def test_localizacao_sem_recebimento_confirmado(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = [
        _linha(
            "SECRETARIA DO FATURAMENTO",
            "ARQUIVOTECA",
            datetime(2024, 4, 4),
            dt_recebimento=None,
        ),
    ]

    historico = historico_movimentacao(123)

    assert historico.localizacao_atual == "ARQUIVOTECA"
    assert historico.recebido_na_localizacao_atual is False


@patch("app.services.prontuario_service.get_oracle_client")
def test_sem_movimentacao_nenhuma(mock_get_client):
    mock_get_client.return_value.execute_named.return_value = []

    historico = historico_movimentacao(123)

    assert historico.localizacao_atual is None
    assert historico.movimentacoes == []
