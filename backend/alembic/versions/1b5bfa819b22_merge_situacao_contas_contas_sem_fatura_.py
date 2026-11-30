"""merge situacao_contas/contas_sem_fatura com whatsapp_bot

Revision ID: 1b5bfa819b22
Revises: 78880f7958e0, f3a9c2d7b104
Create Date: 2026-10-13 15:12:23.227217

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '1b5bfa819b22'
down_revision: Union[str, None] = ('78880f7958e0', 'f3a9c2d7b104')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
