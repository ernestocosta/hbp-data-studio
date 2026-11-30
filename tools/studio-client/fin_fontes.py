import sys, types
for _n in ("sqlalchemy","alembic"):
    sys.modules[_n] = types.ModuleType(_n)
sys.modules["alembic"].op = None

import importlib.util, json, sys
from studio_client import Studio
APPLY = "--apply" in sys.argv
M = "_fin_migration.py"
spec = importlib.util.spec_from_file_location("m", M); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
s = Studio.entrar()
dom = {d["slug"]: d["id"] for d in s.dominios()}
print("dominios:", dom)
existentes = {d["slug"] for d in s.fontes()}
for slug, nome, desc, sql, fields in m.DATASETS:
    campos = [dict(key=k, label=l, tipo=t, data_type=dt, semantic_type=st, default_aggregation=ag, format=fm, sort_order=i)
              for i, (k, l, t, dt, st, ag, fm) in enumerate(fields)]
    if slug in existentes:
        print(slug, "JÁ EXISTE"); continue
    try:
        p = s.previa_sql(sql, {"cd_multi_empresa": 1}, limit=5)
        pv = f"prévia ok: {p['total_rows']} linhas, colunas={len(p['columns'])}"
    except Exception as e:
        pv = f"PRÉVIA FALHOU: {str(e)[:300]}"
    r = s.criar_fonte_sql(slug, nome, desc, dom.get("financeiro"), sql, campos, apply=APPLY)
    print(slug, "|", pv, "|", "CRIADO id=%s" % r.get("id") if APPLY else "dry-run")
