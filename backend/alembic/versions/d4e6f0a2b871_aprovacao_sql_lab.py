"""aprovacao de governanca pra versoes do SQL Lab

Revision ID: d4e6f0a2b871
Revises: c1a2f4e8b930
Create Date: 2026-09-24 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d4e6f0a2b871"
down_revision: str | None = "c1a2f4e8b930"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("semantic_datasets", sa.Column("pending_sql_text", sa.Text(), nullable=True))
    op.add_column(
        "semantic_datasets", sa.Column("pending_submitted_by", sa.String(length=20), nullable=True)
    )
    op.add_column(
        "semantic_datasets",
        sa.Column("pending_submitted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "semantic_datasets", sa.Column("pending_justification", sa.Text(), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("semantic_datasets", "pending_justification")
    op.drop_column("semantic_datasets", "pending_submitted_at")
    op.drop_column("semantic_datasets", "pending_submitted_by")
    op.drop_column("semantic_datasets", "pending_sql_text")
