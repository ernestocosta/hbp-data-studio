import asyncio, json
from mcp_chamar import sessao, chamar
import cronograma_dados as c
from studio_client import Studio
V2 = "faturamento-cronograma-fechamento-v2"
async def main(s):
    fontes = {f["slug"]: f["id"] for f in await chamar(s, "listar_fontes", dominio="faturamento")}
    if V2 not in fontes:
        campos = [dict(key=k, label=l, tipo=t, data_type=dt, semantic_type=st, default_aggregation=ag, format=fm, sort_order=i)
                  for i, (k, l, t, dt, st, ag, fm) in enumerate(c.CAMPOS)]
        r = await chamar(s, "criar_fonte_sql", slug=V2, nome="Cronograma de fechamento por convênio (v2)",
            descricao="Prazos de entrega à auditoria e de faturamento por convênio. A competência é fechada no mês seguinte: mostra a situação da competência em fechamento (mês anterior) e o limite da competência atual no mês que vem. Dados transcritos do cronograma impresso; conferir com o Faturamento.",
            dominio="faturamento", sql=c.sql(), campos=campos, parametros={}, confirmar=True)
        fontes[V2] = r["id"]; print("v2 criada:", r["id"])
    novo = fontes[V2]
    cli = Studio.entrar()
    ids = json.load(open("_ids_meta.json"))
    for slug in ("fat-prazo-em-janela", "fat-prazo-aguardando", "fat-prazo-encerrado", "fat-prazo-cronograma"):
        corpo = {"dataset_id": novo, "change_justification": "Aponta para a v2 da fonte do cronograma (competência fechada no mês seguinte)."}
        if slug == "fat-prazo-cronograma":
            corpo["definition"] = {"dimensions": ["periodo_mes", "nome_cronograma", "prazo_auditoria", "prazo_faturamento", "situacao", "limite_competencia_atual", "observacao"],
                "metric": {"field": "dias_para_limite_atual", "aggregation": "min", "alias": "dias", "label": "Dias para o limite (competência atual)"},
                "sort": {"field": "dias", "direction": "asc"}}
        r = cli._req("PATCH", f"/studio/indicators/{ids[slug]}", corpo)
        p = cli._req("POST", f"/studio/indicators/{ids[slug]}/preview", {"limit": 3})
        print(slug, "-> ds", r["dataset_id"], "| prévia", p["total_rows"], "linhas", p["rows"][0] if slug != "fat-prazo-cronograma" else "")
    cli._req("PATCH", f"/studio/catalog/{ids['ds']}", {"status": "inactive"})
    ids["ds"] = novo; json.dump(ids, open("_ids_meta.json", "w"))
    p = cli.painel(77); lay = p["layout"]; lay["metadados"] = ["3", str(novo)]
    sub = {"titulo": {"visivel": True}, "subtitulo": {"visivel": True, "texto": "Competência em fechamento (mês anterior)"}}
    for it in lay["items"]:
        if it["id"] in ("m2", "m3", "m4"): it["estilo"] = sub
        if it["id"] == "m6":
            it["estilo"] = {"titulo": {"visivel": True}, "subtitulo": {"visivel": True, "texto": "Situação da competência em fechamento e limite da competência atual (no mês seguinte)"}}
    cli.atualizar_layout_painel(77, lay, apply=True); print("painel 77 atualizado")
asyncio.run(sessao(main))
