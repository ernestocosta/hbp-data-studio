"""fila de solicitacoes de indicadores

Revision ID: c7a42d9f103b
Revises: b94f2a7c31e8
Create Date: 2026-09-09 11:30:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c7a42d9f103b"
down_revision: str | None = "b94f2a7c31e8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "indicator_requests",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("business_question", sa.Text(), nullable=False),
        sa.Column("domain_slug", sa.String(50), nullable=False),
        sa.Column("priority", sa.String(20), server_default="normal", nullable=False),
        sa.Column("requested_by", sa.String(20), nullable=False),
        sa.Column("owner", sa.String(20), nullable=True),
        sa.Column("status", sa.String(20), server_default="requested", nullable=False),
        sa.Column("desired_date", sa.Date(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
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
            ["domain_slug"], ["access_domains.slug"], ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_indicator_requests_domain_slug", "indicator_requests", ["domain_slug"]
    )
    op.create_index(
        "ix_indicator_requests_priority", "indicator_requests", ["priority"]
    )
    op.create_index(
        "ix_indicator_requests_requested_by", "indicator_requests", ["requested_by"]
    )
    op.create_index("ix_indicator_requests_owner", "indicator_requests", ["owner"])
    op.create_index("ix_indicator_requests_status", "indicator_requests", ["status"])


def downgrade() -> None:
    op.drop_index("ix_indicator_requests_status", table_name="indicator_requests")
    op.drop_index("ix_indicator_requests_owner", table_name="indicator_requests")
    op.drop_index("ix_indicator_requests_requested_by", table_name="indicator_requests")
    op.drop_index("ix_indicator_requests_priority", table_name="indicator_requests")
    op.drop_index("ix_indicator_requests_domain_slug", table_name="indicator_requests")
    op.drop_table("indicator_requests")
