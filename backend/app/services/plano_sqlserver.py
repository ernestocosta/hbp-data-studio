"""Plano já em cache e contadores do SQL Server: exclusivamente SELECT em DMVs.

Não usa SHOWPLAN/STATISTICS/SET, não limpa caches, não cria índices e não altera
o banco. Sem VIEW SERVER STATE, informa a falta de acesso sem conceder permissão.
"""

import argparse
import json
import xml.etree.ElementTree as ET

from app.database.postgres.session import SessionLocal
from app.models import access, platform  # noqa: F401
from app.models.indicator import SemanticDataset
from app.services import cache_consultas as cache
from app.services import conexoes_dados as cd
from app.services import fontes_externas as fe

SQL = """SELECT TOP (10) qs.execution_count,
 qs.total_elapsed_time / NULLIF(qs.execution_count,0) / 1000.0 AS elapsed_ms,
 qs.total_worker_time / NULLIF(qs.execution_count,0) / 1000.0 AS cpu_ms,
 qs.total_logical_reads / NULLIF(qs.execution_count,0) AS logical_reads,
 qs.last_execution_time, CAST(qp.query_plan AS nvarchar(max)) AS plano
 FROM sys.dm_exec_query_stats qs
 CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) st
 CROSS APPLY sys.dm_exec_query_plan(qs.plan_handle) qp
 WHERE st.text LIKE %(wkf_0)s OR st.text = %(wkf_1)s
 ORDER BY qs.last_execution_time DESC"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--fonte", type=int, default=95)
    args = parser.parse_args()
    with SessionLocal() as db:
        fonte = db.get(SemanticDataset, args.fonte)
        if fonte is None or not fonte.connection_id:
            raise SystemExit("Fonte externa não encontrada.")
        conector, nome, opcoes = fe._conector_e_opcoes(fonte.connection_id)
        if conector.cfg.db_type != "sqlserver":
            raise SystemExit("A fonte não é SQL Server.")
        maximo, timeout = fe.limites_da_conexao(opcoes)
        with (
            cache.limitador(f"conexao:{fonte.connection_id}", maximo, nome).vaga(
                timeout
            ),
            cd.timeout_da_consulta(timeout),
        ):
            nomes, rows = conector.executar_parametrizado(
                SQL,
                {
                    "wkf_0": f"%/* hbp-studio:fonte={int(fonte.id)} */%",
                    "wkf_1": fe.validar_select(fonte.sql_text or ""),
                },
                10,
            )
        resultado = []
        for row in rows:
            item = dict(zip(nomes, row, strict=True))
            xml = item.pop("plano", None)
            if xml:
                raiz = ET.fromstring(xml)
                item["operadores"] = [
                    {
                        k: n.attrib.get(k)
                        for k in (
                            "PhysicalOp",
                            "LogicalOp",
                            "EstimateRows",
                            "EstimatedTotalSubtreeCost",
                        )
                    }
                    for n in raiz.iter()
                    if n.tag.endswith("}RelOp")
                ][:80]
                item["avisos"] = [
                    n.tag.rsplit("}", 1)[-1]
                    for n in raiz.iter()
                    if "Warning" in n.tag or "Spill" in n.tag
                ]
                item["indices_sugeridos_pelo_otimizador"] = [
                    {k: n.attrib.get(k) for k in ("Database", "Schema", "Table")}
                    | {
                        "colunas": [
                            c.attrib.get("Name")
                            for c in n.iter()
                            if c.tag.endswith("}Column")
                        ]
                    }
                    for n in raiz.iter()
                    if n.tag.endswith("}MissingIndex")
                ]
            resultado.append(item)
        print(
            json.dumps(
                {
                    "fonte": fonte.id,
                    "planos": resultado,
                    "nota": "Planos em cache; pode não haver plano ou permissão. Nenhuma alteração executada.",
                },
                default=str,
                ensure_ascii=False,
                indent=2,
            )
        )


if __name__ == "__main__":
    main()
