import asyncio, json
from mcp_chamar import sessao, chamar
from studio_client import Studio


def D(k, l, dt="string"):
    return (k, l, "data" if dt == "date" else "texto", dt, "dimension", None,
            None if dt == "string" else ("month" if k == "competencia" else "day"))


def M(k, l, ag="sum", fm="integer"):
    return (k, l, "inteiro" if fm == "integer" else "moeda", "integer" if fm == "integer" else "number", "measure", ag, fm)


FONTES = {
    "faturamento-glosas-convenio": (
        "Glosas por convênio (contas com glosa)",
        "Contas de internação com glosa (CD_REG_FAT_GLOSA preenchido) por mês de fim da conta e convênio. O MV não grava motivo (CD_MOTIVO_GLOSA vazio), por isso não há quebra por motivo. Só contas de internação (SUS).",
        """SELECT TRUNC(r.dt_final,'MM') AS competencia, c.nm_convenio, COUNT(*) AS qtd_contas, SUM(r.vl_total_conta) AS valor_contas
FROM dbamv.reg_fat r JOIN dbamv.convenio c ON c.cd_convenio = r.cd_convenio
WHERE r.cd_reg_fat_glosa IS NOT NULL AND r.cd_multi_empresa = 1 AND r.dt_final >= DATE '2025-01-01'
GROUP BY TRUNC(r.dt_final,'MM'), c.nm_convenio""",
        [D("competencia", "Mês da conta", "date"), D("nm_convenio", "Convênio"),
         M("qtd_contas", "Contas com glosa"), M("valor_contas", "Valor das contas com glosa", "sum", "currency")]),
    "faturamento-contas-fechadas-dia": (
        "Contas fechadas por dia",
        "Contas fechadas por dia nos últimos 120 dias: internação (DT_FECHAMENTO, SN_FECHADA='S') e ambulatório (DT_LANCAMENTO_FINAL).",
        """SELECT TRUNC(r.dt_fechamento) AS dia, 'Internação' AS origem, COUNT(*) AS qtd_contas, SUM(r.vl_total_conta) AS valor
FROM dbamv.reg_fat r WHERE r.sn_fechada='S' AND r.cd_multi_empresa=1 AND r.dt_fechamento >= TRUNC(SYSDATE)-120 AND r.dt_fechamento < TRUNC(SYSDATE)+1
GROUP BY TRUNC(r.dt_fechamento)
UNION ALL
SELECT TRUNC(a.dt_lancamento_final), 'Ambulatório', COUNT(*), SUM(a.vl_total_conta)
FROM dbamv.reg_amb a WHERE a.cd_multi_empresa=1 AND a.dt_lancamento_final >= TRUNC(SYSDATE)-120 AND a.dt_lancamento_final < TRUNC(SYSDATE)+1
GROUP BY TRUNC(a.dt_lancamento_final)""",
        [D("dia", "Dia", "date"), D("origem", "Origem da conta"),
         M("qtd_contas", "Contas fechadas"), M("valor", "Valor das contas", "sum", "currency")]),
    "faturamento-altas-sem-conta": (
        "Altas sem conta há mais de 30 dias",
        "Internações com alta há mais de 30 dias (desde 01/2026) sem nenhuma conta no faturamento, por convênio e faixa de dias desde a alta. Prospecção de receita; parte pode não ser faturável (validar com o Faturamento).",
        """SELECT c.nm_convenio, CASE WHEN TRUNC(SYSDATE)-a.dt_alta<=60 THEN '31-60 dias' WHEN TRUNC(SYSDATE)-a.dt_alta<=90 THEN '61-90 dias' ELSE 'Mais de 90 dias' END AS faixa_dias, COUNT(*) AS qtd_altas
FROM dbamv.atendime a JOIN dbamv.convenio c ON c.cd_convenio = a.cd_convenio
WHERE a.tp_atendimento='I' AND a.dt_alta IS NOT NULL AND a.dt_alta < TRUNC(SYSDATE)-30 AND a.dt_alta >= DATE '2026-01-01' AND a.cd_multi_empresa=1
AND NOT EXISTS (SELECT 1 FROM dbamv.reg_fat r WHERE r.cd_atendimento = a.cd_atendimento)
GROUP BY c.nm_convenio, CASE WHEN TRUNC(SYSDATE)-a.dt_alta<=60 THEN '31-60 dias' WHEN TRUNC(SYSDATE)-a.dt_alta<=90 THEN '61-90 dias' ELSE 'Mais de 90 dias' END""",
        [D("nm_convenio", "Convênio"), D("faixa_dias", "Faixa desde a alta"), M("qtd_altas", "Altas sem conta")]),
    "faturamento-remessas-a-receber": (
        "Remessas entregues e não pagas (aging)",
        "Remessas entregues ao convênio e ainda não pagas (SN_PAGA='N'), faturas desde 2025, por convênio e situação frente à data prevista de pagamento.",
        """SELECT c.nm_convenio, CASE WHEN r.dt_prevista_para_pgto IS NULL THEN 'Sem previsão' WHEN r.dt_prevista_para_pgto >= TRUNC(SYSDATE) THEN 'A vencer' WHEN TRUNC(SYSDATE)-r.dt_prevista_para_pgto <= 30 THEN 'Vencido 1-30 dias' ELSE 'Vencido há mais de 30 dias' END AS situacao_pagamento,
COUNT(*) AS qtd_remessas, SUM(r.qt_contas_remessa) AS qtd_contas
FROM dbamv.remessa_fatura r JOIN dbamv.fatura f ON f.cd_fatura = r.cd_fatura JOIN dbamv.convenio c ON c.cd_convenio = f.cd_convenio
WHERE r.sn_paga='N' AND r.dt_entrega_da_fatura IS NOT NULL AND f.cd_multi_empresa=1 AND f.dt_competencia >= DATE '2025-01-01'
GROUP BY c.nm_convenio, CASE WHEN r.dt_prevista_para_pgto IS NULL THEN 'Sem previsão' WHEN r.dt_prevista_para_pgto >= TRUNC(SYSDATE) THEN 'A vencer' WHEN TRUNC(SYSDATE)-r.dt_prevista_para_pgto <= 30 THEN 'Vencido 1-30 dias' ELSE 'Vencido há mais de 30 dias' END""",
        [D("nm_convenio", "Convênio"), D("situacao_pagamento", "Situação do pagamento"),
         M("qtd_remessas", "Remessas"), M("qtd_contas", "Contas nas remessas")]),
}


