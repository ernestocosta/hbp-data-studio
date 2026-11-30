"""Tradutor das fórmulas de campo calculado do weKnow BI para expressão SQL (Oracle).

O weKnow tem dois estilos de fórmula, e os dois aparecem nos exports reais:

* **linguagem do weKnow**: ``aggSum("VALOR")``, ``GetVar("MD_X")``, ``div(a, b)``,
  ``If(cond; a; b)``, ``case(c1, v1, c2, v2, senao)`` — sem diferenciar caixa, com ``,`` ou
  ``;`` separando argumentos e ``"X"`` ou ``'X'`` como nome de campo. Fora dos argumentos
  dessas funções, ``"X"`` é campo quando X existe no metadado e texto literal caso contrário
  (``GetVar("TP") = "Alta Complexidade"``).
* **SQL direto**: ``MEDIAN(%QT_TEMPO%)``, ``AVG(CASE WHEN NM_COR NOT IN (...) THEN ... END)``.
  ``%X%`` e identificadores soltos são colunas do metadado.

A expressão gerada referencia as colunas como ``base."COLUNA"``: quem monta a consulta
envolve o SQL do metadado num ``FROM (...) base``. Só chegam ao SQL identificadores
conhecidos (colunas do metadado, funções e palavras-chave de listas fechadas); o resto vira
:class:`FormulaNaoSuportada`, e o indicador fica marcado em vez de quebrar a migração.

Duas regras do weKnow que não são SQL puro:

* ``aggDSum("X", "CHAVE")`` soma X contando cada CHAVE uma vez por grupo. Vira uma coluna
  auxiliar (:class:`Auxiliar`) que o montador calcula antes do GROUP BY, com
  ``ROW_NUMBER() OVER (PARTITION BY <dimensões>, CHAVE)``.
* Coluna solta ao lado de valor agregado (``("MD_QT_ATENDIMENTO") - ("DT_ALTA")``) é
  agregada implicitamente: ``SUM`` se numérica, ``COUNT`` se não. É inferência — o
  resultado sai com ``implicita=True`` para ser conferido contra o weKnow.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field

AGREGADORES = {
    "aggsum": "SUM",
    "aggcnt": "COUNT",
    "aggavg": "AVG",
    "aggmax": "MAX",
    "aggmin": "MIN",
    "median": "MEDIAN",
    "sum": "SUM",
    "count": "COUNT",
    "avg": "AVG",
    "max": "MAX",
    "min": "MIN",
}
# aggDSum/aggDAvg: agregação sobre valores deduplicados por chave (ver Auxiliar).
AGREGADORES_DEDUP = {"aggdsum": "SUM", "aggdavg": "AVG"}
# Funções escalares repassadas ao Oracle com os argumentos traduzidos.
ESCALARES = {
    "trunc",
    "nvl",
    "upper",
    "lower",
    "round",
    "abs",
    "coalesce",
    "floor",
    "ceil",
}
FUNCOES_WEKNOW = {
    *AGREGADORES,
    *AGREGADORES_DEDUP,
    "aggdcnt",
    "getvar",
    "div",
    "if",
    "case",
    "hoje",
}
TIPOS_NUMERICOS = {"number", "integer", "numeric", "float", "decimal"}

PALAVRAS_SQL = {
    "CASE",
    "WHEN",
    "THEN",
    "ELSE",
    "END",
    "AND",
    "OR",
    "NOT",
    "IN",
    "IS",
    "NULL",
    "LIKE",
    "BETWEEN",
    "DISTINCT",
    "SYSDATE",
}
FUNCOES_SQL = {
    "SUM",
    "AVG",
    "COUNT",
    "MAX",
    "MIN",
    "MEDIAN",
    "TRUNC",
    "NVL",
    "UPPER",
    "LOWER",
    "ROUND",
    "ABS",
    "COALESCE",
    "DECODE",
    "TO_CHAR",
    "TO_NUMBER",
    "SUBSTR",
    "INSTR",
    "FLOOR",
    "CEIL",
    "NULLIF",
    "GREATEST",
    "LEAST",
}
AGREGADORES_SQL = {"SUM", "AVG", "COUNT", "MAX", "MIN", "MEDIAN"}


# Partes de data que o weKnow deriva de uma coluna (campo com `parentField`), pelo `type`.
# Dia da semana sem TO_CHAR(..., 'D'), que depende do NLS: segunda = 1 (como no weKnow).
PARTES_DE_DATA: dict[int, str] = {
    3: "TRUNC({x})",
    4: "EXTRACT(YEAR FROM {x})",
    5: "EXTRACT(MONTH FROM {x})",
    6: "TO_NUMBER(TO_CHAR({x}, 'IW'))",
    7: "TO_NUMBER(TO_CHAR({x}, 'W'))",
    8: "TO_NUMBER(TO_CHAR({x}, 'DDD'))",
    9: "EXTRACT(DAY FROM {x})",
    10: "(TRUNC({x}) - TRUNC({x}, 'IW') + 1)",
    14: "TO_NUMBER(TO_CHAR({x}, 'HH24'))",
    19: "TO_NUMBER(TO_CHAR({x}, 'MI'))",
    33: "TO_CHAR({x}, 'YYYY-MM')",
    34: "TRUNC({x})",  # "date" e as hierarquias de drill: o nível base é o dia
}
# Mesmas partes pelo nome que aparece nas fórmulas: "DT_FIM_CIRURGIA.Minuto (da hora)".
PARTES_POR_ROTULO = {
    "ano": 4,
    "mês": 5,
    "mes": 5,
    "dia": 9,
    "hora": 14,
    "minuto": 19,
    "minuto (da hora)": 19,
    "mês/ano": 33,
    "mes/ano": 33,
    "data": 3,
    "semana": 6,
    "semana (do mês)": 7,
    "dia (do ano)": 8,
    "dia (da semana)": 10,
}


def parte_de_data(coluna_sql: str, tipo: int) -> str:
    """SQL Oracle da parte de data ``tipo`` (códigos do weKnow) sobre ``coluna_sql``."""
    if tipo not in PARTES_DE_DATA:
        raise FormulaNaoSuportada(
            f"parte de data do weKnow não suportada (type {tipo})"
        )
    return PARTES_DE_DATA[tipo].format(x=coluna_sql)


class FormulaNaoSuportada(ValueError):
    """A fórmula usa algo que o tradutor não cobre; a mensagem diz o quê."""


@dataclass(frozen=True)
class Auxiliar:
    """Coluna calculada antes do GROUP BY: ``valor`` só na 1ª linha de cada ``chave``."""

    nome: str
    valor: str
    chave: str


@dataclass
class Traducao:
    sql: str
    agregada: bool
    usa_coluna: bool = False
    # Resultado de comparação (a = b, AND/OR): só vale como condição de If/case.
    booleana: bool = False
    # Versão agregada de uma referência a coluna (SUM/COUNT), usada se ela aparecer ao
    # lado de valores agregados. None para expressões que não são coluna simples.
    implicito: str | None = None
    implicita: bool = False
    auxiliares: list[Auxiliar] = field(default_factory=list)
    # Referência direta a coluna/parte do tipo data (para comparação com número).
    data: bool = False
    # Literal numérico (0, 1, 100…).
    numero: bool = False
    # Texto entre aspas que não é campo do metadado — só vale como valor de comparação/If.
    texto: str | None = None


# O weKnow (Delphi) trata data como número de dias desde 30/12/1899 — "DT_X > 0" quer dizer
# "tem data". No Oracle, comparar DATE com número é ORA-00932: converte a data nesse número.
SERIAL_DELPHI = "DATE '1899-12-30'"
TIPOS_DATA = {"date", "datetime", "timestamp"}


def _combinar(
    montar: Callable[..., str], *partes: Traducao, booleana: bool = False
) -> Traducao:
    """Compõe partes já traduzidas. Se houver agregado e coluna solta juntos, troca a
    coluna pela versão agregada implícita (ou recusa, se não for coluna simples)."""
    agregada = any(p.agregada for p in partes)
    implicita = any(p.implicita for p in partes)
    sqls = []
    for p in partes:
        if agregada and p.usa_coluna and not p.agregada:
            if p.implicito is None:
                raise FormulaNaoSuportada(
                    "mistura valor agregado com expressão linha a linha"
                )
            sqls.append(p.implicito)
            implicita = True
        else:
            sqls.append(p.sql)
    return Traducao(
        montar(*sqls),
        agregada=agregada,
        usa_coluna=any(p.usa_coluna for p in partes),
        booleana=booleana,
        implicita=implicita,
    )


# ---------------------------------------------------------------------------
# Tokens

_TOKEN = re.compile(
    r"""
    (?P<espaco>\s+)
  | (?P<numero>\d+(?:\.\d+)?)
  | (?P<texto>"[^"]*"|'(?:[^']|'')*')
  | (?P<pct>%[A-Za-z_][\w$#]*%)
  | (?P<ident>[A-Za-z_][\w$#]*)
  | (?P<op><>|!=|>=|<=|==|\|\||[-+*/(),;=<>])
    """,
    re.VERBOSE,
)


def _tokens(texto: str) -> list[tuple[str, str]]:
    saida: list[tuple[str, str]] = []
    pos = 0
    while pos < len(texto):
        m = _TOKEN.match(texto, pos)
        if not m:
            raise FormulaNaoSuportada(f"caractere inesperado: {texto[pos]!r}")
        pos = m.end()
        if m.lastgroup != "espaco":
            saida.append((m.lastgroup or "", m.group()))
    return saida


def _sem_comentarios(formula: str) -> str:
    """Remove ``/* */`` e ``// até o fim da linha`` fora de textos entre aspas."""
    saida, i, n = [], 0, len(formula)
    while i < n:
        c = formula[i]
        if c in "\"'":
            fim = formula.find(c, i + 1)
            fim = n - 1 if fim < 0 else fim
            saida.append(formula[i : fim + 1])
            i = fim + 1
        elif formula.startswith("/*", i):
            fim = formula.find("*/", i + 2)
            i = n if fim < 0 else fim + 2
        elif formula.startswith("//", i):
            fim = formula.find("\n", i)
            i = n if fim < 0 else fim
        else:
            saida.append(c)
            i += 1
    return "".join(saida).strip()


def _conteudo(texto: str) -> str:
    """Tira as aspas de um token de texto ("X" ou 'X', com '' escapado)."""
    return texto[1:-1].replace("''", "'") if texto.startswith("'") else texto[1:-1]


def _literal_sql(valor: str) -> str:
    return "'" + valor.replace("'", "''") + "'"


# ---------------------------------------------------------------------------
# Tradutor


class _Tradutor:
    def __init__(
        self,
        colunas: dict[str, str],
        calculados: dict[str, str],
        derivadas: dict[str, tuple[str, int]],
    ) -> None:
        self.colunas = {
            nome.upper(): (tipo or "string").lower() for nome, tipo in colunas.items()
        }
        self.derivadas = {
            nome.upper(): (pai.upper(), int(tipo))
            for nome, (pai, tipo) in derivadas.items()
        }
        self.calculados = {k.upper(): v for k, v in calculados.items()}
        self.em_andamento: list[str] = []
        self.cache: dict[str, Traducao] = {}
        self.auxiliares: dict[tuple[str, str], Auxiliar] = {}

    def eh_campo(self, nome: str) -> bool:
        chave = nome.strip().upper()
        return (
            chave in self.colunas or chave in self.calculados or chave in self.derivadas
        )

    def referencia(self, nome: str) -> Traducao:
        chave = nome.strip().upper()
        if chave in self.calculados:
            return self.calculado(chave)
        if chave in self.colunas:
            sql = f'base."{chave}"'
            agregador = "SUM" if self.colunas[chave] in TIPOS_NUMERICOS else "COUNT"
            return Traducao(
                sql,
                agregada=False,
                usa_coluna=True,
                implicito=f"{agregador}({sql})",
                data=self.colunas[chave] in TIPOS_DATA,
            )
        if chave in self.derivadas:
            pai, tipo = self.derivadas[chave]
            return self.parte(pai, tipo, nome)
        if "." in nome:
            pai, _, rotulo = nome.strip().partition(".")
            if rotulo.strip().lower() in PARTES_POR_ROTULO:
                return self.parte(
                    pai.upper(), PARTES_POR_ROTULO[rotulo.strip().lower()], nome
                )
            raise FormulaNaoSuportada(f'parte de data derivada não suportada: "{nome}"')
        raise FormulaNaoSuportada(f'campo inexistente no metadado: "{nome}"')

    def parte(self, pai: str, tipo: int, nome: str) -> Traducao:
        if pai not in self.colunas:
            raise FormulaNaoSuportada(f'campo inexistente no metadado: "{nome}"')
        sql = parte_de_data(f'base."{pai}"', tipo)
        # Partes numéricas (ano, mês, hora…) somam; mês/ano e data contam.
        agregador = "COUNT" if tipo in {3, 33, 34} else "SUM"
        return Traducao(
            sql,
            agregada=False,
            usa_coluna=True,
            implicito=f"{agregador}({sql})",
            data=tipo in {3, 34},
        )

    def calculado(self, chave: str) -> Traducao:
        if chave in self.cache:
            return self.cache[chave]
        if chave in self.em_andamento:
            raise FormulaNaoSuportada(
                f"referência circular: {' → '.join([*self.em_andamento, chave])}"
            )
        self.em_andamento.append(chave)
        try:
            resultado = self.formula(self.calculados[chave])
        finally:
            self.em_andamento.pop()
        self.cache[chave] = resultado
        return resultado

    def formula(self, formula: str) -> Traducao:
        limpa = _sem_comentarios(formula)
        if not limpa:
            raise FormulaNaoSuportada("fórmula vazia")
        if re.search(r"\bSELECT\b", limpa, re.IGNORECASE):
            raise FormulaNaoSuportada("fórmula com subconsulta SELECT")
        tokens = _tokens(limpa)
        estilo_weknow = any(
            t == "texto" and v.startswith('"') for t, v in tokens
        ) or any(
            t == "ident"
            and v.lower().lstrip("_") in FUNCOES_WEKNOW - AGREGADORES_SQL_MINUSCULO
            and i + 1 < len(tokens)
            and tokens[i + 1][1] == "("
            for i, (t, v) in enumerate(tokens)
        )
        if not estilo_weknow:
            return self.sql_direto(tokens)
        parser = _Parser(tokens, self)
        resultado = parser.expressao()
        if not parser.fim():
            raise FormulaNaoSuportada(
                f"sobrou texto após a expressão: {parser.resto()}"
            )
        return resultado

    def sql_direto(self, tokens: list[tuple[str, str]]) -> Traducao:
        partes: list[str] = []
        agregada = usa_coluna = False
        for i, (tipo, valor) in enumerate(tokens):
            proximo = tokens[i + 1][1] if i + 1 < len(tokens) else ""
            upper = valor.upper()
            if tipo == "pct":
                ref = self.referencia(valor.strip("%"))
                partes.append(ref.sql)
                agregada |= ref.agregada
                usa_coluna |= ref.usa_coluna
            elif tipo == "ident" and proximo == "(" and upper in FUNCOES_SQL:
                partes.append(upper)
                agregada |= upper in AGREGADORES_SQL
            elif tipo == "ident" and upper in PALAVRAS_SQL:
                partes.append(upper)
            elif tipo == "ident" and upper in self.colunas:
                partes.append(f'base."{upper}"')
                usa_coluna = True
            elif tipo == "ident":
                raise FormulaNaoSuportada(f"identificador desconhecido no SQL: {valor}")
            elif tipo == "texto" and valor.startswith('"'):
                raise FormulaNaoSuportada("aspas duplas em SQL direto")
            elif valor in {";", "=="}:
                raise FormulaNaoSuportada(f"operador inválido em SQL: {valor}")
            else:
                partes.append(valor)
        return Traducao(" ".join(partes), agregada=agregada, usa_coluna=usa_coluna)

    def auxiliar(self, valor: Traducao, chave: Traducao) -> str:
        if valor.agregada or chave.agregada:
            raise FormulaNaoSuportada("aggDSum sobre valor já agregado")
        k = (valor.sql, chave.sql)
        if k not in self.auxiliares:
            self.auxiliares[k] = Auxiliar(
                f"__AUX{len(self.auxiliares)}", valor.sql, chave.sql
            )
        return f'base."{self.auxiliares[k].nome}"'


# "sum(", "count(" etc. também são SQL: sozinhos não indicam o estilo weKnow.
AGREGADORES_SQL_MINUSCULO = {"sum", "count", "avg", "max", "min", "median"}

Argumento = tuple[str, str] | Traducao


class _Parser:
    """Descida recursiva: lógico > comparação > soma > produto > unário > primário."""

    COMPARADORES = {
        "=": "=",
        "==": "=",
        "<>": "<>",
        "!=": "<>",
        "<": "<",
        ">": ">",
        "<=": "<=",
        ">=": ">=",
    }

    def __init__(self, tokens: list[tuple[str, str]], tradutor: _Tradutor) -> None:
        self.tokens = tokens
        self.pos = 0
        self.t = tradutor

    def fim(self) -> bool:
        return self.pos >= len(self.tokens)

    def resto(self) -> str:
        return " ".join(v for _, v in self.tokens[self.pos :])[:60]

    def olhar(self, adiante: int = 0) -> str:
        i = self.pos + adiante
        return self.tokens[i][1] if i < len(self.tokens) else ""

    def consumir(self, esperado: str | None = None) -> tuple[str, str]:
        if self.fim():
            raise FormulaNaoSuportada("fórmula terminou antes do esperado")
        token = self.tokens[self.pos]
        if esperado is not None and token[1] != esperado:
            raise FormulaNaoSuportada(f"esperava {esperado!r}, veio {token[1]!r}")
        self.pos += 1
        return token

    def expressao(self) -> Traducao:
        esquerda = self.comparacao()
        while self.olhar().lower() in {"and", "or"}:
            op = self.consumir()[1].upper()
            direita = self.comparacao()
            esquerda = _combinar(
                lambda a, b, op=op: f"{a} {op} {b}", esquerda, direita, booleana=True
            )
        return esquerda

    def comparacao(self) -> Traducao:
        esquerda = self.soma()
        if self.olhar() in self.COMPARADORES:
            op = self.COMPARADORES[self.consumir()[1]]
            direita = self.soma()
            esquerda, direita = (
                _data_como_numero(esquerda, direita),
                _data_como_numero(direita, esquerda),
            )
            esquerda = _combinar(
                lambda a, b: f"{a} {op} {b}", esquerda, direita, booleana=True
            )
        return esquerda

    def soma(self) -> Traducao:
        esquerda = self.produto()
        while self.olhar() in {"+", "-", "||"}:
            op = self.consumir()[1]
            direita = self.produto()
            if op != "||":
                _operandos_numericos(esquerda, direita)
            esquerda = _combinar(lambda a, b, op=op: f"{a} {op} {b}", esquerda, direita)
        return esquerda

    def produto(self) -> Traducao:
        esquerda = self.unario()
        while self.olhar() in {"*", "/"}:
            op = self.consumir()[1]
            direita = self.unario()
            _operandos_numericos(esquerda, direita)
            if op == "/":
                # O weKnow devolve vazio na divisão por zero; o Oracle aborta (ORA-01476).
                esquerda = _combinar(
                    lambda a, b: f"{a} / NULLIF({b}, 0)", esquerda, direita
                )
            else:
                esquerda = _combinar(lambda a, b: f"{a} * {b}", esquerda, direita)
        return esquerda

    def unario(self) -> Traducao:
        if self.olhar() == "-":
            self.consumir()
            valor = self.unario()
            return Traducao(
                f"-{valor.sql}",
                valor.agregada,
                valor.usa_coluna,
                implicito=f"-{valor.implicito}" if valor.implicito else None,
                implicita=valor.implicita,
            )
        return self.primario()

    def primario(self) -> Traducao:
        tipo, valor = self.consumir()
        if tipo == "numero":
            return Traducao(valor, agregada=False, numero=True)
        if tipo == "texto":
            return self.como_valor((tipo, valor))
        if tipo == "pct":
            return self.t.referencia(valor.strip("%"))
        if valor == "(":
            dentro = self.expressao()
            self.consumir(")")
            return Traducao(
                f"({dentro.sql})",
                dentro.agregada,
                dentro.usa_coluna,
                booleana=dentro.booleana,
                texto=dentro.texto,
                numero=dentro.numero,
                implicito=f"({dentro.implicito})" if dentro.implicito else None,
                implicita=dentro.implicita,
            )
        if tipo == "ident":
            if self.olhar() == "(":
                return self.chamada(valor)
            if self.t.eh_campo(valor):
                return self.t.referencia(valor)
            if valor.lower() in {"null", "nulo"}:
                return Traducao("NULL", agregada=False)
            raise FormulaNaoSuportada(f"identificador desconhecido: {valor}")
        raise FormulaNaoSuportada(f"token inesperado: {valor!r}")

    def argumentos(self) -> list[Argumento]:
        """Texto sozinho no argumento fica cru, pra função decidir se é campo ou literal."""
        self.consumir("(")
        args: list[Argumento] = []
        if self.olhar() == ")":
            self.consumir()
            return args
        while True:
            if self.tokens[self.pos][0] == "texto" and self.olhar(1) in {",", ";", ")"}:
                args.append(self.consumir())
            else:
                args.append(self.expressao())
            separador = self.consumir()[1]
            if separador == ")":
                return args
            if separador not in {",", ";"}:
                raise FormulaNaoSuportada(f"separador inesperado: {separador!r}")

    def como_valor(self, arg: Argumento) -> Traducao:
        if isinstance(arg, Traducao):
            return arg
        conteudo = _conteudo(arg[1])
        if self.t.eh_campo(conteudo):
            return self.t.referencia(conteudo)
        return Traducao(_literal_sql(conteudo), agregada=False, texto=conteudo)

    def como_campo(self, arg: Argumento) -> Traducao:
        """Argumento de aggSum/getVar/div: texto é sempre nome de campo."""
        return (
            arg if isinstance(arg, Traducao) else self.t.referencia(_conteudo(arg[1]))
        )

    def chamada(self, nome: str) -> Traducao:
        funcao = nome.lower().lstrip("_")
        args = self.argumentos()

        if funcao in AGREGADORES:
            if len(args) != 1:
                raise FormulaNaoSuportada(f"{nome} espera 1 argumento")
            valor = self.como_campo(args[0])
            if valor.agregada:
                return valor  # aggSum("MD_X") com MD_X já agregado: o weKnow usa o próprio valor
            if valor.booleana:
                raise FormulaNaoSuportada(f"{nome} sobre uma comparação")
            return Traducao(
                f"{AGREGADORES[funcao]}({valor.sql})",
                agregada=True,
                usa_coluna=valor.usa_coluna,
            )

        if funcao == "aggdcnt":
            # Com várias colunas, conta combinações distintas.
            if not args:
                raise FormulaNaoSuportada(f"{nome} espera ao menos 1 argumento")
            valores = [self.como_campo(a) for a in args]
            if any(v.agregada for v in valores):
                raise FormulaNaoSuportada(f"{nome} sobre valor já agregado")
            chave = " || '|' || ".join(v.sql for v in valores)
            return Traducao(f"COUNT(DISTINCT {chave})", agregada=True, usa_coluna=True)

        if funcao in AGREGADORES_DEDUP:
            if len(args) != 2:
                raise FormulaNaoSuportada(f"{nome} espera 2 argumentos (valor, chave)")
            coluna = self.t.auxiliar(self.como_campo(args[0]), self.como_campo(args[1]))
            return Traducao(
                f"{AGREGADORES_DEDUP[funcao]}({coluna})", agregada=True, usa_coluna=True
            )

        if funcao == "getvar":
            if len(args) != 1:
                raise FormulaNaoSuportada("GetVar espera 1 argumento")
            return self.como_campo(args[0])

        if funcao == "div":
            if len(args) != 2:
                raise FormulaNaoSuportada("div espera 2 argumentos")
            return _combinar(
                lambda a, b: f"({a}) / NULLIF({b}, 0)",
                self.como_campo(args[0]),
                self.como_campo(args[1]),
            )

        if funcao == "if":
            if len(args) != 3:
                raise FormulaNaoSuportada("If espera 3 argumentos")
            return _combinar(
                lambda c, a, b: f"CASE WHEN {c} THEN {a} ELSE {b} END",
                *(self.como_valor(x) for x in args),
            )

        if funcao == "case":
            if len(args) < 2:
                raise FormulaNaoSuportada("case espera pares condição/valor")
            valores = [self.como_valor(x) for x in args]
            tem_senao = len(valores) % 2 == 1

            def montar(*sqls: str) -> str:
                pares = sqls[:-1] if tem_senao else sqls
                whens = " ".join(
                    f"WHEN {c} THEN {v}"
                    for c, v in zip(pares[::2], pares[1::2], strict=True)
                )
                return f"CASE {whens}{f' ELSE {sqls[-1]}' if tem_senao else ''} END"

            return _combinar(montar, *valores)

        if funcao == "hoje" and not args:
            return Traducao("TRUNC(SYSDATE)", agregada=False)

        if funcao in ESCALARES:
            valores = [self.como_valor(x) for x in args]
            return _combinar(lambda *s: f"{funcao.upper()}({', '.join(s)})", *valores)

        raise FormulaNaoSuportada(f"função não suportada: {nome}")


def _operandos_numericos(*partes: Traducao) -> None:
    """ "X" numa conta é sempre campo: se não existe, a fórmula está quebrada no weKnow
    (ex.: "CD_QT_ATENDIMENTO" digitado no lugar de "MD_QT_ATENDIMENTO")."""
    for p in partes:
        if p.texto is not None:
            raise FormulaNaoSuportada(f'campo inexistente no metadado: "{p.texto}"')


def _data_como_numero(valor: Traducao, outro: Traducao) -> Traducao:
    if not (valor.data and outro.numero):
        return valor
    sql = f"({valor.sql} - {SERIAL_DELPHI})"
    return Traducao(sql, agregada=False, usa_coluna=True, implicito=f"SUM{sql}")


def traduzir(
    nome: str,
    colunas: dict[str, str],
    calculados: dict[str, str],
    derivadas: dict[str, tuple[str, int]] | None = None,
) -> Traducao:
    """Traduz o campo calculado ``nome`` (chave de ``calculados``) para SQL Oracle.

    ``colunas``: colunas do SQL do metadado → tipo (``number``, ``integer``, ``string``,
    ``date``…), usado na agregação implícita. ``calculados``: todos os campos calculados do
    metadado (nome → fórmula), pois uma fórmula pode citar outra via GetVar.
    ``derivadas``: partes de data do weKnow (nome → (coluna pai, type)), ver PARTES_DE_DATA.
    """
    tradutor = _Tradutor(colunas, calculados, derivadas or {})
    if nome.strip().upper() not in tradutor.calculados:
        raise FormulaNaoSuportada(f"campo calculado inexistente: {nome}")
    resultado = tradutor.calculado(nome.strip().upper())
    if resultado.booleana:
        raise FormulaNaoSuportada("a fórmula é uma comparação, não um valor")
    return Traducao(
        resultado.sql,
        agregada=resultado.agregada,
        usa_coluna=resultado.usa_coluna,
        implicita=resultado.implicita,
        auxiliares=list(tradutor.auxiliares.values()),
    )
