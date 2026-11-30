"""Compilador SELECT-only de visuais para SQL Server 2012+.

Valores usam pyformat do pymssql. Expressões vêm exclusivamente do catálogo.
Recursos sem equivalência comprovada levantam NaoSuportado antes da execução.
"""

from __future__ import annotations

import logging
import os
import re
import time
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime

import sqlglot
from sqlglot import exp

from app.services.sql_agregado import (
    IDENTIFICADOR,
    ConsultaMontada,
    deslocamentos_relativos,
    normalizar_colunas,
    normalizar_limite_itens,
)
from app.services.tipos_campo import eh_data

_modo = ContextVar("sqlserver_modo", default=None)
logger = logging.getLogger(__name__)


@contextmanager
def modo(valor):
    """Só para a ferramenta de paridade: nunca exposto como parâmetro de API."""
    token = _modo.set(valor)
    try:
        yield
    finally:
        _modo.reset(token)


class NaoSuportado(ValueError):
    pass


def identificador(nome: str) -> str:
    if not isinstance(nome, str) or not IDENTIFICADOR.fullmatch(nome):
        raise ValueError("Identificador fora do catálogo validado.")
    return f"[{nome}]"


def fonte(sql: str) -> str:
    """AST: uma consulta, sem INTO/DML/DDL/EXEC; remove só ORDER BY externo sem corte.

    WITH precisa ser elevado para fora da derived table: por enquanto faz fallback.
    Ordens internas com TOP/OFFSET permanecem (fazem parte da semântica da fonte).
    """
    from app.services.fontes_externas import validar_select

    validar_select(sql)
    try:
        statements = sqlglot.parse(sql, read="tsql")
    except sqlglot.errors.ParseError as exc:
        raise NaoSuportado("SQL da fonte não analisável em T-SQL") from exc
    statements = [s for s in statements if s is not None]
    if len(statements) != 1 or not isinstance(statements[0], (exp.Select, exp.Union)):
        raise PermissionError("Somente um SELECT é permitido.")
    tree = statements[0]
    proibidos = {
        "Insert",
        "Update",
        "Delete",
        "Merge",
        "Create",
        "Drop",
        "Alter",
        "Command",
        "Into",
        "Execute",
    }
    if any(type(node).__name__ in proibidos for node in tree.walk()):
        raise PermissionError("Somente SELECT sem escrita é permitido.")
    if tree.args.get("with_"):
        raise NaoSuportado("CTE na fonte")
    if tree.args.get("order") and not (
        tree.args.get("limit") or tree.args.get("offset")
    ):
        tree.set("order", None)
    if any(isinstance(n, (exp.Placeholder, exp.Parameter)) for n in tree.walk()):
        raise NaoSuportado("Parâmetros no SQL da fonte")
    return tree.sql(dialect="tsql")


def dia_semana(x: str) -> str:
    # 1900-01-01 = segunda; módulo duplo também funciona para datas anteriores.
    return f"(((DATEDIFF(day, CONVERT(date, '19000101', 112), {x}) % 7) + 7) % 7 + 1)"


def truncar(x: str, grao: str) -> str:
    if grao == "year":
        return f"DATEFROMPARTS(YEAR({x}), 1, 1)"
    if grao == "quarter":
        return f"DATEFROMPARTS(YEAR({x}), ((MONTH({x}) - 1) / 3) * 3 + 1, 1)"
    if grao == "month":
        return f"DATEFROMPARTS(YEAR({x}), MONTH({x}), 1)"
    if grao == "week":
        return f"DATEADD(day, 1 - {dia_semana(x)}, CAST({x} AS date))"
    if grao == "day":
        return f"CAST({x} AS date)"
    if grao == "hour":
        return (
            f"DATEADD(hour, DATEPART(hour, {x}), CAST(CAST({x} AS date) AS datetime2))"
        )
    raise NaoSuportado(f"Granularidade {grao}")


