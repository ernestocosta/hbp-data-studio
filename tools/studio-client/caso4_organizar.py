import asyncio
from mcp_chamar import sessao, chamar
async def main(s):
    r = await chamar(s, "organizar_painel", painel_id=76, fontes=[85, 86, 87, 88, 90, 91], confirmar=True)
    it = r["layout"]["items"]
    print("metadados:", r["layout"].get("metadados"))
    for i in it: print(f"{i['section']:15} y={i['y']} x={i['x']} w={i['w']} h={i['h']}  {i['title'][:34]}")
asyncio.run(sessao(main))
