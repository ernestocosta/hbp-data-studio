"""fila de indicadores (fila_ind_pedidos, fila_ind_historico)

Revision ID: f3a1c9e7b204
Revises: d4e9a2b7c815
Create Date: 2026-11-09 10:00:00.000000

Módulo "Fila de indicadores" (Administração › Fila de indicadores): controle pessoal
dos pedidos de indicadores e da fase de cada um. Cada pedido pertence a um dono
(cd_usuario de quem criou) e só ele vê/edita.

Só cria tabelas novas e próprias do módulo (prefixo fila_ind_), com IF NOT EXISTS:
nenhuma tabela ou dado existente é alterado. Datas em timestamptz; "hoje",
"atrasado" e "entregue no mês" são calculados no fuso America/Belem pela aplicação.
"""
from collections.abc import Sequence

from alembic import op

revision: str = "f3a1c9e7b204"
down_revision: str | None = "d4e9a2b7c815"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS fila_ind_pedidos (
            id              SERIAL PRIMARY KEY,
            codigo          VARCHAR(20) UNIQUE,
            dono            VARCHAR(20) NOT NULL,
            titulo          VARCHAR(200) NOT NULL,
            solicitante     VARCHAR(120),
            setor           VARCHAR(120),
            prioridade      VARCHAR(10) NOT NULL DEFAULT 'media'
                            CONSTRAINT ck_fila_ind_pedidos_prioridade
                            CHECK (prioridade IN ('baixa', 'media', 'alta', 'urgente')),
            prazo           DATE,
            fonte           VARCHAR(20) NOT NULL DEFAULT 'SOUL MV'
                            CONSTRAINT ck_fila_ind_pedidos_fonte
                            CHECK (fonte IN ('SOUL MV', 'GLPI', 'TOTVS RM', 'Planilha', 'Outra')),
            destino         VARCHAR(200),
            descricao       TEXT,
            notas           TEXT,
            fase            VARCHAR(20) NOT NULL DEFAULT 'recebido'
                            CONSTRAINT ck_fila_ind_pedidos_fase
                            CHECK (fase IN ('recebido', 'levantamento', 'desenvolvimento', 'validacao', 'entregue')),
            travado         BOOLEAN NOT NULL DEFAULT false,
            motivo          VARCHAR(500),
            numero_chamado  VARCHAR(60),
            criado          TIMESTAMPTZ NOT NULL DEFAULT now(),
            atualizado      TIMESTAMPTZ NOT NULL DEFAULT now(),
            entregue_em     TIMESTAMPTZ
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_fila_ind_pedidos_dono ON fila_ind_pedidos (dono)")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS fila_ind_historico (
            id          SERIAL PRIMARY KEY,
            pedido_id   INTEGER NOT NULL REFERENCES fila_ind_pedidos (id) ON DELETE CASCADE,
            fase        VARCHAR(20) NOT NULL,
            em          TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_fila_ind_historico_pedido ON fila_ind_historico (pedido_id, em)"
    )


def downgrade() -> None:
    # Remove apenas as tabelas próprias do módulo.
    op.execute("DROP TABLE IF EXISTS fila_ind_historico")
    op.execute("DROP TABLE IF EXISTS fila_ind_pedidos")
