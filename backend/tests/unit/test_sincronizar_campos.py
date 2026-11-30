"""MERGE entre as colunas do SQL e os campos cadastrados de um metadado
(app.services.sincronizar_campos). Sem banco: campos e colunas são objetos simples."""

from dataclasses import dataclass

import pytest

from app.services.sincronizar_campos import (
    agregacao_mais_usada,
    aplicar,
    mensagem_nome_longo,
    planejar,
    rotulo_legivel,
    validar_remocao,
)
from app.services.tipos_campo import ColunaOracle


@dataclass
class Campo:
    key: str
    label: str
    data_type: str = "string"
    semantic_type: str = "dimension"
    default_aggregation: str | None = None
    is_filterable: bool = True
    formula: str | None = None
    derived_from: str | None = None
    tipo: str | None = "texto"
    sort_order: int = 0
    tipo_manual: bool = False
    rotulo_manual: bool = False
    is_visible: bool = True


def _medida(key: str, label: str, agregacao: str = "max", ordem: int = 0) -> Campo:
    return Campo(key, label, "number", "measure", agregacao, tipo="decimal", sort_order=ordem, rotulo_manual=True)


def _numero(nome: str) -> ColunaOracle:
    return ColunaOracle(nome, "DB_TYPE_NUMBER", 0, -127)


def _texto(nome: str) -> ColunaOracle:
    return ColunaOracle(nome, "DB_TYPE_VARCHAR", None, None)


def _data(nome: str) -> ColunaOracle:
    return ColunaOracle(nome, "DB_TYPE_DATE", None, None)


def _criar(dados: dict) -> Campo:
    return Campo(**dados)


def _snapshot(campo: Campo) -> tuple:
    return (
        campo.key,
        campo.label,
        campo.tipo,
        campo.data_type,
        campo.semantic_type,
        campo.default_aggregation,
        campo.is_filterable,
        campo.tipo_manual,
        campo.rotulo_manual,
    )


# ---------------------------------------------------------------------------
# Rótulo inicial
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("chave", "rotulo"),
    [
        ("pct_com_laboratorio", "Com laboratorio (%)"),
        ("saida_sem_lab_min", "Saida sem lab (min)"),
        ("saida_com_lab_min", "Saida com lab (min)"),
        ("result_apos_alta_min", "Result apos alta (min)"),
        ("altas_antes_do_resultado", "Altas antes do resultado"),
        ("observacao", "Observacao"),
        ("pct_tempo_min", "Tempo (%) (min)"),
        ("pct", "Pct"),
        ("min", "Min"),
    ],
)
def test_rotulo_legivel(chave: str, rotulo: str) -> None:
    assert rotulo_legivel(chave) == rotulo


# ---------------------------------------------------------------------------
# Coluna nova
# ---------------------------------------------------------------------------
def test_coluna_nova_numero_usa_agregacao_mais_usada_das_medidas() -> None:
    campos = [
        Campo("setor", "Setor", sort_order=0),
        _medida("qtd", "Qtd", "sum", 1),
        _medida("valor", "Valor", "sum", 2),
        _medida("maior", "Maior", "max", 3),
    ]
    plano = planejar(campos, [_texto("SETOR"), _numero("QTD"), _numero("VALOR"), _numero("MAIOR"), _numero("PCT_GLOSA")])
    [novo] = plano.novos
    assert (novo.key, novo.label, novo.tipo, novo.data_type) == ("pct_glosa", "Glosa (%)", "decimal", "number")
    assert (novo.semantic_type, novo.default_aggregation, novo.is_filterable) == ("measure", "sum", True)


def test_coluna_nova_numero_sem_nenhuma_medida_usa_maximo() -> None:
    plano = planejar([Campo("setor", "Setor")], [_texto("SETOR"), _numero("ESPERA_MIN")])
    [novo] = plano.novos
    assert (novo.tipo, novo.semantic_type, novo.default_aggregation) == ("decimal", "measure", "max")
    assert novo.label == "Espera (min)"


def test_coluna_nova_inteira_tambem_vira_decimal() -> None:
    plano = planejar([], [ColunaOracle("QTD_EXAMES", "DB_TYPE_NUMBER", 10, 0)])
    assert plano.novos[0].tipo == "decimal"


def test_coluna_nova_texto_e_data() -> None:
    plano = planejar([], [_texto("OBSERVACAO"), _data("DT_ALTA"), ColunaOracle("HR_ENTRADA", "DB_TYPE_TIMESTAMP", None, None)])
    texto, data, data_hora = plano.novos
    assert (texto.tipo, texto.semantic_type, texto.default_aggregation, texto.is_filterable) == ("texto", "dimension", None, True)
    assert (data.tipo, data.data_type, data.semantic_type, data.default_aggregation) == ("data", "date", "dimension", None)
    assert (data_hora.tipo, data_hora.semantic_type) == ("data_hora", "dimension")


