from datetime import datetime

from pydantic import BaseModel


class PacienteResumo(BaseModel):
    cd_paciente: int
    nm_paciente: str
    nr_cpf: str | None
    nr_same: str | None
    dt_nascimento: datetime | None


class AtendimentoResumo(BaseModel):
    cd_atendimento: int
    dt_atendimento: datetime
    dt_alta: datetime | None
    tp_atendimento: str
    sn_internado: str


class MovimentacaoProntuario(BaseModel):
    cd_protocolo_doc: int
    setor_origem: str | None
    setor_destino: str | None
    dt_envio: datetime
    nm_usuario_envio: str | None
    dt_recebimento: datetime | None
    nm_usuario_recebimento: str | None
    dt_devolucao: datetime | None
    nm_usuario_devolucao: str | None


class HistoricoProntuario(BaseModel):
    cd_atendimento: int
    localizacao_atual: str | None
    dt_localizacao_atual: datetime | None
    recebido_na_localizacao_atual: bool
    movimentacoes: list[MovimentacaoProntuario]


class ProntuarioParado(BaseModel):
    """Um prontuário atualmente 'parado' num setor intermediário (não é destino
    final esperado — ver docs/MAPEAMENTO-PRONTUARIO.md)."""

    cd_atendimento: int
    setor_atual: str
    dt_envio: datetime
    dt_recebimento: datetime | None
    dias_parado: int
    bucket: str


class SetorResumo(BaseModel):
    setor_atual: str
    qtd: int
    media_dias: float
    max_dias: int


class BucketResumoProntuario(BaseModel):
    bucket: str
    qtd: int


class TramitesResumo(BaseModel):
    qtd_total: int
    qtd_atencao: int  # bucket "31-90"
    qtd_critico: int  # bucket "90+"
    por_setor: list[SetorResumo]
    por_bucket: list[BucketResumoProntuario]
