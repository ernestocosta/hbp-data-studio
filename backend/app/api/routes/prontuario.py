from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.api.dependencies.access import require_domain
from app.schemas.prontuario import (
    AtendimentoResumo,
    HistoricoProntuario,
    PacienteResumo,
    ProntuarioParado,
    TramitesResumo,
)
from app.services import prontuario_service

router = APIRouter(
    prefix="/prontuario",
    tags=["prontuario"],
    dependencies=[Depends(require_domain("prontuario"))],
)


@router.get("/pacientes", response_model=list[PacienteResumo])
def buscar_pacientes(q: str = Query(min_length=3)) -> list[PacienteResumo]:
    return prontuario_service.buscar_pacientes(q)


@router.get(
    "/pacientes/{cd_paciente}/atendimentos", response_model=list[AtendimentoResumo]
)
def listar_atendimentos(cd_paciente: int) -> list[AtendimentoResumo]:
    return prontuario_service.listar_atendimentos(cd_paciente)


@router.get(
    "/atendimentos/{cd_atendimento}/movimentacao", response_model=HistoricoProntuario
)
def historico_movimentacao(cd_atendimento: int) -> HistoricoProntuario:
    historico = prontuario_service.historico_movimentacao(cd_atendimento)
    if not historico.movimentacoes:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "Nenhuma movimentação de prontuário encontrada para este atendimento.",
        )
    return historico


@router.get("/tramites/resumo", response_model=TramitesResumo)
def resumo_tramites(
    bucket: str | None = Query(default=None),
    setor: str | None = Query(default=None),
) -> TramitesResumo:
    return prontuario_service.resumo_tramites(bucket=bucket, setor=setor)


@router.get("/tramites", response_model=list[ProntuarioParado])
def listar_tramites(
    bucket: str | None = Query(default=None),
    setor: str | None = Query(default=None),
) -> list[ProntuarioParado]:
    return prontuario_service.listar_tramites(bucket=bucket, setor=setor)
