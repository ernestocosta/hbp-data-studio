from collections import defaultdict
from datetime import date, timedelta

from app.database.oracle.client import get_oracle_client
from app.schemas.faturamento import (
    BucketResumo,
    CaudaFaturamentoResumo,
    ContaRetida,
    ContaSemFaturaLocalizacao,
    ConvenioResumo,
    FaturamentoResumo,
    SituacaoContaResumo,
)

_CD_MULTI_EMPRESA_PADRAO = 1  # Hospital D. Luiz I — ver docs/MAPEAMENTO-FATURAMENTO.md


def bucket_de(dias_retida: int) -> str:
    if dias_retida <= 30:
        return "0-30"
    if dias_retida <= 60:
        return "31-60"
    if dias_retida <= 90:
        return "61-90"
    return "90+"


def _inicio_anos_vigentes() -> date:
    """Default de 'anos vigentes' quando quem chama não informa `dt_inicio`:
    1º de janeiro do ano anterior ao atual. Sem isso, "contas retidas" sem
    filtro de data trazia resíduo histórico de até 2009 — contas mortas
    (baixadas/abandonadas) que nunca serão processadas, inflando contagem e
    valor sem representar fila de trabalho real. Validado em produção em
    2026-10-13: 2021-2026 concentra 99%+ do volume e valor; antes disso é
    rastro residual (ver docs/MAPEAMENTO-FATURAMENTO.md). Quem quiser olhar
    mais pra trás pode sempre passar `dt_inicio` explícito — isso só muda o
    default."""
    hoje = date.today()
    return date(hoje.year - 1, 1, 1)


def _buscar_contas(
    cd_multi_empresa: int,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
    cd_convenio: int | None = None,
) -> list[ContaRetida]:
    dt_inicio = dt_inicio or _inicio_anos_vigentes()
    # dt_fim é inclusivo pra quem chama, mas o SQL compara com "<" (sem aritmética
    # no bind — somar dias dentro do SQL faz o Oracle inferir NUMBER em vez de DATE
    # quando o bind vem nulo, ORA-00932). Ajuste é feito aqui, em Python.
    dt_fim_exclusivo = dt_fim + timedelta(days=1) if dt_fim else None
    linhas = get_oracle_client().execute_named(
        "faturamento_contas_retidas",
        {
            "cd_multi_empresa": cd_multi_empresa,
            "dt_inicio": dt_inicio,
            "dt_fim_exclusivo": dt_fim_exclusivo,
            "cd_convenio": cd_convenio,
        },
    )
    contas = []
    for linha in linhas:
        dias = int(linha["dias_retida"])
        contas.append(
            ContaRetida(
                origem=linha["origem"],
                cd_conta=linha["cd_conta"],
                cd_convenio=linha["cd_convenio"],
                nm_convenio=linha["nm_convenio"],
                valor=float(linha["vl_total_conta"] or 0),
                dt_referencia=linha["dt_referencia"],
                dias_retida=dias,
                bucket=bucket_de(dias),
            )
        )
    return contas


def listar_contas_retidas(
    cd_multi_empresa: int = _CD_MULTI_EMPRESA_PADRAO,
    bucket: str | None = None,
    cd_convenio: int | None = None,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
) -> list[ContaRetida]:
    contas = _buscar_contas(cd_multi_empresa, dt_inicio, dt_fim, cd_convenio)
    if bucket:
        contas = [c for c in contas if c.bucket == bucket]
    return contas


