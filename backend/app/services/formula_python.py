"""Campos calculados com agregação para fontes de outras conexões (SQL Server, PostgreSQL…).

Fonte do Oracle MV agrega no próprio banco: a fórmula vira SQL Oracle (weknow_formula).
Fonte de outra conexão roda o SQL como está e agrega em Python (fontes_externas); aqui a
mesma fórmula é avaliada sobre as linhas de cada grupo, sempre agregando primeiro e
dividindo depois — nunca linha a linha, nunca média de taxas.

Aceita o estilo "SQL direto" e as funções de agregação do weKnow:

* ``SUM(DIAS_TAXA) * 100.0 / NULLIF(SUM(DENOMINADOR), 0)``
* ``COUNT(DISTINCT CHAPA_MEDICO)``, ``COUNT(*)``, ``MAX(%FUNC_ATIVOS%)``
* ``aggSum("X")``, ``aggCount("X")``, ``aggCountDistinct("X")``, ``div(a, b)``

Agregações: SUM, COUNT, AVG, MIN, MAX (com DISTINCT opcional). Dentro delas vale
expressão por linha (colunas, números e + - * /). Fora delas: números, agregações,
NULLIF, COALESCE, ROUND, ABS e div. Semântica do SQL: NULL propaga, SUM/AVG/MIN/MAX
sem valor = NULL, COUNT ignora NULL (COUNT(*) conta todas). Divisão por zero = NULL
(no banco seria erro; aqui o card mostra "—").
"""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from typing import Any

Linha = dict[str, Any]
Avaliador = Callable[[Sequence[Linha]], Any]


class FormulaNaoSuportada(ValueError):
    """A fórmula usa algo que o avaliador em Python não cobre; a mensagem diz o quê."""


_TOKEN = re.compile(
    r"""\s*(?:
        (?P<num>\d+(?:\.\d+)?|\.\d+)
      | (?P<pct>%[A-Za-z_][A-Za-z0-9_]*%)
      | (?P<str>'(?:[^']|'')*')
      | (?P<dq>"[^"]*")
      | (?P<id>[A-Za-z_][A-Za-z0-9_]*)
      | (?P<op>[-+*/(),;])
    )""",
    re.VERBOSE,
)

_AGREGACOES = {"SUM", "COUNT", "AVG", "MIN", "MAX"}
_AGG_WEKNOW = {
    "AGGSUM": ("SUM", False),
    "AGGCOUNT": ("COUNT", False),
    "AGGCOUNTDISTINCT": ("COUNT", True),
    "AGGDISTINCTCOUNT": ("COUNT", True),
    "AGGAVG": ("AVG", False),
    "AGGAVERAGE": ("AVG", False),
    "AGGMIN": ("MIN", False),
    "AGGMAX": ("MAX", False),
}
_ESCALARES = {"NULLIF", "COALESCE", "ROUND", "ABS", "DIV"}


def _tokens(formula: str) -> list[tuple[str, str]]:
    saida: list[tuple[str, str]] = []
    pos = 0
    texto = formula.strip()
    while pos < len(texto):
        m = _TOKEN.match(texto, pos)
        if not m or m.end() == pos:
            raise FormulaNaoSuportada(f"caractere inesperado na fórmula: {texto[pos:pos + 15]!r}")
        tipo = m.lastgroup or ""
        saida.append((tipo, m.group(tipo)))
        pos = m.end()
        while pos < len(texto) and texto[pos].isspace():
            pos += 1
    return saida


def _dividir(a: Any, b: Any) -> Any:
    if a is None or b is None:
        return None
    if b == 0:
        return None
    return a / b


def _aritmetica(op: str, a: Any, b: Any) -> Any:
    if a is None or b is None:
        return None
    if isinstance(a, bool) or isinstance(b, bool) or not isinstance(a, (int, float)) or not isinstance(b, (int, float)):
        raise FormulaNaoSuportada("conta com valor que não é número")
    if op == "+":
        return a + b
    if op == "-":
        return a - b
    if op == "*":
        return a * b
    return _dividir(a, b)


def _agregar(nome: str, distinto: bool, valores: list[Any], contar_tudo: bool) -> Any:
    if nome == "COUNT":
        if contar_tudo:
            return len(valores)
        presentes = [v for v in valores if v is not None]
        return len(set(presentes)) if distinto else len(presentes)
    presentes = [v for v in valores if v is not None]
    if distinto:
        presentes = list(set(presentes))
    if not presentes:
        return None
    if nome == "SUM":
        return sum(presentes)
    if nome == "AVG":
        return sum(presentes) / len(presentes)
    if nome == "MIN":
        return min(presentes)
    return max(presentes)


