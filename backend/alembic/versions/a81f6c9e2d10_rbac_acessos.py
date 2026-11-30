"""fundação RBAC: papéis, permissões, domínios e setores

Revision ID: a81f6c9e2d10
Revises: d526ccdfdef3
Create Date: 2026-09-08 15:10:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a81f6c9e2d10"
down_revision: str | None = "d526ccdfdef3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


PERMISSIONS = [
    ("platform.admin", "Administrar plataforma", "Acesso irrestrito à administração."),
    ("access.manage", "Gerenciar acessos", "Conceder e revogar papéis e escopos."),
    (
        "indicator.create",
        "Criar indicadores",
        "Criar e editar indicadores em rascunho.",
    ),
    (
        "indicator.review",
        "Revisar indicadores",
        "Executar revisão técnica e de governança.",
    ),
    ("indicator.approve", "Homologar indicadores", "Aprovar ou rejeitar publicação."),
    (
        "indicator.publish",
        "Publicar indicadores",
        "Disponibilizar versões homologadas.",
    ),
    ("indicator.view", "Visualizar indicadores", "Consultar indicadores autorizados."),
    (
        "dashboard.create",
        "Criar dashboards",
        "Compor painéis com indicadores autorizados.",
    ),
    ("dashboard.view", "Visualizar dashboards", "Consultar painéis autorizados."),
    ("data.export", "Exportar dados", "Exportar dados conforme o escopo concedido."),
    ("audit.view", "Consultar auditoria", "Consultar trilhas de acesso e alteração."),
    (
        "connection.manage",
        "Gerenciar conexões",
        "Configurar fontes de dados da plataforma.",
    ),
]

ROLES = [
    (
        "admin",
        "Administrador",
        "Administra a plataforma, conexões, acessos e configurações.",
    ),
    (
        "creator",
        "Criador de indicadores",
        "Cria indicadores e dashboards nos domínios autorizados.",
    ),
    ("governance", "Governança", "Revisa, homologa e publica indicadores governados."),
    ("manager", "Gestor", "Consulta, filtra e exporta indicadores sob sua gestão."),
    ("viewer", "Visualizador", "Consulta indicadores explicitamente autorizados."),
    (
        "auditor",
        "Auditor",
        "Consulta definições, versões e trilhas sem editar conteúdo.",
    ),
]

DOMAINS = [
    ("assistencial", "Assistencial", "Indicadores clínicos e assistenciais."),
    ("administrativo", "Administrativo", "Indicadores administrativos e operacionais."),
    ("financeiro", "Financeiro", "Indicadores financeiros e contábeis."),
    (
        "faturamento",
        "Faturamento",
        "Contas hospitalares, convênios e produção faturada.",
    ),
    ("farmacia", "Farmácia", "Estoque, dispensação e cadeia de medicamentos."),
    (
        "enfermagem",
        "Enfermagem",
        "Indicadores operacionais e assistenciais de enfermagem.",
    ),
    ("diretoria", "Diretoria", "Visão executiva e indicadores estratégicos."),
    ("qualidade", "Qualidade", "Qualidade, segurança e conformidade."),
]

ROLE_PERMISSION_MAP = {
    "admin": [code for code, _, _ in PERMISSIONS],
    "creator": [
        "indicator.create",
        "indicator.view",
        "dashboard.create",
        "dashboard.view",
        "data.export",
    ],
    "governance": [
        "indicator.review",
        "indicator.approve",
        "indicator.publish",
        "indicator.view",
        "dashboard.view",
        "audit.view",
    ],
    "manager": ["indicator.view", "dashboard.view", "data.export"],
    "viewer": ["indicator.view", "dashboard.view"],
    "auditor": ["indicator.view", "dashboard.view", "audit.view"],
}


def upgrade() -> None:
    op.create_table(
        "access_permissions",
        sa.Column("code", sa.String(length=80), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=400), nullable=True),
        sa.PrimaryKeyConstraint("code"),
    )
    op.create_table(
        "access_roles",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("slug", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("description", sa.String(length=400), nullable=True),
        sa.Column("is_system", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("ix_access_roles_slug", "access_roles", ["slug"], unique=True)
    op.create_table(
        "access_domains",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("slug", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("description", sa.String(length=400), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("ix_access_domains_slug", "access_domains", ["slug"], unique=True)
    op.create_table(
        "organizational_units",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("code", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column(
            "unit_type", sa.String(length=30), server_default="setor", nullable=False
        ),
        sa.Column("parent_id", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.ForeignKeyConstraint(
            ["parent_id"], ["organizational_units.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code"),
    )
    op.create_index(
        "ix_organizational_units_code", "organizational_units", ["code"], unique=True
    )
    op.create_table(
        "role_permissions",
        sa.Column("role_id", sa.Integer(), nullable=False),
        sa.Column("permission_code", sa.String(length=80), nullable=False),
        sa.ForeignKeyConstraint(
            ["permission_code"], ["access_permissions.code"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["role_id"], ["access_roles.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("role_id", "permission_code"),
    )
    op.create_table(
        "user_access_assignments",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("cd_usuario", sa.String(length=20), nullable=False),
        sa.Column("role_id", sa.Integer(), nullable=False),
        sa.Column("domain_id", sa.Integer(), nullable=True),
        sa.Column("organizational_unit_id", sa.Integer(), nullable=True),
        sa.Column("granted_by", sa.String(length=20), nullable=True),
        sa.Column(
            "granted_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_by", sa.String(length=20), nullable=True),
        sa.ForeignKeyConstraint(
            ["cd_usuario"], ["platform_users.cd_usuario"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["domain_id"], ["access_domains.id"]),
        sa.ForeignKeyConstraint(["granted_by"], ["platform_users.cd_usuario"]),
        sa.ForeignKeyConstraint(
            ["organizational_unit_id"], ["organizational_units.id"]
        ),
        sa.ForeignKeyConstraint(["revoked_by"], ["platform_users.cd_usuario"]),
        sa.ForeignKeyConstraint(["role_id"], ["access_roles.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "cd_usuario",
            "role_id",
            "domain_id",
            "organizational_unit_id",
            name="uq_user_access_scope",
        ),
    )
    op.create_index(
        "ix_user_access_assignments_cd_usuario",
        "user_access_assignments",
        ["cd_usuario"],
    )
    op.create_index(
        "ix_user_access_assignments_role_id", "user_access_assignments", ["role_id"]
    )
    op.create_index(
        "ix_user_access_assignments_domain_id", "user_access_assignments", ["domain_id"]
    )
    op.create_index(
        "ix_user_access_assignments_organizational_unit_id",
        "user_access_assignments",
        ["organizational_unit_id"],
    )
    op.create_table(
        "access_audit_events",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("actor_cd_usuario", sa.String(length=20), nullable=False),
        sa.Column("action", sa.String(length=60), nullable=False),
        sa.Column("target_type", sa.String(length=40), nullable=False),
        sa.Column("target_id", sa.String(length=100), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_access_audit_events_actor_cd_usuario",
        "access_audit_events",
        ["actor_cd_usuario"],
    )
    op.create_index("ix_access_audit_events_action", "access_audit_events", ["action"])

    permission_table = sa.table(
        "access_permissions",
        sa.column("code", sa.String),
        sa.column("name", sa.String),
        sa.column("description", sa.String),
    )
    role_table = sa.table(
        "access_roles",
        sa.column("slug", sa.String),
        sa.column("name", sa.String),
        sa.column("description", sa.String),
    )
    domain_table = sa.table(
        "access_domains",
        sa.column("slug", sa.String),
        sa.column("name", sa.String),
        sa.column("description", sa.String),
    )
    op.bulk_insert(
        permission_table,
        [
            {"code": code, "name": name, "description": description}
            for code, name, description in PERMISSIONS
        ],
    )
    op.bulk_insert(
        role_table,
        [
            {"slug": slug, "name": name, "description": description}
            for slug, name, description in ROLES
        ],
    )
    op.bulk_insert(
        domain_table,
        [
            {"slug": slug, "name": name, "description": description}
            for slug, name, description in DOMAINS
        ],
    )

    for role_slug, permission_codes in ROLE_PERMISSION_MAP.items():
        for permission_code in permission_codes:
            op.execute(
                sa.text(
                    "INSERT INTO role_permissions (role_id, permission_code) "
                    "SELECT id, :permission_code FROM access_roles WHERE slug = :role_slug"
                ).bindparams(role_slug=role_slug, permission_code=permission_code)
            )

    # Preserva o acesso atual durante a transição. O escopo passa a ser refinado no painel admin
    # antes de a autorização granular ser ativada nos dashboards.
    op.execute(
        sa.text(
            "INSERT INTO user_access_assignments (cd_usuario, role_id) "
            "SELECT u.cd_usuario, r.id FROM platform_users u JOIN access_roles r ON r.slug = "
            "CASE WHEN u.role = 'admin' THEN 'admin' WHEN u.role = 'gestor' THEN 'manager' ELSE 'viewer' END"
        )
    )


def downgrade() -> None:
    op.drop_index("ix_access_audit_events_action", table_name="access_audit_events")
    op.drop_index(
        "ix_access_audit_events_actor_cd_usuario", table_name="access_audit_events"
    )
    op.drop_table("access_audit_events")
    op.drop_index(
        "ix_user_access_assignments_organizational_unit_id",
        table_name="user_access_assignments",
    )
    op.drop_index(
        "ix_user_access_assignments_domain_id", table_name="user_access_assignments"
    )
    op.drop_index(
        "ix_user_access_assignments_role_id", table_name="user_access_assignments"
    )
    op.drop_index(
        "ix_user_access_assignments_cd_usuario", table_name="user_access_assignments"
    )
    op.drop_table("user_access_assignments")
    op.drop_table("role_permissions")
    op.drop_index("ix_organizational_units_code", table_name="organizational_units")
    op.drop_table("organizational_units")
    op.drop_index("ix_access_domains_slug", table_name="access_domains")
    op.drop_table("access_domains")
    op.drop_index("ix_access_roles_slug", table_name="access_roles")
    op.drop_table("access_roles")
    op.drop_table("access_permissions")