def resumo_contas_retidas(
    cd_multi_empresa: int = _CD_MULTI_EMPRESA_PADRAO,
    dias_prazo: int = 30,
    bucket: str | None = None,
    cd_convenio: int | None = None,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
) -> FaturamentoResumo:
    # Busca sempre o universo completo (só com o range de datas, que é filtro de base,
    # não eixo de cross-filter) — bucket e convênio são aplicados aqui em Python, não no
    # SQL, porque cada eixo do cross-filter precisa recalcular ignorando o próprio filtro
    # (ver o mesmo padrão em prontuario_service.resumo_tramites).
    contas = _buscar_contas(cd_multi_empresa, dt_inicio, dt_fim)

    # Cross-filter (brushing & linking): por_bucket recalcula só com o filtro de
    # convênio (ignora o próprio bucket selecionado); por_convenio recalcula só com o
    # filtro de bucket (ignora o próprio convênio). Os KPIs do topo aplicam os dois
    # filtros juntos, porque representam o mesmo recorte que a tabela de contas abaixo
    # (listar_contas_retidas, que já filtra por ambos).
    contas_para_bucket = [c for c in contas if not cd_convenio or c.cd_convenio == cd_convenio]
    contas_para_convenio = [c for c in contas if not bucket or c.bucket == bucket]
    contas_selecionadas = [c for c in contas_para_bucket if not bucket or c.bucket == bucket]

    por_bucket_map: dict[str, list[ContaRetida]] = defaultdict(list)
    for conta in contas_para_bucket:
        por_bucket_map[conta.bucket].append(conta)

    por_convenio_map: dict[int, list[ContaRetida]] = defaultdict(list)
    for conta in contas_para_convenio:
        por_convenio_map[conta.cd_convenio].append(conta)

    por_bucket = [
        BucketResumo(
            bucket=b,
            qtd_contas=len(por_bucket_map[b]),
            valor_total=sum(c.valor for c in por_bucket_map[b]),
        )
        for b in ("0-30", "31-60", "61-90", "90+")
    ]

    por_convenio = []
    for cd_convenio_atual, lista in por_convenio_map.items():
        vencidas = [c for c in lista if c.dias_retida > dias_prazo]
        por_convenio.append(
            ConvenioResumo(
                cd_convenio=cd_convenio_atual,
                nm_convenio=lista[0].nm_convenio,
                qtd_contas=len(lista),
                valor_total=sum(c.valor for c in lista),
                qtd_vencidas=len(vencidas),
                valor_vencido=sum(c.valor for c in vencidas),
            )
        )
    por_convenio.sort(key=lambda c: c.valor_vencido, reverse=True)

    fora_prazo = [c for c in contas_selecionadas if c.dias_retida > dias_prazo]

    return FaturamentoResumo(
        dias_prazo=dias_prazo,
        qtd_contas=len(contas_selecionadas),
        valor_total=sum(c.valor for c in contas_selecionadas),
        qtd_fora_prazo=len(fora_prazo),
        valor_fora_prazo=sum(c.valor for c in fora_prazo),
        por_bucket=por_bucket,
        por_convenio=por_convenio,
    )


def listar_situacao_contas(
    cd_multi_empresa: int = _CD_MULTI_EMPRESA_PADRAO,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
    cd_convenio: int | None = None,
    situacao: str | None = None,
) -> list[SituacaoContaResumo]:
    """'Situação de conta' não é campo nativo do MV — é derivada de
    SN_FECHADA/CD_REMESSA/REMESSA_FATURA (aberta → fechada_sem_remessa →
    em_remessa_aberta → remessa_fechada_aguardando_entrega →
    entregue_aguardando_pagamento → paga). Ver
    docs/MAPEAMENTO-FATURAMENTO.md. Já vem agregada por competência (uma
    linha por origem/situação/convênio/mês), não por conta individual —
    "aberta" sozinha passa de 300 mil contas ambulatoriais num ano, listar
    uma a uma não serve de indicador."""
    dt_inicio = dt_inicio or _inicio_anos_vigentes()
    dt_fim_exclusivo = (dt_fim + timedelta(days=1)) if dt_fim else (date.today() + timedelta(days=1))
    linhas = get_oracle_client().execute_named(
        "faturamento_situacao_contas",
        {
            "cd_multi_empresa": cd_multi_empresa,
            "dt_inicio": dt_inicio,
            "dt_fim_exclusivo": dt_fim_exclusivo,
            "cd_convenio": cd_convenio,
            "situacao": situacao,
        },
    )
    return [
        SituacaoContaResumo(
            origem=linha["origem"],
            situacao=linha["situacao"],
            cd_convenio=linha["cd_convenio"],
            nm_convenio=linha["nm_convenio"],
            competencia=linha["competencia"].date(),
            qtd_contas=int(linha["qtd_contas"]),
            valor_total=float(linha["valor_total"] or 0),
        )
        for linha in linhas
    ]


