import json
import logging

from pywebpush import WebPushException, webpush
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.push import PushSubscription
from app.schemas.push import SubscriptionRequest

logger = logging.getLogger(__name__)


def salvar_inscricao(
    db: Session, cd_usuario: str, payload: SubscriptionRequest
) -> None:
    existente = db.scalar(
        select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint)
    )
    if existente:
        existente.cd_usuario = cd_usuario
        existente.p256dh = payload.keys.p256dh
        existente.auth = payload.keys.auth
    else:
        db.add(
            PushSubscription(
                cd_usuario=cd_usuario,
                endpoint=payload.endpoint,
                p256dh=payload.keys.p256dh,
                auth=payload.keys.auth,
            )
        )
    db.commit()


def remover_inscricao(db: Session, endpoint: str) -> None:
    db.execute(delete(PushSubscription).where(PushSubscription.endpoint == endpoint))
    db.commit()


def enviar_para_usuario(
    db: Session, cd_usuario: str, titulo: str, corpo: str
) -> tuple[int, int]:
    settings = get_settings()
    if not settings.vapid_private_key:
        raise RuntimeError("VAPID_PRIVATE_KEY não configurada")

    inscricoes = db.scalars(
        select(PushSubscription).where(PushSubscription.cd_usuario == cd_usuario)
    ).all()
    enviados = 0
    falhas = 0

    for inscricao in inscricoes:
        subscription_info = {
            "endpoint": inscricao.endpoint,
            "keys": {"p256dh": inscricao.p256dh, "auth": inscricao.auth},
        }
        try:
            webpush(
                subscription_info=subscription_info,
                data=json.dumps({"title": titulo, "body": corpo}),
                vapid_private_key=settings.vapid_private_key,
                vapid_claims={"sub": settings.vapid_subject},
            )
            enviados += 1
        except WebPushException as exc:
            falhas += 1
            status_code = getattr(exc.response, "status_code", None)
            if status_code in (404, 410):
                # inscrição expirada/revogada pelo navegador — não faz sentido reter
                db.execute(
                    delete(PushSubscription).where(PushSubscription.id == inscricao.id)
                )
                db.commit()
            logger.warning(
                "push_send_failed",
                extra={"cd_usuario": cd_usuario, "status_code": status_code},
            )

    return enviados, falhas
