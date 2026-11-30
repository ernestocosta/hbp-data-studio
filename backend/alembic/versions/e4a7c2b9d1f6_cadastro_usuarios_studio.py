"""cadastro de usuários do Studio (estilo weKnow): contas locais, grupos e
liberação de pastas/painéis

Revision ID: e4a7c2b9d1f6
Revises: d8f2a6c4e913
Create Date: 2026-10-26 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e4a7c2b9d1f6"
down_revision: str | None = "d8f2a6c4e913"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("platform_users", sa.Column("password_hash", sa.String(length=255), nullable=True))
    op.add_column(
        "platform_users",
        sa.Column("must_change_password", sa.Boolean(), server_default="false", nullable=False),
    )
    op.add_column("platform_users", sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("platform_users", sa.Column("ds_celular", sa.String(length=30), nullable=True))
    op.add_column(
        "platform_users",
        sa.Column("acesso_irrestrito", sa.Boolean(), server_default="false", nullable=False),
    )
    op.add_column("platform_users", sa.Column("papeis", sa.JSON(), nullable=True))
    op.add_column("platform_users", sa.Column("created_by", sa.String(length=20), nullable=True))

    op.create_table(
        "user_groups",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("nome", sa.String(length=100), nullable=False),
        sa.Column("descricao", sa.String(length=400), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("nome"),
    )
    op.create_table(
        "user_group_members",
        sa.Column("group_id", sa.Integer(), nullable=False),
        sa.Column("cd_usuario", sa.String(length=20), nullable=False),
        sa.ForeignKeyConstraint(["group_id"], ["user_groups.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["cd_usuario"], ["platform_users.cd_usuario"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("group_id", "cd_usuario"),
    )
    op.create_table(
        "painel_liberacoes",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("tipo", sa.String(length=10), nullable=False),
        sa.Column("alvo_id", sa.Integer(), nullable=False),
        sa.Column("cd_usuario", sa.String(length=20), nullable=True),
        sa.Column("group_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["cd_usuario"], ["platform_users.cd_usuario"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["group_id"], ["user_groups.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_painel_liberacoes_alvo_id", "painel_liberacoes", ["alvo_id"])
    op.create_index("ix_painel_liberacoes_cd_usuario", "painel_liberacoes", ["cd_usuario"])
    op.create_index("ix_painel_liberacoes_group_id", "painel_liberacoes", ["group_id"])


def downgrade() -> None:
    op.drop_index("ix_painel_liberacoes_group_id", table_name="painel_liberacoes")
    op.drop_index("ix_painel_liberacoes_cd_usuario", table_name="painel_liberacoes")
    op.drop_index("ix_painel_liberacoes_alvo_id", table_name="painel_liberacoes")
    op.drop_table("painel_liberacoes")
    op.drop_table("user_group_members")
    op.drop_table("user_groups")
    for coluna in (
        "created_by",
        "papeis",
        "acesso_irrestrito",
        "ds_celular",
        "expires_at",
        "must_change_password",
        "password_hash",
    ):
        op.drop_column("platform_users", coluna)
