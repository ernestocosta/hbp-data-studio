"""Sincronização dos campos de um metadado com as colunas que o SQL devolve.

Quando o SQL de uma fonte do SQL Lab mudava, as colunas novas não viravam campo: o
catálogo ficava com a lista da criação (ex.: metadado 145 com 12 campos e um SQL que já
devolvia 18 colunas). Aqui é feito um MERGE entre o que o Oracle descreve
("SELECT * FROM (<sql>) WHERE 1 = 0", nenhuma linha) e os campos cadastrados:

- coluna nova -> campo novo com valores padrão (tipo, papel, agregação, filtro, rótulo);
- coluna que já existe -> o campo fica exatamente como está (rótulo, tipo, papel,
  agregação, filtro); só a posição na lista acompanha o SELECT;
- campo cuja coluna sumiu do SQL -> "ausente no SQL": nunca é apagado sozinho, só
  quando o usuário pede;
- campo calculado (fórmula / parte de data) não existe no SQL e fica como está, no fim;
- coluna com nome fora do padrão (só existe entre aspas, ex. "CD Aviso") não vira campo:
  a consulta agregada referencia base."CHAVE" em maiúsculas e não acharia a coluna. O
  "sql_text" da fonte nunca é reescrito aqui; o usuário ajusta o apelido no SQL.

Nomes comparados sem diferenciar maiúsculas de minúsculas (o Oracle devolve CD_AVISO, o
catálogo guarda cd_aviso). Este módulo não acessa banco nenhum: recebe as colunas já
descritas e os campos já carregados.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Any, Literal, Protocol

from app.services import tipos_campo
from app.services.sql_agregado import LIMITE_IDENTIFICADOR, normalizar_colunas

Situacao = Literal["novo", "sem_mudanca", "ausente", "calculado", "fora_do_padrao"]

# Agregação de uma medida nova quando o metadado ainda não tem nenhuma medida.
AGREGACAO_SEM_MEDIDAS = "max"


class CampoCadastrado(Protocol):
    key: str
    label: str
    data_type: str
    semantic_type: str
    default_aggregation: str | None
    is_filterable: bool
    formula: str | None
    derived_from: str | None
    tipo: str | None
    sort_order: int


@dataclass
class ItemSincronizacao:
    key: str
    label: str
    situacao: Situacao
    tipo: str | None
    data_type: str
    semantic_type: str
    default_aggregation: str | None
    is_filterable: bool
    # Posição da coluna no SELECT (0, 1, …); None = não veio do SQL.
    posicao: int | None = None
    # Nome da coluna como o Oracle devolveu.
    coluna_oracle: str | None = None
    motivo: str | None = None

    def dados_do_campo(self) -> dict[str, Any]:
        """Atributos de um campo novo (DatasetField)."""
        return {
            "key": self.key,
            "label": self.label,
            "data_type": self.data_type,
            "semantic_type": self.semantic_type,
            "default_aggregation": self.default_aggregation,
            "is_filterable": self.is_filterable,
            "is_visible": True,
            "tipo": self.tipo,
            "tipo_manual": False,
            "rotulo_manual": False,
        }


@dataclass
class PlanoSincronizacao:
    itens: list[ItemSincronizacao]

    def _da_situacao(self, situacao: Situacao) -> list[ItemSincronizacao]:
        return [item for item in self.itens if item.situacao == situacao]

    @property
    def novos(self) -> list[ItemSincronizacao]:
        return self._da_situacao("novo")

    @property
    def sem_mudanca(self) -> list[ItemSincronizacao]:
        return self._da_situacao("sem_mudanca")

    @property
    def ausentes(self) -> list[ItemSincronizacao]:
        return self._da_situacao("ausente")

    @property
    def calculados(self) -> list[ItemSincronizacao]:
        return self._da_situacao("calculado")

    @property
    def fora_do_padrao(self) -> list[ItemSincronizacao]:
        return self._da_situacao("fora_do_padrao")


# ---------------------------------------------------------------------------
# Valores padrão de um campo novo
# ---------------------------------------------------------------------------
def rotulo_legivel(chave: str) -> str:
    """Rótulo inicial de um campo novo a partir do nome da coluna.

    pct_com_laboratorio -> "Com laboratorio (%)"; saida_sem_lab_min -> "Saida sem lab
    (min)"; observacao -> "Observacao". Prefixo pct_ vira o sufixo " (%)" e sufixo _min
    vira " (min)"; o resto troca "_" por espaço e só a primeira letra fica maiúscula."""
    nome = chave.strip().lower()
    sufixos: list[str] = []
    if nome.startswith("pct_") and len(nome) > len("pct_"):
        nome = nome[len("pct_"):]
        sufixos.append("(%)")
    if nome.endswith("_min") and len(nome) > len("_min"):
        nome = nome[: -len("_min")]
        sufixos.append("(min)")
    texto = re.sub(r"_+", " ", nome).strip()
    if not texto:
        return chave
    return " ".join([texto[0].upper() + texto[1:], *sufixos])


def agregacao_mais_usada(campos: Iterable[CampoCadastrado]) -> str:
    """Agregação mais usada nas medidas (não calculadas) do metadado; empate fica com a
    que aparece primeiro na lista. Sem nenhuma medida: Máximo."""
    contagem = Counter(
        campo.default_aggregation
        for campo in campos
        if campo.semantic_type == "measure"
        and campo.default_aggregation
        and not campo.formula
        and not campo.derived_from
    )
    if not contagem:
        return AGREGACAO_SEM_MEDIDAS
    return str(contagem.most_common(1)[0][0])


def _eh_date_do_oracle(tipo_oracle: str | None) -> bool:
    nome = (tipo_oracle or "").upper()
    if nome.startswith("DB_TYPE_"):
        nome = nome[len("DB_TYPE_"):]
    return nome == "DATE"


def padroes_de_coluna_nova(
    coluna: tipos_campo.ColunaOracle, agregacao: str
) -> tuple[str, str, str | None]:
    """(tipo, papel, agregação) de uma coluna nova.

    - número -> Decimal, Medida, a agregação mais usada nas outras medidas;
    - texto -> Texto, Dimensão; data -> Data (DATE do Oracle) ou Data/hora (TIMESTAMP);
    - códigos continuam como no resto do sistema: CD_/NR_/ID_ = Identificador e
      SN_/TP_ = Texto, sempre Dimensão (CD_MEDICO não vira medida com Máximo)."""
    detectado = tipos_campo.detectar_tipo(
        coluna.nome, coluna.tipo_oracle, coluna.precisao, coluna.escala
    )
    if detectado in tipos_campo.NUMERICOS:
        return "decimal", "measure", agregacao
    if detectado in tipos_campo.TIPOS_DE_DATA:
        return ("data" if _eh_date_do_oracle(coluna.tipo_oracle) else "data_hora"), "dimension", None
    # texto, texto_longo (CLOB), identificador, booleano.
    return detectado, "dimension", None


# ---------------------------------------------------------------------------
# Planejar / aplicar
# ---------------------------------------------------------------------------
def _eh_calculado(campo: CampoCadastrado) -> bool:
    return bool(campo.formula or campo.derived_from)


def _item_do_campo(
    campo: CampoCadastrado,
    situacao: Situacao,
    posicao: int | None = None,
    coluna_oracle: str | None = None,
) -> ItemSincronizacao:
    return ItemSincronizacao(
        key=campo.key,
        label=campo.label,
        situacao=situacao,
        tipo=campo.tipo,
        data_type=campo.data_type,
        semantic_type=campo.semantic_type,
        default_aggregation=campo.default_aggregation,
        is_filterable=campo.is_filterable is not False,
        posicao=posicao,
        coluna_oracle=coluna_oracle,
    )


def planejar(
    campos: Iterable[CampoCadastrado], colunas: list[tipos_campo.ColunaOracle]
) -> PlanoSincronizacao:
    """O que a sincronização faria (não altera nada). Itens na ordem do SELECT; depois os
    campos que não vieram do SQL (ausentes e calculados), na ordem atual."""
    campos = list(campos)
    por_nome: dict[str, CampoCadastrado] = {}
    for campo in campos:
        if not _eh_calculado(campo):
            por_nome.setdefault(campo.key.lower(), campo)
    chaves = [nome.lower() for nome in normalizar_colunas([coluna.nome for coluna in colunas])]
    agregacao = agregacao_mais_usada(campos)

    usados: set[int] = set()
    itens: list[ItemSincronizacao] = []
    for posicao, (coluna, chave) in enumerate(zip(colunas, chaves, strict=True)):
        existente = por_nome.get(coluna.nome.lower()) or por_nome.get(chave)
        if existente is not None and id(existente) not in usados:
            usados.add(id(existente))
            itens.append(_item_do_campo(existente, "sem_mudanca", posicao, coluna.nome))
            continue
        if coluna.nome.upper() != chave.upper():
            itens.append(
                ItemSincronizacao(
                    key=chave,
                    label=coluna.nome,
                    situacao="fora_do_padrao",
                    tipo=None,
                    data_type="string",
                    semantic_type="dimension",
                    default_aggregation=None,
                    is_filterable=False,
                    posicao=posicao,
                    coluna_oracle=coluna.nome,
                    motivo=(
                        f'A coluna "{coluna.nome}" só existe entre aspas no Oracle e não pode '
                        f"virar campo. Use um apelido simples no SQL, ex.: AS {chave.upper()}."
                    ),
                )
            )
            continue
        tipo, papel, agregacao_padrao = padroes_de_coluna_nova(coluna, agregacao)
        itens.append(
            ItemSincronizacao(
                key=chave,
                label=rotulo_legivel(chave),
                situacao="novo",
                tipo=tipo,
                data_type=tipos_campo.tipo_legado(tipo),
                semantic_type=papel,
                default_aggregation=agregacao_padrao,
                is_filterable=True,
                posicao=posicao,
                coluna_oracle=coluna.nome,
            )
        )

    for campo in campos:
        if id(campo) in usados:
            continue
        itens.append(_item_do_campo(campo, "calculado" if _eh_calculado(campo) else "ausente"))
    return PlanoSincronizacao(itens)


def validar_remocao(plano: PlanoSincronizacao, remover: Iterable[str]) -> set[str]:
    """Chaves (minúsculas) a remover. Só campo ausente no SQL pode ser removido aqui."""
    pedidos = {chave.strip().lower() for chave in remover if chave and chave.strip()}
    ausentes = {item.key.lower() for item in plano.ausentes}
    invalidos = sorted(pedidos - ausentes)
    if invalidos:
        raise ValueError(
            "Só dá para remover campos ausentes no SQL. Fora disso: " + ", ".join(invalidos) + "."
        )
    return pedidos


def aplicar(
    campos_atuais: list[Any],
    plano: PlanoSincronizacao,
    remover: Iterable[str],
    criar_campo: Callable[[dict[str, Any]], Any],
) -> list[Any]:
    """Lista final de campos: os do SQL na ordem do SELECT (existentes intactos + novos
    criados por "criar_campo"), depois os ausentes não removidos e os calculados, na
    ordem atual. Só o "sort_order" dos existentes muda. Quem chama grava a lista
    (dataset.fields = ...) e faz o commit."""
    pedidos = validar_remocao(plano, remover)
    por_chave = {campo.key.lower(): campo for campo in campos_atuais}
    resultado: list[Any] = []
    do_sql = sorted(
        (item for item in plano.itens if item.situacao in ("novo", "sem_mudanca")),
        key=lambda item: item.posicao if item.posicao is not None else 0,
    )
    for item in do_sql:
        if item.situacao == "sem_mudanca":
            resultado.append(por_chave[item.key.lower()])
        else:
            resultado.append(criar_campo(item.dados_do_campo()))
    ja_incluidos = {id(campo) for campo in resultado}
    for campo in campos_atuais:
        if id(campo) in ja_incluidos or campo.key.lower() in pedidos:
            continue
        resultado.append(campo)
    for ordem, campo in enumerate(resultado):
        campo.sort_order = ordem
    return resultado


def montar_resumo(
    dataset_id: int,
    plano: PlanoSincronizacao,
    *,
    aplicado: bool,
    uso: dict[str, dict[str, list[str]]] | None = None,
    removidos: Iterable[str] = (),
) -> dict[str, Any]:
    """Dicionário no formato de ResumoCampos (schemas/query_catalog.py)."""
    uso = uso or {}
    campos = []
    for item in plano.itens:
        dados: dict[str, Any] = {
            "key": item.key,
            "label": item.label,
            "situacao": item.situacao,
            "tipo": item.tipo,
            "data_type": item.data_type,
            "semantic_type": item.semantic_type,
            "default_aggregation": item.default_aggregation,
            "is_filterable": item.is_filterable,
            "posicao": item.posicao,
            "coluna_oracle": item.coluna_oracle,
            "motivo": item.motivo,
        }
        if item.situacao == "ausente":
            dados["uso"] = uso.get(item.key, {"indicadores": [], "paineis": []})
        campos.append(dados)
    return {
        "dataset_id": dataset_id,
        "aplicado": aplicado,
        "novos": len(plano.novos),
        "sem_mudanca": len(plano.sem_mudanca),
        "ausentes": len(plano.ausentes),
        "calculados": len(plano.calculados),
        "fora_do_padrao": len(plano.fora_do_padrao),
        "removidos": sorted(removidos),
        "campos": campos,
    }


# ---------------------------------------------------------------------------
# ORA-00972 (identificador com mais de 30 caracteres)
# ---------------------------------------------------------------------------
_COMENTARIOS = re.compile(r"--[^\n]*|/\*.*?\*/", re.DOTALL)
_LITERAIS = re.compile(r"'(?:[^']|'')*'")
_IDENTIFICADORES = re.compile(r'"([^"]+)"|\b([A-Za-z][A-Za-z0-9_$#]*)\b')


def mensagem_nome_longo(erro: BaseException, sql_text: str) -> str | None:
    """Mensagem clara para o ORA-00972; None para qualquer outro erro."""
    if "ORA-00972" not in str(erro):
        return None
    texto = _LITERAIS.sub("''", _COMENTARIOS.sub(" ", sql_text or ""))
    longos: list[str] = []
    for achado in _IDENTIFICADORES.finditer(texto):
        nome = achado.group(1) or achado.group(2) or ""
        if len(nome) > LIMITE_IDENTIFICADOR and nome not in longos:
            longos.append(nome)
    base = (
        f"O Oracle do MV aceita nomes de coluna, apelido e tabela com até "
        f"{LIMITE_IDENTIFICADOR} caracteres (ORA-00972)."
    )
    if not longos:
        return base + " Encurte o nome que passou do limite e teste de novo."
    lista = ", ".join(f"{nome} ({len(nome)})" for nome in longos)
    return f"{base} Encurte: {lista}."
