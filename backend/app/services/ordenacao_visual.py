"""Plano único de ordenação para Python e T-SQL: valor, rótulo e chave.

Rótulos ignoram caixa e acentos latinos. O desempate final conserva a chave
original. Nulos sempre por último. Não depende do locale do processo/banco.
"""

from __future__ import annotations

ACENTOS = dict(
    zip("áàâãäåéèêëíìîïóòôõöúùûüçñýÿ", "aaaaaaeeeeiiiiooooouuuucnyy", strict=True)
)


def rotulo(valor):
    return str(valor).lower().translate(str.maketrans(ACENTOS))


def plano(
    definicao, chaves, textos, granularidades=None, ordem_medida=None, limite_itens=None
):
    medidas = definicao.get("measures") or (
        [definicao["metric"]] if definicao.get("metric") else []
    )
    aliases = [
        m.get("alias")
        or f"{m.get('aggregation', 'count')}_{m.get('field', '*').replace('*', 'rows')}"
        for m in medidas
    ]
    dims = [k for k in definicao.get("dimensions", []) if k in chaves]
    bruto = definicao.get("sort") or []
    criterios = bruto if isinstance(bruto, list) else [bruto]
    criterios = [
        (c["field"], "desc" if c.get("direction") == "desc" else "asc", False)
        for c in criterios
        if isinstance(c, dict) and c.get("field") in chaves
    ]
    por_valor = bool(criterios and criterios[0][0] in aliases)
    if (
        not criterios
        and medidas
        and dims
        and (
            ordem_medida in ("asc", "desc")
            or (not granularidades and (ordem_medida == "auto" or limite_itens))
        )
    ):
        criterios = [(aliases[0], "asc" if ordem_medida == "asc" else "desc", False)]
        por_valor = True
    categorias = [(k, "asc", k in textos) for k in dims]
    if por_valor:
        criterios = criterios[:1] + categorias + criterios[1:]
    elif not criterios:
        criterios = categorias
    # Chave completa do resultado resolve empates de rótulos normalizados e de medidas.
    criterios += [(k, "asc", False) for k in sorted(chaves)]
    vistos = set()
    return [
        c for c in criterios if not ((c[0], c[2]) in vistos or vistos.add((c[0], c[2])))
    ]


def ordenar(rows, criterios):
    for campo, direcao, alfabetico in reversed(criterios):
        # Separar os nulos evita inverter sua posição na ordem descendente.
        presentes = [r for r in rows if r.get(campo) is not None]
        nulos = [r for r in rows if r.get(campo) is None]
        presentes.sort(
            key=lambda r: rotulo(r[campo]) if alfabetico else r[campo],
            reverse=direcao == "desc",
        )
        rows[:] = presentes + nulos


def sql_rotulo(expr):
    expr = f"LOWER(CAST({expr} AS nvarchar(4000)) COLLATE Latin1_General_100_CI_AS) COLLATE Latin1_General_100_BIN2"
    for origem, destino in ACENTOS.items():
        expr = f"REPLACE({expr}, N'{origem}', N'{destino}')"
    return expr


def sql_ordem(criterios, chaves, textos):
    partes = []
    nulos = set()
    for campo, direcao, alfabetico in criterios:
        expr = f"[c{chaves.index(campo)}]"
        if campo not in nulos:
            partes.append(f"CASE WHEN {expr} IS NULL THEN 1 ELSE 0 END")
            nulos.add(campo)
        if alfabetico:
            expr = sql_rotulo(expr)
        elif campo in textos:
            expr = f"{expr} COLLATE Latin1_General_100_BIN2"
        partes.append(f"{expr} {direcao.upper()}")
        if campo in textos and not alfabetico:
            partes.append(f"DATALENGTH([c{chaves.index(campo)}]) {direcao.upper()}")
    return ", ".join(partes) or "(SELECT NULL)"
