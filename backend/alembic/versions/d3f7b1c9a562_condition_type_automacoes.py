"""tipo de condicao (limite fixo ou variacao %) nas automacoes

Revision ID: d3f7b1c9a562
Revises: a4c8e2f190ab
Create Date: 2026-09-17 15:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd3f7b1c9a562'
down_revision: Union[str, None] = 'a4c8e2f190ab'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'automation_rules',
        sa.Column('condition_type', sa.String(length=16), server_default='threshold', nullable=False),
    )


def downgrade() -> None:
    op.drop_column('automation_rules', 'condition_type')
