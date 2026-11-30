"""assunto/corpo renderizados nas entregas e recipient com tamanho de e-mail

Revision ID: e2b7c4d91f05
Revises: d4e6f0a2b871
Create Date: 2026-09-24 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e2b7c4d91f05'
down_revision: Union[str, None] = 'd4e6f0a2b871'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column(
        'automation_deliveries',
        'recipient',
        existing_type=sa.String(length=32),
        type_=sa.String(length=320),
        existing_nullable=True,
    )
    op.add_column(
        'automation_deliveries',
        sa.Column('rendered_subject', sa.String(length=300), nullable=True),
    )
    op.add_column(
        'automation_deliveries',
        sa.Column('rendered_body', sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column('automation_deliveries', 'rendered_body')
    op.drop_column('automation_deliveries', 'rendered_subject')
    op.alter_column(
        'automation_deliveries',
        'recipient',
        existing_type=sa.String(length=320),
        type_=sa.String(length=32),
        existing_nullable=True,
    )
