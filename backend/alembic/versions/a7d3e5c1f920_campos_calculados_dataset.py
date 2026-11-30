"""campos calculados e partes de data nos campos de dataset

Revision ID: a7d3e5c1f920
Revises: e2b7c4d91f05
Create Date: 2026-09-25 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a7d3e5c1f920"
down_revision: str | None = "e2b7c4d91f05"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Fórmula no formato do weKnow (aggSum("X"), GetVar, div, If…), traduzida para SQL
    # na hora da consulta por app.services.weknow_formula.
    op.add_column("semantic_dataset_fields", sa.Column("formula", sa.Text(), nullable=True))
    # Parte de data derivada de outra coluna (ano, mês, mês/ano…), com os códigos do weKnow.
    op.add_column("semantic_dataset_fields", sa.Column("derived_from", sa.String(80), nullable=True))
    op.add_column("semantic_dataset_fields", sa.Column("date_part", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("semantic_dataset_fields", "date_part")
    op.drop_column("semantic_dataset_fields", "derived_from")
    op.drop_column("semantic_dataset_fields", "formula")
