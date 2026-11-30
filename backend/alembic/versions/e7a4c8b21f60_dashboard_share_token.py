"""token de compartilhamento publico (so-leitura) em dashboards

Revision ID: e7a4c8b21f60
Revises: d3f7b1c9a562
Create Date: 2026-09-17 16:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e7a4c8b21f60'
down_revision: Union[str, None] = 'd3f7b1c9a562'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('dashboards', sa.Column('share_token', sa.String(length=64), nullable=True))
    op.create_index(op.f('ix_dashboards_share_token'), 'dashboards', ['share_token'], unique=True)


def downgrade() -> None:
    op.drop_index(op.f('ix_dashboards_share_token'), table_name='dashboards')
    op.drop_column('dashboards', 'share_token')
