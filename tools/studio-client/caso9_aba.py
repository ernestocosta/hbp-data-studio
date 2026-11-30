import asyncio, json
from mcp_chamar import sessao, chamar
from studio_client import Studio
M = lambda f, a, l: {"field": f, "aggregation": "sum", "alias": a, "label": l}
NOVOS = [
 ("fat-valor-convenio-tabela", "Valores faturados por convênio na competência", 3,
  {"dimensions": ["nm_convenio"], "measures": [M("valor_faturado", "valor", "Valor faturado"), M("qtd_contas", "contas", "Contas")], "sort": {"field": "valor", "direction": "desc"}},
  {"type": "table", "title": "Valor faturado e contas por convênio", "format": "currency"},
  "Listar o valor faturado e a quantidade de contas de cada convênio na competência.",
  "Soma de valor_faturado e qtd_contas por convênio, com SUS.", "Mês corrente é parcial; provisório até a reconciliação com R_FAT_CONV."),
 ("fat-valor-convenio-origem", "Valor faturado por convênio e origem", 3,
  {"dimensions": ["nm_convenio", "origem"], "metric": M("valor_faturado", "valor", "Valor faturado"), "sort": {"field": "valor", "direction": "desc"}},
  {"type": "bar", "title": "Valor por convênio e origem (internação x ambulatório)", "format": "currency"},
  "Separar o valor de cada convênio entre internação e ambulatório.", "Soma de valor_faturado por convênio e origem.", "Mês corrente é parcial."),
]
async def main(s):
    ids = json.load(open("_ids_meta.json"))
    ja = {i["slug"]: i["id"] for i in await chamar(s, "listar_indicadores", dominio="faturamento")}
    for slug, nome, ds, d, viz, obj, formula, lim in NOVOS:
        if slug in ja: ids[slug] = ja[slug]; continue
        p = await chamar(s, "previa_indicador", dataset_id=ds, definition=d, limite=4)
        r = await chamar(s, "criar_indicador", slug=slug, nome=nome, dataset_id=ds, definition=d, visualization=viz, dominio="faturamento",
                         objetivo=obj, formula=formula, dono_negocio="Faturamento", frequencia="diaria", limitacoes=lim, confirmar=True)
        ids[slug] = r["id"]; print(slug, f"prévia {p['total_rows']} linhas ->", r["id"], "| ex:", p["rows"][0])
    json.dump(ids, open("_ids_meta.json", "w"))
    cli = Studio.entrar(); lay = cli.painel(77)["layout"]
    ROT = {"showDataLabels": True, "rotulos": "sempre", "numberFormat": "currency", "orientation": "vertical"}
    for it in lay["items"]:
        if it["id"] == "m7":
            it["visualizationSettings"] = {**ROT, "orientation": "horizontal", "ordem": "maior", "limite": 12}
    lay["items"] = [i for i in lay["items"] if i.get("section") != "Valores por convênio"]
    SEC = "Valores por convênio"
    def T(n, ind, titulo, viz, x, y, w, h, **ex): return dict(id=f"v{n}", indicatorId=ind, title=titulo, visualization=viz, section=SEC, x=x, y=y, w=w, h=h, **ex)
    KP = {"showDataLabels": True, "numberFormat": "currency", "orientation": "vertical"}
    novos = [
     T(1, 238, "Faturamento realizado (com SUS)", "kpi", 0, 0, 4, 3, visualizationSettings=KP),
     T(2, 239, "Parcela SUS", "kpi", 4, 0, 4, 3, visualizationSettings=KP),
     T(3, ids["fat-meta-contas-competencia"], "Contas faturadas", "kpi", 8, 0, 4, 3, visualizationSettings={**KP, "numberFormat": "number"}),
     T(4, ids["fat-valor-convenio-tabela"], "Valor faturado e contas por convênio", "table", 0, 3, 7, 9),
     T(5, 240, "SUS x não-SUS", "bar", 7, 3, 5, 9, visualizationSettings=ROT),
     T(6, ids["fat-valor-convenio-origem"], "Valor por convênio e origem", "bar", 0, 12, 7, 7, visualizationSettings={**ROT, "orientation": "horizontal", "limite": 10}),
     T(7, 242, "Ticket médio por convênio e origem", "table", 7, 12, 5, 7),
    ]
    base = len(lay["items"])
    for n, i in enumerate(novos): i["order"] = base + n
    lay["items"] += novos
    r = cli.atualizar_layout_painel(77, lay, apply=True)
    from collections import Counter
    print("seções:", dict(Counter(i["section"] for i in r["layout"]["items"])))
    for i in novos:
        try: p = cli._req("POST", f"/studio/indicators/{i['indicatorId']}/preview", {"limit": 3}); res = f"{p['total_rows']} linhas"
        except Exception as e: res = "ERRO " + str(e)[:120]
        print(f"  {i['title'][:42]:42} {res}")
asyncio.run(sessao(main))
