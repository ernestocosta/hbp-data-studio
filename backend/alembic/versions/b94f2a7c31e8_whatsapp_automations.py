"""regras de automação e auditoria de entregas WhatsApp

Revision ID: b94f2a7c31e8
Revises: e9b51c2a7740
Create Date: 2026-09-09 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b94f2a7c31e8"
down_revision: str | None = "e9b51c2a7740"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "automation_rules",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("metric_key", sa.String(length=120), nullable=False),
        sa.Column("operator", sa.String(length=8), nullable=False),
        sa.Column("threshold_value", sa.Float(), nullable=False),
        sa.Column("schedule_label", sa.String(length=100), nullable=False),
        sa.Column("schedule_interval_minutes", sa.Integer(), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column("next_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("recipients", sa.JSON(), nullable=False),
        sa.Column("delivery_mode", sa.String(length=16), nullable=False),
        sa.Column("message_template", sa.Text(), nullable=True),
        sa.Column("template_name", sa.String(length=512), nullable=True),
        sa.Column("template_language", sa.String(length=16), nullable=True),
        sa.Column("template_components", sa.JSON(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("created_by", sa.String(length=20), nullable=False),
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
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_automation_rules_metric_key", "automation_rules", ["metric_key"]
    )
    op.create_index(
        "ix_automation_rules_next_run_at", "automation_rules", ["next_run_at"]
    )
    op.create_table(
        "automation_deliveries",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("rule_id", sa.Integer(), nullable=False),
        sa.Column("triggered_by", sa.String(length=20), nullable=False),
        sa.Column("metric_value", sa.Float(), nullable=False),
        sa.Column("threshold_matched", sa.Boolean(), nullable=False),
        sa.Column("recipient", sa.String(length=32), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("provider_message_id", sa.String(length=200), nullable=True),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["rule_id"], ["automation_rules.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_automation_deliveries_rule_id", "automation_deliveries", ["rule_id"]
    )
    op.create_index(
        "ix_automation_deliveries_status", "automation_deliveries", ["status"]
    )


def downgrade() -> None:
    op.drop_index("ix_automation_deliveries_status", table_name="automation_deliveries")
    op.drop_index(
        "ix_automation_deliveries_rule_id", table_name="automation_deliveries"
    )
    op.drop_table("automation_deliveries")
    op.drop_index("ix_automation_rules_next_run_at", table_name="automation_rules")
    op.drop_index("ix_automation_rules_metric_key", table_name="automation_rules")
    op.drop_table("automation_rules")