def kpi(f, a, l):
    return {"dimensions": [], "metric": {"field": f, "aggregation": "sum", "alias": a, "label": l}}


def dm(dims, f, a, l, sort=None, desc=True):
    d = {"dimensions": dims, "metric": {"field": f, "aggregation": "sum", "alias": a, "label": l}}
    if sort:
        d["sort"] = {"field": sort, "direction": "desc" if desc else "asc"}
    return d


G, F, A, R = ("faturamento-glosas-convenio", "faturamento-contas-fechadas-dia",
              "faturamento-altas-sem-conta", "faturamento-remessas-a-receber")
SEM_VALOR = "Mostra quantidade, não valor; cruzar com o Financeiro para saldo a receber."
ALTAS = "Parte pode não ser faturável; validar a regra com o Faturamento."
GLOSA = "Só internação; o MV não registra o motivo da glosa."
IND = [  # slug, nome, fonte, definition, visualização, objetivo, fórmula, limitações
    ("fat-glosas-convenio", "Glosas por convênio — valor das contas", G,
     dm(["nm_convenio"], "valor_contas", "valor", "Valor das contas com glosa", "valor"),
     {"type": "bar", "title": "Contas com glosa por convênio", "format": "currency"},
     "Mostrar onde estão as contas glosadas.", "Soma do valor das contas com CD_REG_FAT_GLOSA preenchido, por convênio.", GLOSA),
    ("fat-glosas-mes", "Glosas por mês — contas com glosa", G,
     dm(["competencia"], "qtd_contas", "qtd", "Contas com glosa", "competencia", False),
     {"type": "line", "title": "Contas com glosa por mês", "format": "number"},
     "Acompanhar a evolução das glosas.", "Contagem de contas com glosa por mês de fim da conta.", GLOSA),
    ("fat-fechadas-dia", "Contas fechadas por dia", F,
     dm(["dia"], "qtd_contas", "qtd", "Contas fechadas", "dia", False),
     {"type": "line", "title": "Contas fechadas por dia", "format": "number"},
     "Acompanhar o ritmo diário de fechamento de contas.",
     "Contagem de contas fechadas por dia (internação: DT_FECHAMENTO; ambulatório: DT_LANCAMENTO_FINAL).", "Janela de 120 dias."),
    ("fat-fechadas-dia-origem", "Contas fechadas por origem", F,
     dm(["origem"], "qtd_contas", "qtd", "Contas fechadas"),
     {"type": "bar", "title": "Contas fechadas (120 dias) por origem", "format": "number"},
     "Comparar internação e ambulatório no fechamento.", "Contagem de contas fechadas nos últimos 120 dias por origem.", "Janela de 120 dias."),
    ("fat-altas-sem-conta", "Altas sem conta há mais de 30 dias", A,
     kpi("qtd_altas", "qtd", "Altas sem conta"),
     {"type": "kpi", "title": "Altas sem conta há mais de 30 dias", "format": "number"},
     "Prospectar receita de internações sem conta.", "Altas desde 01/2026 com mais de 30 dias e sem REG_FAT.", ALTAS),
    ("fat-altas-sem-conta-convenio", "Altas sem conta por convênio", A,
     dm(["nm_convenio"], "qtd_altas", "qtd", "Altas sem conta", "qtd"),
     {"type": "bar", "title": "Altas sem conta por convênio", "format": "number"},
     "Mostrar quais convênios concentram as altas sem conta.", "Contagem de altas sem REG_FAT por convênio.", ALTAS),
    ("fat-altas-sem-conta-faixa", "Altas sem conta por faixa de dias", A,
     dm(["faixa_dias"], "qtd_altas", "qtd", "Altas sem conta"),
     {"type": "bar", "title": "Altas sem conta por faixa desde a alta", "format": "number"},
     "Priorizar as altas mais antigas.", "Contagem de altas sem REG_FAT por faixa de dias desde a alta.", ALTAS),
    ("fat-remessas-nao-pagas", "Remessas entregues e não pagas", R,
     kpi("qtd_remessas", "qtd", "Remessas"),
     {"type": "kpi", "title": "Remessas entregues e não pagas", "format": "number"},
     "Acompanhar o que o convênio ainda não pagou.", "Contagem de remessas entregues com SN_PAGA='N'.", SEM_VALOR),
    ("fat-remessas-aging", "Remessas não pagas por situação do pagamento", R,
     dm(["situacao_pagamento"], "qtd_remessas", "qtd", "Remessas"),
     {"type": "bar", "title": "Remessas não pagas: a vencer x vencidas", "format": "number"},
     "Medir o atraso de pagamento dos convênios.", "Remessas por situação frente a DT_PREVISTA_PARA_PGTO.", SEM_VALOR),
    ("fat-remessas-vencidas-convenio", "Remessas vencidas há mais de 30 dias por convênio", R,
     {**dm(["nm_convenio"], "qtd_remessas", "qtd", "Remessas", "qtd"),
      "filters": [{"field": "situacao_pagamento", "operator": "eq", "value": "Vencido há mais de 30 dias"}]},
     {"type": "bar", "title": "Remessas vencidas >30 dias por convênio", "format": "number"},
     "Priorizar a cobrança por convênio.", "Remessas não pagas vencidas há mais de 30 dias por convênio.", SEM_VALOR),
]


