"""Regras da Fila de indicadores: mudança de fase, histórico e datas no fuso de Belém.

- Toda mudança de fase grava uma linha em fila_ind_historico (inclusive a fase inicial).
- Entrar em "entregue": preenche entregue_em e limpa travado/motivo.
- Sair de "entregue": limpa entregue_em.
- "Hoje", "atrasado" e "entregue no mês" usam America/Belem (UTC-3, sem horário de
  verão), nunca UTC — senão perto da meia-noite o pedido cai no dia/mês errado.
"""

from datetime import UTC, date, datetime, timedelta, timezone, tzinfo

from app.models.fila_indicadores import FilaHistorico, FilaPedido

FASES: tuple[str, ...] = ("recebido", "levantamento", "desenvolvimento", "validacao", "entregue")
ENTREGUE = "entregue"


def _fuso_belem() -> tzinfo:
    try:
        from zoneinfo import ZoneInfo

        return ZoneInfo("America/Belem")
    except Exception:  # imagem sem tzdata: Belém é UTC-3 fixo desde 2008
        return timezone(timedelta(hours=-3), "America/Belem")


FUSO = _fuso_belem()


def agora() -> datetime:
    return datetime.now(UTC)


def com_fuso(valor: datetime) -> datetime:
    """timestamptz volta com fuso no PostgreSQL; no SQLite dos testes vem "ingênuo" (UTC)."""
    return valor if valor.tzinfo is not None else valor.replace(tzinfo=UTC)


def data_local(valor: datetime) -> date:
    return com_fuso(valor).astimezone(FUSO).date()


def hoje_belem(referencia: datetime | None = None) -> date:
    return data_local(referencia or agora())


def codigo_do_id(pedido_id: int) -> str:
    return f"IND-{pedido_id:03d}"


def aplicar_fase(pedido: FilaPedido, nova_fase: str, quando: datetime, *, inicial: bool = False) -> bool:
    """Aplica a fase e grava o histórico. Devolve True se houve mudança."""
    if nova_fase not in FASES:
        raise ValueError(f"Fase inválida: {nova_fase}")
    if not inicial and pedido.fase == nova_fase:
        return False
    saindo_de_entregue = not inicial and pedido.fase == ENTREGUE
    pedido.fase = nova_fase
    if nova_fase == ENTREGUE:
        pedido.entregue_em = quando
        pedido.travado = False
        pedido.motivo = None
    elif saindo_de_entregue:
        pedido.entregue_em = None
    pedido.historico.append(FilaHistorico(fase=nova_fase, em=quando))
    return True


def situacao(pedido: FilaPedido, hoje: date) -> dict:
    entregue = pedido.fase == ENTREGUE
    atrasado = bool(pedido.prazo and not entregue and pedido.prazo < hoje)
    entregue_no_mes = False
    if entregue and pedido.entregue_em is not None:
        dia = data_local(pedido.entregue_em)
        entregue_no_mes = (dia.year, dia.month) == (hoje.year, hoje.month)
    return {
        "atrasado": atrasado,
        "dias_atraso": (hoje - pedido.prazo).days if atrasado and pedido.prazo else 0,
        "prazo_hoje": bool(pedido.prazo and not entregue and pedido.prazo == hoje),
        "entregue_no_mes": entregue_no_mes,
    }


def resumo(pedidos: list[FilaPedido], hoje: date) -> dict:
    contagem = {"pendentes": 0, "atrasados": 0, "aguardando": 0, "entregues_mes": 0}
    for pedido in pedidos:
        sit = situacao(pedido, hoje)
        if pedido.fase != ENTREGUE:
            contagem["pendentes"] += 1
            if pedido.travado:
                contagem["aguardando"] += 1
        if sit["atrasado"]:
            contagem["atrasados"] += 1
        if sit["entregue_no_mes"]:
            contagem["entregues_mes"] += 1
    return contagem


def tempos_por_fase(pedido: FilaPedido, referencia: datetime | None = None) -> list[dict]:
    """Histórico com quantos dias (de calendário, em Belém) o pedido ficou em cada fase.
    A última linha é a fase atual; para "entregue" ela não conta dias."""
    fim_geral = referencia or agora()
    linhas = sorted(pedido.historico, key=lambda h: (com_fuso(h.em), h.id or 0))
    saida: list[dict] = []
    for indice, linha in enumerate(linhas):
        inicio = com_fuso(linha.em)
        proxima = linhas[indice + 1] if indice + 1 < len(linhas) else None
        ate = com_fuso(proxima.em) if proxima else None
        atual = proxima is None
        if atual and linha.fase == ENTREGUE:
            dias = 0
        else:
            dias = max(0, (data_local(ate or fim_geral) - data_local(inicio)).days)
        saida.append({"fase": linha.fase, "em": inicio, "ate": ate, "dias": dias, "atual": atual})
    return saida
