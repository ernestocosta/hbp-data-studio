"""autenticacao de dois fatores (TOTP) em platform_users

Revision ID: f6c2e9a17d33
Revises: e7a4c8b21f60
Create Date: 2026-09-17 16:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f6c2e9a17d33'
down_revision: Union[str, None] = 'e7a4c8b21f60'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('platform_users', sa.Column('totp_secret', sa.String(length=64), nullable=True))
    op.add_column('platform_users', sa.Column('totp_enabled', sa.Boolean(), server_default='false', nullable=False))


def downgrade() -> None:
    op.drop_column('platform_users', 'totp_enabled')
    op.drop_column('platform_users', 'totp_secret')
