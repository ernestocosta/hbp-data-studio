from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.dependencies.auth import CurrentUser, require_role
from app.database.postgres.session import get_db
from app.models.access import (
    AccessAuditEvent,
    AccessDomain,
    AccessRequest,
    AccessRole,
    OrganizationalUnit,
    UserAccessAssignment,
)
from app.models.platform import PlatformUser
from app.schemas.access import (
    AccessOverviewResponse,
    AccessRequestResponse,
    AccessRequestReview,
    AccessUserResponse,
    AssignmentCreate,
    AssignmentResponse,
    AuditEventResponse,
    DomainResponse,
    OrganizationalUnitResponse,
    PermissionResponse,
    RoleResponse,
)

router = APIRouter(prefix="/admin/access", tags=["admin-access"])
admin_required = require_role("admin")
AdminUser = Annotated[CurrentUser, Depends(admin_required)]
DbSession = Annotated[Session, Depends(get_db)]


def _assignment_response(item: UserAccessAssignment) -> AssignmentResponse:
    return AssignmentResponse(
        id=item.id,
        role_slug=item.role.slug,
        role_name=item.role.name,
        domain_slug=item.domain.slug if item.domain else None,
        domain_name=item.domain.name if item.domain else None,
        organizational_unit_id=item.organizational_unit_id,
        organizational_unit_name=item.organizational_unit.name
        if item.organizational_unit
        else None,
        granted_at=item.granted_at,
        expires_at=item.expires_at,
    )


@router.get("/overview", response_model=AccessOverviewResponse)
def overview(
    _: AdminUser,
    db: DbSession,
) -> AccessOverviewResponse:
    roles = db.scalars(
        select(AccessRole)
        .where(AccessRole.is_active.is_(True))
        .options(selectinload(AccessRole.permissions))
        .order_by(AccessRole.name)
    ).all()
    domains = db.scalars(
        select(AccessDomain)
        .where(AccessDomain.is_active.is_(True))
        .order_by(AccessDomain.name)
    ).all()
    units = db.scalars(
        select(OrganizationalUnit)
        .where(OrganizationalUnit.is_active.is_(True))
        .order_by(OrganizationalUnit.name)
    ).all()
    assignments = (
        db.scalars(
            select(UserAccessAssignment).where(UserAccessAssignment.is_active.is_(True))
        )
        .unique()
        .all()
    )
    by_user: dict[str, list[UserAccessAssignment]] = {}
    for assignment in assignments:
        by_user.setdefault(assignment.cd_usuario, []).append(assignment)

    users = db.scalars(select(PlatformUser).order_by(PlatformUser.nm_usuario)).all()
    return AccessOverviewResponse(
        roles=[
            RoleResponse(
                slug=role.slug,
                name=role.name,
                description=role.description,
                permissions=[
                    PermissionResponse(code=p.code, name=p.name)
                    for p in role.permissions
                ],
            )
            for role in roles
        ],
        domains=[
            DomainResponse(
                id=domain.id,
                slug=domain.slug,
                name=domain.name,
                description=domain.description,
            )
            for domain in domains
        ],
        organizational_units=[
            OrganizationalUnitResponse(
                id=unit.id, code=unit.code, name=unit.name, unit_type=unit.unit_type
            )
            for unit in units
        ],
        users=[
            AccessUserResponse(
                cd_usuario=user.cd_usuario,
                name=user.nm_usuario,
                email=user.ds_email,
                legacy_role=user.role,
                is_active=user.is_active,
                assignments=[
                    _assignment_response(a) for a in by_user.get(user.cd_usuario, [])
                ],
            )
            for user in users
        ],
    )


@router.post(
    "/users/{cd_usuario}/assignments",
    response_model=AssignmentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_assignment(
    cd_usuario: str,
    payload: AssignmentCreate,
    current_user: AdminUser,
    db: DbSession,
) -> AssignmentResponse:
    user = db.get(PlatformUser, cd_usuario)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuário não encontrado.")

    role = db.scalar(
        select(AccessRole).where(
            AccessRole.slug == payload.role_slug, AccessRole.is_active.is_(True)
        )
    )
    if role is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Papel inválido ou inativo.")

    domain = None
    if payload.domain_slug:
        domain = db.scalar(
            select(AccessDomain).where(
                AccessDomain.slug == payload.domain_slug,
                AccessDomain.is_active.is_(True),
            )
        )
        if domain is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "Domínio inválido ou inativo."
            )

    unit = None
    if payload.organizational_unit_id is not None:
        unit = db.get(OrganizationalUnit, payload.organizational_unit_id)
        if unit is None or not unit.is_active:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "Setor inválido ou inativo."
            )

    domain_condition = (
        UserAccessAssignment.domain_id == domain.id
        if domain
        else UserAccessAssignment.domain_id.is_(None)
    )
    unit_condition = (
        UserAccessAssignment.organizational_unit_id == unit.id
        if unit
        else UserAccessAssignment.organizational_unit_id.is_(None)
    )
    existing = db.scalar(
        select(UserAccessAssignment).where(
            UserAccessAssignment.cd_usuario == cd_usuario,
            UserAccessAssignment.role_id == role.id,
            domain_condition,
            unit_condition,
        )
    )
    if existing is not None and existing.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, "Este acesso já está concedido.")

    if existing is not None:
        assignment = existing
        assignment.is_active = True
        assignment.granted_by = current_user.cd_usuario
        assignment.granted_at = datetime.now(UTC)
        assignment.expires_at = payload.expires_at
        assignment.revoked_at = None
        assignment.revoked_by = None
    else:
        assignment = UserAccessAssignment(
            cd_usuario=cd_usuario,
            role_id=role.id,
            domain_id=domain.id if domain else None,
            organizational_unit_id=unit.id if unit else None,
            granted_by=current_user.cd_usuario,
            expires_at=payload.expires_at,
        )
        db.add(assignment)
    db.flush()
    db.add(
        AccessAuditEvent(
            actor_cd_usuario=current_user.cd_usuario,
            action="access.granted",
            target_type="user_access_assignment",
            target_id=str(assignment.id),
            details={
                "cd_usuario": cd_usuario,
                "role": role.slug,
                "domain": domain.slug if domain else None,
                "organizational_unit_id": unit.id if unit else None,
            },
        )
    )
    db.commit()
    db.refresh(assignment)
    return _assignment_response(assignment)


