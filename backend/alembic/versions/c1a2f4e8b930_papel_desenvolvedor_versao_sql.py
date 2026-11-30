"""papel Desenvolvedor e histórico de versões de SQL dos datasets

Revision ID: c1a2f4e8b930
Revises: b3f8a1d9e214
Create Date: 2026-09-23 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c1a2f4e8b930"
down_revision: str | None = "b3f8a1d9e214"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


PERMISSIONS = [
    ("queries.view", "Ver consultas SQL", "Consultar o SQL das fontes de dados nativas e do SQL Lab."),
    ("queries.edit", "Editar consultas SQL", "Editar e versionar o SQL das fontes criadas no SQL Lab."),
]

ROLE = (
    "developer",
    "Desenvolvedor",
    "Acesso de leitura ao SQL das fontes de dados e edição das fontes criadas no SQL Lab.",
)

ROLE_PERMISSION_CODES = ["queries.view", "queries.edit"]


def upgrade() -> None:
    permission_table = sa.table(
        "access_permissions",
        sa.column("code", sa.String),
        sa.column("name", sa.String),
        sa.column("description", sa.String),
    )
    role_table = sa.table(
        "access_roles",
        sa.column("slug", sa.String),
        sa.column("name", sa.String),
        sa.column("description", sa.String),
    )
    op.bulk_insert(
        permission_table,
        [
            {"code": code, "name": name, "description": description}
            for code, name, description in PERMISSIONS
        ],
    )
    op.bulk_insert(role_table, [dict(zip(("slug", "name", "description"), ROLE))])
    for permission_code in ROLE_PERMISSION_CODES:
        op.execute(
            sa.text(
                "INSERT INTO role_permissions (role_id, permission_code) "
                "SELECT id, :permission_code FROM access_roles WHERE slug = :role_slug"
            ).bindparams(role_slug=ROLE[0], permission_code=permission_code)
        )

    op.create_table(
        "semantic_dataset_change_log",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("dataset_id", sa.Integer(), nullable=False),
        sa.Column("changed_by", sa.String(length=20), nullable=False),
        sa.Column(
            "changed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("change_type", sa.String(length=20), nullable=False),
        sa.Column("previous_sql_text", sa.Text(), nullable=True),
        sa.Column("new_sql_text", sa.Text(), nullable=True),
        sa.Column("justification", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["dataset_id"], ["semantic_datasets.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_semantic_dataset_change_log_dataset_id",
        "semantic_dataset_change_log",
        ["dataset_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_semantic_dataset_change_log_dataset_id",
        table_name="semantic_dataset_change_log",
    )
    op.drop_table("semantic_dataset_change_log")
    op.execute(
        sa.text(
            "DELETE FROM role_permissions WHERE role_id = "
            "(SELECT id FROM access_roles WHERE slug = :role_slug)"
        ).bindparams(role_slug=ROLE[0])
    )
    op.execute(
        sa.text("DELETE FROM access_roles WHERE slug = :role_slug").bindparams(
            role_slug=ROLE[0]
        )
    )
    op.execute(
        sa.text(
            "DELETE FROM access_permissions WHERE code IN :codes"
        ).bindparams(sa.bindparam("codes", expanding=True)),
        {"codes": [code for code, _, _ in PERMISSIONS]},
    )
