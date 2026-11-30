from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.dependencies.access import require_domain
from app.schemas.faturamento import (
    CaudaFaturamentoResumo,
    ContaRetida,
    ContaSemFaturaLocalizacao,
    FaturamentoResumo,
    SituacaoContaResumo,
)
from app.services import faturamento_service

router = APIRouter(
    prefix="/faturamento",
    tags=["faturamento"],
    dependencies=[Depends(require_domain("faturamento"))],
)


@router.get("/contas-retidas/resumo", response_model=FaturamentoResumo)
def resumo(
    dias_prazo: Annotated[int, Query(ge=1)] = 30,
    bucket: str | None = None,
    cd_convenio: int | None = None,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
) -> FaturamentoResumo:
    return faturamento_service.resumo_contas_retidas(
        dias_prazo=dias_prazo,
        bucket=bucket,
        cd_convenio=cd_convenio,
        dt_inicio=dt_inicio,
        dt_fim=dt_fim,
    )


@router.get("/contas-retidas", response_model=list[ContaRetida])
def listar(
    bucket: str | None = None,
    cd_convenio: int | None = None,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
) -> list[ContaRetida]:
    return faturamento_service.listar_contas_retidas(
        bucket=bucket, cd_convenio=cd_convenio, dt_inicio=dt_inicio, dt_fim=dt_fim
    )


@router.get("/situacao-contas", response_model=list[SituacaoContaResumo])
def situacao_contas(
    cd_convenio: int | None = None,
    situacao: str | None = None,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
) -> list[SituacaoContaResumo]:
    return faturamento_service.listar_situacao_contas(
        cd_convenio=cd_convenio, situacao=situacao, dt_inicio=dt_inicio, dt_fim=dt_fim
    )


@router.get("/contas-sem-fatura", response_model=list[ContaSemFaturaLocalizacao])
def contas_sem_fatura(dt_inicio: date | None = None) -> list[ContaSemFaturaLocalizacao]:
    return faturamento_service.listar_contas_sem_fatura(dt_inicio=dt_inicio)


@router.get("/cauda", response_model=list[CaudaFaturamentoResumo])
def cauda(
    cd_convenio: int | None = None,
    tipo_cauda: str | None = None,
    dt_inicio: date | None = None,
    dt_fim: date | None = None,
) -> list[CaudaFaturamentoResumo]:
    return faturamento_service.listar_cauda_faturamento(
        cd_convenio=cd_convenio, tipo_cauda=tipo_cauda, dt_inicio=dt_inicio, dt_fim=dt_fim
    )