@router.delete("/assignments/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_assignment(
    assignment_id: int,
    current_user: AdminUser,
    db: DbSession,
) -> None:
    assignment = db.get(UserAccessAssignment, assignment_id)
    if assignment is None or not assignment.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Acesso ativo não encontrado.")

    assignment.is_active = False
    assignment.revoked_at = datetime.now(UTC)
    assignment.revoked_by = current_user.cd_usuario
    db.add(
        AccessAuditEvent(
            actor_cd_usuario=current_user.cd_usuario,
            action="access.revoked",
            target_type="user_access_assignment",
            target_id=str(assignment.id),
            details={"cd_usuario": assignment.cd_usuario},
        )
    )
    db.commit()


@router.get("/audit-events", response_model=list[AuditEventResponse])
def list_audit_events(
    _: AdminUser,
    db: DbSession,
    actor_cd_usuario: str | None = None,
    action: str | None = None,
    target_type: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
) -> list[AccessAuditEvent]:
    """Trilha de auditoria (quem fez o quê, quando) — hoje cobre concessão/revogação
    de acesso; a UI mencionava essa trilha em `AccessAdminPage.tsx` mas não havia
    endpoint pra consultar."""
    query = select(AccessAuditEvent).order_by(
        AccessAuditEvent.created_at.desc(), AccessAuditEvent.id.desc()
    )
    if actor_cd_usuario:
        query = query.where(AccessAuditEvent.actor_cd_usuario == actor_cd_usuario)
    if action:
        query = query.where(AccessAuditEvent.action == action)
    if target_type:
        query = query.where(AccessAuditEvent.target_type == target_type)
    return list(db.scalars(query.limit(limit)).all())


def _access_request_response(
    item: AccessRequest, user: PlatformUser
) -> AccessRequestResponse:
    return AccessRequestResponse(
        id=item.id,
        cd_usuario=item.cd_usuario,
        nome=user.nm_usuario,
        email=user.ds_email,
        status=item.status,
        review_notes=item.review_notes,
        reviewed_by=item.reviewed_by,
        reviewed_at=item.reviewed_at,
        created_at=item.created_at,
    )


@router.get("/requests", response_model=list[AccessRequestResponse])
def list_access_requests(
    _: AdminUser,
    db: DbSession,
    status_filter: str | None = Query(default="pending", alias="status"),
) -> list[AccessRequestResponse]:
    """Fila de solicitações de acesso (primeiro login via SoulMV, ou reativação
    de conta soft-deletada). Por padrão só mostra as pendentes."""
    query = select(AccessRequest, PlatformUser).join(
        PlatformUser, PlatformUser.cd_usuario == AccessRequest.cd_usuario
    )
    if status_filter:
        query = query.where(AccessRequest.status == status_filter)
    query = query.order_by(AccessRequest.created_at.desc(), AccessRequest.id.desc())
    rows = db.execute(query).all()
    return [_access_request_response(request, user) for request, user in rows]


@router.post("/requests/{request_id}/approve", response_model=AccessRequestResponse)
def approve_access_request(
    request_id: int,
    payload: AccessRequestReview,
    current_user: AdminUser,
    db: DbSession,
) -> AccessRequestResponse:
    access_request = db.get(AccessRequest, request_id)
    if access_request is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Solicitação não encontrada.")
    if access_request.status != "pending":
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Esta solicitação já foi revisada."
        )

    access_request.status = "approved"
    access_request.review_notes = payload.review_notes
    access_request.reviewed_by = current_user.cd_usuario
    access_request.reviewed_at = datetime.now(UTC)
    db.add(
        AccessAuditEvent(
            actor_cd_usuario=current_user.cd_usuario,
            action="access_request.approved",
            target_type="access_request",
            target_id=str(access_request.id),
            details={"cd_usuario": access_request.cd_usuario},
        )
    )
    db.commit()
    db.refresh(access_request)

    user = db.get(PlatformUser, access_request.cd_usuario)
    return _access_request_response(access_request, user)


@router.post("/requests/{request_id}/reject", response_model=AccessRequestResponse)
def reject_access_request(
    request_id: int,
    payload: AccessRequestReview,
    current_user: AdminUser,
    db: DbSession,
) -> AccessRequestResponse:
    access_request = db.get(AccessRequest, request_id)
    if access_request is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Solicitação não encontrada.")
    if access_request.status != "pending":
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Esta solicitação já foi revisada."
        )

    access_request.status = "rejected"
    access_request.review_notes = payload.review_notes
    access_request.reviewed_by = current_user.cd_usuario
    access_request.reviewed_at = datetime.now(UTC)
    db.add(
        AccessAuditEvent(
            actor_cd_usuario=current_user.cd_usuario,
            action="access_request.rejected",
            target_type="access_request",
            target_id=str(access_request.id),
            details={"cd_usuario": access_request.cd_usuario},
        )
    )
    db.commit()
    db.refresh(access_request)

    user = db.get(PlatformUser, access_request.cd_usuario)
    return _access_request_response(access_request, user)
