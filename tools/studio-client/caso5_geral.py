import asyncio, json
from mcp_chamar import sessao, chamar
def kpi(c, a, l): return {"dimensions": [], "metric": {"field": c, "aggregation": "sum", "alias": a, "label": l}}
def dim(d, c, a, l, sort=None, desc=False):
    x = {"dimensions": d, "metric": {"field": c, "aggregation": "sum", "alias": a, "label": l}}
    if sort: x["sort"] = {"field": sort, "direction": "asc"}
    return x
NOVOS = [
 ("fin-valor-aplicado", "Valor aplicado nas contas bancárias", 90, kpi("valor_aplicado","valor_aplicado","Aplicado"),
  {"type":"kpi","title":"Valor aplicado","format":"currency"}, "Mostrar quanto do saldo está aplicado.", "Soma de valor_aplicado das contas correntes.", None),
 ("fin-saldo-liquido-projetado", "Saldo líquido projetado (receber − pagar)", 87, kpi("valor_com_sinal","saldo_liquido","Saldo líquido"),
  {"type":"kpi","title":"Saldo líquido projetado","format":"currency"}, "Resumir o resultado projetado entre a receber e a pagar em aberto.",
  "Soma de valor_com_sinal (receber positivo, pagar negativo).", "Inclui vencidos há mais de 365 dias (a regularizar); validar com o Financeiro."),
 ("fin-auditoria-ocorrencias", "Auditoria do Financeiro — total de ocorrências", 91, kpi("qtd_ocorrencias","qtd_ocorrencias","Ocorrências"),
  {"type":"kpi","title":"Ocorrências de auditoria","format":"integer"}, "Sinalizar o volume de inconsistências de dados do Financeiro.",
  "Soma de qtd_ocorrencias dos controles FIN-001 a FIN-012.", None),
 ("fin-saldo-por-conta", "Saldo por conta bancária", 90, dim(["ds_con_cor"],"saldo_atual","saldo_atual","Saldo"),
  {"type":"bar","title":"Saldo por conta bancária","format":"currency"}, "Mostrar onde está o caixa.", "Soma de saldo_atual por conta corrente.",
  "Inclui contas fora do fluxo de caixa."),
 ("fin-fluxo-bancario-mensal", "Fluxo bancário realizado — movimento líquido por mês", 89, dim(["mes"],"valor_com_sinal","movimento_liquido","Movimento líquido","mes"),
  {"type":"line","title":"Fluxo bancário realizado por mês","format":"currency"}, "Acompanhar o movimento líquido realizado das contas correntes.",
  "Soma de valor_com_sinal de MOV_CONCOR por mês (contas do fluxo de caixa, sem transferências e estornos).",
  "Classificação dos 118 tipos de lançamento (operacional, aplicação, rendimento) ainda em validação com o Financeiro."),
]
async def main(s):
    ids = json.load(open("_ids_indicadores.json"))
    ja = {i["slug"]: i["id"] for i in await chamar(s, "listar_indicadores", dominio="financeiro")}
    for slug, nome, ds, d, viz, obj, formula, lim in NOVOS:
        if slug in ja: ids[slug] = ja[slug]; continue
        p = await chamar(s, "previa_indicador", dataset_id=ds, definition=d, limite=5)
        r = await chamar(s, "criar_indicador", slug=slug, nome=nome, dataset_id=ds, definition=d, visualization=viz, dominio="financeiro",
                         objetivo=obj, formula=formula, dono_negocio="Financeiro", frequencia="diaria", limitacoes=lim, confirmar=True)
        ids[slug] = r["id"]; print(slug, f"prévia {p['total_rows']} linhas -> id", r["id"], r["status"])
    json.dump(ids, open("_ids_indicadores.json", "w"))
asyncio.run(sessao(main))
