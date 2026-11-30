"""conexões com bancos de dados externos (Administração › Conexões de dados)

Revision ID: c5d8e1a4b7f2
Revises: e9a3c7b5d142
Create Date: 2026-10-27 12:00:00.000000

Tabela das conexões cadastradas na tela estilo DBeaver (Oracle e PostgreSQL por
enquanto). Senha guardada criptografada (Fernet, chave derivada do SECRET_KEY).
O Oracle MV do .env continua fora da tabela (aparece como conexão embutida).
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c5d8e1a4b7f2"
down_revision: str | None = "e9a3c7b5d142"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "data_connections",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("db_type", sa.String(length=30), nullable=False),
        sa.Column("host", sa.String(length=255), nullable=False),
        sa.Column("port", sa.Integer(), nullable=False),
        sa.Column("database", sa.String(length=255), nullable=False),
        sa.Column("username", sa.String(length=255), nullable=False),
        sa.Column("password_encrypted", sa.Text(), nullable=True),
        sa.Column("options", sa.JSON(), nullable=True),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("last_test_ok", sa.Boolean(), nullable=True),
        sa.Column("last_test_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_test_message", sa.String(length=500), nullable=True),
        sa.Column("created_by", sa.String(length=20), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("name", name="uq_data_connections_name"),
    )


def downgrade() -> None:
    op.drop_table("data_connections")
