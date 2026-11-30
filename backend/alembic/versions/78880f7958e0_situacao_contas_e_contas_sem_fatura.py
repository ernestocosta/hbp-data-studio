"""datasets de situacao de contas e contas sem fatura (localizacao)

Revision ID: 78880f7958e0
Revises: a7d3e5c1f920
Create Date: 2026-10-13 10:00:00
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "78880f7958e0"
down_revision: str | None = "a7d3e5c1f920"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _seed_dataset(slug: str, name: str, description: str, query_identifier: str) -> None:
    op.execute(
        sa.text(
            "INSERT INTO semantic_datasets "
            "(slug,name,description,domain_id,query_identifier,source,status,default_parameters,created_by) "
            "SELECT :slug,:name,:description,"
            "id,:query_identifier,'mv_oracle','active',"
            "CAST(:parameters AS JSONB),'SYSTEM' FROM access_domains WHERE slug='faturamento' "
            "AND NOT EXISTS (SELECT 1 FROM semantic_datasets WHERE slug=:slug)"
        ).bindparams(
            slug=slug,
            name=name,
            description=description,
            query_identifier=query_identifier,
            parameters=json.dumps({"cd_multi_empresa": 1}),
        )
    )


def _seed_fields(dataset_slug: str, fields: list[tuple]) -> None:
    for sort_order, (key, label, data_type, semantic_type, aggregation, format_) in enumerate(fields):
        op.execute(
            sa.text(
                "INSERT INTO semantic_dataset_fields "
                "(dataset_id,key,label,data_type,semantic_type,default_aggregation,format,is_filterable,is_visible,sort_order) "
                "SELECT id,:key,:label,:data_type,:semantic_type,:aggregation,:format,true,true,:sort_order "
                "FROM semantic_datasets WHERE slug=:dataset_slug "
                "AND NOT EXISTS (SELECT 1 FROM semantic_dataset_fields f "
                "WHERE f.dataset_id=semantic_datasets.id AND f.key=:key)"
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


def _seed_indicator(
    slug: str, name: str, description: str, dataset_slug: str, definition: dict, visualization: dict
) -> None:
    op.execute(
        sa.text(
            "INSERT INTO indicators "
            "(slug,name,description,dataset_id,domain_id,definition,visualization,status,"
            "objective,formula_description,data_classification,created_by,updated_by) "
            "SELECT :slug,:name,:description,"
            "d.id,a.id,CAST(:definition AS JSONB),CAST(:visualization AS JSONB),'draft',"
            ":objective,:formula,'interno','SYSTEM','SYSTEM' "
            "FROM semantic_datasets d JOIN access_domains a ON a.slug='faturamento' "
            "WHERE d.slug=:dataset_slug "
            "AND NOT EXISTS (SELECT 1 FROM indicators WHERE indicators.slug=:slug)"
        ).bindparams(
            slug=slug,
            name=name,
            description=description,
            dataset_slug=dataset_slug,
            definition=json.dumps(definition),
            visualization=json.dumps(visualization),
            objective=description,
            formula=description,
        )
    )


def upgrade() -> None:
    _seed_dataset(
        "faturamento-situacao-contas",
        "Situacao de contas",
        "Pipeline de situacao (aberta -> fechada_sem_remessa -> em_remessa_aberta -> "
        "remessa_fechada_aguardando_entrega -> entregue_aguardando_pagamento -> paga), "
        "agregado por origem/convenio/competencia. Derivado de SN_FECHADA/CD_REMESSA/"
        "REMESSA_FATURA, nao e campo nativo do MV — ver docs/MAPEAMENTO-FATURAMENTO.md.",
        "faturamento.situacao_contas",
    )
    _seed_fields(
        "faturamento-situacao-contas",
        [
            ("origem", "Origem da conta", "string", "dimension", None, None),
            ("situacao", "Situacao", "string", "dimension", None, None),
            ("cd_convenio", "Codigo do convenio", "integer", "dimension", None, None),
            ("nm_convenio", "Convenio", "string", "dimension", None, None),
            ("competencia", "Competencia", "date", "dimension", None, "month"),
            ("qtd_contas", "Quantidade de contas", "integer", "measure", "sum", "integer"),
            ("valor_total", "Valor total", "number", "measure", "sum", "currency"),
        ],
    )
    _seed_indicator(
        "situacao-contas-por-status",
        "Contas por situacao",
        "Quantidade de contas em cada etapa do pipeline de faturamento (aberta ate paga).",
        "faturamento-situacao-contas",
        {
            "dimensions": ["situacao"],
            "metric": {"field": "qtd_contas", "aggregation": "sum", "alias": "total", "label": "Contas"},
            "sort": {"field": "total", "direction": "desc"},
        },
        {"type": "bar", "title": "Contas por situacao"},
    )
    _seed_indicator(
        "situacao-contas-valor-por-status",
        "Valor em aberto por situacao",
        "Valor total em cada etapa do pipeline de faturamento.",
        "faturamento-situacao-contas",
        {
            "dimensions": ["situacao"],
            "metric": {"field": "valor_total", "aggregation": "sum", "alias": "valor", "label": "Valor"},
            "sort": {"field": "valor", "direction": "desc"},
        },
        {"type": "bar", "title": "Valor por situacao", "format": "currency"},
    )

    _seed_dataset(
        "faturamento-contas-sem-fatura",
        "Internacoes sem conta no faturamento",
        "Atendimentos de internacao (TP_ATENDIMENTO='I') sem nenhum registro em REG_FAT "
        "ainda. Localizacao: leito atual se internado; ultimo tramite MOVDOC se ja teve "
        "alta e o prontuario ja circulou; senao a propria ala de alta (prontuario nunca "
        "protocolado). Ver docs/MAPEAMENTO-FATURAMENTO.md e docs/MAPEAMENTO-PRONTUARIO.md.",
        "faturamento.contas_sem_fatura_localizacao",
    )
    _seed_fields(
        "faturamento-contas-sem-fatura",
        [
            ("cd_atendimento", "Atendimento", "integer", "measure", "count", None),
            ("dt_atendimento", "Data do atendimento", "date", "dimension", None, "date"),
            ("dt_alta", "Data da alta", "date", "dimension", None, "date"),
            ("sn_internado", "Ainda internado", "string", "dimension", None, None),
            ("origem_localizacao", "Origem da localizacao", "string", "dimension", None, None),
            ("ala_ou_setor", "Ala ou setor", "string", "dimension", None, None),
            ("leito", "Leito", "string", "dimension", None, None),
            ("dt_ultima_movimentacao", "Ultima movimentacao (MOVDOC)", "datetime", "dimension", None, "date"),
            ("dias_sem_fatura", "Dias sem fatura", "integer", "measure", "avg", "integer"),
        ],
    )
    _seed_indicator(
        "contas-sem-fatura-por-ala",
        "Internacoes sem fatura por ala",
        "Quantidade de internacoes sem conta no faturamento, por ala/setor atual.",
        "faturamento-contas-sem-fatura",
        {
            "dimensions": ["ala_ou_setor"],
            "metric": {"field": "cd_atendimento", "aggregation": "count", "alias": "total", "label": "Internacoes"},
            "sort": {"field": "total", "direction": "desc"},
        },
        {"type": "bar", "title": "Internacoes sem fatura por ala"},
    )
    _seed_indicator(
        "contas-sem-fatura-total",
        "Total de internacoes sem fatura",
        "Total de internacoes sem nenhuma conta aberta no faturamento.",
        "faturamento-contas-sem-fatura",
        {
            "metric": {"field": "cd_atendimento", "aggregation": "count", "alias": "total", "label": "Internacoes"},
        },
        {"type": "kpi", "title": "Internacoes sem fatura"},
    )


def downgrade() -> None:
    op.execute(
        "DELETE FROM indicators WHERE slug IN ("
        "'situacao-contas-por-status','situacao-contas-valor-por-status',"
        "'contas-sem-fatura-por-ala','contas-sem-fatura-total')"
    )
    op.execute(
        "DELETE FROM semantic_datasets WHERE slug IN "
        "('faturamento-situacao-contas','faturamento-contas-sem-fatura')"
    )
