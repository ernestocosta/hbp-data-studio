from collections import defaultdict

from app.database.oracle.client import get_oracle_client
from app.schemas.prontuario import (
    AtendimentoResumo,
    BucketResumoProntuario,
    HistoricoProntuario,
    MovimentacaoProntuario,
    PacienteResumo,
    ProntuarioParado,
    SetorResumo,
    TramitesResumo,
)

_CD_MULTI_EMPRESA_PADRAO = 1  # Hospital D. Luiz I — ver docs/MAPEAMENTO-PRONTUARIO.md


def bucket_tramite_de(dias_parado: int) -> str:
    if dias_parado <= 30:
        return "0-30"
    if dias_parado <= 90:
        return "31-90"
    return "90+"


def buscar_pacientes(busca: str) -> list[PacienteResumo]:
    linhas = get_oracle_client().execute_named(
        "prontuario_buscar_paciente", {"busca": busca}
    )
    return [
        PacienteResumo(
            cd_paciente=linha["cd_paciente"],
            nm_paciente=linha["nm_paciente"],
            nr_cpf=linha.get("nr_cpf"),
            nr_same=linha.get("nr_same"),
            dt_nascimento=linha.get("dt_nascimento"),
        )
        for linha in linhas
    ]


def listar_atendimentos(cd_paciente: int) -> list[AtendimentoResumo]:
    linhas = get_oracle_client().execute_named(
        "prontuario_atendimentos_paciente", {"cd_paciente": cd_paciente}
    )
    return [
        AtendimentoResumo(
            cd_atendimento=linha["cd_atendimento"],
            dt_atendimento=linha["dt_atendimento"],
            dt_alta=linha.get("dt_alta"),
            tp_atendimento=linha["tp_atendimento"],
            sn_internado=linha["sn_internado"],
        )
        for linha in linhas
    ]


def historico_movimentacao(cd_atendimento: int) -> HistoricoProntuario:
    linhas = get_oracle_client().execute_named(
        "prontuario_movimentacao", {"cd_atendimento": cd_atendimento}
    )
    movimentacoes = [
        MovimentacaoProntuario(
            cd_protocolo_doc=linha["cd_protocolo_doc"],
            setor_origem=linha.get("setor_origem"),
            setor_destino=linha.get("setor_destino"),
            dt_envio=linha["dt_envio"],
            nm_usuario_envio=linha.get("nm_usuario_envio"),
            dt_recebimento=linha.get("dt_recebimento"),
            nm_usuario_recebimento=linha.get("nm_usuario_recebimento"),
            dt_devolucao=linha.get("dt_devolucao"),
            nm_usuario_devolucao=linha.get("nm_usuario_devolucao"),
        )
        for linha in linhas
    ]

    # "Localização atual" é sempre inferida (não existe campo direto no MV): o
    # envio mais recente. Ver docs/MAPEAMENTO-PRONTUARIO.md — DT_RECEBIMENTO só é
    # confirmado em ~28% dos casos, então "recebido" aqui é best-effort, não certeza.
    ultima = movimentacoes[-1] if movimentacoes else None

    return HistoricoProntuario(
        cd_atendimento=cd_atendimento,
        localizacao_atual=ultima.setor_destino if ultima else None,
        dt_localizacao_atual=ultima.dt_envio if ultima else None,
        recebido_na_localizacao_atual=bool(ultima and ultima.dt_recebimento),
        movimentacoes=movimentacoes,
    )


def _buscar_tramites(cd_multi_empresa: int) -> list[ProntuarioParado]:
    linhas = get_oracle_client().execute_named(
        "prontuario_tramites", {"cd_multi_empresa": cd_multi_empresa}
    )
    parados = []
    for linha in linhas:
        dias = int(linha["dias_parado"])
        parados.append(
            ProntuarioParado(
                cd_atendimento=linha["cd_atendimento"],
                setor_atual=linha["setor_atual"],
                dt_envio=linha["dt_envio"],
                dt_recebimento=linha.get("dt_recebimento"),
                dias_parado=dias,
                bucket=bucket_tramite_de(dias),
            )
        )
    return parados


def listar_tramites(
    cd_multi_empresa: int = _CD_MULTI_EMPRESA_PADRAO,
    bucket: str | None = None,
    setor: str | None = None,
) -> list[ProntuarioParado]:
    parados = _buscar_tramites(cd_multi_empresa)
    if bucket:
        parados = [p for p in parados if p.bucket == bucket]
    if setor:
        parados = [p for p in parados if p.setor_atual == setor]
    return parados


def resumo_tramites(
    cd_multi_empresa: int = _CD_MULTI_EMPRESA_PADRAO,
    bucket: str | None = None,
    setor: str | None = None,
) -> TramitesResumo:
    parados = _buscar_tramites(cd_multi_empresa)

    # Cross-filter (brushing & linking): por_setor recalcula só com o filtro de bucket
    # (ignora o próprio setor selecionado, senão o gráfico ficaria com uma barra só);
    # por_bucket recalcula só com o filtro de setor (ignora o próprio bucket). Os KPIs
    # do topo aplicam os dois filtros juntos, porque representam o mesmo recorte que a
    # tabela de trâmites abaixo (listar_tramites, que já filtra por ambos).
    parados_para_setor = [p for p in parados if not bucket or p.bucket == bucket]
    parados_para_bucket = [p for p in parados if not setor or p.setor_atual == setor]
    parados_selecionados = [p for p in parados_para_setor if not setor or p.setor_atual == setor]

    por_setor_map: dict[str, list[ProntuarioParado]] = defaultdict(list)
    for p in parados_para_setor:
        por_setor_map[p.setor_atual].append(p)

    por_bucket_map: dict[str, list[ProntuarioParado]] = defaultdict(list)
    for p in parados_para_bucket:
        por_bucket_map[p.bucket].append(p)

    por_setor = [
        SetorResumo(
            setor_atual=setor_atual,
            qtd=len(lista),
            media_dias=round(sum(p.dias_parado for p in lista) / len(lista), 1),
            max_dias=max(p.dias_parado for p in lista),
        )
        for setor_atual, lista in por_setor_map.items()
    ]
    por_setor.sort(key=lambda s: s.qtd, reverse=True)

    por_bucket = [
        BucketResumoProntuario(bucket=b, qtd=len(por_bucket_map[b]))
        for b in ("0-30", "31-90", "90+")
    ]

    return TramitesResumo(
        qtd_total=len(parados_selecionados),
        qtd_atencao=len([p for p in parados_selecionados if p.bucket == "31-90"]),
        qtd_critico=len([p for p in parados_selecionados if p.bucket == "90+"]),
        por_setor=por_setor,
        por_bucket=por_bucket,
    )
