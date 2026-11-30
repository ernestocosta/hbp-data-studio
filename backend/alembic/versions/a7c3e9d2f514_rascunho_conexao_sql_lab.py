"""banco escolhido no rascunho do SQL Lab (semantic_datasets.pending_connection_id)

Revision ID: a7c3e9d2f514
Revises: f2b7d9c3a618
Create Date: 2026-10-28 12:00:00.000000

Na tela Consultas SQL o rascunho agora guarda em qual banco o SQL vai rodar
(0 = Oracle MV padrão do .env). Só vira connection_id quando Governança/Admin
aprova. Sem FK: o 0 não existe em data_connections.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a7c3e9d2f514"
down_revision: str | None = "f2b7d9c3a618"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("semantic_datasets", sa.Column("pending_connection_id", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("semantic_datasets", "pending_connection_id")
