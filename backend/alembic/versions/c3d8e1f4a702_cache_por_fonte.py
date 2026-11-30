"""cache por fonte de outra conexão (semantic_datasets.cache_seconds)

Revision ID: c3d8e1f4a702
Revises: a7c3e9d2f514
Create Date: 2026-10-28 16:00:00.000000

Fonte de outra conexão (SQL Server, PostgreSQL…) traz as linhas e agrega em Python;
as linhas ficam em cache. Vazio = padrão de 60 s; 0 = sem cache.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c3d8e1f4a702"
down_revision: str | None = "a7c3e9d2f514"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("semantic_datasets", sa.Column("cache_seconds", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("semantic_datasets", "cache_seconds")
