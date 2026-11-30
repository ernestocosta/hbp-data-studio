import asyncio, json, sys, types
for _n in ("sqlalchemy", "alembic"):
    sys.modules[_n] = types.ModuleType(_n)
sys.modules["alembic"].op = None
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

PARAMS = StdioServerParameters(command=sys.executable, args=["studio_mcp.py"])

async def sessao(fn):
    async with stdio_client(PARAMS) as (r, w):
        async with ClientSession(r, w) as s:
            await s.initialize()
            return await fn(s)

async def chamar(s, ferramenta, /, **args):
    res = await s.call_tool(ferramenta, args)
    txt = "".join(c.text for c in res.content if hasattr(c, "text"))
    if res.isError:
        raise RuntimeError(f"{ferramenta}: {txt[:600]}")
    sc = getattr(res, "structuredContent", None)
    if sc is not None:
        return sc["result"] if isinstance(sc, dict) and list(sc) == ["result"] else sc
    try:
        return json.loads(txt)
    except Exception:
        return txt
