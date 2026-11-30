import asyncio, json
from mcp_chamar import sessao, chamar
ids = json.load(open("_ids_meta.json"))
CFG = {"showDataLabels": True, "numberFormat": "currency", "orientation": "vertical"}
def T(n, ind, titulo, viz, x, y, w, h, **ex): return dict(id=f"m{n}", indicatorId=ind, title=titulo, visualization=viz, section="Geral", x=x, y=y, w=w, h=h, **ex)
TILES = [
 T(1, ids["fat-meta-contas-competencia"], "Contas faturadas", "kpi", 0, 0, 3, 3, visualizationSettings={**CFG, "numberFormat": "number"}),
 T(2, ids["fat-prazo-em-janela"], "Em janela de faturamento", "kpi", 3, 0, 3, 3, visualizationSettings={**CFG, "numberFormat": "number"}),
 T(3, ids["fat-prazo-aguardando"], "Aguardando janela", "kpi", 6, 0, 3, 3, visualizationSettings={**CFG, "numberFormat": "number"}),
 T(4, ids["fat-prazo-encerrado"], "Prazo encerrado", "kpi", 9, 0, 3, 3, visualizationSettings={**CFG, "numberFormat": "number"}),
 T(5, ids["fat-meta-faturado-competencia"], "Meta de faturamento da competência", "gauge", 0, 3, 5, 8, visualizationSettings={**CFG, "goal": 21000000}),
 T(6, ids["fat-prazo-cronograma"], "Prazos de fechamento por convênio", "table", 5, 3, 7, 8),
 T(7, 7, "Faturado por convênio na competência", "bar", 0, 11, 7, 6),
 T(8, 241, "Participação por convênio", "donut", 7, 11, 5, 6),
]
async def main(s):
    r = await chamar(s, "criar_painel", slug="faturamento-meta-e-cronograma", nome="Faturamento — Meta e cronograma de fechamento",
        descricao="Meta de faturamento da competência com % atingido, e prazos de entrega e fechamento por convênio. Rascunho: meta inicial de R$ 21 mi é uma sugestão a ser ajustada pelo Faturamento (Formatar > Valores).",
        dominio="faturamento", tiles=TILES, pasta_id=2, confirmar=True)
    pid = r["id"]; print("painel", pid, r["status"])
    lay = r["layout"]
    lay["metadados"] = ["3", str(ids["ds"])]
    lay["filtros"] = {"versao": 1, "permitir_extras": False, "barra": ["periodo"], "itens": [
        {"id": "periodo", "nivel": "painel", "dataset": None, "campo": "competencia", "tipo": "data", "visivel": True, "travado": False,
         "padrao": {"modo": "relativo", "relativo": {"n": 1, "unidade": "month", "incluir_atual": True}}, "rotulo": "Competência"}]}
    from studio_client import Studio
    out = Studio.entrar().atualizar_layout_painel(pid, lay, apply=True)
    print("layout ok:", len(out["layout"]["items"]), "cards; filtro:", out["layout"]["filtros"]["itens"][0]["padrao"]["relativo"])
asyncio.run(sessao(main))
