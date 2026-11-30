"""bot de consultas do WhatsApp: contatos autorizados e auditoria

Revision ID: f3a9c2d7b104
Revises: a7d3e5c1f920
Create Date: 2026-10-05 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f3a9c2d7b104"
down_revision: str | None = "a7d3e5c1f920"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "whatsapp_contacts",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("phone", sa.String(20), nullable=False),
        sa.Column("phone_key", sa.String(20), nullable=False),
        sa.Column("cd_usuario", sa.String(20), nullable=True),
        sa.Column("scopes", sa.JSON(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_by", sa.String(20), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("last_message_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_whatsapp_contacts_phone_key", "whatsapp_contacts", ["phone_key"], unique=True
    )

    op.create_table(
        "whatsapp_bot_messages",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("message_id", sa.String(200), nullable=True),
        sa.Column("chat_id", sa.String(80), nullable=False),
        sa.Column("phone", sa.String(20), nullable=True),
        sa.Column(
            "contact_id",
            sa.Integer(),
            sa.ForeignKey("whatsapp_contacts.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("text_in", sa.Text(), nullable=True),
        sa.Column("command", sa.String(40), nullable=True),
        sa.Column("reply", sa.Text(), nullable=True),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.create_index("ix_whatsapp_bot_messages_message_id", "whatsapp_bot_messages", ["message_id"])
    op.create_index("ix_whatsapp_bot_messages_chat_id", "whatsapp_bot_messages", ["chat_id"])
    op.create_index("ix_whatsapp_bot_messages_phone", "whatsapp_bot_messages", ["phone"])
    op.create_index("ix_whatsapp_bot_messages_status", "whatsapp_bot_messages", ["status"])
    op.create_index("ix_whatsapp_bot_messages_created_at", "whatsapp_bot_messages", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_whatsapp_bot_messages_created_at", table_name="whatsapp_bot_messages")
    op.drop_index("ix_whatsapp_bot_messages_status", table_name="whatsapp_bot_messages")
    op.drop_index("ix_whatsapp_bot_messages_phone", table_name="whatsapp_bot_messages")
    op.drop_index("ix_whatsapp_bot_messages_chat_id", table_name="whatsapp_bot_messages")
    op.drop_index("ix_whatsapp_bot_messages_message_id", table_name="whatsapp_bot_messages")
    op.drop_table("whatsapp_bot_messages")
    op.drop_index("ix_whatsapp_contacts_phone_key", table_name="whatsapp_contacts")
    op.drop_table("whatsapp_contacts")
