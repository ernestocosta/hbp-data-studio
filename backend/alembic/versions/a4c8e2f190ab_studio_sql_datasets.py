"""datasets SQL governados no Studio

Revision ID: a4c8e2f190ab
Revises: f3d7b2c9a410
Create Date: 2026-09-09 18:10:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a4c8e2f190ab"
down_revision: str | None = "f3d7b2c9a410"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("semantic_datasets", sa.Column("sql_text", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("semantic_datasets", "sql_text")
