import asyncio, sys
from mcp_chamar import sessao, chamar
async def main(s):
    for slug in sys.argv[1:]:
        d = await chamar(s, "descrever_fonte", slug=slug)
        print(d["id"], slug, [(f["key"], f["semantic_type"][0], f["default_aggregation"]) for f in d["campos"]])
asyncio.run(sessao(main))
