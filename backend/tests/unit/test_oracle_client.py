from datetime import datetime
import pytest
from unittest.mock import MagicMock, patch

from app.database.oracle import client as oracle_client
from app.database.oracle.client import OracleReadOnlyClient, coerce_date_parameters


def test_coerce_converte_iso_em_datetime_e_preserva_o_resto() -> None:
    convertidos = coerce_date_parameters(
        {
            "ini": "2026-08-01",
            "fin": " 2026-08-31T23:59:59 ",
            "hora": "2026-08-01 13:45",
            "empresa": 1,
            "texto_br": "01/08/2026",
            "ano": "2026",
            "nulo": None,
        }
    )
    assert convertidos["ini"] == datetime(2026, 8, 1)
    assert convertidos["fin"] == datetime(2026, 8, 31, 23, 59, 59)
    assert convertidos["hora"] == datetime(2026, 8, 1, 13, 45)
    assert convertidos["empresa"] == 1
    assert convertidos["texto_br"] == datetime(2026, 8, 1)
    assert convertidos["ano"] == "2026"
    assert convertidos["nulo"] is None


def _client_com_cursor() -> tuple[OracleReadOnlyClient, MagicMock]:
    cursor = MagicMock()
    cursor.description = [("TOTAL",)]
    cursor.fetchmany.return_value = [(1,)]
    connection = MagicMock()
    connection.cursor.return_value.__enter__.return_value = cursor
    pool = MagicMock()
    pool.acquire.return_value = connection
    client = OracleReadOnlyClient()
    client.pool = pool
    return client, cursor


def test_sql_lab_envia_data_iso_como_datetime_ao_driver() -> None:
    """SQL herdado do weKnow compara `dt BETWEEN :INI AND …`: o bind precisa ir como DATE,
    senão depende do NLS da sessão (ORA-01861 com "2026-08-01")."""
    client, cursor = _client_com_cursor()
    client.execute_sql_with_columns("SELECT 1 total FROM dual WHERE :INI < :FIN", {"INI": "2026-08-01", "FIN": "2026-08-31"})
    sql, binds = cursor.execute.call_args_list[-1].args
    assert binds == {"INI": datetime(2026, 8, 1), "FIN": datetime(2026, 8, 31)}

    client.execute_sql("SELECT 1 total FROM dual WHERE :INI IS NOT NULL", {"INI": "2026-08-01"})
    assert cursor.execute.call_args_list[-1].args[1] == {"INI": datetime(2026, 8, 1)}


def test_pool_fixa_nls_date_format_da_sessao() -> None:
    with (
        patch.object(oracle_client.oracledb, "create_pool") as create_pool,
        patch.object(oracle_client, "get_settings") as get_settings,
    ):
        get_settings.return_value = MagicMock(oracle_user="u", oracle_password="p", oracle_dsn="d")
        OracleReadOnlyClient().connect()
    callback = create_pool.call_args.kwargs["session_callback"]

    cursor = MagicMock()
    connection = MagicMock()
    connection.cursor.return_value.__enter__.return_value = cursor
    callback(connection, None)
    cursor.execute.assert_called_once_with("ALTER SESSION SET NLS_DATE_FORMAT = 'DD/MM/YYYY'")


def test_coerce_converte_data_brasileira_e_recusa_formato_ambiguo() -> None:
    assert coerce_date_parameters({"d": "01/08/2026"})["d"] == datetime(2026, 8, 1)
    assert coerce_date_parameters({"d": "01/08/2026 13:45"})["d"] == datetime(2026, 8, 1, 13, 45)
    # Com NLS DD/MM/YYYY o Oracle aceitaria "01-JAN-26" calado, com ano 0026.
    for ambigua in ["01-JAN-26", "01-AUG-2026", "01/08/26", "1-jan-2026"]:
        with pytest.raises(ValueError, match="ambíguo"):
            coerce_date_parameters({"d": ambigua})
    for invalida in ["2026-13-01", "31/02/2026"]:
        with pytest.raises(ValueError, match="inválida"):
            coerce_date_parameters({"d": invalida})
    # Texto comum que não é data passa intacto.
    for texto in ["2026", "PS 1 - ADULTO", "5 LEITOS 12", "Setor 01/02", "1/2/3"]:
        assert coerce_date_parameters({"d": texto})["d"] == texto


def test_data_ambigua_nao_chega_ao_oracle_nem_conta_no_circuit_breaker() -> None:
    client, cursor = _client_com_cursor()
    with pytest.raises(ValueError, match="ambíguo"):
        client.execute_sql("SELECT 1 total FROM dual WHERE :INI IS NOT NULL", {"INI": "01-JAN-26"})
    cursor.execute.assert_not_called()
    assert client.consecutive_failures == 0


def test_erro_do_proprio_sql_nao_abre_o_circuit_breaker_e_devolve_a_conexao() -> None:
    """ORA-00942 (tabela de um SQL do weKnow que não existe aqui) não pode derrubar o
    Oracle para todos os usuários."""
    client, cursor = _client_com_cursor()
    cursor.execute.side_effect = [None, Exception("ORA-00604: nivel 1\nORA-00942: table or view does not exist")] * 5
    for _ in range(5):
        with pytest.raises(Exception, match="ORA-00942"):
            client.execute_sql("SELECT x FROM nao_existe", {})
    assert client.consecutive_failures == 0
    assert client.pool.release.call_count == 5
    client.pool.drop.assert_not_called()


def test_conexao_que_estoura_o_tempo_e_descartada_e_conta_no_breaker() -> None:
    """Devolvida ao pool, ela ficava presa: o pool de 4 esgotava (DPY-4005) até reiniciar."""
    client, cursor = _client_com_cursor()
    cursor.execute.side_effect = [None, Exception("DPY-4024: call timeout of 20000 ms exceeded")]
    with pytest.raises(Exception, match="DPY-4024"):
        client.execute_sql("SELECT x FROM lento", {})
    client.pool.drop.assert_called_once()
    client.pool.release.assert_not_called()
    assert client.consecutive_failures == 1


def test_pool_ocupado_vira_mensagem_clara_sem_abrir_o_breaker() -> None:
    client, _ = _client_com_cursor()
    client.pool.acquire.side_effect = Exception("DPY-4005: timed out waiting for the connection pool to return a connection")
    with pytest.raises(RuntimeError, match="Oracle ocupado"):
        client.execute_sql("SELECT 1 FROM dual", {})
    assert client.consecutive_failures == 0
