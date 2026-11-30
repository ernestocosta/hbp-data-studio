import asyncio, json
from mcp_chamar import sessao, chamar
import cronograma_dados as c

def kpi(c_, a, l): return {"measures": [{"field": c_, "aggregation": "sum", "alias": a, "label": l}]}
SLUG_DS = "faturamento-cronograma-fechamento"
async def main(s):
    fontes = {f["slug"]: f["id"] for f in await chamar(s, "listar_fontes", dominio="faturamento")}
    if SLUG_DS not in fontes:
        campos = [dict(key=k, label=l, tipo=t, data_type=dt, semantic_type=st, default_aggregation=ag, format=fm, sort_order=i)
                  for i, (k, l, t, dt, st, ag, fm) in enumerate(c.CAMPOS)]
        r = await chamar(s, "criar_fonte_sql", slug=SLUG_DS, nome="Cronograma de fechamento por convênio",
            descricao="Prazos de entrega à auditoria e de faturamento por convênio, conforme o cronograma de entrega de produção do Faturamento (1º a 4º período do mês). Situação calculada pelo dia de hoje. Dados transcritos do documento impresso; conferir com o Faturamento.",
            dominio="faturamento", sql=c.sql(), campos=campos, parametros={}, confirmar=True)
        fontes[SLUG_DS] = r["id"]; print("fonte criada", r["id"])
    ds = fontes[SLUG_DS]
    ja = {i["slug"]: i["id"] for i in await chamar(s, "listar_indicadores", dominio="faturamento")}
    NOVOS = [
     ("fat-meta-faturado-competencia", "Meta — faturado na competência", 3, kpi("valor_faturado", "valor", "Faturado na competência"),
      {"type": "gauge", "title": "Meta de faturamento da competência", "format": "currency", "goal": 21000000},
      "Acompanhar quanto da meta mensal já foi faturado na competência selecionada.",
      "Soma de valor_faturado (com SUS) da competência; % da meta = faturado ÷ meta.",
      "Meta digitada pelo Faturamento em Formatar > Valores (inicia em R$ 21 mi, sugestão baseada nos últimos meses). Mês corrente é parcial; provisório até a reconciliação com R_FAT_CONV."),
     ("fat-meta-contas-competencia", "Contas faturadas na competência", 3, kpi("qtd_contas", "contas", "Contas"),
      {"type": "kpi", "title": "Contas faturadas", "format": "integer"},
      "Mostrar a quantidade de contas faturadas na competência.", "Soma de qtd_contas da competência.", "Mês corrente é parcial."),
     ("fat-prazo-em-janela", "Convênios em janela de faturamento", ds, kpi("qtd_em_janela", "qtd", "Em janela"),
      {"type": "kpi", "title": "Em janela de faturamento", "format": "integer"},
      "Quantos convênios estão dentro da janela de faturamento hoje.", "Conta convênios do cronograma cuja janela inclui o dia de hoje.", "Baseado no cronograma impresso; conferir."),
     ("fat-prazo-aguardando", "Convênios aguardando janela", ds, kpi("qtd_aguardando", "qtd", "Aguardando"),
      {"type": "kpi", "title": "Aguardando janela", "format": "integer"},
      "Quantos convênios ainda não entraram na janela de faturamento.", "Conta convênios do cronograma cuja janela começa depois de hoje.", "Baseado no cronograma impresso; conferir."),
     ("fat-prazo-encerrado", "Convênios com prazo encerrado", ds, kpi("qtd_encerrados", "qtd", "Encerrado"),
      {"type": "kpi", "title": "Prazo encerrado", "format": "integer"},
      "Quantos convênios já passaram do dia limite de faturamento no mês.", "Conta convênios do cronograma cujo dia limite é anterior a hoje.", "Não indica se o convênio foi de fato faturado; cruzar com o realizado."),
     ("fat-prazo-cronograma", "Cronograma de fechamento por convênio", ds,
      {"dimensions": ["periodo_mes", "nome_cronograma", "prazo_auditoria", "prazo_faturamento", "situacao", "observacao"],
       "metric": {"field": "dias_para_limite", "aggregation": "min", "alias": "dias", "label": "Dias para o limite"}, "sort": {"field": "dias", "direction": "asc"}},
      {"type": "table", "title": "Prazos de fechamento por convênio"},
      "Mostrar a cada convênio os prazos de entrega à auditoria e de faturamento e quantos dias restam.",
      "Cronograma de entrega de produção (1º a 4º período); dias = dia limite do mês − hoje (negativo = vencido).", "Transcrito do documento impresso; conferir com o Faturamento."),
    ]
    ids = {}
    for slug, nome, dset, d, viz, obj, formula, lim in NOVOS:
        if slug in ja: ids[slug] = ja[slug]; continue
        p = await chamar(s, "previa_indicador", dataset_id=dset, definition=d, limite=5)
        r = await chamar(s, "criar_indicador", slug=slug, nome=nome, dataset_id=dset, definition=d, visualization=viz, dominio="faturamento",
                         objetivo=obj, formula=formula, dono_negocio="Faturamento", frequencia="diaria", limitacoes=lim, confirmar=True)
        ids[slug] = r["id"]; print(slug, f"prévia {p['total_rows']} -> id", r["id"], r["status"])
    json.dump({"ds": ds, **ids}, open("_ids_meta.json", "w"))
asyncio.run(sessao(main))
