"""filtros do painel em níveis (layout.filtros)

Revision ID: d8f2a6c4e913
Revises: c5e1f8a3d27b
Create Date: 2026-10-23 12:00:00.000000

Só mexe no PostgreSQL da ferramenta (coluna JSON dashboards.layout): converte o
"Filtro do painel" (layout.periodo + dashboards.filters) e o "Filtro deste card"
(layout.items[].filters) para layout.filtros — ver app/services/filtros_painel.py:

- período -> filtro de data em "todas as páginas", visível na barra (padrão = o salvo);
- filtros de campo do painel -> "todas as páginas", ocultos (valiam sempre, ninguém via);
- filtro do card -> "filtros deste visual", ocultos.

Os campos antigos ficam como estavam (o downgrade só tira layout.filtros).
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d8f2a6c4e913"
down_revision: Union[str, None] = "c5e1f8a3d27b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

dashboards = sa.table(
    "dashboards",
    sa.column("id", sa.Integer),
    sa.column("layout", sa.JSON),
    sa.column("filters", sa.JSON),
)


def upgrade() -> None:
    from app.services.filtros_painel import config_legada

    conn = op.get_bind()
    linhas = conn.execute(sa.select(dashboards.c.id, dashboards.c.layout, dashboards.c.filters)).all()
    for ident, layout, filters in linhas:
        layout = layout if isinstance(layout, dict) else {}
        if isinstance(layout.get("filtros"), dict):
            continue
        novo = {**layout, "filtros": config_legada(layout, filters if isinstance(filters, list) else [])}
        conn.execute(dashboards.update().where(dashboards.c.id == ident).values(layout=novo))


def downgrade() -> None:
    conn = op.get_bind()
    linhas = conn.execute(sa.select(dashboards.c.id, dashboards.c.layout)).all()
    for ident, layout in linhas:
        if isinstance(layout, dict) and "filtros" in layout:
            novo = {chave: valor for chave, valor in layout.items() if chave != "filtros"}
            conn.execute(dashboards.update().where(dashboards.c.id == ident).values(layout=novo))
