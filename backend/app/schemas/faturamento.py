from datetime import date, datetime

from pydantic import BaseModel

BUCKETS = ("0-30", "31-60", "61-90", "90+")
SITUACOES = (
    "aberta",
    "fechada_sem_remessa",
    "em_remessa_aberta",
    "remessa_fechada_aguardando_entrega",
    "entregue_aguardando_pagamento",
    "paga",
)


class ContaRetida(BaseModel):
    origem: str  # "internacao" | "ambulatorial"
    cd_conta: int
    cd_convenio: int
    nm_convenio: str
    valor: float
    dt_referencia: datetime
    dias_retida: int
    bucket: str


class ConvenioResumo(BaseModel):
    cd_convenio: int
    nm_convenio: str
    qtd_contas: int
    valor_total: float
    qtd_vencidas: int  # fora do prazo (bucket "90+" adiante, ver regra)
    valor_vencido: float


class BucketResumo(BaseModel):
    bucket: str
    qtd_contas: int
    valor_total: float


class FaturamentoResumo(BaseModel):
    dias_prazo: int
    qtd_contas: int
    valor_total: float
    qtd_fora_prazo: int
    valor_fora_prazo: float
    por_bucket: list[BucketResumo]
    por_convenio: list[ConvenioResumo]


class SituacaoContaResumo(BaseModel):
    """Linha agregada (não é conta individual) — origem x situação x convênio x
    competência. Ver docs/MAPEAMENTO-FATURAMENTO.md para a definição de cada
    situação (não é um campo nativo do MV, é derivado de SN_FECHADA/CD_REMESSA/
    REMESSA_FATURA)."""

    origem: str  # "internacao" | "ambulatorial"
    situacao: str  # ver SITUACOES
    cd_convenio: int
    nm_convenio: str
    competencia: date
    qtd_contas: int
    valor_total: float


class CaudaFaturamentoResumo(BaseModel):
    """Linha agregada — origem x tipo_cauda x convênio x competência de
    origem (o mês em que a conta fechou, não o mês da remessa). Dois tipos:

    - `confirmada`: a conta já foi remessada, mas a remessa (`FATURA.
      DT_COMPETENCIA`) caiu exatamente no mês seguinte ao fechamento —
      perdeu o corte da própria competência por um ciclo.
    - `em_risco`: fechada na competência corrente, ainda sem nenhuma
      remessa — ainda dá tempo de entrar no ciclo atual, mas é candidata a
      virar cauda confirmada se a remessa da competência corrente fechar
      antes dela entrar.

    Não é campo nativo do MV — ver docs/MAPEAMENTO-FATURAMENTO.md."""

    origem: str  # "internacao" | "ambulatorial"
    tipo_cauda: str  # "confirmada" | "em_risco"
    cd_convenio: int
    nm_convenio: str
    competencia_origem: date
    qtd_contas: int
    valor_total: float


class ContaSemFaturaLocalizacao(BaseModel):
    """Atendimento de internação sem nenhum registro em REG_FAT ainda — conta
    que 'não chegou' no faturamento. `origem_localizacao` diz de onde vem a
    localização: leito atual (ainda internado), MOVDOC (já teve alta e o
    prontuário físico já foi protocolado pra algum setor) ou a própria ala de
    alta (já teve alta, mas o prontuário nunca foi protocolado — ainda preso
    na origem)."""

    cd_atendimento: int
    dt_atendimento: datetime
    dt_alta: datetime | None
    sn_internado: str
    origem_localizacao: str  # "leito_atual" | "movdoc" | "ala_de_alta_sem_protocolo"
    ala_ou_setor: str | None
    leito: str | None
    dt_ultima_movimentacao: datetime | None
    dias_sem_fatura: int