class Campos:
    def __init__(self, campos):
        self.campos = {c.key.lower(): c for c in campos}

    def campo(self, chave):
        c = self.campos.get(str(chave).lower())
        if c is None:
            raise ValueError(f"Campo não disponível: {chave}")
        identificador(c.key)
        return c

    def expressao(self, chave):
        c = self.campo(chave)
        if c.formula:
            raise NaoSuportado(f"Fórmula do campo {c.key}")
        if c.derived_from:
            pai = self.campo(c.derived_from)
            if pai.formula or pai.derived_from:
                raise NaoSuportado(f"Derivação encadeada {c.key}")
            x = f"base.{identificador(pai.key)}"
            partes = {
                3: f"CAST({x} AS date)",
                4: f"YEAR({x})",
                5: f"MONTH({x})",
                6: f"DATEPART(ISO_WEEK, {x})",
                7: f"((DAY({x}) - 1) / 7 + 1)",
                8: f"DATEPART(dayofyear, {x})",
                9: f"DAY({x})",
                10: dia_semana(x),
                14: f"DATEPART(hour, {x})",
                19: f"DATEPART(minute, {x})",
                33: f"CONVERT(char(7), {x}, 126)",
                34: f"CAST({x} AS date)",
            }
            if c.date_part not in partes:
                raise NaoSuportado(f"Parte de data {c.date_part}")
            return partes[c.date_part]
        x = f"base.{identificador(c.key)}"
        return f"{x} COLLATE Latin1_General_100_BIN2" if c.data_type == "string" else x


def filtro(x, operador, valor, binds, data=False, texto=False):
    binario = texto and operador in ("eq", "ne", "in", "not_in")
    if binario:
        x = f"CONVERT(varbinary(max), CONVERT(nvarchar(max), {x}))"

    def bind(v):
        nome = f"wkf_{len(binds)}"
        binds[nome] = v
        b = f"%({nome})s"
        return f"CONVERT(varbinary(max), CONVERT(nvarchar(max), {b}))" if binario else b

    if operador in ("in", "not_in"):
        if not isinstance(valor, list) or len(valor) > 1000:
            raise ValueError("Lista de filtro inválida (máximo 1000).")
        # O fallback Python distingue vazio de NULL: preservar os dois valores.
        nulo = None in valor
        vals = [v for v in valor if v is not None]
        partes = [f"{x} IN ({', '.join(bind(v) for v in vals)})"] if vals else []
        if nulo:
            partes.append(f"{x} IS NULL")
        cond = f"({' OR '.join(partes)})" if partes else "(1 = 0)"
        if operador == "in":
            return cond
        return f"(NOT {cond}{' OR ' + x + ' IS NULL' if not nulo else ''})"
    if operador in ("is_empty", "not_empty"):
        cond = f"({x} IS NULL OR DATALENGTH({x}) = 0)" if texto else f"{x} IS NULL"
        return f"NOT ({cond})" if operador == "not_empty" else cond
    if operador in ("eq", "ne") and valor is None:
        return f"{x} IS {'NOT ' if operador == 'ne' else ''}NULL"
    if operador == "relative":
        if not data:
            raise ValueError("Data relativa exige campo de data.")
        _, forma, inicio, fim = deslocamentos_relativos(valor)
        ancora = truncar("GETDATE()", valor["unidade"])
        unidade = "month" if forma == "meses" else "day"
        return f"({x} >= DATEADD({unidade}, {bind(inicio)}, {ancora}) AND {x} < DATEADD({unidade}, {bind(fim)}, {ancora}))"
    if isinstance(valor, (dict, list)):
        raise ValueError("Valor de filtro inválido.")  # noqa: TRY004 - contrato da API
    if operador in ("contains", "starts_with"):
        # LIKE escapado: inclusive '[' tem significado especial no SQL Server.
        texto = (
            str(valor)
            .replace("~", "~~")
            .replace("%", "~%")
            .replace("_", "~_")
            .replace("[", "~[")
        )
        padrao = ("%" if operador == "contains" else "") + texto + "%"
        return (
            f"LOWER(CAST({x} AS nvarchar(max))) LIKE LOWER({bind(padrao)}) ESCAPE '~'"
        )

    operadores = {"eq": "=", "ne": "<>", "gte": ">=", "lte": "<=", "gt": ">", "lt": "<"}
    if operador not in operadores:
        raise NaoSuportado(f"Filtro {operador}")
    op = operadores[operador]
    b = bind(valor)
    if (
        data
        and isinstance(valor, str)
        and re.fullmatch(r"\d{4}-\d{2}-\d{2}", valor)
        and operador in ("lte", "gt")
    ):
        op = "<" if operador == "lte" else ">="
        b = f"DATEADD(day, 1, CAST({b} AS date))"
    cond = f"{x} {op} {b}"
    return f"({cond} OR {x} IS NULL)" if operador == "ne" else cond


