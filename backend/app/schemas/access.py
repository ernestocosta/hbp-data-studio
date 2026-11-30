from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class PermissionResponse(BaseModel):
    code: str
    name: str


class RoleResponse(BaseModel):
    slug: str
    name: str
    description: str | None
    permissions: list[PermissionResponse]


class DomainResponse(BaseModel):
    id: int
    slug: str
    name: str
    description: str | None


class OrganizationalUnitResponse(BaseModel):
    id: int
    code: str
    name: str
    unit_type: str


class AssignmentResponse(BaseModel):
    id: int
    role_slug: str
    role_name: str
    domain_slug: str | None
    domain_name: str | None
    organizational_unit_id: int | None
    organizational_unit_name: str | None
    granted_at: datetime
    expires_at: datetime | None


class AccessUserResponse(BaseModel):
    cd_usuario: str
    name: str
    email: str | None
    legacy_role: str
    is_active: bool
    assignments: list[AssignmentResponse]


class AccessOverviewResponse(BaseModel):
    roles: list[RoleResponse]
    domains: list[DomainResponse]
    organizational_units: list[OrganizationalUnitResponse]
    users: list[AccessUserResponse]


class AssignmentCreate(BaseModel):
    role_slug: str = Field(min_length=2, max_length=40)
    domain_slug: str | None = Field(default=None, max_length=50)
    organizational_unit_id: int | None = None
    expires_at: datetime | None = None


class AccessRequestResponse(BaseModel):
    id: int
    cd_usuario: str
    nome: str
    email: str | None
    status: str
    review_notes: str | None
    reviewed_by: str | None
    reviewed_at: datetime | None
    created_at: datetime


class AccessRequestReview(BaseModel):
    review_notes: str | None = Field(default=None, max_length=400)


class AuditEventResponse(BaseModel):
    id: int
    actor_cd_usuario: str
    action: str
    target_type: str
    target_id: str
    details: dict[str, Any]
    created_at: datetime