def test_coluna_nova_de_codigo_continua_dimensao() -> None:
    plano = planejar([_medida("qtd", "Qtd")], [_numero("QTD"), _numero("CD_MEDICO"), _texto("SN_RETORNO"), _numero("TP_ALTA")])
    tipos = {item.key: (item.tipo, item.semantic_type, item.default_aggregation) for item in plano.novos}
    assert tipos == {
        "cd_medico": ("identificador", "dimension", None),
        "sn_retorno": ("texto", "dimension", None),
        "tp_alta": ("texto", "dimension", None),
    }


def test_coluna_com_nome_entre_aspas_nao_vira_campo() -> None:
    plano = planejar([], [ColunaOracle("CD Aviso", "DB_TYPE_NUMBER", 0, -127), _texto("SETOR")])
    assert [item.key for item in plano.novos] == ["setor"]
    [fora] = plano.fora_do_padrao
    assert fora.key == "cd_aviso"
    assert "AS CD_AVISO" in (fora.motivo or "")


# ---------------------------------------------------------------------------
# Coluna que já existe
# ---------------------------------------------------------------------------
def test_coluna_existente_com_rotulo_personalizado_fica_intacta() -> None:
    medico = Campo("medico", "Médico responsável", is_filterable=False, rotulo_manual=True, sort_order=0)
    atendimentos = _medida("atendimentos", "Nº de atendimentos", "avg", 1)
    antes = [_snapshot(medico), _snapshot(atendimentos)]
    campos = [medico, atendimentos]
    plano = planejar(campos, [_texto("MEDICO"), _numero("ATENDIMENTOS")])
    assert [item.situacao for item in plano.itens] == ["sem_mudanca", "sem_mudanca"]
    final = aplicar(campos, plano, [], _criar)
    assert final == [medico, atendimentos]
    assert [_snapshot(campo) for campo in final] == antes


def test_tipo_do_oracle_diferente_nao_muda_campo_existente() -> None:
    # Cadastrado como texto à mão; o Oracle agora diz NUMBER. A sincronização não re-tipa.
    campo = Campo("turno", "Turno", tipo="texto", data_type="string")
    plano = planejar([campo], [_numero("TURNO")])
    aplicar([campo], plano, [], _criar)
    assert (campo.tipo, campo.data_type, campo.semantic_type) == ("texto", "string", "dimension")


def test_comparacao_sem_diferenciar_maiusculas() -> None:
    campos = [Campo("Medico", "Médico"), _medida("qtd", "Qtd")]
    plano = planejar(campos, [_texto("MEDICO"), _numero("qtd")])
    assert [item.situacao for item in plano.itens] == ["sem_mudanca", "sem_mudanca"]
    assert plano.novos == [] and plano.ausentes == []


# ---------------------------------------------------------------------------
# Coluna removida do SQL
# ---------------------------------------------------------------------------
def test_coluna_removida_fica_ausente_e_nao_e_apagada() -> None:
    campos = [Campo("setor", "Setor", sort_order=0), _medida("antiga", "Antiga", ordem=1)]
    plano = planejar(campos, [_texto("SETOR")])
    [ausente] = plano.ausentes
    assert ausente.key == "antiga"
    final = aplicar(campos, plano, [], _criar)
    assert [campo.key for campo in final] == ["setor", "antiga"]


def test_coluna_removida_sai_so_quando_pedido() -> None:
    campos = [Campo("setor", "Setor"), _medida("antiga", "Antiga")]
    plano = planejar(campos, [_texto("SETOR")])
    final = aplicar(campos, plano, ["ANTIGA"], _criar)
    assert [campo.key for campo in final] == ["setor"]


def test_remover_campo_que_existe_no_sql_e_recusado() -> None:
    campos = [Campo("setor", "Setor")]
    plano = planejar(campos, [_texto("SETOR")])
    with pytest.raises(ValueError, match="setor"):
        validar_remocao(plano, ["setor"])


# ---------------------------------------------------------------------------
# Ordem e campos calculados
# ---------------------------------------------------------------------------
def test_ordem_segue_o_select_e_calculados_vao_para_o_fim() -> None:
    calculado = Campo("ticket", "Ticket médio", "number", "measure", formula='div(aggSum("VALOR"), aggSum("QTD"))')
    campos = [_medida("valor", "Valor", ordem=0), calculado, Campo("setor", "Setor", sort_order=2)]
    plano = planejar(campos, [_texto("SETOR"), _numero("NOVA"), _numero("VALOR")])
    final = aplicar(campos, plano, [], _criar)
    assert [campo.key for campo in final] == ["setor", "nova", "valor", "ticket"]
    assert [campo.sort_order for campo in final] == [0, 1, 2, 3]
    assert plano.calculados[0].key == "ticket"