def compilar_formula(formula, campos, binds, prefixo):
    """Subconjunto auditado: agregações, aritmética e NULLIF. Sem SQL livre.

    Colunas só dentro de agregações; literais viram binds. As entradas são
    projetadas na camada anterior, permitindo mediana e fórmulas no mesmo visual.
    """
    try:
        arvores = sqlglot.parse(formula, read="tsql")
    except sqlglot.errors.ParseError as exc:
        raise NaoSuportado("Sintaxe da fórmula") from exc
    if len(arvores) != 1:
        raise NaoSuportado("Fórmula com mais de uma expressão")
    entradas = {}

    def traduzir(no, linha=False):
        if isinstance(no, exp.Column):
            if not linha or no.table:
                raise NaoSuportado("Coluna fora de agregação ou qualificada na fórmula")
            c = campos.campo(no.name)
            if c.formula:
                raise NaoSuportado("Fórmula encadeada")
            alias = (
                prefixo + str(len(entradas))
                if c.key not in entradas
                else entradas[c.key][0]
            )
            entradas[c.key] = (alias, campos.expressao(c.key))
            return f"[{alias}]"
        if isinstance(no, exp.Literal):
            if no.is_string:
                raise NaoSuportado("Literal textual em fórmula")
            valor = (
                float(no.this)
                if any(s in no.this.lower() for s in (".", "e"))
                else int(no.this)
            )
            nome = f"wkf_{len(binds)}"
            binds[nome] = valor
            b = f"%({nome})s"
            return f"CAST({b} AS float)" if isinstance(valor, float) else b
        if isinstance(no, exp.Paren):
            return "(" + traduzir(no.this, linha) + ")"
        if isinstance(no, exp.Neg):
            return "(-" + traduzir(no.this, linha) + ")"
        if isinstance(no, (exp.Add, exp.Sub, exp.Mul, exp.Div)):
            a, b = traduzir(no.this, linha), traduzir(no.expression, linha)
            if isinstance(no, exp.Div):
                return f"(CAST({a} AS float) / NULLIF({b}, 0))"
            op = {exp.Add: "+", exp.Sub: "-", exp.Mul: "*"}[type(no)]
            return f"({a} {op} {b})"
        if isinstance(no, exp.Nullif):
            return (
                f"NULLIF({traduzir(no.this, linha)}, {traduzir(no.expression, linha)})"
            )
        agregadores = {
            exp.Sum: "SUM",
            exp.Avg: "AVG",
            exp.Min: "MIN",
            exp.Max: "MAX",
            exp.Count: "COUNT",
        }
        if type(no) in agregadores and not linha:
            valor = no.this
            distinto = isinstance(valor, exp.Distinct)
            if distinto:
                if len(valor.expressions) != 1:
                    raise NaoSuportado("Agregação distinta composta")
                valor = valor.expressions[0]
            if isinstance(valor, exp.Star):
                if not isinstance(no, exp.Count) or distinto:
                    raise NaoSuportado("Agregação de *")
                return "COUNT(*)"
            x = traduzir(valor, True)
            if (
                isinstance(no, exp.Count)
                and distinto
                and isinstance(valor, exp.Column)
                and campos.campo(valor.name).data_type == "string"
            ):
                x = f"CONVERT(varbinary(max), CONVERT(nvarchar(max), {x}))"
            if isinstance(no, exp.Avg):
                x = f"CAST({x} AS float)"
            return f"{agregadores[type(no)]}({'DISTINCT ' if distinto else ''}{x})"
        raise NaoSuportado(f"Fórmula: {type(no).__name__}")

    sql = traduzir(arvores[0])
    return {"sql": sql, "entradas": list(entradas.values())}


