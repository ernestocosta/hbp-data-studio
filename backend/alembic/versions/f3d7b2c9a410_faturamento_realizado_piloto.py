"""dataset piloto de faturamento realizado

Revision ID: f3d7b2c9a410
Revises: 8a1919a3c4b8
Create Date: 2026-09-09 16:10:00
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f3d7b2c9a410"
down_revision: str | None = "8a1919a3c4b8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        sa.text(
            "INSERT INTO semantic_datasets "
            "(slug,name,description,domain_id,query_identifier,source,status,default_parameters,created_by) "
            "SELECT 'faturamento-realizado-resumo','Faturamento realizado - resumo',"
            "'Visao provisoria por competencia, convenio e origem; em reconciliacao com R_FAT_CONV.',"
            "id,'faturamento.realizado_resumo','mv_oracle','active',"
            "CAST(:parameters AS JSONB),'SYSTEM' FROM access_domains WHERE slug='faturamento' "
            "AND NOT EXISTS (SELECT 1 FROM semantic_datasets WHERE slug='faturamento-realizado-resumo')"
        ).bindparams(parameters=json.dumps({"cd_multi_empresa": 1}))
    )

    fields = [
        ("competencia", "Competencia", "date", "dimension", None, "month"),
        ("origem", "Origem da conta", "string", "dimension", None, None),
        ("cd_convenio", "Codigo do convenio", "integer", "dimension", None, None),
        ("nm_convenio", "Convenio", "string", "dimension", None, None),
        ("valor_faturado", "Valor faturado", "number", "measure", "sum", "currency"),
        ("qtd_contas", "Quantidade de contas", "integer", "measure", "sum", "integer"),
    ]
    for sort_order, (key, label, data_type, semantic_type, aggregation, format_) in enumerate(fields):
        op.execute(
            sa.text(
                "INSERT INTO semantic_dataset_fields "
                "(dataset_id,key,label,data_type,semantic_type,default_aggregation,format,is_filterable,is_visible,sort_order) "
                "SELECT id,:key,:label,:data_type,:semantic_type,:aggregation,:format,true,true,:sort_order "
                "FROM semantic_datasets WHERE slug='faturamento-realizado-resumo' "
                "AND NOT EXISTS (SELECT 1 FROM semantic_dataset_fields f "
                "WHERE f.dataset_id=semantic_datasets.id AND f.key=:key)"
            ).bindparams(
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
            "faturamento-realizado-total-provisorio",
            "Faturamento realizado - total provisorio",
            {
                "metric": {
                    "field": "valor_faturado",
                    "aggregation": "sum",
                    "alias": "valor_total",
                    "label": "Faturamento realizado",
                }
            },
            {"type": "kpi", "title": "Faturamento realizado (provisorio)", "format": "currency"},
        ),
        (
            "faturamento-realizado-mensal-provisorio",
            "Faturamento realizado por competencia",
            {
                "dimensions": ["competencia"],
                "metric": {
                    "field": "valor_faturado",
                    "aggregation": "sum",
                    "alias": "valor_total",
                    "label": "Faturamento realizado",
                },
                "sort": {"field": "competencia", "direction": "asc"},
            },
            {"type": "line", "title": "Faturamento por competencia", "format": "currency"},
        ),
        (
            "faturamento-realizado-convenio-provisorio",
            "Faturamento realizado por convenio",
            {
                "dimensions": ["nm_convenio"],
                "metric": {
                    "field": "valor_faturado",
                    "aggregation": "sum",
                    "alias": "valor_total",
                    "label": "Faturamento realizado",
                },
                "sort": {"field": "valor_total", "direction": "desc"},
            },
            {"type": "bar", "title": "Faturamento por convenio", "format": "currency"},
        ),
        (
            "contas-faturadas-mensal-provisorio",
            "Contas faturadas por competencia",
            {
                "dimensions": ["competencia"],
                "metric": {
                    "field": "qtd_contas",
                    "aggregation": "sum",
                    "alias": "total_contas",
                    "label": "Contas faturadas",
                },
                "sort": {"field": "competencia", "direction": "asc"},
            },
            {"type": "bar", "title": "Contas faturadas por competencia"},
        ),
    ]
    for slug, name, definition, visualization in indicators:
        op.execute(
            sa.text(
                "INSERT INTO indicators "
                "(slug,name,description,dataset_id,domain_id,definition,visualization,status,created_by,updated_by) "
                "SELECT :slug,:name,'Indicador provisorio em reconciliacao com o relatorio MV R_FAT_CONV.',"
                "d.id,a.id,CAST(:definition AS JSONB),CAST(:visualization AS JSONB),'published','SYSTEM','SYSTEM' "
                "FROM semantic_datasets d JOIN access_domains a ON a.slug='faturamento' "
                "WHERE d.slug='faturamento-realizado-resumo' "
                "AND NOT EXISTS (SELECT 1 FROM indicators WHERE indicators.slug=:slug)"
            ).bindparams(
                slug=slug,
                name=name,
                definition=json.dumps(definition),
                visualization=json.dumps(visualization),
            )
        )

    op.execute(
        sa.text(
            "INSERT INTO dashboards "
            "(slug,name,description,domain_id,status,layout,items,filters,created_by,updated_by) "
            "SELECT 'faturamento-executivo-piloto','Faturamento executivo - piloto',"
            "'Visao provisoria em reconciliacao com o relatorio MV R_FAT_CONV.',a.id,'published',"
            "CAST(:layout AS JSONB),jsonb_build_array("
            "jsonb_build_object('id','fat-total','indicatorId',(SELECT id FROM indicators WHERE slug='faturamento-realizado-total-provisorio'),'x',0,'y',0,'w',3,'h',2),"
            "jsonb_build_object('id','fat-mes','indicatorId',(SELECT id FROM indicators WHERE slug='faturamento-realizado-mensal-provisorio'),'x',0,'y',2,'w',6,'h',4),"
            "jsonb_build_object('id','fat-convenio','indicatorId',(SELECT id FROM indicators WHERE slug='faturamento-realizado-convenio-provisorio'),'x',6,'y',2,'w',6,'h',4),"
            "jsonb_build_object('id','fat-contas','indicatorId',(SELECT id FROM indicators WHERE slug='contas-faturadas-mensal-provisorio'),'x',0,'y',6,'w',6,'h',4)"
            "),CAST('[]' AS JSONB),'SYSTEM','SYSTEM' FROM access_domains a "
            "WHERE a.slug='faturamento' AND NOT EXISTS "
            "(SELECT 1 FROM dashboards WHERE slug='faturamento-executivo-piloto')"
        ).bindparams(layout=json.dumps({"columns": 12, "rowHeight": 80}))
    )


def downgrade() -> None:
    op.execute("DELETE FROM dashboards WHERE slug='faturamento-executivo-piloto'")
    op.execute(
        "DELETE FROM indicators WHERE slug IN ("
        "'faturamento-realizado-total-provisorio',"
        "'faturamento-realizado-mensal-provisorio',"
        "'faturamento-realizado-convenio-provisorio',"
        "'contas-faturadas-mensal-provisorio')"
    )
    op.execute(
        "DELETE FROM semantic_datasets WHERE slug='faturamento-realizado-resumo'"
    )
