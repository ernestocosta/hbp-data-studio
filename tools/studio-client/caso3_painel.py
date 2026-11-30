import asyncio, json
from mcp_chamar import sessao, chamar
ids = json.load(open("_ids_indicadores.json"))
T = lambda slug, titulo, viz, sec, x, y, w, h: dict(indicatorId=ids[slug], title=titulo, visualization=viz, section=sec, x=x, y=y, w=w, h=h)
TILES = [
  T("fin-saldo-bancario", "Saldo bancário atual", "kpi", "Resumo", 0, 0, 4, 3),
  T("fin-pagar-em-aberto", "A pagar em aberto", "kpi", "Resumo", 4, 0, 4, 3),
  T("fin-receber-em-aberto", "A receber em aberto", "kpi", "Resumo", 8, 0, 4, 3),
  T("fin-fluxo-projetado-mensal", "Fluxo projetado (receber − pagar)", "bar", "Fluxo de caixa", 0, 3, 12, 5),
  T("fin-caixa-tesouraria-mensal", "Caixa da tesouraria por mês", "line", "Fluxo de caixa", 0, 8, 12, 5),
  T("fin-pagar-por-faixa", "A pagar por faixa de vencimento", "bar", "Vencimentos", 0, 13, 6, 5),
  T("fin-receber-por-faixa", "A receber por faixa de vencimento", "bar", "Vencimentos", 6, 13, 6, 5),
  T("fin-auditoria-controles", "Auditoria do Financeiro", "table", "Auditoria", 0, 18, 12, 6),
]
async def main(s):
    pasta = None
    try:
        pasta = (await chamar(s, "criar_pasta", nome="Financeiro", dominio="financeiro", confirmar=True)).get("id")
        print("pasta criada", pasta)
    except Exception as e:
        print("pasta:", str(e)[:200])
    r = await chamar(s, "criar_painel", slug="financeiro-fluxo-de-caixa", nome="Financeiro — Fluxo de caixa e auditoria",
        descricao="Saldo bancário, contas a pagar e receber, fluxo projetado, caixa da tesouraria e controles de qualidade do Financeiro. Rascunho em validação com o Financeiro.",
        dominio="financeiro", tiles=TILES, pasta_id=pasta, confirmar=True)
    print("painel", r.get("id"), r.get("status"), r.get("slug"))
    print("itens no layout:", len(r.get("layout", {}).get("items", [])))
asyncio.run(sessao(main))
