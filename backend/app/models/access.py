from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    String,
    Table,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.postgres.session import Base

role_permissions = Table(
    "role_permissions",
    Base.metadata,
    Column(
        "role_id", ForeignKey("access_roles.id", ondelete="CASCADE"), primary_key=True
    ),
    Column(
        "permission_code",
        ForeignKey("access_permissions.code", ondelete="CASCADE"),
        primary_key=True,
    ),
)


class AccessPermission(Base):
    __tablename__ = "access_permissions"

    code: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(400), nullable=True)


class AccessRole(Base):
    __tablename__ = "access_roles"
    __table_args__ = (UniqueConstraint("slug"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str | None] = mapped_column(String(400), nullable=True)
    is_system: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )

    permissions: Mapped[list[AccessPermission]] = relationship(
        secondary=role_permissions, lazy="selectin"
    )


class AccessDomain(Base):
    __tablename__ = "access_domains"
    __table_args__ = (UniqueConstraint("slug"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str | None] = mapped_column(String(400), nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )


class OrganizationalUnit(Base):
    __tablename__ = "organizational_units"
    __table_args__ = (UniqueConstraint("code"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    unit_type: Mapped[str] = mapped_column(
        String(30), default="setor", server_default="setor"
    )
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("organizational_units.id", ondelete="SET NULL"), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )


class UserAccessAssignment(Base):
    __tablename__ = "user_access_assignments"
    __table_args__ = (
        UniqueConstraint(
            "cd_usuario",
            "role_id",
            "domain_id",
            "organizational_unit_id",
            name="uq_user_access_scope",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    cd_usuario: Mapped[str] = mapped_column(
        String(20),
        ForeignKey("platform_users.cd_usuario", ondelete="CASCADE"),
        index=True,
    )
    role_id: Mapped[int] = mapped_column(ForeignKey("access_roles.id"), index=True)
    domain_id: Mapped[int | None] = mapped_column(
        ForeignKey("access_domains.id"), nullable=True, index=True
    )
    organizational_unit_id: Mapped[int | None] = mapped_column(
        ForeignKey("organizational_units.id"), nullable=True, index=True
    )
    granted_by: Mapped[str | None] = mapped_column(
        String(20), ForeignKey("platform_users.cd_usuario"), nullable=True
    )
    granted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    revoked_by: Mapped[str | None] = mapped_column(
        String(20), ForeignKey("platform_users.cd_usuario"), nullable=True
    )

    role: Mapped[AccessRole] = relationship(lazy="joined")
    domain: Mapped[AccessDomain | None] = relationship(lazy="joined")
    organizational_unit: Mapped[OrganizationalUnit | None] = relationship(lazy="joined")


class AccessRequest(Base):
    """Solicitação de acesso pendente até um admin aprovar (ou rejeitar).

    Criada automaticamente no primeiro login via SoulMV de um `cd_usuario` novo,
    ou quando uma conta desativada por soft-delete (`platform_users.deleted_at`)
    volta a logar (reativação exige nova aprovação). Ver
    `app/services/access_request_service.py` para as transições de estado.
    """

    __tablename__ = "access_requests"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    cd_usuario: Mapped[str] = mapped_column(
        String(20),
        ForeignKey("platform_users.cd_usuario", ondelete="CASCADE"),
        index=True,
    )
    status: Mapped[str] = mapped_column(
        String(20), default="pending", server_default="pending", index=True
    )
    review_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(
        String(20), ForeignKey("platform_users.cd_usuario"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class AccessAuditEvent(Base):
    __tablename__ = "access_audit_events"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    actor_cd_usuario: Mapped[str] = mapped_column(String(20), index=True)
    action: Mapped[str] = mapped_column(String(60), index=True)
    target_type: Mapped[str] = mapped_column(String(40))
    target_id: Mapped[str] = mapped_column(String(100))
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
