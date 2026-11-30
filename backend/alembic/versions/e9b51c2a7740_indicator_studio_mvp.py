"""catalogo semantico, indicadores e dashboards do Studio

Revision ID: e9b51c2a7740
Revises: a81f6c9e2d10
Create Date: 2026-09-09 09:00:00
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e9b51c2a7740"
down_revision: str | None = "a81f6c9e2d10"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "semantic_datasets",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("slug", sa.String(80), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("domain_id", sa.Integer(), nullable=True),
        sa.Column("query_identifier", sa.String(120), nullable=False),
        sa.Column("source", sa.String(30), server_default="mv_oracle", nullable=False),
        sa.Column("status", sa.String(20), server_default="active", nullable=False),
        sa.Column("default_parameters", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(20), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["domain_id"], ["access_domains.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("ix_semantic_datasets_slug", "semantic_datasets", ["slug"])
    op.create_index(
        "ix_semantic_datasets_domain_id", "semantic_datasets", ["domain_id"]
    )
    op.create_index(
        "ix_semantic_datasets_query_identifier",
        "semantic_datasets",
        ["query_identifier"],
    )
    op.create_index("ix_semantic_datasets_status", "semantic_datasets", ["status"])

    op.create_table(
        "semantic_dataset_fields",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("dataset_id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(80), nullable=False),
        sa.Column("label", sa.String(160), nullable=False),
        sa.Column("data_type", sa.String(30), nullable=False),
        sa.Column(
            "semantic_type", sa.String(20), server_default="dimension", nullable=False
        ),
        sa.Column("default_aggregation", sa.String(30), nullable=True),
        sa.Column("format", sa.String(60), nullable=True),
        sa.Column("is_filterable", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("is_visible", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        sa.ForeignKeyConstraint(
            ["dataset_id"], ["semantic_datasets.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("dataset_id", "key", name="uq_semantic_dataset_field"),
    )
    op.create_index(
        "ix_semantic_dataset_fields_dataset_id",
        "semantic_dataset_fields",
        ["dataset_id"],
    )

    op.create_table(
        "indicators",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("slug", sa.String(100), nullable=False),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("dataset_id", sa.Integer(), nullable=False),
        sa.Column("domain_id", sa.Integer(), nullable=True),
        sa.Column("definition", sa.JSON(), nullable=False),
        sa.Column("visualization", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(20), server_default="draft", nullable=False),
        sa.Column("created_by", sa.String(20), nullable=False),
        sa.Column("updated_by", sa.String(20), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["dataset_id"], ["semantic_datasets.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["domain_id"], ["access_domains.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("ix_indicators_slug", "indicators", ["slug"])
    op.create_index("ix_indicators_dataset_id", "indicators", ["dataset_id"])
    op.create_index("ix_indicators_domain_id", "indicators", ["domain_id"])
    op.create_index("ix_indicators_status", "indicators", ["status"])

    op.create_table(
        "dashboards",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("slug", sa.String(100), nullable=False),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("domain_id", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(20), server_default="draft", nullable=False),
        sa.Column("layout", sa.JSON(), nullable=False),
        sa.Column("items", sa.JSON(), nullable=False),
        sa.Column("filters", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(20), nullable=False),
        sa.Column("updated_by", sa.String(20), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["domain_id"], ["access_domains.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("ix_dashboards_slug", "dashboards", ["slug"])
    op.create_index("ix_dashboards_domain_id", "dashboards", ["domain_id"])
    op.create_index("ix_dashboards_status", "dashboards", ["status"])

    _seed_pilot()


def _seed_pilot() -> None:
    datasets = [
        (
            "faturamento-contas-retidas",
            "Contas retidas no faturamento",
            "Contas abertas/retidas, convenio, valor e faixa de dias.",
            "faturamento",
            "faturamento.contas_retidas",
        ),
        (
            "tramites-prontuario",
            "Tramites de prontuario",
            "Prontuarios em setores intermediarios, excluindo o destino final normal.",
            "assistencial",
            "prontuario.tramites",
        ),
    ]
    for slug, name, description, domain_slug, query_identifier in datasets:
        op.execute(
            sa.text(
                "INSERT INTO semantic_datasets "
                "(slug,name,description,domain_id,query_identifier,source,status,default_parameters,created_by) "
                "SELECT :slug,:name,:description,id,:query_identifier,'mv_oracle','active',"
                "CAST(:parameters AS JSONB),'SYSTEM' FROM access_domains WHERE slug=:domain_slug"
            ).bindparams(
                slug=slug,
                name=name,
                description=description,
                query_identifier=query_identifier,
                domain_slug=domain_slug,
                parameters=json.dumps({"cd_multi_empresa": 1}),
            )
        )

    fields: dict[str, list[tuple[str, str, str, str, str | None, str | None]]] = {
        "faturamento-contas-retidas": [
            ("origem", "Origem", "string", "dimension", None, None),
            ("cd_conta", "Conta", "integer", "dimension", None, None),
            ("cd_convenio", "Codigo do convenio", "integer", "dimension", None, None),
            ("nm_convenio", "Convenio", "string", "dimension", None, None),
            ("valor", "Valor", "number", "measure", "sum", "currency"),
            (
                "dt_referencia",
                "Data de referencia",
                "datetime",
                "dimension",
                None,
                "date",
            ),
            ("dias_retida", "Dias retida", "integer", "measure", "avg", "integer"),
            ("bucket", "Faixa de dias", "string", "dimension", None, None),
        ],
        "tramites-prontuario": [
            ("cd_atendimento", "Atendimento", "integer", "dimension", None, None),
            ("setor_atual", "Setor atual", "string", "dimension", None, None),
            ("dt_envio", "Data de envio", "datetime", "dimension", None, "date"),
            (
                "dt_recebimento",
                "Data de recebimento",
                "datetime",
                "dimension",
                None,
                "date",
            ),
            ("dias_parado", "Dias parado", "integer", "measure", "avg", "integer"),
            ("bucket", "Faixa de dias", "string", "dimension", None, None),
        ],
    }
    for dataset_slug, dataset_fields in fields.items():
        for sort_order, (
            key,
            label,
            data_type,
            semantic_type,
            aggregation,
            format_,
        ) in enumerate(dataset_fields):
            op.execute(
                sa.text(
                    "INSERT INTO semantic_dataset_fields "
                    "(dataset_id,key,label,data_type,semantic_type,default_aggregation,format,is_filterable,is_visible,sort_order) "
                    "SELECT id,:key,:label,:data_type,:semantic_type,:aggregation,:format,true,true,:sort_order "
                    "FROM semantic_datasets WHERE slug=:dataset_slug"
                ).bindparams(
                    dataset_slug=dataset_slug,
                    key=key,
                    label=label,
                    data_type=data_type,
                    semantic_type=semantic_type,
                    aggregation=aggregation,
                    format=format_,
                    sort_order=sort_order,
                )
            )

    indicators = [
        (
            "contas-retidas-total",
            "Contas retidas",
            "faturamento-contas-retidas",
            "faturamento",
            {
                "metric": {
                    "field": "cd_conta",
                    "aggregation": "count_distinct",
                    "alias": "total",
                    "label": "Contas retidas",
                }
            },
            {"type": "kpi", "title": "Contas retidas"},
        ),
        (
            "valor-retido-total",
            "Valor total retido",
            "faturamento-contas-retidas",
            "faturamento",
            {
                "metric": {
                    "field": "valor",
                    "aggregation": "sum",
                    "alias": "valor_total",
                    "label": "Valor retido",
                }
            },
            {"type": "kpi", "title": "Valor total retido", "format": "currency"},
        ),
        (
            "prontuarios-fila-recente",
            "Prontuarios em fila recente",
            "tramites-prontuario",
            "assistencial",
            {
                "metric": {
                    "field": "cd_atendimento",
                    "aggregation": "count_distinct",
                    "alias": "total",
                    "label": "Prontuarios",
                },
                "filters": [{"field": "bucket", "operator": "eq", "value": "0-30"}],
            },
            {"type": "kpi", "title": "Fila recente (0-30 dias)"},
        ),
        (
            "prontuarios-por-setor",
            "Prontuarios por setor",
            "tramites-prontuario",
            "assistencial",
            {
                "dimensions": ["setor_atual"],
                "metric": {
                    "field": "cd_atendimento",
                    "aggregation": "count_distinct",
                    "alias": "total",
                    "label": "Prontuarios",
                },
                "sort": {"field": "total", "direction": "desc"},
            },
            {"type": "bar", "title": "Prontuarios por setor"},
        ),
    ]
    for slug, name, dataset_slug, domain_slug, definition, visualization in indicators:
        op.execute(
            sa.text(
                "INSERT INTO indicators "
                "(slug,name,dataset_id,domain_id,definition,visualization,status,created_by,updated_by) "
                "SELECT :slug,:name,d.id,a.id,CAST(:definition AS JSONB),CAST(:visualization AS JSONB),"
                "'published','SYSTEM','SYSTEM' FROM semantic_datasets d "
                "JOIN access_domains a ON a.slug=:domain_slug WHERE d.slug=:dataset_slug"
            ).bindparams(
                slug=slug,
                name=name,
                dataset_slug=dataset_slug,
                domain_slug=domain_slug,
                definition=json.dumps(definition),
                visualization=json.dumps(visualization),
            )
        )

    op.execute(
        sa.text(
            "INSERT INTO dashboards (slug,name,description,domain_id,status,layout,items,filters,created_by,updated_by) "
            "SELECT 'piloto-operacional','Piloto operacional BP',"
            "'Primeiro painel composto no Studio com faturamento e tramites.',NULL,'published',"
            "CAST(:layout AS JSONB),jsonb_build_array("
            "jsonb_build_object('id','contas','indicatorId',(SELECT id FROM indicators WHERE slug='contas-retidas-total'),'x',0,'y',0,'w',3,'h',2),"
            "jsonb_build_object('id','valor','indicatorId',(SELECT id FROM indicators WHERE slug='valor-retido-total'),'x',3,'y',0,'w',3,'h',2),"
            "jsonb_build_object('id','fila','indicatorId',(SELECT id FROM indicators WHERE slug='prontuarios-fila-recente'),'x',6,'y',0,'w',3,'h',2),"
            "jsonb_build_object('id','setores','indicatorId',(SELECT id FROM indicators WHERE slug='prontuarios-por-setor'),'x',0,'y',2,'w',9,'h',5)"
            "),CAST('[]' AS JSONB),'SYSTEM','SYSTEM'"
        ).bindparams(
            layout=json.dumps({"columns": 12, "rowHeight": 80}),
        )
    )


def downgrade() -> None:
    op.drop_index("ix_dashboards_status", table_name="dashboards")
    op.drop_index("ix_dashboards_domain_id", table_name="dashboards")
    op.drop_index("ix_dashboards_slug", table_name="dashboards")
    op.drop_table("dashboards")
    op.drop_index("ix_indicators_status", table_name="indicators")
    op.drop_index("ix_indicators_domain_id", table_name="indicators")
    op.drop_index("ix_indicators_dataset_id", table_name="indicators")
    op.drop_index("ix_indicators_slug", table_name="indicators")
    op.drop_table("indicators")
    op.drop_index(
        "ix_semantic_dataset_fields_dataset_id", table_name="semantic_dataset_fields"
    )
    op.drop_table("semantic_dataset_fields")
    op.drop_index("ix_semantic_datasets_status", table_name="semantic_datasets")
    op.drop_index(
        "ix_semantic_datasets_query_identifier", table_name="semantic_datasets"
    )
    op.drop_index("ix_semantic_datasets_domain_id", table_name="semantic_datasets")
    op.drop_index("ix_semantic_datasets_slug", table_name="semantic_datasets")
    op.drop_table("semantic_datasets")
