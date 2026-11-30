"""fluxo de aprovação de primeiro acesso via SoulMV

Revision ID: b3f8a1d9e214
Revises: b9d4e7f2a815
Create Date: 2026-09-21 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b3f8a1d9e214"
down_revision: str | None = "b9d4e7f2a815"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "platform_users",
        sa.Column(
            "auth_source",
            sa.String(length=10),
            server_default="soulmv",
            nullable=False,
        ),
    )
    op.add_column(
        "platform_users",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "access_requests",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("cd_usuario", sa.String(length=20), nullable=False),
        sa.Column(
            "status", sa.String(length=20), server_default="pending", nullable=False
        ),
        sa.Column("review_notes", sa.Text(), nullable=True),
        sa.Column("reviewed_by", sa.String(length=20), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["cd_usuario"], ["platform_users.cd_usuario"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["reviewed_by"], ["platform_users.cd_usuario"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_access_requests_cd_usuario", "access_requests", ["cd_usuario"]
    )
    op.create_index("ix_access_requests_status", "access_requests", ["status"])

    # Grandfathering: usuários que já tinham acesso antes deste fluxo existir não
    # podem ficar bloqueados esperando uma aprovação que nunca vai acontecer.
    # Mesmo padrão usado na migration a81f6c9e2d10 (fundação RBAC) ao preservar o
    # acesso corrente durante a transição.
    op.execute(
        sa.text(
            "INSERT INTO access_requests (cd_usuario, status, reviewed_at, review_notes) "
            "SELECT cd_usuario, 'approved', now(), "
            "'Migrado automaticamente — acesso já existia antes deste fluxo.' "
            "FROM platform_users"
        )
    )


def downgrade() -> None:
    op.drop_index("ix_access_requests_status", table_name="access_requests")
    op.drop_index("ix_access_requests_cd_usuario", table_name="access_requests")
    op.drop_table("access_requests")
    op.drop_column("platform_users", "deleted_at")
    op.drop_column("platform_users", "auth_source")