class _Parser:
    """Descida recursiva. ``linha=True``: expressão por linha (dentro de agregação)."""

    def __init__(self, tokens: list[tuple[str, str]], colunas: dict[str, str], calculados: dict[str, str], pilha: tuple[str, ...]):
        self.t = tokens
        self.i = 0
        self.colunas = colunas  # nome em maiúsculas -> chave da linha
        self.calculados = calculados  # nome em maiúsculas -> fórmula
        self.pilha = pilha

    # -- utilitários --------------------------------------------------------
    def _ver(self) -> tuple[str, str] | None:
        return self.t[self.i] if self.i < len(self.t) else None

    def _comer(self, valor: str | None = None) -> tuple[str, str]:
        tok = self._ver()
        if tok is None:
            raise FormulaNaoSuportada("fórmula terminou antes do esperado")
        if valor is not None and tok[1].upper() != valor:
            raise FormulaNaoSuportada(f"esperava {valor!r} e veio {tok[1]!r}")
        self.i += 1
        return tok

    def _eh(self, valor: str) -> bool:
        tok = self._ver()
        return tok is not None and tok[1].upper() == valor

    def fim(self) -> None:
        if self._ver() is not None:
            raise FormulaNaoSuportada(f"sobrou texto na fórmula: {self._ver()[1]!r}")

    # -- gramática ------------------------------------------------------------
    def expr(self, linha: bool) -> Callable[[Any], Any]:
        esquerda = self.termo(linha)
        while self._eh("+") or self._eh("-"):
            op = self._comer()[1]
            direita = self.termo(linha)
            esquerda = (lambda a, b, o: lambda ctx: _aritmetica(o, a(ctx), b(ctx)))(esquerda, direita, op)
        return esquerda

    def termo(self, linha: bool) -> Callable[[Any], Any]:
        esquerda = self.unario(linha)
        while self._eh("*") or self._eh("/"):
            op = self._comer()[1]
            direita = self.unario(linha)
            esquerda = (lambda a, b, o: lambda ctx: _aritmetica(o, a(ctx), b(ctx)))(esquerda, direita, op)
        return esquerda

    def unario(self, linha: bool) -> Callable[[Any], Any]:
        if self._eh("-"):
            self._comer()
            interno = self.unario(linha)
            return lambda ctx: None if (v := interno(ctx)) is None else -v
        if self._eh("+"):
            self._comer()
            return self.unario(linha)
        return self.primario(linha)

    def _args(self, linha: bool) -> list[Callable[[Any], Any]]:
        self._comer("(")
        args: list[Callable[[Any], Any]] = []
        if self._eh(")"):
            self._comer()
            return args
        while True:
            args.append(self.expr(linha))
            if self._eh(",") or self._eh(";"):
                self._comer()
                continue
            self._comer(")")
            return args

    def _coluna(self, nome: str, linha: bool) -> Callable[[Any], Any]:
        chave = nome.upper()
        if chave in self.calculados:
            if linha:
                raise FormulaNaoSuportada(f"campo calculado {nome} dentro de agregação")
            if chave in self.pilha:
                raise FormulaNaoSuportada(f"campo calculado {nome} referencia a si mesmo")
            return compilar_ctx(self.calculados[chave], self.colunas, self.calculados, (*self.pilha, chave))
        if chave not in self.colunas:
            raise FormulaNaoSuportada(f"campo {nome} não existe no metadado")
        if not linha:
            raise FormulaNaoSuportada(f"campo {nome} fora de agregação (use SUM, COUNT, MAX…)")
        coluna = self.colunas[chave]
        return lambda row: row.get(coluna)

    def primario(self, linha: bool) -> Callable[[Any], Any]:
        tok = self._ver()
        if tok is None:
            raise FormulaNaoSuportada("fórmula terminou antes do esperado")
        tipo, valor = tok
        if tipo == "num":
            self._comer()
            numero: int | float = float(valor) if "." in valor else int(valor)
            return lambda ctx: numero
        if tipo == "str":
            self._comer()
            texto = valor[1:-1].replace("''", "'")
            return lambda ctx: texto
        if tipo == "pct":
            self._comer()
            return self._coluna(valor[1:-1], linha)
        if tipo == "dq":
            self._comer()
            return self._coluna(valor[1:-1], linha)
        if valor == "(":
            self._comer()
            interno = self.expr(linha)
            self._comer(")")
            return interno
        if tipo == "id":
            nome = valor.upper()
            proximo = self.t[self.i + 1] if self.i + 1 < len(self.t) else None
            if proximo is not None and proximo[1] == "(":
                self._comer()
                return self._funcao(nome, linha)
            self._comer()
            return self._coluna(valor, linha)
        raise FormulaNaoSuportada(f"símbolo inesperado: {valor!r}")

    def _funcao(self, nome: str, linha: bool) -> Callable[[Any], Any]:
        if nome in _AGREGACOES or nome in _AGG_WEKNOW:
            if linha:
                raise FormulaNaoSuportada(f"agregação {nome} dentro de outra agregação")
            agregacao, distinto = _AGG_WEKNOW.get(nome, (nome, False))
            self._comer("(")
            contar_tudo = False
            if self._eh("DISTINCT"):
                self._comer()
                distinto = True
            if self._eh("*"):
                if agregacao != "COUNT":
                    raise FormulaNaoSuportada(f"{nome}(*) só vale para COUNT")
                self._comer()
                contar_tudo = True
                interno: Callable[[Any], Any] = lambda row: 1
            else:
                interno = self.expr(True)
            self._comer(")")
            return lambda linhas: _agregar(agregacao, distinto, [interno(r) for r in linhas], contar_tudo)
        if nome in _ESCALARES:
            args = self._args(linha)
            if nome == "NULLIF":
                if len(args) != 2:
                    raise FormulaNaoSuportada("NULLIF precisa de 2 argumentos")
                a, b = args
                return lambda ctx: None if (va := a(ctx)) is not None and va == b(ctx) else va
            if nome == "DIV":
                if len(args) != 2:
                    raise FormulaNaoSuportada("div precisa de 2 argumentos")
                a, b = args
                return lambda ctx: _dividir(a(ctx), b(ctx))
            if nome == "COALESCE":
                if not args:
                    raise FormulaNaoSuportada("COALESCE precisa de argumentos")
                return lambda ctx: next((v for v in (f(ctx) for f in args) if v is not None), None)
            if nome == "ABS":
                if len(args) != 1:
                    raise FormulaNaoSuportada("ABS precisa de 1 argumento")
                (a,) = args
                return lambda ctx: None if (v := a(ctx)) is None else abs(v)
            # ROUND
            if len(args) not in (1, 2):
                raise FormulaNaoSuportada("ROUND precisa de 1 ou 2 argumentos")
            a = args[0]
            casas = args[1] if len(args) == 2 else (lambda ctx: 0)
            return lambda ctx: None if (v := a(ctx)) is None else round(v, int(casas(ctx) or 0))
        raise FormulaNaoSuportada(f"função {nome} não é suportada em fonte de outra conexão")


