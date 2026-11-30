"""banco anterior/novo no histórico de versões da fonte (semantic_dataset_change_log)

Revision ID: c5d2a8f1e730
Revises: f3a1c9e7b204
Create Date: 2026-11-11 12:00:00.000000

A edição de fonte (Consultas SQL) deixou de ter fluxo de aprovação: salvar grava na
hora e cria uma entrada no histórico. Para restaurar uma versão com o banco certo,
o histórico passa a guardar o banco antes/depois (0 = Oracle MV padrão do .env;
NULL = entrada antiga, sem registro). Só adiciona colunas nulas — não altera nem
apaga nenhum dado existente. Sem FK: o 0 não existe em data_connections.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c5d2a8f1e730"
down_revision: str | None = "f3a1c9e7b204"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "semantic_dataset_change_log",
        sa.Column("previous_connection_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "semantic_dataset_change_log",
        sa.Column("new_connection_id", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("semantic_dataset_change_log", "new_connection_id")
    op.drop_column("semantic_dataset_change_log", "previous_connection_id")
