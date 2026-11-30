"""recarga mínima por fonte (semantic_datasets.min_refresh_seconds)

Revision ID: d4e9a2b7c815
Revises: c3d8e1f4a702
Create Date: 2026-10-29 10:00:00.000000

Aba "Dados" dos visuais: a recarga periódica de um visual nunca fica abaixo deste
intervalo (em segundos) da fonte; vazio = 30 s. O cache_seconds da fonte passa a valer
também como cache padrão do resultado dos visuais (inclusive fontes do Oracle MV).
Só PostgreSQL da ferramenta: nada muda nos bancos de origem.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d4e9a2b7c815"
down_revision: str | None = "c3d8e1f4a702"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("semantic_datasets", sa.Column("min_refresh_seconds", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("semantic_datasets", "min_refresh_seconds")
