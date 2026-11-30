"""documentacao de indicador (objetivo, memoria de calculo, responsaveis) e log de mudancas

Revision ID: b9d4e7f2a815
Revises: f6c2e9a17d33
Create Date: 2026-09-19 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b9d4e7f2a815'
down_revision: Union[str, None] = 'f6c2e9a17d33'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('indicators', sa.Column('objective', sa.Text(), nullable=True))
    op.add_column('indicators', sa.Column('formula_description', sa.Text(), nullable=True))
    op.add_column('indicators', sa.Column('business_owner', sa.String(length=120), nullable=True))
    op.add_column('indicators', sa.Column('technical_owner', sa.String(length=20), nullable=True))
    op.add_column('indicators', sa.Column('update_frequency', sa.String(length=30), nullable=True))
    op.add_column(
        'indicators',
        sa.Column('data_classification', sa.String(length=30), server_default='interno', nullable=False),
    )
    op.add_column('indicators', sa.Column('known_limitations', sa.Text(), nullable=True))

    op.create_table(
        'indicator_change_log',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            'indicator_id',
            sa.Integer(),
            sa.ForeignKey('indicators.id', ondelete='CASCADE'),
            nullable=False,
            index=True,
        ),
        sa.Column('changed_by', sa.String(length=20), nullable=False),
        sa.Column('changed_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('change_type', sa.String(length=20), nullable=False),
        sa.Column('previous_status', sa.String(length=20), nullable=True),
        sa.Column('new_status', sa.String(length=20), nullable=True),
        sa.Column('justification', sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_table('indicator_change_log')
    op.drop_column('indicators', 'known_limitations')
    op.drop_column('indicators', 'data_classification')
    op.drop_column('indicators', 'update_frequency')
    op.drop_column('indicators', 'technical_owner')
    op.drop_column('indicators', 'business_owner')
    op.drop_column('indicators', 'formula_description')
    op.drop_column('indicators', 'objective')
