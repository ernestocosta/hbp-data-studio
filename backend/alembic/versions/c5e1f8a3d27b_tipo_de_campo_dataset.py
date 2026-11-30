"""tipo de campo dos datasets (tipo detectado pelo Oracle + marcas de tipo/rótulo manual)

Revision ID: c5e1f8a3d27b
Revises: b7e2d4c9a031
Create Date: 2026-10-19 21:00:00.000000

Só adiciona colunas (nulas / falso por padrão): data_type e semantic_type continuam como
estavam, então o código anterior segue funcionando com o banco migrado.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'c5e1f8a3d27b'
down_revision: Union[str, None] = 'b7e2d4c9a031'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('semantic_dataset_fields', sa.Column('tipo', sa.String(length=20), nullable=True))
    op.add_column(
        'semantic_dataset_fields',
        sa.Column('tipo_manual', sa.Boolean(), server_default=sa.text('false'), nullable=False),
    )
    op.add_column(
        'semantic_dataset_fields',
        sa.Column('rotulo_manual', sa.Boolean(), server_default=sa.text('false'), nullable=False),
    )


def downgrade() -> None:
    op.drop_column('semantic_dataset_fields', 'rotulo_manual')
    op.drop_column('semantic_dataset_fields', 'tipo_manual')
    op.drop_column('semantic_dataset_fields', 'tipo')
