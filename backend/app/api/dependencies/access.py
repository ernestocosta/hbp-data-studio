from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.database.postgres.session import get_db
from app.models.access import AccessDomain, AccessRole, UserAccessAssignment

AuthenticatedUser = Annotated[CurrentUser, Depends(get_current_user)]
DbSession = Annotated[Session, Depends(get_db)]


def _active_assignments_query(cd_usuario: str):
    now = datetime.now(UTC)
    return select(UserAccessAssignment).where(
        UserAccessAssignment.cd_usuario == cd_usuario,
        UserAccessAssignment.is_active.is_(True),
        or_(
            UserAccessAssignment.expires_at.is_(None),
            UserAccessAssignment.expires_at > now,
        ),
    )


def user_domain_ids(db: Session, user: CurrentUser) -> set[int] | None:
    """Dominios permitidos; ``None`` representa acesso global."""
    if user.role == "admin":
        return None
    assignments = list(db.scalars(_active_assignments_query(user.cd_usuario)).all())
    if any(item.domain_id is None for item in assignments):
        return None
    return {item.domain_id for item in assignments if item.domain_id is not None}


def user_domain_slugs(db: Session, user: CurrentUser) -> list[str]:
    domain_ids = user_domain_ids(db, user)
    if domain_ids is None:
        return ["*"]
    if not domain_ids:
        return []
    return list(
        db.scalars(
            select(AccessDomain.slug)
            .where(AccessDomain.id.in_(domain_ids), AccessDomain.is_active.is_(True))
            .order_by(AccessDomain.slug)
        ).all()
    )


def user_role_slugs(db: Session, user: CurrentUser) -> list[str]:
    if user.role == "admin":
        return ["admin"]
    return sorted(
        {
            assignment.role.slug
            for assignment in db.scalars(_active_assignments_query(user.cd_usuario)).all()
            if assignment.role.is_active
        }
    )


def require_domain(domain_slug: str):
    def dependency(
        user: AuthenticatedUser,
        db: DbSession,
    ) -> CurrentUser:
        domain_ids = user_domain_ids(db, user)
        if domain_ids is None:
            return user
        domain_id = db.scalar(
            select(AccessDomain.id).where(
                AccessDomain.slug == domain_slug, AccessDomain.is_active.is_(True)
            )
        )
        if domain_id not in domain_ids:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "Sem permissao para este dominio."
            )
        return user

    return dependency


def user_has_assigned_role(db: Session, cd_usuario: str, role_slugs: set[str]) -> bool:
    """Checa `user_access_assignments` (não o `platform_users.role` legado).

    É o papel concedido pelo painel /admin/accessos que conta aqui — não basta
    ter uma linha, ela precisa estar ativa e (se tiver validade) ainda não ter
    expirado.
    """
    assignment = db.scalar(
        _active_assignments_query(cd_usuario)
        .join(AccessRole, UserAccessAssignment.role_id == AccessRole.id)
        .where(
            AccessRole.slug.in_(role_slugs),
        )
    )
    return assignment is not None


def user_has_domain_role(
    db: Session,
    cd_usuario: str,
    role_slugs: set[str],
    domain_id: int | None,
) -> bool:
    assignment = db.scalar(
        _active_assignments_query(cd_usuario)
        .join(AccessRole, UserAccessAssignment.role_id == AccessRole.id)
        .where(
            AccessRole.slug.in_(role_slugs),
            or_(
                UserAccessAssignment.domain_id.is_(None),
                UserAccessAssignment.domain_id == domain_id,
            ),
        )
    )
    return assignment is not None


def require_assigned_role(*role_slugs: str):
    """Como `require_role`, mas consulta os papéis concedidos via
    `/admin/accessos` em vez do único `platform_users.role` legado — é o que
    permite que alguém promovido a "creator"/"governance" pelo painel realmente
    ganhe acesso, sem esperar um novo campo no JWT.

    `role == "admin"` no token continua liberando direto (mesmo atalho que
    `require_role` já usava), porque promoção manual de admin direto no
    Postgres (`platform_users.role`) é um caminho documentado em
    docs/SEGURANCA.md e não necessariamente cria uma linha de assignment.
    """
    allowed = set(role_slugs)

    def dependency(
        user: AuthenticatedUser,
        db: DbSession,
    ) -> CurrentUser:
        if user.role == "admin":
            return user
        if not user_has_assigned_role(db, user.cd_usuario, allowed):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "Sem permissão para este recurso."
            )
        return user

    return dependency
