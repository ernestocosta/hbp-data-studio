import asyncio, json
from mcp_chamar import sessao, chamar

def kpi(campo, alias, label): return {"dimensions": [], "metric": {"field": campo, "aggregation": "sum", "alias": alias, "label": label}}
def dim(dims, campo, alias, label, sort=None):
    d = {"dimensions": dims, "metric": {"field": campo, "aggregation": "sum", "alias": alias, "label": label}}
    if sort: d["sort"] = {"field": sort, "direction": "asc"}
    return d
DONO = "Financeiro"
SPECS = [  # slug, nome, dataset_id, definition, visualization, objetivo, formula, limitacoes
 ("fin-pagar-em-aberto", "Contas a pagar — saldo em aberto", 85, kpi("valor_em_aberto","valor_em_aberto","Em aberto"),
  {"type":"kpi","title":"A pagar em aberto","format":"currency"}, "Acompanhar o total ainda devido a fornecedores.",
  "Soma de valor_em_aberto das parcelas a pagar (previsto, comprometido e parcial).", "Inclui parcelas vencidas há mais de 365 dias (a regularizar); validar com o Financeiro."),
 ("fin-receber-em-aberto", "Contas a receber — saldo em aberto", 86, kpi("valor_em_aberto","valor_em_aberto","Em aberto"),
  {"type":"kpi","title":"A receber em aberto","format":"currency"}, "Acompanhar o total ainda a receber.",
  "Soma de valor_em_aberto das parcelas a receber.", "A situação G (a validar) e parcelas antigas aguardam validação do Financeiro."),
 ("fin-pagar-por-faixa", "Contas a pagar — em aberto por faixa de vencimento", 85, dim(["faixa_vencimento"],"valor_em_aberto","valor_em_aberto","Em aberto"),
  {"type":"bar","title":"A pagar por faixa de vencimento","format":"currency"}, "Mostrar o perfil de atraso das contas a pagar.",
  "Soma de valor_em_aberto agrupada por faixa_vencimento.", None),
 ("fin-receber-por-faixa", "Contas a receber — em aberto por faixa de vencimento", 86, dim(["faixa_vencimento"],"valor_em_aberto","valor_em_aberto","Em aberto"),
  {"type":"bar","title":"A receber por faixa de vencimento","format":"currency"}, "Mostrar o perfil de atraso das contas a receber.",
  "Soma de valor_em_aberto agrupada por faixa_vencimento.", None),
 ("fin-fluxo-projetado-mensal", "Fluxo de caixa projetado — saldo líquido por mês", 87, dim(["mes"],"valor_com_sinal","saldo_liquido","Saldo líquido","mes"),
  {"type":"bar","title":"Fluxo projetado (receber − pagar)","format":"currency"}, "Projetar o saldo líquido mensal (a receber menos a pagar).",
  "Soma de valor_com_sinal por mês previsto (receber positivo, pagar negativo).", "Vencidos há mais de 365 dias ficam em faixa própria; não representam caixa do mês."),
 ("fin-caixa-tesouraria-mensal", "Caixa da tesouraria — movimento líquido por mês", 88, dim(["mes"],"valor_com_sinal","movimento_liquido","Movimento líquido","mes"),
  {"type":"line","title":"Caixa da tesouraria por mês","format":"currency"}, "Acompanhar entradas menos saídas dos caixas.",
  "Soma de valor_com_sinal de MOV_CAIXA por mês, sem cancelados nem transferências internas.", None),
 ("fin-saldo-bancario", "Saldo bancário atual", 90, kpi("saldo_atual","saldo_atual","Saldo"),
  {"type":"kpi","title":"Saldo bancário atual","format":"currency"}, "Informar o saldo atual das contas correntes.",
  "Soma de saldo_atual das contas correntes.", "Inclui contas fora do fluxo de caixa; filtrar por entra_no_fluxo ao analisar liquidez."),
 ("fin-auditoria-controles", "Auditoria do Financeiro — controles", 91, dim(["controle","descricao","severidade"],"qtd_ocorrencias","qtd_ocorrencias","Ocorrências"),
  {"type":"table","title":"Controles de qualidade do Financeiro"}, "Dar visibilidade às inconsistências de dados do Financeiro.",
  "Contagem de ocorrências por controle FIN-001 a FIN-012.", None),
]
async def main(s):
    ja = {i["slug"]: i["id"] for i in await chamar(s, "listar_indicadores")}
    ids = {}
    for slug, nome, ds, definition, viz, obj, formula, lim in SPECS:
        if slug in ja:
            ids[slug] = ja[slug]; print(slug, "já existe", ja[slug]); continue
        try:
            p = await chamar(s, "previa_indicador", dataset_id=ds, definition=definition, limite=5)
            pv = f"prévia ok ({p['total_rows']} linhas)"
        except Exception as e:
            print(slug, "PRÉVIA FALHOU:", str(e)[:400]); continue
        r = await chamar(s, "criar_indicador", slug=slug, nome=nome, dataset_id=ds, definition=definition, visualization=viz,
                         dominio="financeiro", objetivo=obj, formula=formula, dono_negocio=DONO, frequencia="diaria",
                         limitacoes=lim, confirmar=True)
        ids[slug] = r.get("id"); print(slug, pv, "-> id", r.get("id"), r.get("status"))
    json.dump(ids, open("_ids_indicadores.json", "w"))
asyncio.run(sessao(main))