def montar_consulta(
    sql_dataset,
    campos,
    definicao,
    filtros,
    parametros,
    *,
    limite=10000,
    incluir_total=False,
    granularidades=None,
    ordem_medida=None,
    contar_grupos=False,
    limite_itens=None,
):
    origem = fonte(sql_dataset)
    if parametros:
        # Parâmetros não utilizados não alteram a fonte, como no caminho Python atual.
        pass
    r = Campos(campos)
    dims = list(definicao.get("dimensions", []))
    medidas = definicao.get("measures") or (
        [definicao["metric"]] if definicao.get("metric") else []
    )
    binds = {}
    cond = [
        filtro(
            r.expressao(f["field"]),
            f.get("operator", "eq"),
            f.get("value"),
            binds,
            eh_data(r.campo(f["field"])),
            r.campo(f["field"]).data_type == "string",
        )
        for f in filtros
    ]
    graos = {**(definicao.get("date_grain") or {}), **(granularidades or {})}
    aplicadas = {}
    selecoes = []
    for i, chave in enumerate(dims if medidas else (definicao.get("columns") or dims)):
        x = r.expressao(chave)
        if medidas and eh_data(r.campo(chave)):
            grao = graos.get(chave) or "month"
            x = truncar(x, grao)
            aplicadas[chave] = grao
        selecoes.append((chave, x, bool(medidas), f"c{i}"))
    dims_sql = [x for _, x, dim, _ in selecoes if dim]
    dims_texto = {
        i
        for i, chave in enumerate(dims)
        if medidas and r.campo(chave).data_type == "string"
    }
    medidas_sql = []
    for m in medidas:
        campo = m.get("field", "*")
        agg = m.get("aggregation", "count")
        calculado = campo != "*" and r.campo(campo).formula
        if calculado:
            x = compilar_formula(calculado, r, binds, f"f{len(medidas_sql)}_")
            agg = "formula"
        elif agg not in {
            "count",
            "count_distinct",
            "sum",
            "avg",
            "min",
            "max",
            "median",
            "sum_distinct",
            "avg_distinct",
        }:
            raise NaoSuportado(f"Agregação {agg}")
        if not calculado:
            x = "*" if campo == "*" else r.expressao(campo)
        if (
            campo != "*"
            and r.campo(campo).data_type == "string"
            and agg in ("min", "max")
        ):
            raise NaoSuportado(f"{agg} textual: ordenação e espaços finais")
        if (
            campo != "*"
            and r.campo(campo).data_type == "string"
            and agg == "count_distinct"
        ):
            x = f"CONVERT(varbinary(max), {x})"
        if x == "*" and agg != "count":
            raise NaoSuportado(f"{agg}(*)")
        alias = (
            m.get("alias")
            or f"{m.get('aggregation', 'count')}_{campo.replace('*', 'rows')}"
        )
        identificador(alias)
        medidas_sql.append((alias, x, agg, f"c{len(selecoes) + len(medidas_sql)}"))
    if not selecoes and not medidas_sql:
        raise ValueError("Definição vazia.")
    chaves = [s[0] for s in selecoes] + [m[0] for m in medidas_sql]
    if len({k.lower() for k in chaves}) != len(chaves):
        raise ValueError("Coluna repetida no resultado.")
    origem = f"FROM (\n{origem}\n) base" + (
        "\nWHERE " + " AND ".join(cond) if cond else ""
    )

    # Cada nível (categorias e total) calcula as janelas de mediana antes de agrupar.
    def nivel(total=False):
        ds = [] if total else dims_sql
        internos = [f"{x} AS [d{i}]" for i, x in enumerate(ds)]
        externos = [f"[d{i}] AS [c{i}]" for i in range(len(ds))]
        if total:
            externos = [f"NULL AS [c{i}]" for i in range(len(dims_sql))]
        if not medidas:
            return (
                "SELECT "
                + ", ".join(f"{x} AS [{a}]" for _, x, _, a in selecoes)
                + "\n"
                + origem
            )
        for j, (_, x, agg, alias) in enumerate(medidas_sql):
            if agg == "formula":
                internos.extend(f"{expr} AS [{nome}]" for nome, expr in x["entradas"])
                expr = x["sql"]
            elif agg == "median":
                particoes = [
                    *ds,
                    *(f"DATALENGTH({ds[i]})" for i in dims_texto if i < len(ds)),
                ]
                particao = "PARTITION BY " + ", ".join(particoes) if ds else ""
                internos.append(
                    f"PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY {x}) OVER ({particao}) AS [m{j}]"
                )
                expr = f"COALESCE(MAX([m{j}]), 0)"
            else:
                internos.append(f"{('1' if x == '*' else x)} AS [m{j}]")
                distinct = "DISTINCT " if agg.endswith("_distinct") else ""
                # O Python legado conta todas as linhas, incluindo campo NULL.
                if agg == "count":
                    expr = "COUNT(*)"
                else:
                    func = agg.split("_")[0].upper()
                    value = f"[m{j}]"
                    if func == "AVG":
                        value = f"CAST({value} AS float)"  # AVG(int) no T-SQL trunca.
                    expr = f"{func}({distinct}{value})"
                    if func in ("SUM", "AVG"):
                        expr = f"COALESCE({expr}, 0)"
            externos.append(f"{expr} AS [{alias}]")
        externos.append(f"{1 if total else 0} AS [tg]")
        if not internos:
            internos.append("1 AS [linha]")
        sql = (
            "SELECT "
            + ", ".join(externos)
            + "\nFROM (SELECT "
            + ", ".join(internos)
            + "\n"
            + origem
            + ") detalhes"
        )
        if ds:
            grupos = [
                *(f"[d{i}]" for i in range(len(ds))),
                *(f"DATALENGTH([d{i}])" for i in dims_texto if i < len(ds)),
            ]
            sql += "\nGROUP BY " + ", ".join(grupos)
        else:
            sql += "\nHAVING COUNT(*) > 0"
        return sql

    com_total = bool(incluir_total and dims_sql and medidas)
    agregado = nivel()
    if com_total:
        agregado += "\nUNION ALL\n" + nivel(True)
    n = normalizar_limite_itens(limite_itens)
    corte = max(1, min(int(limite), 10000))
    if n:
        corte = min(corte, n)
    ordem = definicao.get("sort") or {}
    ordens = ordem if isinstance(ordem, list) else [ordem] if ordem else []
    if any(not isinstance(o, dict) or o.get("field") not in chaves for o in ordens):
        raise NaoSuportado("Ordenação por campo fora do resultado")
    prefixo = "[tg] DESC, " if medidas else ""

    def ordenar(col, direction):
        return f"CASE WHEN [{col}] IS NULL THEN 1 ELSE 0 END, [{col}] {direction}"

    from app.services.ordenacao_visual import plano, sql_ordem

    textos = {
        k for k in chaves if k.lower() in r.campos and r.campo(k).data_type == "string"
    }
    criterios_estaveis = plano(definicao, chaves, textos, aplicadas, ordem_medida, n)
    ordem_sql = sql_ordem(criterios_estaveis, chaves, textos)
    contagem = ", COUNT(*) OVER () AS [ng]" if contar_grupos and dims_sql else ""
    rank = (
        "DENSE_RANK"
        if aplicadas and n and ordem_medida not in ("asc", "desc")
        else "ROW_NUMBER"
    )
    ordem_rank = ordem_sql
    if rank == "DENSE_RANK":
        periodo = next(k for k in chaves if k in aplicadas)
        ordem_rank = ordenar(f"c{chaves.index(periodo)}", "DESC")
    sql = f"SELECT * FROM (SELECT agregado.*{contagem}, {rank}() OVER (ORDER BY {prefixo}{ordem_rank}) AS [rk] FROM (\n{agregado}\n) agregado) classificado WHERE [rk] <= %(wk_limite)s"
    binds["wk_limite"] = corte + int(com_total)
    sql += "\nORDER BY " + prefixo + ordem_sql
    # Um único execute do pymssql recebe todos os valores; nenhum é interpolado.
    return ConsultaMontada(sql, binds, chaves, com_total, aplicadas, bool(contagem))


