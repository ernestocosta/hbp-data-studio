from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models.access import AccessRequest
from app.models.platform import PlatformUser


def _latest_request(db: Session, cd_usuario: str) -> AccessRequest | None:
    return db.scalar(
        select(AccessRequest)
        .where(AccessRequest.cd_usuario == cd_usuario)
        .order_by(AccessRequest.created_at.desc(), AccessRequest.id.desc())
    )


def is_pending(db: Session, cd_usuario: str) -> bool:
    """Estado atual de aprovação, sempre lido do banco (nunca do token).

    Sem nenhuma solicitação registrada, o usuário é considerado aprovado —
    cobre tanto os bypasses locais de desenvolvimento (que nunca criam
    solicitação) quanto contas anteriores a este fluxo, migradas como
    aprovadas em `access_requests`.
    """
    latest = _latest_request(db, cd_usuario)
    if latest is None:
        return False
    return latest.status != "approved"


def sync_soulmv_login(
    db: Session, platform_user: PlatformUser, *, is_new_user: bool
) -> bool:
    """Aplica a política de aprovação de acesso a um login validado no SoulMV.

    Levanta 403 se a conta estiver desativada sem ter sido removida
    (reativação não é automática nesse caso). Reativa contas soft-deletadas
    que voltam a logar, mas fecha a pendência antiga e exige nova aprovação.
    Nunca chamar para os bypasses locais de desenvolvimento — essas contas
    não passam por este fluxo.
    """
    if is_new_user:
        db.add(AccessRequest(cd_usuario=platform_user.cd_usuario))
        # A sessão usa autoflush=False (ver database/postgres/session.py) — sem
        # este flush, uma checagem de `is_pending()` feita antes do próximo
        # commit não enxergaria esta linha, porque ela roda uma query nova
        # contra o banco, não contra o identity map da sessão.
        db.flush()
        return True

    if not platform_user.is_active:
        if platform_user.deleted_at is None:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Sua conta foi desativada. Entre em contato com o administrador "
                "do sistema.",
            )
        platform_user.is_active = True
        platform_user.deleted_at = None
        db.execute(
            update(AccessRequest)
            .where(
                AccessRequest.cd_usuario == platform_user.cd_usuario,
                AccessRequest.status == "pending",
            )
            .values(
                status="rejected",
                review_notes="Usuário reativado — nova solicitação necessária.",
                reviewed_at=datetime.now(UTC),
            )
        )
        db.add(AccessRequest(cd_usuario=platform_user.cd_usuario))
        db.flush()
        return True

    return is_pending(db, platform_user.cd_usuario)
