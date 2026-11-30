"""pastas de paineis (Paineis por setor > categoria > pasta > paineis)

Revision ID: b7e2d4c9a031
Revises: fce3b75734ed
Create Date: 2026-10-15 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'b7e2d4c9a031'
down_revision: Union[str, None] = 'fce3b75734ed'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'painel_pastas',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('nome', sa.String(length=120), nullable=False),
        sa.Column('domain_id', sa.Integer(), nullable=True),
        sa.Column('created_by', sa.String(length=20), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['domain_id'], ['access_domains.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_painel_pastas_domain_id'), 'painel_pastas', ['domain_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_painel_pastas_domain_id'), table_name='painel_pastas')
    op.drop_table('painel_pastas')
