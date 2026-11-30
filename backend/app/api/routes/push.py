from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.core.config import get_settings
from app.database.postgres.session import get_db
from app.schemas.push import SubscriptionRequest, TestPushResult, VapidPublicKeyResponse
from app.services import push_service

router = APIRouter(prefix="/push", tags=["push"])


@router.get("/public-key", response_model=VapidPublicKeyResponse)
def public_key() -> VapidPublicKeyResponse:
    return VapidPublicKeyResponse(public_key=get_settings().vapid_public_key)


@router.post("/subscribe", status_code=204)
def subscribe(
    payload: SubscriptionRequest,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    push_service.salvar_inscricao(db, current_user.cd_usuario, payload)


@router.delete("/subscribe", status_code=204)
def unsubscribe(endpoint: str, db: Session = Depends(get_db)) -> None:
    push_service.remover_inscricao(db, endpoint)


@router.post("/test", response_model=TestPushResult)
def test(
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TestPushResult:
    enviados, falhas = push_service.enviar_para_usuario(
        db,
        current_user.cd_usuario,
        "Interface BI BP",
        "Notificação de teste — se você está vendo isso, o Web Push está funcionando.",
    )
    return TestPushResult(enviados=enviados, falhas=falhas)
