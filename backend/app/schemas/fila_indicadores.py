from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

Fase = Literal["recebido", "levantamento", "desenvolvimento", "validacao", "entregue"]
Prioridade = Literal["baixa", "media", "alta", "urgente"]
Fonte = Literal["SOUL MV", "GLPI", "TOTVS RM", "Planilha", "Outra"]


class PedidoEntrada(BaseModel):
    titulo: str = Field(min_length=1, max_length=200)
    solicitante: str | None = Field(default=None, max_length=120)
    setor: str | None = Field(default=None, max_length=120)
    prioridade: Prioridade = "media"
    prazo: date | None = None
    fonte: Fonte = "SOUL MV"
    destino: str | None = Field(default=None, max_length=200)
    descricao: str | None = None
    notas: str | None = None
    fase: Fase = "recebido"
    travado: bool = False
    motivo: str | None = Field(default=None, max_length=500)
    numero_chamado: str | None = Field(default=None, max_length=60)

    @field_validator("titulo", mode="before")
    @classmethod
    def _titulo(cls, valor: object) -> object:
        return valor.strip() if isinstance(valor, str) else valor

    @field_validator(
        "solicitante", "setor", "destino", "descricao", "notas", "motivo", "numero_chamado", mode="before"
    )
    @classmethod
    def _vazio_vira_nulo(cls, valor: object) -> object:
        if isinstance(valor, str):
            valor = valor.strip()
            return valor or None
        return valor


class MudarFase(BaseModel):
    fase: Fase


class PedidoOut(BaseModel):
    id: int
    codigo: str
    titulo: str
    solicitante: str | None
    setor: str | None
    prioridade: Prioridade
    prazo: date | None
    fonte: Fonte
    destino: str | None
    descricao: str | None
    notas: str | None
    fase: Fase
    travado: bool
    motivo: str | None
    numero_chamado: str | None
    criado: datetime
    atualizado: datetime
    entregue_em: datetime | None
    # Calculados no fuso America/Belem (ver services/fila_indicadores.py).
    atrasado: bool
    dias_atraso: int
    prazo_hoje: bool
    entregue_no_mes: bool


class HistoricoOut(BaseModel):
    fase: Fase
    em: datetime
    ate: datetime | None
    dias: int
    atual: bool


class PedidoDetalheOut(PedidoOut):
    historico: list[HistoricoOut]


class ResumoOut(BaseModel):
    pendentes: int
    atrasados: int
    aguardando: int
    entregues_mes: int


class FilaOut(BaseModel):
    hoje: date
    resumo: ResumoOut
    itens: list[PedidoOut]