def listar_contas_sem_fatura(
    cd_multi_empresa: int = _CD_MULTI_EMPRESA_PADRAO,
    dt_inicio: date | None = None,
) -> list[ContaSemFaturaLocalizacao]:
    """Internações (TP_ATENDIMENTO='I') sem nenhum registro em REG_FAT ainda —
    "conta que não chegou no faturamento". Localização: leito atual se ainda
    internado; trâmite MOVDOC mais recente se já teve alta e o prontuário já
    circulou; senão a própria ala de alta (prontuário nunca protocolado — "
    ainda preso na origem"). Ver docs/MAPEAMENTO-FATURAMENTO.md e
    docs/MAPEAMENTO-PRONTUARIO.md (mesmo MOVDOC usado nos trâmites)."""
    dt_inicio = dt_inicio or _inicio_anos_vigentes()
    linhas = get_oracle_client().execute_named(
        "faturamento_contas_sem_fatura_localizacao",
        {"cd_multi_empresa": cd_multi_empresa, "dt_inicio": dt_inicio},
    )
    return [
        ContaSemFaturaLocalizacao(
            cd_atendimento=linha["cd_atendimento"],
            dt_atendimento=linha["dt_atendimento"],
            dt_alta=linha["dt_alta"],
            sn_internado=linha["sn_internado"],
            origem_localizacao=linha["origem_localizacao"],
            ala_ou_setor=linha["ala_ou_setor"],
            leito=linha["leito"],
            dt_ultima_movimentacao=linha["dt_ultima_movimentacao"],
            dias_sem_fatura=int(linha["dias_sem_fatura"]),
        )
        for linha in linhas
    ]


def listar_cauda_faturamento(
    cd_multi_empresa: int = _CD_MULTI_EMPRESA_PADRAO,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
    cd_convenio: int | None = None,
    tipo_cauda: str | None = None,
) -> list[CaudaFaturamentoResumo]:
    """'Cauda de faturamento': contas cuja competência de fechamento não
    coincide com a competência da remessa que as carregou — perderam o corte
    do próprio mês e foram pro ciclo seguinte. Dois tipos: `confirmada` (já
    remessada, foi pro mês seguinte) e `em_risco` (fechada agora, ainda sem
    remessa). Ver docs/MAPEAMENTO-FATURAMENTO.md. Agregado por convênio/
    competência de origem, não por conta individual."""
    dt_inicio = dt_inicio or _inicio_anos_vigentes()
    dt_fim_exclusivo = (dt_fim + timedelta(days=1)) if dt_fim else (date.today() + timedelta(days=1))
    linhas = get_oracle_client().execute_named(
        "faturamento_cauda",
        {
            "cd_multi_empresa": cd_multi_empresa,
            "dt_inicio": dt_inicio,
            "dt_fim_exclusivo": dt_fim_exclusivo,
            "cd_convenio": cd_convenio,
            "tipo_cauda": tipo_cauda,
        },
    )
    return [
        CaudaFaturamentoResumo(
            origem=linha["origem"],
            tipo_cauda=linha["tipo_cauda"],
            cd_convenio=linha["cd_convenio"],
            nm_convenio=linha["nm_convenio"],
            competencia_origem=linha["competencia_origem"].date(),
            qtd_contas=int(linha["qtd_contas"]),
            valor_total=float(linha["valor_total"] or 0),
        )
        for linha in linhas
    ]
