"""Tipo de cada campo de uma fonte do SQL Lab.

Antes o tipo vinha só do valor da PRIMEIRA linha da prévia: coluna nula ali (ex.:
DT_CANCELAMENTO, quase sempre vazia) virava texto para sempre. Agora a fonte é o tipo
real da coluna informado pelo Oracle ("cursor.description" do python-oracledb:
tipo, precisão e escala), lido com "SELECT * FROM (<sql da fonte>) WHERE 1 = 0" —
só leitura, nenhuma linha.

Compatibilidade: "data_type" (string/integer/number/date/datetime/boolean) continua
sendo o que o Studio e as consultas usam; o tipo novo fica em "tipo" e é traduzido
para "data_type" por "tipo_legado". Tipo/rótulo marcados como manuais
("tipo_manual"/"rotulo_manual") nunca são sobrescritos por uma redetecção.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Protocol

TIPOS = (
    "texto",
    "texto_longo",
    "inteiro",
    "decimal",
    "moeda",
    "data",
    "data_hora",
    "booleano",
    "identificador",
)
NUMERICOS = frozenset({"inteiro", "decimal", "moeda"})

# tipo novo -> data_type antigo (o que o front atual e as consultas entendem).
_LEGADO = {
    "texto": "string",
    "texto_longo": "string",
    "inteiro": "integer",
    "decimal": "number",
    "moeda": "number",
    "data": "date",
    "data_hora": "datetime",
    "booleano": "boolean",
    # Código/identificador agrupa e filtra como texto: nos gráficos coluna numérica é
    # tratada como valor, e CD_CONVENIO no eixo tem que ser categoria.
    "identificador": "string",
}

# CD_, NR_, ID_ ou só ID: números que são códigos — agrupam/filtram, nunca somam.
# "ID_" com sublinhado para não pegar IDADE, IDENTIDADE…
_IDENTIFICADOR = re.compile(r"^(?:(?:CD|NR|ID)_|ID$)", re.IGNORECASE)
# SN_ (sim/não) e TP_ (tipo/código de situação): dimensão de texto, nunca somam.
_DIMENSAO_TEXTO = re.compile(r"^(?:SN|TP)_", re.IGNORECASE)

# Somar, média e mediana só fazem sentido em número.
AGREGACOES_SO_NUMERICAS = frozenset({"sum", "avg", "median", "sum_distinct", "avg_distinct"})


def tipo_pelo_oracle(tipo_oracle: str | None, precisao: int | None, escala: int | None) -> str:
    """Tipo da coluna no Oracle (nome do DbType do python-oracledb, com ou sem o
    prefixo DB_TYPE_) -> tipo do campo, sem olhar o nome da coluna."""
    nome = (tipo_oracle or "").upper()
    if nome.startswith("DB_TYPE_"):
        nome = nome[len("DB_TYPE_"):]
    if nome == "NUMBER":
        # NUMBER sem precisão (coluna calculada, NUMBER sem tamanho) chega como
        # precisão 0 e escala -127: pode ter casas decimais -> decimal.
        if escala is None or escala == -127 or escala > 0:
            return "decimal"
        return "inteiro"
    if nome in {"BINARY_INTEGER", "INTEGER"}:
        return "inteiro"
    if nome in {"BINARY_FLOAT", "BINARY_DOUBLE", "FLOAT"}:
        return "decimal"
    if nome in {"DATE", "TIMESTAMP", "TIMESTAMP_TZ", "TIMESTAMP_LTZ"}:
        return "data_hora"
    if nome in {"CLOB", "NCLOB", "LONG"}:
        return "texto_longo"
    if nome == "BOOLEAN":
        return "booleano"
    # VARCHAR(2), NVARCHAR, CHAR, NCHAR, ROWID, RAW e qualquer outro: texto.
    return "texto"


def tipo_pelo_nome(nome_coluna: str, tipo: str) -> str:
    """Ajuste pelo nome da coluna: CD_/NR_/ID_/ID -> identificador; SN_/TP_ -> texto.
    Datas e texto longo não mudam."""
    if tipo in {"data", "data_hora", "texto_longo"}:
        return tipo
    if _DIMENSAO_TEXTO.match(nome_coluna):
        return "texto"
    if _IDENTIFICADOR.match(nome_coluna):
        return "identificador"
    return tipo


def detectar_tipo(nome_coluna: str, tipo_oracle: str | None, precisao: int | None, escala: int | None) -> str:
    return tipo_pelo_nome(nome_coluna, tipo_pelo_oracle(tipo_oracle, precisao, escala))


def tipo_legado(tipo: str | None) -> str:
    return _LEGADO.get(tipo or "", "string")


# data_type antigo -> tipo novo (fonte antiga, salva antes do "tipo").
_DO_LEGADO = {
    "date": "data",
    "datetime": "data_hora",
    "boolean": "booleano",
    "integer": "inteiro",
    "number": "decimal",
}
TIPOS_DE_DATA = frozenset({"data", "data_hora"})


def tipo_efetivo(campo: Any) -> str:
    """Tipo de um campo do metadado — a MESMA regra do front (campos.ts, tipoDoCampo):
    o tipo novo gravado ("tipo") e, em fonte antiga sem ele, o "data_type" mais as regras
    de nome (SN_/TP_ = texto; CD_/NR_/ID_ = identificador). Usado pela consulta agregada
    para decidir, por exemplo, que um campo de data no Eixo agrupa por período."""
    tipo = getattr(campo, "tipo", None)
    if tipo in TIPOS:
        return str(tipo)
    legado = getattr(campo, "data_type", None) or ""
    if legado in ("date", "datetime"):
        return _DO_LEGADO[legado]
    nome = str(getattr(campo, "key", "") or "")
    if _DIMENSAO_TEXTO.match(nome):
        return "texto"
    if _IDENTIFICADOR.match(nome):
        return "identificador"
    return _DO_LEGADO.get(legado, "texto")


def eh_data(campo: Any) -> bool:
    return campo is not None and tipo_efetivo(campo) in TIPOS_DE_DATA


def nunca_soma(nome_coluna: str, tipo: str | None) -> bool:
    """Identificador, SN_ e TP_ nascem como dimensão e não são somados."""
    return tipo == "identificador" or bool(_DIMENSAO_TEXTO.match(nome_coluna))


def semantica_de_campo_novo(nome_coluna: str, tipo: str, atual: str) -> str:
    """Fonte nova do SQL Lab: número (que não seja código) já nasce como medida, para
    entrar em Valores com Soma; o resto fica como veio."""
    if nunca_soma(nome_coluna, tipo):
        return "dimension"
    if tipo in NUMERICOS:
        return "measure"
    return atual


def validar_agregacao(tipo: str | None, agregacao: str, campo: str) -> None:
    """Soma/média/mediana só em campo numérico. Sem tipo conhecido (fonte antiga ainda não
    redetectada) não bloqueia nada — para não quebrar indicador que já existe."""
    if tipo is None or tipo in NUMERICOS:
        return
    if agregacao in AGREGACOES_SO_NUMERICAS:
        raise ValueError(
            f"O campo {campo} não é numérico: use Contagem, Contagem distinta, Mínimo ou Máximo."
        )


# ---------------------------------------------------------------------------
# Redetecção
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class ColunaOracle:
    nome: str
    tipo_oracle: str
    precisao: int | None
    escala: int | None


def colunas_da_descricao(descricao: list[Any]) -> list[ColunaOracle]:
    """Descrição das colunas ("cursor.description" do python-oracledb) -> ColunaOracle. Cada item é
    (nome, tipo, display_size, internal_size, precisão, escala, null_ok)."""
    colunas = []
    for item in descricao:
        tipo = item[1]
        nome_tipo = getattr(tipo, "name", None) or str(tipo)
        colunas.append(ColunaOracle(str(item[0]), nome_tipo, item[4], item[5]))
    return colunas


class CampoComTipo(Protocol):
    key: str
    label: str
    data_type: str
    semantic_type: str
    default_aggregation: str | None
    formula: str | None
    derived_from: str | None
    tipo: str | None
    tipo_manual: bool


@dataclass
class MudancaDeTipo:
    key: str
    label: str
    tipo_antigo: str | None
    data_type_antigo: str
    semantic_type_antigo: str
    tipo_novo: str | None
    data_type_novo: str
    semantic_type_novo: str
    # "manual": tipo marcado pelo usuário (fica como está); "sem_coluna": não veio do
    # Oracle; "calculado": fórmula/parte de data; "ok": detectado.
    situacao: str
    tipo_oracle: str | None = None

    @property
    def muda(self) -> bool:
        return self.situacao == "ok" and (
            self.tipo_novo != self.tipo_antigo
            or self.data_type_novo != self.data_type_antigo
            or self.semantic_type_novo != self.semantic_type_antigo
        )


def planejar(campos: list[CampoComTipo], colunas: list[ColunaOracle]) -> list[MudancaDeTipo]:
    """O que a redetecção faria em cada campo (não altera nada)."""
    por_nome = {c.nome.lower(): c for c in colunas}
    plano: list[MudancaDeTipo] = []
    for campo in campos:
        base = dict(
            key=campo.key,
            label=campo.label,
            tipo_antigo=campo.tipo,
            data_type_antigo=campo.data_type,
            semantic_type_antigo=campo.semantic_type,
        )
        if campo.formula or campo.derived_from:
            plano.append(MudancaDeTipo(**base, tipo_novo=campo.tipo, data_type_novo=campo.data_type,
                                       semantic_type_novo=campo.semantic_type, situacao="calculado"))
            continue
        coluna = por_nome.get(campo.key.lower())
        if campo.tipo_manual:
            plano.append(MudancaDeTipo(**base, tipo_novo=campo.tipo, data_type_novo=campo.data_type,
                                       semantic_type_novo=campo.semantic_type, situacao="manual",
                                       tipo_oracle=coluna.tipo_oracle if coluna else None))
            continue
        if coluna is None:
            plano.append(MudancaDeTipo(**base, tipo_novo=campo.tipo, data_type_novo=campo.data_type,
                                       semantic_type_novo=campo.semantic_type, situacao="sem_coluna"))
            continue
        tipo = detectar_tipo(coluna.nome, coluna.tipo_oracle, coluna.precisao, coluna.escala)
        semantic = "dimension" if nunca_soma(coluna.nome, tipo) else campo.semantic_type
        plano.append(MudancaDeTipo(**base, tipo_novo=tipo, data_type_novo=tipo_legado(tipo),
                                   semantic_type_novo=semantic, situacao="ok",
                                   tipo_oracle=_descrever_tipo_oracle(coluna)))
    return plano


def aplicar(campos: list[CampoComTipo], plano: list[MudancaDeTipo]) -> int:
    """Grava o plano nos campos (objetos do PostgreSQL; quem chama faz o commit).
    Rótulo nunca é tocado; campo manual também não."""
    por_chave = {c.key: c for c in campos}
    alterados = 0
    for item in plano:
        campo = por_chave.get(item.key)
        if campo is None or not item.muda:
            continue
        campo.tipo = item.tipo_novo
        campo.data_type = item.data_type_novo
        if item.semantic_type_novo != campo.semantic_type:
            campo.semantic_type = item.semantic_type_novo
            if campo.default_aggregation in AGREGACOES_SO_NUMERICAS:
                campo.default_aggregation = "count"
        alterados += 1
    return alterados


def _descrever_tipo_oracle(coluna: ColunaOracle) -> str:
    nome = coluna.tipo_oracle.upper()
    if nome.startswith("DB_TYPE_"):
        nome = nome[len("DB_TYPE_"):]
    if nome == "NUMBER" and coluna.escala not in (None, -127):
        return f"NUMBER({coluna.precisao},{coluna.escala})"
    return nome