def compilar_ctx(formula: str, colunas: dict[str, str], calculados: dict[str, str], pilha: tuple[str, ...] = ()) -> Callable[[Any], Any]:
    parser = _Parser(_tokens(formula), colunas, calculados, pilha)
    if parser._ver() is None:
        raise FormulaNaoSuportada("fórmula vazia")
    resultado = parser.expr(False)
    parser.fim()
    return resultado


def compilar(formula: str, colunas: Sequence[str], calculados: dict[str, str] | None = None) -> Avaliador:
    """Fórmula -> função(linhas do grupo) -> valor. ``colunas``: chaves das linhas."""
    mapa = {c.upper(): c for c in colunas}
    calc = {k.upper(): v for k, v in (calculados or {}).items()}
    return compilar_ctx(formula, mapa, calc)


def compilar_campos(campos: Sequence[Any], somente: set[str] | None = None) -> dict[str, Avaliador]:
    """Campos do metadado -> {chave do campo calculado: avaliador}. Campo com fórmula que
    o avaliador não cobre levanta FormulaNaoSuportada com o nome do campo. ``somente``:
    só estas chaves (as medidas do indicador) — outro campo calculado da fonte não atrapalha."""
    colunas = [c.key.lower() for c in campos if not getattr(c, "formula", None) and not getattr(c, "derived_from", None)]
    calculados = {c.key.lower(): c.formula for c in campos if getattr(c, "formula", None)}
    saida: dict[str, Avaliador] = {}
    for chave, formula in calculados.items():
        if somente is not None and chave not in somente:
            continue
        try:
            saida[chave] = compilar(formula, colunas, calculados)
        except FormulaNaoSuportada as exc:
            raise FormulaNaoSuportada(f"campo calculado {chave}: {exc}") from exc
    return saida
