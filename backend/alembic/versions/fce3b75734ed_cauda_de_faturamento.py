"""dataset de cauda de faturamento

Revision ID: fce3b75734ed
Revises: 1b5bfa819b22
Create Date: 2026-10-14 10:00:00
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "fce3b75734ed"
down_revision: str | None = "1b5bfa819b22"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        sa.text(
            "INSERT INTO semantic_datasets "
            "(slug,name,description,domain_id,query_identifier,source,status,default_parameters,created_by) "
            "SELECT 'faturamento-cauda','Cauda de faturamento',"
            "'Contas cuja competencia de fechamento nao coincide com a competencia da "
            "remessa que as carregou -- perderam o corte do proprio mes e foram pro "
            "ciclo seguinte. confirmada = ja remessada pro mes seguinte; em_risco = "
            "fechada agora, ainda sem remessa. Ver docs/MAPEAMENTO-FATURAMENTO.md.',"
            "id,'faturamento.cauda','mv_oracle','active',"
            "CAST(:parameters AS JSONB),'SYSTEM' FROM access_domains WHERE slug='faturamento' "
            "AND NOT EXISTS (SELECT 1 FROM semantic_datasets WHERE slug='faturamento-cauda')"
        ).bindparams(parameters=json.dumps({"cd_multi_empresa": 1}))
    )

    fields = [
        ("origem", "Origem da conta", "string", "dimension", None, None),
        ("tipo_cauda", "Tipo de cauda", "string", "dimension", None, None),
        ("cd_convenio", "Codigo do convenio", "integer", "dimension", None, None),
        ("nm_convenio", "Convenio", "string", "dimension", None, None),
        ("competencia_origem", "Competencia de origem", "date", "dimension", None, "month"),
        ("qtd_contas", "Quantidade de contas", "integer", "measure", "sum", "integer"),
        ("valor_total", "Valor total", "number", "measure", "sum", "currency"),
    ]
    for sort_order, (key, label, data_type, semantic_type, aggregation, format_) in enumerate(fields):
        op.execute(
            sa.text(
                "INSERT INTO semantic_dataset_fields "
                "(dataset_id,key,label,data_type,semantic_type,default_aggregation,format,is_filterable,is_visible,sort_order) "
                "SELECT id,:key,:label,:data_type,:semantic_type,:aggregation,:format,true,true,:sort_order "
                "FROM semantic_datasets WHERE slug='faturamento-cauda' "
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
            "cauda-por-convenio",
            "Cauda de faturamento por convenio",
            "Quantidade de contas que perderam o corte da propria competencia, por convenio.",
            {
                "dimensions": ["nm_convenio"],
                "metric": {"field": "qtd_contas", "aggregation": "sum", "alias": "total", "label": "Contas"},
                "filters": [{"field": "tipo_cauda", "operator": "eq", "value": "confirmada"}],
                "sort": {"field": "total", "direction": "desc"},
            },
            {"type": "bar", "title": "Cauda de faturamento por convenio"},
        ),
        (
            "cauda-valor-por-convenio",
            "Valor em cauda por convenio",
            "Valor total que perdeu o corte da propria competencia, por convenio.",
            {
                "dimensions": ["nm_convenio"],
                "metric": {"field": "valor_total", "aggregation": "sum", "alias": "valor", "label": "Valor"},
                "filters": [{"field": "tipo_cauda", "operator": "eq", "value": "confirmada"}],
                "sort": {"field": "valor", "direction": "desc"},
            },
            {"type": "bar", "title": "Valor em cauda por convenio", "format": "currency"},
        ),
        (
            "cauda-em-risco-total",
            "Contas em risco de virar cauda",
            "Total de contas fechadas na competencia corrente, ainda sem remessa.",
            {
                "metric": {"field": "qtd_contas", "aggregation": "sum", "alias": "total", "label": "Contas"},
                "filters": [{"field": "tipo_cauda", "operator": "eq", "value": "em_risco"}],
            },
            {"type": "kpi", "title": "Em risco de virar cauda"},
        ),
    ]
    for slug, name, description, definition, visualization in indicators:
        op.execute(
            sa.text(
                "INSERT INTO indicators "
                "(slug,name,description,dataset_id,domain_id,definition,visualization,status,"
                "objective,formula_description,data_classification,created_by,updated_by) "
                "SELECT :slug,:name,:description,"
                "d.id,a.id,CAST(:definition AS JSONB),CAST(:visualization AS JSONB),'draft',"
                ":objective,:formula,'interno','SYSTEM','SYSTEM' "
                "FROM semantic_datasets d JOIN access_domains a ON a.slug='faturamento' "
                "WHERE d.slug='faturamento-cauda' "
                "AND NOT EXISTS (SELECT 1 FROM indicators WHERE indicators.slug=:slug)"
            ).bindparams(
                slug=slug,
                name=name,
                description=description,
                definition=json.dumps(definition),
                visualization=json.dumps(visualization),
                objective=description,
                formula=description,
            )
        )


def downgrade() -> None:
    op.execute(
        "DELETE FROM indicators WHERE slug IN "
        "('cauda-por-convenio','cauda-valor-por-convenio','cauda-em-risco-total')"
    )
    op.execute("DELETE FROM semantic_datasets WHERE slug='faturamento-cauda'")