# ---------------------------------------------------------------------------
# Cenário real: metadado 145 "PA — atendimento por médico (até ontem, restrito)"
# ---------------------------------------------------------------------------
CAMPOS_145 = [
    ("medico", "Médico", "dimension", None, "texto"),
    ("atendimentos", "Atendimentos", "measure", "max", "decimal"),
    ("horas_com_atendimento", "Horas com atendimento", "measure", "max", "decimal"),
    ("atendimentos_por_hora", "Atendimentos por hora", "measure", "max", "decimal"),
    ("turno_principal", "Turno principal", "dimension", None, "texto"),
    ("pct_amarelo_ou_mais_grave", "% amarelo ou mais grave", "measure", "max", "decimal"),
    ("espera_apos_cadastro_min", "Espera após cadastro (min)", "measure", "max", "decimal"),
    ("porta_medico_min", "Porta-médico (min)", "measure", "max", "decimal"),
    ("pct_com_exame", "% com exame", "measure", "max", "decimal"),
    ("medico_ate_saida_min", "Médico até saída (min)", "measure", "max", "decimal"),
    ("retornos_pos_laboratorio", "Retornos pós-laboratório", "measure", "max", "decimal"),
    ("resultado_ate_retorno_min", "Resultado até retorno (min)", "measure", "max", "decimal"),
]
NOVAS_145 = {
    "OBSERVACAO": ("observacao", "Observacao", "texto", "dimension", None),
    "PCT_COM_LABORATORIO": ("pct_com_laboratorio", "Com laboratorio (%)", "decimal", "measure", "max"),
    "SAIDA_SEM_LAB_MIN": ("saida_sem_lab_min", "Saida sem lab (min)", "decimal", "measure", "max"),
    "SAIDA_COM_LAB_MIN": ("saida_com_lab_min", "Saida com lab (min)", "decimal", "measure", "max"),
    "ALTAS_ANTES_DO_RESULTADO": ("altas_antes_do_resultado", "Altas antes do resultado", "decimal", "measure", "max"),
    "RESULT_APOS_ALTA_MIN": ("result_apos_alta_min", "Result apos alta (min)", "decimal", "measure", "max"),
}


def _campos_145() -> list[Campo]:
    return [
        Campo(
            key,
            label,
            "number" if tipo == "decimal" else "string",
            papel,
            agregacao,
            tipo=tipo,
            sort_order=ordem,
            rotulo_manual=True,
        )
        for ordem, (key, label, papel, agregacao, tipo) in enumerate(CAMPOS_145)
    ]


def _colunas_145() -> list[ColunaOracle]:
    """SELECT novo do 145, como o Oracle descreve (maiúsculas): as 12 antigas e as 6 novas."""
    antigas = [
        _texto(key.upper()) if tipo == "texto" else _numero(key.upper())
        for key, _, _, _, tipo in CAMPOS_145
    ]
    novas = [_texto("OBSERVACAO") if nome == "OBSERVACAO" else _numero(nome) for nome in NOVAS_145]
    return antigas + novas


def test_metadado_145_doze_campos_mais_seis_colunas_viram_dezoito() -> None:
    campos = _campos_145()
    antes = {campo.key: _snapshot(campo) for campo in campos}
    plano = planejar(campos, _colunas_145())
    assert (len(plano.novos), len(plano.sem_mudanca), len(plano.ausentes)) == (6, 12, 0)

    final = aplicar(campos, plano, [], _criar)
    assert len(final) == 18
    # Os 12 antigos: mesmos objetos, nenhum atributo mudou, mesma ordem de antes.
    assert final[:12] == campos
    assert {campo.key: _snapshot(campo) for campo in final[:12]} == antes
    # As 6 novas, na ordem do SELECT, com os padrões.
    novos = {
        campo.key: (campo.key, campo.label, campo.tipo, campo.semantic_type, campo.default_aggregation)
        for campo in final[12:]
    }
    assert list(novos.values()) == list(NOVAS_145.values())
    assert all(campo.is_filterable for campo in final[12:])
    assert [campo.sort_order for campo in final] == list(range(18))


def test_metadado_145_sincronizar_de_novo_nao_muda_nada() -> None:
    campos = _campos_145()
    final = aplicar(campos, planejar(campos, _colunas_145()), [], _criar)
    segundo = planejar(final, _colunas_145())
    assert (len(segundo.novos), len(segundo.sem_mudanca), len(segundo.ausentes)) == (0, 18, 0)


def test_agregacao_mais_usada_ignora_dimensoes_e_calculados() -> None:
    campos = [
        Campo("setor", "Setor", default_aggregation="count"),
        _medida("a", "A", "avg"),
        Campo("b", "B", "number", "measure", "sum", formula="x"),
    ]
    assert agregacao_mais_usada(campos) == "avg"


# ---------------------------------------------------------------------------
# ORA-00972
# ---------------------------------------------------------------------------
def test_mensagem_ora_00972_lista_nomes_longos() -> None:
    sql = "SELECT 1 AS tempo_medio_entre_resultado_e_retorno_min, 'texto com palavra_enorme_que_nao_conta_aqui_ok' AS x FROM dual"
    mensagem = mensagem_nome_longo(Exception("ORA-00972: identifier is too long"), sql)
    assert mensagem is not None
    assert "30 caracteres" in mensagem
    assert "tempo_medio_entre_resultado_e_retorno_min (41)" in mensagem
    assert "palavra_enorme" not in mensagem


def test_mensagem_ora_00972_so_para_esse_erro() -> None:
    assert mensagem_nome_longo(Exception("ORA-00942: table or view does not exist"), "SELECT 1 FROM x") is None