async def main(s):
    fontes = {f["slug"]: f["id"] for f in await chamar(s, "listar_fontes", dominio="faturamento")}
    for slug, (nome, desc, sql, fields) in FONTES.items():
        if slug in fontes:
            print(slug, "já existe"); continue
        campos = [dict(key=k, label=l, tipo=t, data_type=dt, semantic_type=st, default_aggregation=ag, format=fm, sort_order=i)
                  for i, (k, l, t, dt, st, ag, fm) in enumerate(fields)]
        try:
            r = await chamar(s, "criar_fonte_sql", slug=slug, nome=nome, descricao=desc, dominio="faturamento",
                             sql=sql, campos=campos, parametros={}, confirmar=True)
            fontes[slug] = r["id"]; print("FONTE", slug, r["id"])
        except Exception as e:
            print("FONTE FALHOU", slug, str(e)[:500])
    ja = {i["slug"]: i["id"] for i in await chamar(s, "listar_indicadores")}
    cli = Studio.entrar(); out = {}
    for slug, nome, fs, d, viz, obj, fml, lim in IND:
        if slug in ja or fs not in fontes:
            print(slug, "pulado"); continue
        try:
            p = await chamar(s, "previa_indicador", dataset_id=fontes[fs], definition=d, limite=5)
            r = await chamar(s, "criar_indicador", slug=slug, nome=nome, dataset_id=fontes[fs], definition=d,
                             visualization=viz, dominio="faturamento", objetivo=obj, formula=fml,
                             dono_negocio="Faturamento", frequencia="diaria", limitacoes=lim, confirmar=True)
            cli._req("PATCH", f"/studio/indicators/{r['id']}",
                     {"status": "review", "change_justification": "Novo indicador do catálogo, enviado para análise."})
            out[slug] = r["id"]; print("IND", slug, r["id"], "prévia", p["total_rows"], "linhas")
        except Exception as e:
            print("IND FALHOU", slug, str(e)[:400])
    json.dump(out, open("_ids_catalogo.json", "w"))


if __name__ == "__main__":
    asyncio.run(sessao(main))
