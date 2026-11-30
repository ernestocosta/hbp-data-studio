"""metadados do SQL Lab em outras conexões (semantic_datasets.connection_id)

Revision ID: f2b7d9c3a618
Revises: c5d8e1a4b7f2
Create Date: 2026-10-27 18:00:00.000000

Fonte do SQL Lab passa a apontar para a conexão onde o SQL roda (tela Conexões
de dados). Vazio = Oracle MV padrão do .env (todas as fontes que já existem).
RESTRICT: não dá para excluir uma conexão que ainda tem metadado usando.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f2b7d9c3a618"
down_revision: str | None = "c5d8e1a4b7f2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("semantic_datasets", sa.Column("connection_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_semantic_datasets_connection_id",
        "semantic_datasets",
        "data_connections",
        ["connection_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_semantic_datasets_connection_id", "semantic_datasets", ["connection_id"])


def downgrade() -> None:
    op.drop_index("ix_semantic_datasets_connection_id", table_name="semantic_datasets")
    op.drop_constraint("fk_semantic_datasets_connection_id", "semantic_datasets", type_="foreignkey")
    op.drop_column("semantic_datasets", "connection_id")