def tentar_preview(dataset, definicao, request, filtros, parametros):
    """Retorna None só em recurso não suportado. Falhas de banco não viram varredura.

    A ativação em produção exige SQLSERVER_AGREGACAO=1 após paridade revisada.
    O job de paridade usa o mesmo código com um ContextVar local.
    """
    if _modo.get() == "python":
        return None
    if _modo.get() != "sqlserver" and os.getenv("SQLSERVER_AGREGACAO", "0") != "1":
        return None
    from app.core.config import get_settings
    from app.schemas.indicator import PreviewResponse
    from app.services import cache_consultas as cache
    from app.services import conexoes_dados as cd
    from app.services import fontes_externas as fe
    from app.services.indicator_service import (
        _columns,
    )

    conector, nome, opcoes = fe._conector_e_opcoes(dataset.connection_id)
    if conector.cfg.db_type != "sqlserver":
        return None
    try:
        consulta = montar_consulta(
            dataset.sql_text,
            list(dataset.fields),
            definicao,
            filtros,
            parametros,
            limite=1000
            if any(
                eh_data(c) and c.key in definicao.get("dimensions", [])
                for c in dataset.fields
            )
            else request.limit,
            incluir_total=request.incluir_total,
            granularidades=request.granularidades,
            ordem_medida=request.ordem_medida,
            contar_grupos=True,
            limite_itens=request.limite_itens,
        )
    except NaoSuportado as exc:
        logger.warning(
            "SQL Server fallback Python: fonte=%s recurso=%s", dataset.id, exc
        )
        cache.registrar("sqlserver_fallback", fonte=dataset.id, recurso=str(exc))
        if _modo.get() == "sqlserver":
            raise  # o relatório nunca chama fallback de paridade SQL.
        return None
    maximo, timeout = fe.limites_da_conexao(opcoes)
    fila = cache.limitador(f"conexao:{dataset.connection_id}", maximo, nome)
    inicio = time.perf_counter()
    with (
        fila.vaga(max(float(get_settings().fila_espera_max_seconds), timeout)),
        cd.timeout_da_consulta(timeout),
    ):
        diagnostico = conector.diagnostico_leitura()
        if (
            diagnostico.get("db_datareader") != 1
            or diagnostico.get("sysadmin") != 0
            or diagnostico.get("privilegios_adicionais") != 0
        ):
            logger.warning(
                "SQL Server: login não atestado como somente leitura; fonte=%s. Executando apenas SELECT validado.",
                dataset.id,
            )
            cache.registrar("sqlserver_login_privilegios_adicionais", fonte=dataset.id)
        if (
            int(diagnostico.get("versao") or 0) < 11
            or int(diagnostico.get("compatibilidade") or 0) < 110
        ):
            recurso = "SQL Server anterior a 2012 / compatibilidade menor que 110"
            logger.warning(
                "SQL Server fallback Python: fonte=%s recurso=%s", dataset.id, recurso
            )
            cache.registrar("sqlserver_fallback", fonte=dataset.id, recurso=recurso)
            if _modo.get() == "sqlserver":
                raise NaoSuportado(recurso)
            return None
        # Descrição sem linhas permite referenciar só nomes validados no catálogo,
        # inclusive aliases originais que contêm espaços/acentos.
        origem = fonte(dataset.sql_text)
        nomes, _ = conector.executar_parametrizado(
            f"SELECT TOP (0) * FROM (\n{origem}\n) q", {}, 1
        )
        normalizados = normalizar_colunas([str(n) for n in nomes])
        if nomes:
            catalogo = {c.key.lower(): c.key for c in dataset.fields}
            colunas = ", ".join(
                "q.["
                + str(a).replace("]", "]]")
                + "] AS "
                + identificador(catalogo.get(b.lower(), b.lower()))
                for a, b in zip(nomes, normalizados, strict=True)
            )
            consulta = montar_consulta(
                f"SELECT {colunas} FROM (\n{origem}\n) q",
                list(dataset.fields),
                definicao,
                filtros,
                parametros,
                limite=1000 if consulta.granularidades else request.limit,
                incluir_total=request.incluir_total,
                granularidades=request.granularidades,
                ordem_medida=request.ordem_medida,
                contar_grupos=True,
                limite_itens=request.limite_itens,
            )
        sql = consulta.sql
        if request.validate_only:
            sql = f"SELECT TOP (0) * FROM ({sql.rsplit(chr(10) + 'ORDER BY ', 1)[0]}) validacao"
        sql = f'/* hbp-studio:fonte={int(dataset.id)} */\n' + sql
        nomes, valores = conector.executar_parametrizado(sql, consulta.binds, 10001)
    rows = []
    total = None
    total_grupos = None
    for valores_linha in valores:
        linha = dict(zip([str(n).lower() for n in nomes], valores_linha, strict=True))
        if "ng" in linha:
            total_grupos = max(0, int(linha["ng"]) - int(consulta.com_total))
        convertido = {
            chave: fe._valor(linha.get(f"c{i}"))
            for i, chave in enumerate(consulta.colunas_originais)
        }
        for chave, grao in consulta.granularidades.items():
            convertido[chave] = fe.truncar(convertido.get(chave), grao)
        medidas = definicao.get("measures") or (
            [definicao["metric"]] if definicao.get("metric") else []
        )
        for m in medidas:
            chave = (
                m.get("alias")
                or f"{m.get('aggregation', 'count')}_{m.get('field', '*').replace('*', 'rows')}"
            )
            campo_medida = next(
                (c for c in dataset.fields if c.key == m.get("field")), None
            )
            if (
                chave in convertido
                and convertido[chave] is None
                and not (campo_medida and campo_medida.formula)
            ):
                convertido[chave] = (
                    0  # mesma regra de _aggregate para grupo sem valores.
                )
        if linha.get("tg"):
            total = {
                k: v
                for k, v in convertido.items()
                if k not in definicao.get("dimensions", [])
            }
        else:
            rows.append(convertido)
    from app.services.ordenacao_visual import ordenar as ordenar_estavel
    from app.services.ordenacao_visual import plano

    textos = {c.key for c in dataset.fields if c.data_type == "string"}
    ordenar_estavel(
        rows,
        plano(
            definicao,
            consulta.colunas_originais,
            textos,
            consulta.granularidades,
            request.ordem_medida,
            request.limite_itens,
        ),
    )
    cache.marcar_momento(time.time())
    cache.registrar(
        "sqlserver_agregado",
        fonte=dataset.id,
        linhas=len(rows),
        ms=int((time.perf_counter() - inicio) * 1000),
    )
    return PreviewResponse(
        columns=_columns(dataset, definicao, consulta.granularidades),
        rows=rows,
        total=total,
        total_rows=total_grupos if total_grupos is not None else len(rows),
        executed_at=datetime.now(UTC),
        query_identifier=dataset.query_identifier,
    )
