"""Consulta agregada no Oracle para datasets do SQL Lab.

Antes, o Studio buscava as primeiras 500 linhas do SQL do dataset e agregava em Python —
qualquer SQL de detalhe com mais de 500 linhas (contas, atendimentos…) dava total errado.
Aqui a agregação vai para o banco, por cima do SQL do dataset:

    SELECT <dimensões>, <medidas>
    FROM (
      SELECT base.*, <colunas auxiliares do aggDSum>      -- só se houver aggDSum
      FROM ( <sql do dataset> ) base
      WHERE <filtros>
    ) base
    GROUP BY <dimensões>
    ORDER BY … FETCH FIRST n ROWS ONLY

As duas camadas usam o apelido ``base``, então as expressões do tradutor de fórmulas
(``base."COLUNA"``) valem em qualquer uma. Nada do navegador entra no texto do SQL além de
identificadores validados contra os campos do dataset; valores de filtro vão como bind.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Protocol

from app.services.tipos_campo import eh_data
from app.services.weknow_formula import (
    Auxiliar,
    FormulaNaoSuportada,
    Traducao,
    parte_de_data,
    traduzir,
)

IDENTIFICADOR = re.compile(r"[A-Za-z_][A-Za-z0-9_$#]{0,127}")
AGREGACOES = {
    "count": "COUNT",
    "sum": "SUM",
    "avg": "AVG",
    "min": "MIN",
    "max": "MAX",
    "median": "MEDIAN",
}
# Somar/Média distinto do weKnow: agregação sobre os valores distintos do grupo.
AGREGACOES_DISTINTAS = {"sum_distinct": "SUM", "avg_distinct": "AVG"}
LIMITE_GRUPOS = 10_000
LIMITE_IDENTIFICADOR = 30
# Hierarquia de data (campo de data no Eixo): lista fechada granularidade -> máscara do
# TRUNC do Oracle. Só estas máscaras entram no texto do SQL, nunca algo digitado.
GRANULARIDADES = {
    "year": "YYYY",
    "quarter": "Q",
    "month": "MM",
    "week": "IW",
    "day": "DD",
    "hour": "HH24",
}
# Nível de data quando o visual não escolheu um (inclusive visual salvo antes da
# hierarquia de data): Mês.
GRANULARIDADE_PADRAO = "month"
# Com data no Eixo os períodos nunca viram "Outros": a prévia traz até este tanto.
LIMITE_PERIODOS = 1000
TIPOS_DATA = ("date", "datetime")
# Limite de itens do visual (como o "-1" do weKnow): -1/vazio = sem limite, senão 1..500.
LIMITE_ITENS_MAX = 500
# Período relativo ("Data relativa" do Power BI): unidade -> (máscara do TRUNC, como
# deslocar, passo). Lista fechada; do usuário só entra o número, sempre como bind.
UNIDADES_RELATIVAS = {
    "day": ("DD", "dias", 1),
    "week": ("IW", "dias", 7),
    "month": ("MM", "meses", 1),
    "quarter": ("Q", "meses", 3),
    "year": ("YYYY", "meses", 12),
}
MAX_PERIODO_RELATIVO = 1000


def validar_periodo_relativo(valor: Any) -> tuple[int, str, bool]:
    """{"n": 6, "unidade": "month", "incluir_atual": true} -> (6, "month", True)."""
    if not isinstance(valor, dict):
        raise ValueError("Período relativo inválido.")
    unidade = valor.get("unidade")
    if unidade not in UNIDADES_RELATIVAS:
        raise ValueError(f"Unidade de período inválida: {unidade!r}.")
    n = valor.get("n")
    if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= MAX_PERIODO_RELATIVO:
        raise ValueError("Quantidade do período relativo deve ser um inteiro de 1 a 1000.")
    incluir = valor.get("incluir_atual", True)
    if not isinstance(incluir, bool):
        raise ValueError("incluir_atual deve ser verdadeiro ou falso.")
    return n, unidade, incluir


def deslocamentos_relativos(valor: Any) -> tuple[str, str, int, int]:
    """Máscara, forma de deslocar e os deslocamentos (em dias ou meses) do início e do fim
    (exclusivo) a partir do início do período atual. "Últimos 6 meses com o atual" em
    outubro: início = out − 5 meses (maio), fim = out + 1 mês."""
    n, unidade, incluir = validar_periodo_relativo(valor)
    mascara, forma, passo = UNIDADES_RELATIVAS[unidade]
    inicio = -(n - 1 if incluir else n) * passo
    fim = passo if incluir else 0
    return mascara, forma, inicio, fim


def intervalo_relativo(valor: Any, hoje: date) -> tuple[date, date]:
    """O mesmo intervalo do SQL, em Python (fontes sem SQL e parâmetros dt_inicio/dt_fim):
    [início, fim) em datas."""
    _, forma, inicio, fim = deslocamentos_relativos(valor)
    unidade = valor["unidade"]
    if unidade == "day":
        ancora = hoje
    elif unidade == "week":
        ancora = hoje - timedelta(days=hoje.weekday())
    elif unidade == "month":
        ancora = hoje.replace(day=1)
    elif unidade == "quarter":
        ancora = date(hoje.year, 3 * ((hoje.month - 1) // 3) + 1, 1)
    else:
        ancora = date(hoje.year, 1, 1)

    def deslocar(quanto: int) -> date:
        if forma == "dias":
            return ancora + timedelta(days=quanto)
        meses = ancora.year * 12 + ancora.month - 1 + quanto
        return date(meses // 12, meses % 12 + 1, 1)

    return deslocar(inicio), deslocar(fim)


def normalizar_limite_itens(valor: Any) -> int | None:
    """-1, 0 ou vazio = sem limite; senão inteiro de 1 a 500."""
    if valor in (None, ""):
        return None
    if isinstance(valor, bool) or not isinstance(valor, int):
        raise ValueError("Limite de itens deve ser -1 (sem limite) ou um inteiro de 1 a 500.")
    if valor <= 0:
        if valor < -1:
            raise ValueError("Limite de itens deve ser -1 (sem limite) ou um inteiro de 1 a 500.")
        return None
    if valor > LIMITE_ITENS_MAX:
        raise ValueError("Limite de itens deve ser no máximo 500.")
    return valor
_NAO_IDENTIFICADOR = re.compile(r"[^A-Z0-9_]+")

_SQL_STRING_OR_COMMENT = re.compile(
    r"'(?:[^']|'')*'|--.*?$|/\*.*?\*/", re.MULTILINE | re.DOTALL
)
_SQL_BIND_NAME = re.compile(r"(?<!:):([a-zA-Z_]\w*)")
_COLUNA_BASE = re.compile(r'base\."([^"]+)"')


class CampoDataset(Protocol):
    key: str
    data_type: str
    formula: str | None
    derived_from: str | None
    date_part: int | None


def bind_names_used(sql_text: str) -> set[str]:
    """Nomes de bind (`:nome`) que o texto referencia, ignorando literais e comentários."""
    return set(_SQL_BIND_NAME.findall(_SQL_STRING_OR_COMMENT.sub(" ", sql_text)))


def binds_do_sql(sql_text: str, parameters: dict[str, Any]) -> dict[str, Any]:
    """Só os binds que o SQL usa (o oracledb recusa sobra, DPY-4008); os ausentes vão NULL.
    Casamento sem diferenciar caixa: os SQLs do weKnow usam :INI, o Studio manda `ini`."""
    por_nome = {nome.upper(): valor for nome, valor in parameters.items()}
    vazio = ("", None)
    return {
        nome: (None if por_nome.get(nome.upper()) in vazio else por_nome[nome.upper()])
        for nome in bind_names_used(sql_text)
    }


def _validar_chave(nome: str) -> None:
    if not IDENTIFICADOR.fullmatch(nome):
        raise ValueError(f"Nome de coluna inválido: {nome!r}.")



def _entre_aspas(nome: str) -> str:
    return '"' + nome.replace('"', '""') + '"'


def normalizar_colunas(nomes: list[str]) -> list[str]:
    """Nome de coluna do SELECT -> identificador Oracle simples, em maiúsculas.

    Apelido com espaço, acento ou caixa mista ("CD Aviso", "Procedimento") só existe
    entre aspas no Oracle e quebrava o SELECT agregado, que referencia
    base."CHAVE_EM_MAIUSCULAS". O resultado é único e tem até 30 caracteres (limite de
    identificador deste Oracle)."""
    resultado: list[str] = []
    usados: set[str] = set()
    for nome in nomes:
        limpo = unicodedata.normalize("NFKD", nome).encode("ascii", "ignore").decode()
        limpo = _NAO_IDENTIFICADOR.sub("_", limpo.upper()).strip("_") or "COLUNA"
        if not limpo[0].isalpha():
            limpo = f"C_{limpo}"
        candidato = limpo[:LIMITE_IDENTIFICADOR]
        numero = 2
        while candidato in usados:
            sufixo = f"_{numero}"
            candidato = limpo[: LIMITE_IDENTIFICADOR - len(sufixo)] + sufixo
            numero += 1
        usados.add(candidato)
        resultado.append(candidato)
    return resultado


def sql_com_colunas_normalizadas(sql: str, nomes_originais: list[str]) -> str:
    """Envolve o SQL do dataset renomeando as colunas fora do padrão. Se todas já são
    identificadores simples em maiúsculas (toda fonte antiga), devolve o SQL intacto."""
    normalizados = normalizar_colunas(nomes_originais)
    if normalizados == list(nomes_originais):
        return sql
    sql_limpo = sql.strip().rstrip(";").strip()
    colunas = ",\n  ".join(
        f"q.{_entre_aspas(original)} AS {_entre_aspas(novo)}"
        for original, novo in zip(nomes_originais, normalizados, strict=True)
    )
    # Quebra de linha antes do ")": o SQL pode terminar num comentário "-- ...".
    return f"SELECT\n  {colunas}\nFROM (\n{sql_limpo}\n) q"


@dataclass
class _Expressao:
    sql: str
    agregada: bool
    auxiliares: list[Auxiliar] = field(default_factory=list)


class _Resolvedor:
    """Transforma chave de campo do dataset em expressão SQL sobre ``base``."""

    def __init__(self, campos: list[CampoDataset]) -> None:
        self.campos = {c.key.lower(): c for c in campos}
        self.colunas = {
            c.key: c.data_type for c in campos if not c.formula and not c.derived_from
        }
        self.calculados = {c.key: c.formula for c in campos if c.formula}
        self.derivadas = {
            c.key: (c.derived_from, c.date_part)
            for c in campos
            if c.derived_from and c.date_part is not None
        }

    def expressao(self, chave: str) -> _Expressao:
        campo = self.campos.get(chave.lower())
        if campo is None:
            raise ValueError(f"Campo não disponível: {chave}.")
        if campo.formula:
            try:
                t: Traducao = traduzir(
                    campo.key, self.colunas, self.calculados, self.derivadas
                )
            except FormulaNaoSuportada as exc:
                raise ValueError(
                    f"Fórmula de {campo.key} não suportada: {exc}"
                ) from exc
            return _Expressao(t.sql, t.agregada, t.auxiliares)
        if campo.derived_from and campo.date_part is not None:
            pai = campo.derived_from
            if not IDENTIFICADOR.fullmatch(pai) or pai.lower() not in self.campos:
                raise ValueError(f"Coluna de origem inválida para {campo.key}: {pai}.")
            try:
                return _Expressao(
                    parte_de_data(f'base."{pai.upper()}"', campo.date_part), False
                )
            except FormulaNaoSuportada as exc:
                raise ValueError(str(exc)) from exc
        if not IDENTIFICADOR.fullmatch(campo.key):
            raise ValueError(f"Nome de coluna inválido: {campo.key!r}.")
        return _Expressao(f'base."{campo.key.upper()}"', False)


def _medida(resolvedor: _Resolvedor, medida: dict[str, Any]) -> _Expressao:
    campo = medida.get("field", "*")
    agregacao = medida.get("aggregation", "count")
    if campo == "*":
        return _Expressao("COUNT(*)", True)
    expr = resolvedor.expressao(campo)
    if expr.agregada:
        # Campo calculado que já agrega (aggSum…): a agregação da medida não se aplica —
        # o importador grava "formula" para deixar isso explícito na definição.
        return expr
    if agregacao == "formula":
        raise ValueError(
            f"O campo {campo} não agrega sozinho: escolha somar, contar, média, mínimo, máximo ou listar."
        )
    if agregacao == "count_distinct":
        return _Expressao(f"COUNT(DISTINCT {expr.sql})", True, expr.auxiliares)
    if agregacao in AGREGACOES_DISTINTAS:
        return _Expressao(
            f"{AGREGACOES_DISTINTAS[agregacao]}(DISTINCT {expr.sql})", True, expr.auxiliares
        )
    if agregacao in ("list", "list_distinct"):
        # Listar / Listar distinto do weKnow. ON OVERFLOW TRUNCATE evita o ORA-01489
        # quando a lista passa de 4.000 bytes (corta com "..." em vez de quebrar).
        distinto = "DISTINCT " if agregacao == "list_distinct" else ""
        return _Expressao(
            f"LISTAGG({distinto}{expr.sql}, ', ' ON OVERFLOW TRUNCATE '...' WITHOUT COUNT) "
            f"WITHIN GROUP (ORDER BY {expr.sql})",
            True,
            expr.auxiliares,
        )
    if agregacao not in AGREGACOES:
        raise ValueError(f"Agregação não suportada: {agregacao}.")
    return _Expressao(f"{AGREGACOES[agregacao]}({expr.sql})", True, expr.auxiliares)


_DATA_SEM_HORA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _filtro(
    expr: str, operador: str, valor: Any, binds: dict[str, Any], data: bool = False
) -> str:
    def novo_bind(v: Any) -> str:
        nome = f"wkf_{len(binds)}"
        binds[nome] = v
        return f":{nome}"

    if operador in ("in", "not_in"):
        # Lista de valores (caixas de seleção). "(Vazio)" na lista = IS NULL. Oracle
        # aceita até 1.000 itens num IN: a lista do filtro já é limitada a isso.
        valores = valor if isinstance(valor, list) else []
        if len(valores) > 1000:
            raise ValueError("Escolha no máximo 1.000 valores no filtro.")
        nulos = any(v is None or v == "" for v in valores)
        restantes = [v for v in valores if v is not None and v != ""]
        lista = f"{expr} IN ({', '.join(novo_bind(v) for v in restantes)})" if restantes else ""
        if operador == "in":
            partes = [p for p in (lista, f"{expr} IS NULL" if nulos else "") if p]
            if len(partes) == 1:
                return partes[0]
            return f"({' OR '.join(partes)})" if partes else "1 = 0"
        if not valores:
            return "1 = 1"
        if restantes and nulos:
            return f"(NOT ({lista}) AND {expr} IS NOT NULL)"
        if nulos:
            return f"{expr} IS NOT NULL"
        return f"(NOT ({lista}) OR {expr} IS NULL)"
    if operador == "is_empty":
        return f"{expr} IS NULL"
    if operador == "not_empty":
        return f"{expr} IS NOT NULL"
    if operador in {"eq", "ne"} and valor is None:
        return f"{expr} IS {'NOT ' if operador == 'ne' else ''}NULL"
    # Campo de data com valor só de data (AAAA-MM-DD): no "até", o dia inteiro — "até
    # 19/10" inclui as cirurgias de 19/10 depois da meia-noite. O client do Oracle já
    # manda AAAA-MM-DD como DATE (coerce_date_parameters), então DATE + 1 é o dia seguinte.
    dia = data and isinstance(valor, str) and bool(_DATA_SEM_HORA.match(valor.strip()))
    if dia and operador == "lte":
        return f"{expr} < {novo_bind(valor.strip())} + 1"
    if dia and operador == "gt":
        # "maior que 19/10" = a partir de 20/10.
        return f"{expr} >= {novo_bind(valor.strip())} + 1"
    if operador == "relative":
        # Período relativo calculado no Oracle a partir de SYSDATE (anda sozinho com o
        # tempo). Máscara da lista fechada; os deslocamentos vão como bind.
        if not data:
            raise ValueError("Período relativo só vale para campo de data.")
        mascara, forma, inicio, fim = deslocamentos_relativos(valor)
        ancora = f"TRUNC(SYSDATE, '{mascara}')"

        def deslocado(quanto: int) -> str:
            bind = novo_bind(quanto)
            return f"ADD_MONTHS({ancora}, {bind})" if forma == "meses" else f"({ancora} + {bind})"

        return f"({expr} >= {deslocado(inicio)} AND {expr} < {deslocado(fim)})"
    if isinstance(valor, (list, dict)):
        raise ValueError(f"Valor inválido para o operador {operador}.")
    if operador == "eq":
        return f"{expr} = {novo_bind(valor)}"
    if operador == "ne":
        return f"({expr} <> {novo_bind(valor)} OR {expr} IS NULL)"
    if operador == "gte":
        return f"{expr} >= {novo_bind(valor)}"
    if operador == "lte":
        return f"{expr} <= {novo_bind(valor)}"
    if operador == "gt":
        return f"{expr} > {novo_bind(valor)}"
    if operador == "lt":
        return f"{expr} < {novo_bind(valor)}"
    if operador == "contains":
        return f"UPPER({expr}) LIKE '%' || UPPER({novo_bind(valor)}) || '%'"
    if operador == "starts_with":
        # % e _ digitados valem como texto, não como curinga.
        texto = str(valor).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        return f"UPPER({expr}) LIKE UPPER({novo_bind(texto)}) || '%' ESCAPE '\\'"
    raise ValueError(f"Operador de filtro não suportado: {operador}.")


@dataclass
class ConsultaMontada:
    sql: str
    binds: dict[str, Any]
    # Chave pedida de cada coluna do resultado, na ordem dos apelidos c0, c1…
    colunas_originais: list[str]
    # Com total: a linha de total geral vem marcada com COLUNA_TOTAL = 1.
    com_total: bool = False
    # Granularidade aplicada (TRUNC) por chave de dimensão de data.
    granularidades: dict[str, str] = field(default_factory=dict)
    # Com contagem: cada linha traz COLUNA_GRUPOS = total de categorias antes do corte.
    com_contagem: bool = False


# Marca da linha de total geral (GROUPING SETS): 1 no total, 0 nas categorias.
COLUNA_TOTAL = "tg"
# Total de categorias do GROUP BY (antes do corte) e posição da categoria pela medida.
COLUNA_GRUPOS = "ng"
COLUNA_RANK = "rk"
COLUNAS_INTERNAS = (COLUNA_TOTAL, COLUNA_GRUPOS, COLUNA_RANK)


def montar_consulta(
    sql_dataset: str,
    campos: list[CampoDataset],
    definicao: dict[str, Any],
    filtros: list[dict[str, Any]],
    parametros: dict[str, Any],
    limite: int = LIMITE_GRUPOS,
    incluir_total: bool = False,
    granularidades: dict[str, str] | None = None,
    ordem_medida: str | None = None,
    contar_grupos: bool = False,
    limite_itens: int | None = None,
) -> ConsultaMontada:
    """Monta o SELECT agregado de um indicador sobre o SQL do dataset.

    Com "incluir_total" (cartão "Total" do visual Cartão com Eixo), a mesma consulta
    devolve também a linha de total geral: GROUP BY GROUPING SETS ((dimensões), ()).
    O total sai do próprio banco — certo também para Contagem distinta, Média e Mediana,
    que não dá para somar a partir das categorias."""
    sql_dataset = sql_dataset.strip().rstrip(";").strip()
    resolvedor = _Resolvedor(campos)
    dimensoes: list[str] = definicao.get("dimensions", [])
    medidas: list[dict[str, Any]] = definicao.get("measures") or (
        [definicao["metric"]] if definicao.get("metric") else []
    )
    binds = binds_do_sql(sql_dataset, parametros)
    for nome in list(binds):
        if nome.lower().startswith("wkf_"):
            raise ValueError("O SQL do dataset não pode usar binds com prefixo wkf_.")

    # Granularidade das dimensões de data: a da definição ("date_grain") e, por cima, a
    # da prévia (drill no visual). Só valores da lista fechada GRANULARIDADES.
    grao_definicao = definicao.get("date_grain") or {}
    if not isinstance(grao_definicao, dict) or not isinstance(granularidades or {}, dict):
        raise ValueError("Granularidade de data deve ser um objeto campo -> nível.")
    grao_por_chave: dict[str, str] = {}
    for chave_grao, grao in {**grao_definicao, **(granularidades or {})}.items():
        if grao in (None, ""):
            continue
        if grao not in GRANULARIDADES:
            raise ValueError(f"Granularidade de data inválida: {grao!r}.")
        grao_por_chave[str(chave_grao).lower()] = grao
    aplicadas: dict[str, str] = {}

    where = []
    for item in filtros:
        expr = resolvedor.expressao(item["field"])
        if expr.agregada:
            raise ValueError(
                f"Filtro em campo agregado não suportado: {item['field']}."
            )
        campo_filtro = resolvedor.campos.get(str(item["field"]).lower())
        data = eh_data(campo_filtro)
        where.append(
            _filtro(expr.sql, item.get("operator", "eq"), item.get("value"), binds, data)
        )
    where_sql = f"\n  WHERE {' AND '.join(where)}" if where else ""

    # (chave pedida, expressão, é dimensão?) — a ordem define os apelidos c0, c1…
    selecionadas: list[tuple[str, _Expressao, bool]] = []
    if medidas:
        for chave in dimensoes:
            expr = resolvedor.expressao(chave)
            if expr.agregada:
                raise ValueError(f"Campo agregado não pode ser dimensão: {chave}.")
            grao = grao_por_chave.get(chave.lower())
            campo_dim = resolvedor.campos.get(chave.lower())
            if eh_data(campo_dim):
                # Data no Eixo agrupa sempre pelo período (início do mês, do trimestre…),
                # no SELECT e no GROUP BY — nunca pela data/hora exata. Sem nível
                # escolhido (visual salvo antes da hierarquia), Mês.
                grao = grao or GRANULARIDADE_PADRAO
                expr = _Expressao(
                    f"TRUNC({expr.sql}, '{GRANULARIDADES[grao]}')", False, expr.auxiliares
                )
                aplicadas[chave] = grao
            selecionadas.append((chave, expr, True))
        for medida in medidas:
            campo = medida.get("field", "*")
            agregacao = medida.get("aggregation", "count")
            alias = medida.get("alias") or f"{agregacao}_{campo.replace('*', 'rows')}"
            selecionadas.append((alias, _medida(resolvedor, medida), False))
    else:
        for chave in definicao.get("columns") or dimensoes:
            expr = resolvedor.expressao(chave)
            if expr.agregada:
                raise ValueError(f"Campo agregado exige uma medida: {chave}.")
            selecionadas.append((chave, expr, False))
    if not selecionadas:
        raise ValueError("A definição não tem dimensões, colunas nem medidas.")
    chaves = [k.lower() for k, _, _ in selecionadas]
    for k in chaves:
        _validar_chave(k)
    repetidas = sorted({k for k in chaves if chaves.count(k) > 1})
    if repetidas:
        raise ValueError(
            f"Nome de coluna repetido no resultado: {', '.join(repetidas)} (dê outro alias à medida)."
        )

    auxiliares = {a.nome: a for _, e, _ in selecionadas for a in e.auxiliares}
    dims_sql = [e.sql for _, e, dimensao in selecionadas if dimensao]
    # Quebra de linha antes do ")": o SQL pode terminar num comentário "-- ...".
    origem = f"(\n{sql_dataset}\n) base{where_sql}"
    if auxiliares:
        extras = ",\n    ".join(
            f"CASE WHEN ROW_NUMBER() OVER (PARTITION BY {', '.join([*dims_sql, a.chave])} ORDER BY NULL) = 1 "
            f'THEN {a.valor} END AS "{a.nome}"'
            for a in auxiliares.values()
        )
        # Só as colunas que a camada de fora usa: "base.*" estoura o limite de 1.000
        # colunas (ORA-01792) em SQLs largos do weKnow.
        usadas = sorted(
            {c for _, e, _ in selecionadas for c in _COLUNA_BASE.findall(e.sql)}
            - set(auxiliares)
        )
        colunas_base = "".join(f'base."{c}", ' for c in usadas)
        origem = f"(\n  SELECT {colunas_base}\n    {extras}\n  FROM {origem}\n) base"

    # Total geral só com dimensão e medida, e sem as colunas auxiliares do aggDSum (elas
    # deduplicam por grupo; no total a deduplicação seria outra).
    com_total = bool(incluir_total and dims_sql and medidas and not auxiliares)

    # Apelidos curtos (c0, c1…): este Oracle limita identificador a 30 caracteres e as
    # chaves do Studio vão até 80. Quem chama remapeia pela ordem ("colunas_originais").
    colunas_select = [f'{e.sql} AS "c{i}"' for i, (_, e, _) in enumerate(selecionadas)]
    if com_total:
        colunas_select.append(f'GROUPING_ID({", ".join(dims_sql)}) AS "{COLUNA_TOTAL}"')
    # Total de categorias antes do corte: o aviso "N de M categorias" e o "Outros" usam.
    com_contagem = bool(contar_grupos and dims_sql)
    if com_contagem:
        colunas_select.append(f'COUNT(*) OVER () AS "{COLUNA_GRUPOS}"')
    # Corte do visual feito no Oracle (ROW_NUMBER/DENSE_RANK + filtro na camada de fora):
    # - data no Eixo, ordem cronológica: os N períodos MAIS RECENTES (só com limite);
    # - ordem por valor (data ou texto) ou Eixo de texto: as N categorias de maior (ou
    #   menor) medida — base certa para o "Outros" (total do banco − exibidas).
    # O limite nunca acrescenta itens: só corta o que passar de N.
    n_itens = normalizar_limite_itens(limite_itens)
    modo_rank: str | None = None
    if medidas and dims_sql:
        if aplicadas and ordem_medida not in ("desc", "asc"):
            modo_rank = "recentes" if n_itens else None
        elif ordem_medida in ("desc", "asc", "auto") or n_itens:
            modo_rank = "medida"
    if modo_rank:
        primeiro_rank = f"GROUPING_ID({', '.join(dims_sql)}) DESC, " if com_total else ""
        if modo_rank == "medida":
            indice_medida = next(
                i for i, (_, _, dimensao) in enumerate(selecionadas) if not dimensao
            )
            direcao_rank = "ASC" if ordem_medida == "asc" else "DESC"
            colunas_select.append(
                f"ROW_NUMBER() OVER (ORDER BY {primeiro_rank}{selecionadas[indice_medida][1].sql} "
                f'{direcao_rank} NULLS LAST) AS "{COLUNA_RANK}"'
            )
        else:
            periodo_sql = next(
                e.sql for chave, e, dimensao in selecionadas if dimensao and chave in aplicadas
            )
            # DENSE_RANK: com duas dimensões (período + série) mantém todas as linhas
            # dos N períodos mais recentes.
            colunas_select.append(
                f"DENSE_RANK() OVER (ORDER BY {primeiro_rank}{periodo_sql} DESC NULLS LAST) "
                f'AS "{COLUNA_RANK}"'
            )
    com_rank = modo_rank is not None
    select = ",\n  ".join(colunas_select)
    sql = f"SELECT\n  {select}\nFROM {origem}"
    if dims_sql:
        if com_total:
            sql += f"\nGROUP BY GROUPING SETS (({', '.join(dims_sql)}), ())"
        else:
            sql += f"\nGROUP BY {', '.join(dims_sql)}"

    # Com total, a linha de total vem primeiro: o corte nunca tira ela.
    primeiro = f'"{COLUNA_TOTAL}" DESC, ' if com_total else ""
    ordem = definicao.get("sort") or {}
    campo_ordem = str(ordem.get("field") or "").lower()
    ordem_sql = ""
    if campo_ordem in chaves:
        direcao = "DESC" if ordem.get("direction") == "desc" else "ASC"
        ordem_sql = f'{primeiro}"c{chaves.index(campo_ordem)}" {direcao} NULLS LAST'
    elif dims_sql:
        if com_rank:
            # Na camada de fora só existem os apelidos (período em ordem cronológica).
            ordem_sql = primeiro + ", ".join(
                f'"c{i}"' for i, (_, _, dimensao) in enumerate(selecionadas) if dimensao
            )
        else:
            ordem_sql = primeiro + ", ".join(dims_sql)
    corte = int(n_itens or limite) + (1 if com_total else 0)
    if com_rank:
        sql = f'SELECT * FROM (\n{sql}\n) WHERE "{COLUNA_RANK}" <= {corte}'
        if ordem_sql:
            sql += f"\nORDER BY {ordem_sql}"
    else:
        if ordem_sql:
            sql += f"\nORDER BY {ordem_sql}"
        sql += f"\nFETCH FIRST {corte} ROWS ONLY"
    return ConsultaMontada(
        sql,
        binds,
        [k for k, _, _ in selecionadas],
        com_total,
        aplicadas,
        com_contagem,
    )


# Top N por um valor: lista fechada de direção e agregação; N é inteiro validado.
DIRECOES_TOP = {"top": "DESC", "bottom": "ASC"}
AGREGACOES_TOP = {"count": "COUNT", "sum": "SUM", "avg": "AVG", "min": "MIN", "max": "MAX"}
MAX_TOP = 1000


def validar_top(valor: Any) -> tuple[int, str, str, str]:
    """{"n": 10, "direcao": "top", "por": "VL_TOTAL" | "*", "agregacao": "sum"}."""
    if not isinstance(valor, dict):
        raise ValueError("Top N inválido.")
    n = valor.get("n")
    if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= MAX_TOP:
        raise ValueError(f"Top N deve ser um inteiro de 1 a {MAX_TOP}.")
    direcao = valor.get("direcao") or "top"
    if direcao not in DIRECOES_TOP:
        raise ValueError("Direção do Top N inválida.")
    agregacao = valor.get("agregacao") or "count"
    if agregacao not in AGREGACOES_TOP:
        raise ValueError("Agregação do Top N inválida.")
    por = str(valor.get("por") or "*")
    return n, direcao, por, agregacao


def _filtro_top(resolvedor: "_Resolvedor", sql_dataset: str, where_base: str, item: dict[str, Any]) -> str:
    """Só as N categorias de maior (ou menor) valor: subconsulta agregada no Oracle, com
    os mesmos filtros dos outros itens. N é inteiro validado (literal), nunca texto."""
    n, direcao, por, agregacao = validar_top(item.get("value"))
    alvo = resolvedor.expressao(item["field"])
    if alvo.agregada:
        raise ValueError(f"Top N em campo agregado não suportado: {item['field']}.")
    if por == "*":
        medida = "COUNT(*)"
    else:
        expr_por = resolvedor.expressao(por)
        if expr_por.auxiliares:
            raise ValueError(f"Top N por {por} não é suportado.")
        medida = expr_por.sql if expr_por.agregada else f"{AGREGACOES_TOP[agregacao]}({expr_por.sql})"
    return (
        f'{alvo.sql} IN (\n SELECT "tv" FROM (\n  SELECT {alvo.sql} AS "tv", {medida} AS "tm"\n'
        f"  FROM (\n{sql_dataset}\n) base{where_base}\n  GROUP BY {alvo.sql}\n"
        f'  ORDER BY "tm" {DIRECOES_TOP[direcao]} NULLS LAST\n  FETCH FIRST {int(n)} ROWS ONLY\n )\n)'
    )


def _clausula_where(
    resolvedor: "_Resolvedor", sql_dataset: str, filtros: list[dict[str, Any]], binds: dict[str, Any]
) -> str:
    """WHERE dos filtros (binds em "binds"); Top N por último, sobre os demais filtros."""
    where = []
    for item in filtros:
        if item.get("operator") == "top":
            continue
        expr = resolvedor.expressao(item["field"])
        if expr.agregada:
            raise ValueError(
                f"Filtro em campo agregado não suportado: {item['field']}."
            )
        campo_filtro = resolvedor.campos.get(str(item["field"]).lower())
        data = eh_data(campo_filtro)
        where.append(
            _filtro(expr.sql, item.get("operator", "eq"), item.get("value"), binds, data)
        )
    base = f"\n WHERE {' AND '.join(where)}" if where else ""
    for item in filtros:
        if item.get("operator") == "top":
            where.append(_filtro_top(resolvedor, sql_dataset, base, item))
    return f"\n WHERE {' AND '.join(where)}" if where else ""


# Lista de valores do filtro (caixas de seleção): no máximo 500 por consulta.
LIMITE_VALORES = 500


def montar_distintos(
    sql_dataset: str,
    campos: list[CampoDataset],
    campo: str,
    filtros: list[dict[str, Any]],
    parametros: dict[str, Any],
    busca: str | None = None,
    limite: int = LIMITE_VALORES,
    identificador: bool = False,
) -> ConsultaMontada:
    """SELECT DISTINCT de um campo, com os filtros fixos e a busca (bind). Só SELECT."""
    sql_dataset = sql_dataset.strip().rstrip(";").strip()
    resolvedor = _Resolvedor(campos)
    binds = binds_do_sql(sql_dataset, parametros)
    for nome in list(binds):
        if nome.lower().startswith("wkf_"):
            raise ValueError("O SQL do dataset não pode usar binds com prefixo wkf_.")
    expr = resolvedor.expressao(campo)
    if expr.agregada:
        raise ValueError(f"Campo agregado não tem lista de valores: {campo}.")
    where_sql = _clausula_where(resolvedor, sql_dataset, filtros, binds)
    if busca:
        nome = f"wkf_{len(binds)}"
        binds[nome] = busca
        condicao = f"UPPER(TO_CHAR({expr.sql})) LIKE '%' || UPPER(:{nome}) || '%'"
        where_sql = f"{where_sql} AND {condicao}" if where_sql else f"\n WHERE {condicao}"
    # Identificador (código) em ordem numérica, mesmo guardado como texto.
    ordem = 'LENGTH(TO_CHAR("v")), "v"' if identificador else '"v"'
    corte = max(1, min(int(limite), LIMITE_VALORES)) + 1
    sql = (
        f'SELECT "v" FROM (\n SELECT DISTINCT {expr.sql} AS "v"\n FROM (\n{sql_dataset}\n) base{where_sql}\n)'
        f"\nORDER BY {ordem} NULLS FIRST\nFETCH FIRST {corte} ROWS ONLY"
    )
    return ConsultaMontada(sql, binds, ["v"])
