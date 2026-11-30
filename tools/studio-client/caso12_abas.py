import json
from collections import Counter
from studio_client import Studio

ID = json.load(open("_ids_catalogo.json")) | json.load(open("_ids_mapeamento.json"))
ID["fat-altas-sem-conta"] = 303; ID["fat-altas-sem-conta-convenio"] = 304; ID["fat-altas-sem-conta-faixa"] = 305
ID["fat-remessas-nao-pagas"] = 306; ID["fat-remessas-aging"] = 307; ID["fat-remessas-vencidas-convenio"] = 308

KP = {"showDataLabels": True, "numberFormat": "number", "orientation": "vertical"}
KPM = {**KP, "numberFormat": "currency"}
BAR = {"showDataLabels": True, "rotulos": "sempre", "numberFormat": "number", "orientation": "vertical"}
BARM = {**BAR, "numberFormat": "currency"}
HOR = {"orientation": "horizontal", "ordem": "maior", "limite": 12}
SEC1, SEC2 = "Pendências e recebimento", "Composição e SUS"
tiles = []  # (secao, id, slug, titulo, visual, x, y, w, h, settings, ignora_filtro)
def T(sec, n, slug, titulo, viz, x, y, w, h, st=None, ign=False): tiles.append((sec, n, slug, titulo, viz, x, y, w, h, st, ign))

T(SEC1, "p1", "fat-altas-sem-conta", "Altas sem conta há mais de 30 dias", "kpi", 0, 0, 4, 3, KP, True)
T(SEC1, "p2", "fat-remessas-nao-pagas", "Remessas entregues e não pagas", "kpi", 4, 0, 4, 3, KP, True)
T(SEC1, "p3", "fat-guias-pendentes-total", "Contas de convênio com guia pendente", "kpi", 8, 0, 4, 3, KP, True)
T(SEC1, "p4", "fat-altas-sem-conta-faixa", "Altas sem conta por faixa desde a alta", "bar", 0, 3, 4, 7, BAR, True)
T(SEC1, "p5", "fat-remessas-aging", "Remessas não pagas: a vencer x vencidas", "bar", 4, 3, 4, 7, BAR, True)
T(SEC1, "p6", "fat-guias-pendentes-tipo", "Sem guia x guia sem data", "donut", 8, 3, 4, 7, None, True)
T(SEC1, "p7", "fat-remessas-vencidas-convenio", "Remessas vencidas há mais de 30 dias, por convênio", "bar", 0, 10, 6, 8, {**BAR, **HOR}, True)
T(SEC1, "p8", "fat-altas-sem-conta-convenio", "Altas sem conta por convênio", "bar", 6, 10, 6, 8, {**BAR, **HOR}, True)
T(SEC1, "p9", "fat-guias-pendentes-convenio", "Valor de contas com guia pendente por convênio", "bar", 0, 18, 6, 8, {**BARM, **HOR}, True)
T(SEC1, "p10", "fat-glosas-convenio", "Contas com glosa por convênio (internação SUS)", "bar", 6, 18, 6, 8, {**BARM, **HOR}, True)
T(SEC1, "p11", "fat-fechadas-dia", "Contas fechadas por dia (120 dias)", "line", 0, 26, 8, 7, {"numberFormat": "number"}, True)
T(SEC1, "p12", "fat-fechadas-dia-origem", "Contas fechadas por origem (120 dias)", "bar", 8, 26, 4, 7, BAR, True)
T(SEC1, "p13", "fat-glosas-mes", "Contas com glosa por mês", "line", 0, 33, 12, 6, {"numberFormat": "number"}, True)

T(SEC2, "c1", "fat-itens-grupo-valor", "Composição da conta por grupo de faturamento", "bar", 0, 0, 12, 8, {**BARM, **HOR}, True)
T(SEC2, "c2", "fat-itens-grupo-mes", "Materiais e medicamentos por mês", "line", 0, 8, 6, 7, {"numberFormat": "currency"}, True)
T(SEC2, "c3", "sus-aih-total-mes", "Produção SUS/AIH (SH + SP) por mês", "line", 6, 8, 6, 7, {"numberFormat": "currency"}, True)
T(SEC2, "c4", "sus-aih-sh-sp-mes", "Produção SUS/AIH: SH e SP por mês", "bar", 0, 15, 12, 8, BARM, True)

cli = Studio.entrar()
lay = cli.painel(77)["layout"]
lay["items"] = [i for i in lay["items"] if i.get("section") not in (SEC1, SEC2)]
base = len(lay["items"])
novos = []
for n, (sec, tid, slug, titulo, viz, x, y, w, h, st, ign) in enumerate(tiles):
    it = dict(id=tid, order=base + n, indicatorId=ID[slug], title=titulo, visualization=viz, section=sec, x=x, y=y, w=w, h=h)
    if st: it["visualizationSettings"] = st
    novos.append(it)
lay["items"] += novos
metas = {str(m) for m in lay.get("metadados", [])} | {"96", "97", "98", "99", "100", "101", "102"}
lay["metadados"] = sorted(metas, key=int)
ignorar = [t[1] for t in tiles if t[10]]
for f in lay.get("filtros", {}).get("itens", []):
    if f.get("id") == "periodo":
        f["ignorar"] = sorted(set(f.get("ignorar", [])) | set(ignorar))
r = cli.atualizar_layout_painel(77, lay, apply=True)
print("seções:", dict(Counter(i["section"] for i in r["layout"]["items"])))
for i in novos:
    try:
        p = cli._req("POST", f"/studio/indicators/{i['indicatorId']}/preview", {"limit": 3}); res = f"{p['total_rows']} linhas"
    except Exception as e:
        res = "ERRO " + str(e)[:120]
    print(f"  {i['title'][:50]:50} {res}")
