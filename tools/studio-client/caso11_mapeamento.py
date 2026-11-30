import asyncio, json
import caso10_catalogo as b
from mcp_chamar import sessao, chamar
from studio_client import Studio

D, M, kpi, dm = b.D, b.M, b.kpi, b.dm

FONTES = {
    "faturamento-guias-pendentes": (
        "Guias pendentes (convênios)",
        "Contas fechadas de convênios (TP_CONVENIO C) desde 01/2026 sem guia (CD_GUIA nulo) ou com guia sem data (DT_GUIA nula). SUS e particular não usam guia e ficam de fora.",
        """SELECT TRUNC(r.dt_final,'MM') AS competencia, c.nm_convenio,
CASE WHEN r.cd_guia IS NULL THEN 'Sem guia' ELSE 'Guia sem data' END AS pendencia,
COUNT(*) AS qtd_contas, SUM(r.vl_total_conta) AS valor_contas
FROM dbamv.reg_fat r JOIN dbamv.convenio c ON c.cd_convenio = r.cd_convenio
WHERE r.cd_multi_empresa=1 AND r.sn_fechada='S' AND c.tp_convenio='C' AND r.dt_final >= DATE '2026-01-01'
AND (r.cd_guia IS NULL OR r.dt_guia IS NULL)
GROUP BY TRUNC(r.dt_final,'MM'), c.nm_convenio, CASE WHEN r.cd_guia IS NULL THEN 'Sem guia' ELSE 'Guia sem data' END""",
        [D("competencia", "Mês da conta", "date"), D("nm_convenio", "Convênio"), D("pendencia", "Pendência"),
         M("qtd_contas", "Contas"), M("valor_contas", "Valor das contas", "sum", "currency")]),
    "faturamento-itens-grupo": (
        "Itens da conta por grupo de faturamento",
        "Itens de conta (ITREG_FAT) por mês, grupo de faturamento (diárias, materiais e medicamentos, OPME, honorários...) e convênio. Sem itens de pacote e sem pagamento direto ao convênio, como o valor da conta.",
        """SELECT TRUNC(r.dt_final,'MM') AS competencia, g.ds_gru_fat AS grupo, c.nm_convenio,
COUNT(*) AS qtd_itens, SUM(i.vl_total_conta) AS valor_itens
FROM dbamv.itreg_fat i JOIN dbamv.reg_fat r ON r.cd_reg_fat = i.cd_reg_fat
JOIN dbamv.gru_fat g ON g.cd_gru_fat = i.cd_gru_fat JOIN dbamv.convenio c ON c.cd_convenio = r.cd_convenio
WHERE r.cd_multi_empresa=1 AND r.dt_final >= DATE '2026-01-01'
AND NVL(i.sn_pertence_pacote,'N') <> 'S' AND NVL(i.tp_pagamento,'X') <> 'C'
GROUP BY TRUNC(r.dt_final,'MM'), g.ds_gru_fat, c.nm_convenio""",
        [D("competencia", "Mês da conta", "date"), D("grupo", "Grupo de faturamento"), D("nm_convenio", "Convênio"),
         M("qtd_itens", "Itens"), M("valor_itens", "Valor dos itens", "sum", "currency")]),
    "sus-aih-producao-valores": (
        "Produção SUS/AIH — valores SH e SP",
        "Valor de serviços hospitalares (SH) e profissionais (SP) das contas de internação SUS (TP_CONVENIO H) por mês de fim da conta.",
        """SELECT TRUNC(r.dt_final,'MM') AS competencia, c.nm_convenio,
COUNT(DISTINCT r.cd_reg_fat) AS qtd_contas, SUM(i.vl_sh) AS valor_sh, SUM(i.vl_sp) AS valor_sp, SUM(i.vl_sh)+SUM(i.vl_sp) AS valor_total
FROM dbamv.itreg_fat i JOIN dbamv.reg_fat r ON r.cd_reg_fat = i.cd_reg_fat JOIN dbamv.convenio c ON c.cd_convenio = r.cd_convenio
WHERE c.tp_convenio='H' AND r.cd_multi_empresa=1 AND r.dt_final >= DATE '2026-01-01'
GROUP BY TRUNC(r.dt_final,'MM'), c.nm_convenio""",
        [D("competencia", "Mês da conta", "date"), D("nm_convenio", "Convênio"), M("qtd_contas", "Contas"),
         M("valor_sh", "Valor SH", "sum", "currency"), M("valor_sp", "Valor SP", "sum", "currency"),
         M("valor_total", "SH + SP", "sum", "currency")]),
}
GU, IT, SU = "faturamento-guias-pendentes", "faturamento-itens-grupo", "sus-aih-producao-valores"
LIM_G = "Só convênios (TP C); SUS e particular não usam guia. Não valida o conteúdo da guia."
IND = [
    ("fat-guias-pendentes-total", "Contas de convênio com guia pendente", GU, kpi("qtd_contas", "qtd", "Contas"),
     {"type": "kpi", "title": "Contas de convênio com guia pendente", "format": "number"},
     "Evitar glosa por falta de guia ou autorização.", "Contas fechadas de convênios sem CD_GUIA ou sem DT_GUIA.", LIM_G),
    ("fat-guias-pendentes-convenio", "Guias pendentes por convênio", GU, dm(["nm_convenio"], "valor_contas", "valor", "Valor das contas", "valor"),
     {"type": "bar", "title": "Valor de contas com guia pendente por convênio", "format": "currency"},
     "Priorizar a regularização por convênio.", "Soma do valor das contas com guia pendente, por convênio.", LIM_G),
    ("fat-guias-pendentes-tipo", "Guias pendentes por tipo de pendência", GU, dm(["pendencia"], "qtd_contas", "qtd", "Contas"),
     {"type": "donut", "title": "Sem guia x guia sem data", "format": "number"},
     "Separar falta de guia de guia sem data.", "Contagem de contas por pendência.", LIM_G),
    ("fat-itens-grupo-valor", "Valor dos itens por grupo de faturamento", IT, dm(["grupo"], "valor_itens", "valor", "Valor dos itens", "valor"),
     {"type": "bar", "title": "Itens da conta por grupo", "format": "currency"},
     "Entender a composição do faturamento por grupo (Mat/Med, OPME, diárias...).", "Soma de ITREG_FAT.VL_TOTAL_CONTA por grupo.", "Sem pacote e sem pagamento direto; glosa por item não é gravada no MV."),
    ("fat-itens-grupo-mes", "Materiais e medicamentos por mês", IT,
     {**dm(["competencia"], "valor_itens", "valor", "Valor dos itens", "competencia", False),
      "filters": [{"field": "grupo", "operator": "eq", "value": "MATERIAIS E MEDICAMENTOS"}]},
     {"type": "line", "title": "Materiais e medicamentos por mês", "format": "currency"},
     "Acompanhar o maior grupo de itens da conta.", "Soma dos itens do grupo MATERIAIS E MEDICAMENTOS por mês.", "Sem pacote e sem pagamento direto."),
    ("sus-aih-sh-sp-mes", "Produção SUS/AIH — SH e SP por mês", SU,
     {"dimensions": ["competencia"], "measures": [
         {"field": "valor_sh", "aggregation": "sum", "alias": "sh", "label": "Serviços hospitalares (SH)"},
         {"field": "valor_sp", "aggregation": "sum", "alias": "sp", "label": "Serviços profissionais (SP)"}],
      "sort": {"field": "competencia", "direction": "asc"}},
     {"type": "bar", "title": "Produção SUS/AIH: SH e SP por mês", "format": "currency"},
     "Acompanhar a produção de internação SUS por componente.", "Soma de ITREG_FAT.VL_SH e VL_SP das contas de convênio SUS internação.", "Conceito separado do faturamento de convênios; não confere com o espelho da AIH."),
    ("sus-aih-total-mes", "Produção SUS/AIH — total por mês", SU, dm(["competencia"], "valor_total", "total", "SH + SP", "competencia", False),
     {"type": "line", "title": "Produção SUS/AIH por mês", "format": "currency"},
     "Acompanhar a produção SUS total.", "SH + SP por mês de fim da conta.", "Conceito separado do faturamento de convênios."),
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
    json.dump(out, open("_ids_mapeamento.json", "w"))


asyncio.run(sessao(main))
