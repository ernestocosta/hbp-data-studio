"""Filtros do painel em níveis (estilo Power BI) com barra de filtros para quem
visualiza (estilo weKnow).

Configuração gravada só no PostgreSQL da ferramenta, em dashboards.layout.filtros:

    {
      "versao": 1,
      "permitir_extras": false,          # "+" do visualizador (desligado por padrão)
      "barra": ["periodo", "f2"],        # ordem dos chips na barra do topo
      "itens": [{
        "id": "periodo",
        "nivel": "painel" | "pagina" | "visual",
        "secao": "Geral",                # só nível "pagina"
        "tile_id": "abc",                # só nível "visual"
        "dataset": "12" | null,          # null = campo de mesmo nome em cada fonte
        "campo": "DT_REALIZACAO",
        "rotulo": "Data de realização",  # opcional (padrão: rótulo do metadado)
        "tipo": "lista" | "avancado" | "data" | "topn",
        "visivel": true,                 # false = filtro oculto (regra fixa)
        "travado": false,                # visível, mas o visualizador não muda
        "padrao": {...}                  # valor com que o painel abre
      }]
    }

Nada daqui vira texto de SQL: cada item vira filtros de runtime ({field, operator,
value}) com operadores de uma lista fechada, que o sql_agregado transforma em WHERE com
bind (o campo é validado contra os campos do metadado). O que o visualizador escolhe
("escolhas", "extras", filtro cruzado) vale só para a consulta: nunca é gravado.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any

from app.services.sql_agregado import (
    AGREGACOES_TOP,
    DIRECOES_TOP,
    MAX_TOP,
    intervalo_relativo,
    validar_periodo_relativo,
)
from app.services.tipos_campo import eh_data

VERSAO = 1
NIVEIS = ("painel", "pagina", "visual")
TIPOS = ("lista", "avancado", "data", "topn")
# Filtro avançado: "contém", "começa com", "é", "não é", "está vazio", "não está vazio",
# "maior/menor que" (número e data). Lista fechada.
OPERADORES_AVANCADOS = (
    "contains",
    "starts_with",
    "eq",
    "ne",
    "is_empty",
    "not_empty",
    "gt",
    "lt",
    "gte",
    "lte",
)
OPERADORES_SEM_VALOR = ("is_empty", "not_empty")
MODOS_DATA = ("nenhum", "relativo", "absoluto")
TIPOS_EXTRAS = ("lista", "avancado", "data")
MAX_ITENS = 100
MAX_EXTRAS = 20
MAX_VALORES_LISTA = 1000
MAX_TEXTO = 200
_ID = re.compile(r"[A-Za-z0-9_.:-]{1,64}")
_CAMPO = re.compile(r"[A-Za-z_][A-Za-z0-9_$#]{0,127}")
_SECAO_MAX = 120
# "Aplicar a" dos filtros de painel/página e "Editar interações" (estilo Power BI).
ALVOS = ("todos", "selecionados")
MAX_VISUAIS = 200

_NOMES_UNIDADE = {
    "day": ("dia", "dias"),
    "week": ("semana", "semanas"),
    "month": ("mês", "meses"),
    "quarter": ("trimestre", "trimestres"),
    "year": ("ano", "anos"),
}


class FiltroInvalido(ValueError):
    """Configuração ou valor de filtro fora da lista fechada."""


# ---------------------------------------------------------------------------
# Normalização / validação (lista fechada de tudo)


def _escalar(valor: Any) -> Any:
    if valor is None or isinstance(valor, bool):
        return valor
    if isinstance(valor, int):
        return valor
    if isinstance(valor, float):
        if valor != valor or valor in (float("inf"), float("-inf")):
            raise FiltroInvalido("Número inválido no filtro.")
        return valor
    if isinstance(valor, str):
        if len(valor) > MAX_TEXTO:
            raise FiltroInvalido(f"Valor de filtro com mais de {MAX_TEXTO} caracteres.")
        return valor
    raise FiltroInvalido("Valor de filtro deve ser texto, número, Sim/Não ou vazio.")


def _data_iso(valor: Any) -> str | None:
    if valor in (None, ""):
        return None
    try:
        return date.fromisoformat(str(valor)[:10]).isoformat()
    except ValueError as exc:
        raise FiltroInvalido(f"Data inválida no filtro: {valor!r}.") from exc


def _texto(valor: Any, maximo: int) -> str:
    texto = str(valor or "").strip()
    return texto[:maximo]


def normalizar_valor(tipo: str, bruto: Any) -> dict[str, Any]:
    """Valor de um filtro (padrão do editor ou escolha do visualizador) no formato do tipo."""
    bruto = bruto if isinstance(bruto, dict) else {}
    if tipo == "lista":
        valores = bruto.get("valores") or []
        if not isinstance(valores, list):
            raise FiltroInvalido("A lista de valores do filtro deve ser uma lista.")
        if len(valores) > MAX_VALORES_LISTA:
            raise FiltroInvalido(f"Escolha no máximo {MAX_VALORES_LISTA} valores.")
        unicos: list[Any] = []
        for item in valores:
            item = _escalar(item)
            if item not in unicos:
                unicos.append(item)
        excluir = bruto.get("excluir", False)
        if not isinstance(excluir, bool):
            raise FiltroInvalido("'excluir' deve ser verdadeiro ou falso.")
        return {"valores": unicos, "excluir": excluir}
    if tipo == "avancado":
        operador = bruto.get("operador") or "contains"
        if operador not in OPERADORES_AVANCADOS:
            raise FiltroInvalido(f"Operador de filtro inválido: {operador!r}.")
        valor = None if operador in OPERADORES_SEM_VALOR else _escalar(bruto.get("valor"))
        return {"operador": operador, "valor": valor}
    if tipo == "data":
        modo = bruto.get("modo") or "nenhum"
        if modo not in MODOS_DATA:
            raise FiltroInvalido(f"Modo de data inválido: {modo!r}.")
        if modo == "relativo":
            try:
                n, unidade, incluir = validar_periodo_relativo(bruto.get("relativo"))
            except ValueError as exc:
                raise FiltroInvalido(str(exc)) from exc
            return {"modo": "relativo", "relativo": {"n": n, "unidade": unidade, "incluir_atual": incluir}}
        if modo == "absoluto":
            de, ate = _data_iso(bruto.get("de")), _data_iso(bruto.get("ate"))
            if de and ate and de > ate:
                raise FiltroInvalido("A data inicial do filtro é depois da final.")
            return {"modo": "absoluto", "de": de, "ate": ate}
        return {"modo": "nenhum"}
    if tipo == "topn":
        n = bruto.get("n", 10)
        if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= MAX_TOP:
            raise FiltroInvalido(f"Top N deve ser um inteiro de 1 a {MAX_TOP}.")
        direcao = bruto.get("direcao") or "top"
        if direcao not in DIRECOES_TOP:
            raise FiltroInvalido("Top N: direção deve ser 'top' ou 'bottom'.")
        agregacao = bruto.get("agregacao") or "count"
        if agregacao not in AGREGACOES_TOP:
            raise FiltroInvalido(f"Top N: agregação inválida: {agregacao!r}.")
        por = str(bruto.get("por") or "*")
        if por != "*" and not _CAMPO.fullmatch(por):
            raise FiltroInvalido("Top N: campo do valor inválido.")
        return {"n": n, "direcao": direcao, "por": por, "agregacao": "count" if por == "*" else agregacao}
    raise FiltroInvalido(f"Tipo de filtro inválido: {tipo!r}.")


def _lista_tiles(bruto: Any) -> list[str]:
    """Ids de cards (visuais) de uma lista vinda do Studio: texto, sem repetir, limitado."""
    if not isinstance(bruto, list):
        return []
    tiles: list[str] = []
    for valor in bruto[:MAX_VISUAIS]:
        tile_id = str(valor or "") if isinstance(valor, (str, int)) else ""
        if tile_id and len(tile_id) <= 80 and tile_id not in tiles:
            tiles.append(tile_id)
    return tiles


def _alvo_do_item(item: dict[str, Any], bruto: dict[str, Any]) -> None:
    """"Aplicar a" (estilo Power BI) dos filtros de painel/página: "todos" (padrão, inclui
    visuais novos; "ignorar" = visuais que desmarcaram o filtro) ou "selecionados"
    (só os visuais em "visuais"). Só grava as chaves quando fogem do padrão."""
    alvo = bruto.get("alvo") or "todos"
    if alvo not in ALVOS:
        raise FiltroInvalido(f"Alvo de filtro inválido: {alvo!r}.")
    if alvo == "selecionados":
        item["alvo"] = "selecionados"
        item["visuais"] = _lista_tiles(bruto.get("visuais"))
        return
    ignorar = _lista_tiles(bruto.get("ignorar"))
    if ignorar:
        item["ignorar"] = ignorar


def normalizar_interacoes(bruto: Any) -> dict[str, list[str]]:
    """"Editar interações": {card de origem do filtro cruzado: [cards que NÃO filtra]}.
    Ausente = o filtro cruzado filtra todos (comportamento de antes)."""
    if not isinstance(bruto, dict):
        return {}
    interacoes: dict[str, list[str]] = {}
    for origem, destinos in list(bruto.items())[:MAX_VISUAIS]:
        origem = str(origem or "")
        lista = _lista_tiles(destinos)
        if origem and len(origem) <= 80 and lista:
            interacoes[origem] = lista
    return interacoes


def normalizar_item(bruto: Any) -> dict[str, Any]:
    if not isinstance(bruto, dict):
        raise FiltroInvalido("Cada filtro deve ser um objeto.")
    ident = str(bruto.get("id") or "")
    if not _ID.fullmatch(ident):
        raise FiltroInvalido("Filtro com id inválido.")
    nivel = bruto.get("nivel")
    if nivel not in NIVEIS:
        raise FiltroInvalido(f"Nível de filtro inválido: {nivel!r}.")
    tipo = bruto.get("tipo")
    if tipo not in TIPOS:
        raise FiltroInvalido(f"Tipo de filtro inválido: {tipo!r}.")
    campo = str(bruto.get("campo") or "")
    # Campo vazio só no filtro de data "de parâmetro" (painéis antigos sem campo de data:
    # o período só alimenta :DT_INICIO/:DT_FIM das fontes).
    if campo and not _CAMPO.fullmatch(campo):
        raise FiltroInvalido(f"Campo de filtro inválido: {campo!r}.")
    if not campo and not (tipo == "data" and nivel == "painel"):
        raise FiltroInvalido("Filtro sem campo.")
    dataset = bruto.get("dataset")
    dataset = None if dataset in (None, "") else str(dataset)
    if dataset is not None and not dataset.isdigit():
        raise FiltroInvalido("Metadado do filtro inválido.")
    item: dict[str, Any] = {
        "id": ident,
        "nivel": nivel,
        "dataset": dataset,
        "campo": campo,
        "tipo": tipo,
        "visivel": bool(bruto.get("visivel", True)),
        "travado": bool(bruto.get("travado", False)),
        "padrao": normalizar_valor(tipo, bruto.get("padrao")),
    }
    rotulo = _texto(bruto.get("rotulo"), 120)
    if rotulo:
        item["rotulo"] = rotulo
    if nivel == "pagina":
        item["secao"] = _texto(bruto.get("secao"), _SECAO_MAX) or "Geral"
    if nivel != "visual":
        _alvo_do_item(item, bruto)
    if nivel == "visual":
        tile_id = str(bruto.get("tile_id") or "")
        if not tile_id or len(tile_id) > 80:
            raise FiltroInvalido("Filtro de visual sem card.")
        item["tile_id"] = tile_id
    if tipo == "topn":
        # Top N nunca é escolhido pelo visualizador (ranking depende da medida).
        item["travado"] = True if item["visivel"] else item["travado"]
    return item


def normalizar_config(bruto: Any) -> dict[str, Any]:
    """layout.filtros vindo do Studio -> formato canônico. Levanta FiltroInvalido."""
    if bruto is None:
        return config_vazia()
    if not isinstance(bruto, dict):
        raise FiltroInvalido("layout.filtros deve ser um objeto.")
    itens_brutos = bruto.get("itens") or []
    if not isinstance(itens_brutos, list) or len(itens_brutos) > MAX_ITENS:
        raise FiltroInvalido(f"O painel aceita no máximo {MAX_ITENS} filtros.")
    itens: list[dict[str, Any]] = []
    vistos: set[str] = set()
    for bruto_item in itens_brutos:
        item = normalizar_item(bruto_item)
        if item["id"] in vistos:
            raise FiltroInvalido(f"Filtro repetido: {item['id']}.")
        vistos.add(item["id"])
        itens.append(item)
    barra_bruta = bruto.get("barra") or []
    barra = [str(i) for i in barra_bruta if isinstance(i, str) and i in vistos] if isinstance(barra_bruta, list) else []
    barra = list(dict.fromkeys(barra))
    permitir = bruto.get("permitir_extras", False)
    config: dict[str, Any] = {"versao": VERSAO, "permitir_extras": bool(permitir), "barra": barra, "itens": itens}
    interacoes = normalizar_interacoes(bruto.get("interacoes"))
    if interacoes:
        config["interacoes"] = interacoes
    return config


def config_vazia() -> dict[str, Any]:
    return {"versao": VERSAO, "permitir_extras": False, "barra": [], "itens": []}


# ---------------------------------------------------------------------------
# Painéis antigos ("Filtro do painel" + filtro do card) -> modelo novo


def config_legada(layout: dict[str, Any] | None, filters: list[Any] | None) -> dict[str, Any]:
    """Mesma regra da migração (alembic) para painel ainda sem layout.filtros:
    - período (layout.periodo + dt_inicio/dt_fim) -> filtro de data em todas as páginas,
      visível na barra (era o que quem visualiza já podia trocar);
    - filtros de campo do painel -> todas as páginas, ocultos (valiam sempre e ninguém via);
    - "Filtro deste card" -> filtros deste visual, ocultos."""
    layout = layout if isinstance(layout, dict) else {}
    itens: list[dict[str, Any]] = []
    barra: list[str] = []
    periodo = layout.get("periodo") if isinstance(layout.get("periodo"), dict) else {}
    alvo = periodo.get("campo") if isinstance(periodo.get("campo"), dict) else None
    relativo = periodo.get("relativo") if isinstance(periodo.get("relativo"), dict) else None
    de = ate = None
    campo_filtros: list[dict[str, Any]] = []
    for item in filters or []:
        if not isinstance(item, dict):
            continue
        field = str(item.get("field") or "")
        if field == "dt_inicio" and item.get("value"):
            de = str(item["value"])[:10]
        elif field == "dt_fim" and item.get("value"):
            ate = str(item["value"])[:10]
        elif field and item.get("value") not in (None, ""):
            campo_filtros.append(item)
    padrao: dict[str, Any] = {"modo": "nenhum"}
    if relativo:
        try:
            n, unidade, incluir = validar_periodo_relativo(relativo)
            padrao = {"modo": "relativo", "relativo": {"n": n, "unidade": unidade, "incluir_atual": incluir}}
        except ValueError:
            padrao = {"modo": "nenhum"}
    elif de or ate:
        padrao = {"modo": "absoluto", "de": de, "ate": ate}
    campo_data = str(alvo.get("campo") or "") if alvo else ""
    if campo_data and not _CAMPO.fullmatch(campo_data):
        campo_data = ""
    if campo_data or padrao["modo"] != "nenhum":
        dataset = str(alvo.get("dataset")) if alvo and alvo.get("dataset") not in (None, "") else None
        itens.append(
            {
                "id": "periodo",
                "nivel": "painel",
                "dataset": dataset if dataset and dataset.isdigit() else None,
                "campo": campo_data,
                "tipo": "data",
                "visivel": bool(campo_data),
                "travado": False,
                "padrao": padrao,
            }
        )
        if campo_data:
            barra.append("periodo")
    for indice, item in enumerate(campo_filtros):
        convertido = _filtro_legado(f"painel_{indice}", "painel", item)
        if convertido:
            itens.append(convertido)
    for tile in layout.get("items") or []:
        if not isinstance(tile, dict):
            continue
        tile_id = str(tile.get("id") or tile.get("indicatorId") or "")
        for indice, item in enumerate(tile.get("filters") or []):
            if not isinstance(item, dict) or not item.get("field") or item.get("value") in (None, ""):
                continue
            convertido = _filtro_legado(f"card_{indice}_{tile_id}"[:64], "visual", item, tile_id)
            if convertido:
                itens.append(convertido)
    try:
        return normalizar_config({"versao": VERSAO, "permitir_extras": False, "barra": barra, "itens": itens})
    except FiltroInvalido:
        # Painel antigo com algo inválido: descarta só os itens inválidos.
        validos = []
        for item in itens:
            try:
                validos.append(normalizar_item(item))
            except FiltroInvalido:
                continue
        return {"versao": VERSAO, "permitir_extras": False, "barra": [b for b in barra if any(i["id"] == b for i in validos)], "itens": validos}


def _filtro_legado(ident: str, nivel: str, item: dict[str, Any], tile_id: str | None = None) -> dict[str, Any] | None:
    campo = str(item.get("field") or "")
    if not _CAMPO.fullmatch(campo):
        return None
    operador = item.get("operator") or "eq"
    valor = item.get("value")
    if operador == "in":
        tipo, padrao = "lista", {"valores": valor if isinstance(valor, list) else [valor], "excluir": False}
    elif operador in ("eq", "ne", "gte", "lte", "contains"):
        tipo, padrao = "avancado", {"operador": operador, "valor": valor}
    else:
        return None
    convertido: dict[str, Any] = {
        "id": re.sub(r"[^A-Za-z0-9_.:-]", "_", ident)[:64],
        "nivel": nivel,
        "dataset": None,
        "campo": campo,
        "tipo": tipo,
        "visivel": False,
        "travado": True,
        "padrao": padrao,
    }
    if tile_id:
        convertido["tile_id"] = tile_id
    return convertido


def config_do_painel(layout: Any, filters: Any) -> dict[str, Any]:
    """layout.filtros normalizado; painel antigo (sem filtros) é convertido na hora."""
    layout = layout if isinstance(layout, dict) else {}
    bruto = layout.get("filtros")
    if isinstance(bruto, dict):
        try:
            return normalizar_config(bruto)
        except FiltroInvalido:
            pass
    return config_legada(layout, filters if isinstance(filters, list) else [])


def config_sem_ocultos(config: dict[str, Any]) -> dict[str, Any]:
    """O que pode chegar no navegador de quem só visualiza: nada dos filtros ocultos."""
    itens = [item for item in config.get("itens", []) if item.get("visivel")]
    ids = {item["id"] for item in itens}
    return {**config, "itens": itens, "barra": [b for b in config.get("barra", []) if b in ids]}


# ---------------------------------------------------------------------------
# Resolução: item + valor -> filtros de runtime de um card


def campo_no_dataset(
    item_dataset: str | None, campo: str, dataset: Any, modelo: Any, exigir_data: bool = False
) -> str | None:
    """Campo desta fonte que o filtro filtra: o próprio (mesma fonte), o ligado a ele na
    visão Modelo ou um campo de mesmo nome. None quando o filtro não vale para a fonte."""
    if not campo or dataset is None:
        return None
    campos = {c.key.lower(): c for c in dataset.fields}
    destino = str(dataset.id)
    candidato: str | None = campo if item_dataset in (None, destino) else None
    relacoes = modelo.get("relacoes") if isinstance(modelo, dict) else None
    if candidato is None and isinstance(relacoes, list):
        for relacao in relacoes:
            if not isinstance(relacao, dict):
                continue
            o, d = relacao.get("origem") or {}, relacao.get("destino") or {}
            if str(o.get("dataset")) == item_dataset and o.get("campo") == campo and str(d.get("dataset")) == destino:
                candidato = d.get("campo")
                break
            if str(d.get("dataset")) == item_dataset and d.get("campo") == campo and str(o.get("dataset")) == destino:
                candidato = o.get("campo")
                break
    if candidato is None:
        candidato = campo
    definicao = campos.get(str(candidato or "").lower())
    if definicao is None or definicao.is_filterable is False:
        return None
    if exigir_data and not eh_data(definicao):
        return None
    return definicao.key


def filtros_do_valor(tipo: str, valor: dict[str, Any], campo: str) -> list[dict[str, Any]]:
    """Valor (já normalizado) -> filtros de runtime. "Todos"/vazio -> nenhum filtro."""
    if tipo == "lista":
        valores = valor.get("valores") or []
        if not valores:
            return []
        return [{"field": campo, "operator": "not_in" if valor.get("excluir") else "in", "value": list(valores)}]
    if tipo == "avancado":
        operador = valor.get("operador")
        if operador in OPERADORES_SEM_VALOR:
            return [{"field": campo, "operator": operador, "value": None}]
        if valor.get("valor") in (None, ""):
            return []
        return [{"field": campo, "operator": operador, "value": valor["valor"]}]
    if tipo == "data":
        if valor.get("modo") == "relativo":
            return [{"field": campo, "operator": "relative", "value": valor["relativo"]}]
        if valor.get("modo") == "absoluto":
            filtros = []
            if valor.get("de"):
                filtros.append({"field": campo, "operator": "gte", "value": valor["de"]})
            if valor.get("ate"):
                filtros.append({"field": campo, "operator": "lte", "value": valor["ate"]})
            return filtros
        return []
    if tipo == "topn":
        return [{"field": campo, "operator": "top", "value": dict(valor)}]
    return []


def parametros_do_valor_data(valor: dict[str, Any], hoje: date | None = None) -> dict[str, Any]:
    """dt_inicio/dt_fim para fontes com os binds :DT_INICIO/:DT_FIM."""
    if valor.get("modo") == "relativo":
        inicio, fim = intervalo_relativo(valor["relativo"], hoje or date.today())
        return {"dt_inicio": inicio.isoformat(), "dt_fim": (fim - timedelta(days=1)).isoformat()}
    if valor.get("modo") == "absoluto":
        pares = (("dt_inicio", valor.get("de")), ("dt_fim", valor.get("ate")))
        return {chave: v for chave, v in pares if v}
    return {}


def _data_br(valor: Any) -> str:
    try:
        return date.fromisoformat(str(valor)[:10]).strftime("%d/%m/%Y")
    except ValueError:
        return str(valor)


_OPERADORES_TEXTO = {
    "eq": "{v}", "ne": "diferente de {v}", "in": "{v}", "not_in": "exceto {v}", "gte": "a partir de {v}",
    "lte": "até {v}", "gt": "maior que {v}", "lt": "menor que {v}", "contains": "contém “{v}”",
    "starts_with": "começa com “{v}”", "is_empty": "vazio", "not_empty": "preenchido",
}


def _valor_br(valor: Any) -> str:
    if isinstance(valor, bool):
        return "Sim" if valor else "Não"
    if isinstance(valor, (list, tuple)):
        itens = [_valor_br(item) for item in valor]
        return ", ".join(itens[:6]) + (f" e mais {len(itens) - 6}" if len(itens) > 6 else "")
    texto = str(valor)
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}([T ].*)?", texto):
        return _data_br(texto)
    return texto


def descrever_filtros(filtros: list[dict[str, Any]], dataset: Any, *, pular_datas: bool = False) -> list[str]:
    """Filtros {field, operator, value} em texto para quem lê o relatório: "Especialidade: CIRURGIA GERAL",
    "Respondido pela equipe: exceto Outro médico". Rótulo do campo vem da fonte; data relativa vira
    "Últimos 3 meses". pular_datas: o período já aparece à parte (periodo_aplicado)."""
    campos = {campo.key.lower(): campo for campo in getattr(dataset, "fields", None) or []}
    saida: list[str] = []
    for filtro in filtros:
        chave = str(filtro.get("field") or "")
        campo = campos.get(chave.lower())
        rotulo = campo.label if campo is not None else chave
        operador = filtro.get("operator") or "eq"
        valor = filtro.get("value")
        eh_data = campo is not None and (str(getattr(campo, "data_type", "")) in ("date", "datetime") or str(getattr(campo, "tipo", "") or "").startswith("data"))
        if pular_datas and (eh_data or operador == "relative"):
            continue
        if operador == "relative":
            texto = descrever_data({"modo": "relativo", "relativo": valor}) if isinstance(valor, dict) else None
        elif operador == "top":
            n = valor.get("n") if isinstance(valor, dict) else valor
            texto = f"Top {n}"
        else:
            texto = _OPERADORES_TEXTO.get(operador, "{v}").format(v=_valor_br(valor))
        if texto:
            saida.append(f"{rotulo}: {texto}")
    return saida


def descrever_data(valor: dict[str, Any] | None) -> str | None:
    """"Últimos 6 meses (com o atual)", "01/04/2026 – 23/10/2026", "Este ano"…"""
    if not valor:
        return None
    if valor.get("modo") == "relativo":
        n, unidade, incluir = validar_periodo_relativo(valor["relativo"])
        singular, plural = _NOMES_UNIDADE[unidade]
        feminino = unidade == "week"
        if n == 1 and incluir:
            return "Hoje" if unidade == "day" else ("Esta " if feminino else "Este ") + singular
        if n == 1:
            return "Ontem" if unidade == "day" else singular.capitalize() + (" passada" if feminino else " passado")
        return f"Últimos {n} {plural}" + (" (com o atual)" if incluir else "")
    if valor.get("modo") == "absoluto":
        de, ate = valor.get("de"), valor.get("ate")
        if de and ate:
            return f"{_data_br(de)} – {_data_br(ate)}"
        if de:
            return f"Desde {_data_br(de)}"
        if ate:
            return f"Até {_data_br(ate)}"
    return None


def aplica_ao_tile(item: dict[str, Any], tile_id: str) -> bool:
    """O filtro vale para este card? (nível + "Aplicar a"; não olha seção nem campo)."""
    if item["nivel"] == "visual":
        return item.get("tile_id") == tile_id
    if item.get("alvo") == "selecionados":
        return tile_id in (item.get("visuais") or [])
    return tile_id not in (item.get("ignorar") or [])


def filtra_no_cruzado(config: dict[str, Any], origem: str, destino: str) -> bool:
    """O filtro cruzado que sai do card `origem` filtra o card `destino`? (padrão: sim)."""
    interacoes = config.get("interacoes") or {}
    return destino not in (interacoes.get(origem) or [])


def itens_do_tile(config: dict[str, Any], tile_id: str, secao: str) -> list[dict[str, Any]]:
    secao = secao or "Geral"
    return [
        item
        for item in config.get("itens", [])
        if (
            item["nivel"] == "painel"
            or (item["nivel"] == "pagina" and item.get("secao", "Geral") == secao)
            or (item["nivel"] == "visual" and item.get("tile_id") == tile_id)
        )
        and aplica_ao_tile(item, tile_id)
    ]


def ignorados_do_tile(
    config: dict[str, Any], tile_id: str, secao: str, *, dataset: Any = None, modelo: Any = None
) -> list[dict[str, Any]]:
    """Filtros de painel/página que valeriam para o card mas ele ignora ("Aplicar a" ou
    "Filtros do painel que afetam este visual") — o card mostra "Ignora: …". Com a fonte,
    só conta o filtro cujo campo existe nela (senão ele já não se aplicaria)."""
    secao = secao or "Geral"
    resultado = []
    for item in config.get("itens", []):
        if item["nivel"] == "visual" or (item["nivel"] == "pagina" and item.get("secao", "Geral") != secao):
            continue
        if aplica_ao_tile(item, tile_id):
            continue
        if dataset is not None and item["campo"]:
            if campo_no_dataset(item["dataset"], item["campo"], dataset, modelo, exigir_data=item["tipo"] == "data") is None:
                continue
        resultado.append(item)
    return resultado


def normalizar_escolhas(config: dict[str, Any], escolhas: Any) -> dict[str, dict[str, Any]]:
    """Escolhas do visualizador: só de filtros visíveis e não travados; o resto é
    ignorado (nunca troca campo, nunca mexe em oculto)."""
    if not isinstance(escolhas, dict):
        return {}
    por_id = {item["id"]: item for item in config.get("itens", [])}
    resultado: dict[str, dict[str, Any]] = {}
    for ident, valor in list(escolhas.items())[:MAX_ITENS]:
        item = por_id.get(str(ident))
        if item is None or not item["visivel"] or item["travado"] or item["tipo"] == "topn":
            continue
        resultado[item["id"]] = normalizar_valor(item["tipo"], valor)
    return resultado


def normalizar_extras(config: dict[str, Any], extras: Any, datasets_permitidos: set[str]) -> list[dict[str, Any]]:
    """Filtros que o visualizador acrescentou pelo "+": só com a opção ligada no painel,
    só em campos das fontes do painel. Nunca gravados."""
    if not config.get("permitir_extras") or not isinstance(extras, list):
        return []
    resultado = []
    for indice, bruto in enumerate(extras[:MAX_EXTRAS]):
        if not isinstance(bruto, dict) or bruto.get("tipo") not in TIPOS_EXTRAS:
            continue
        dataset = str(bruto.get("dataset") or "")
        if dataset not in datasets_permitidos:
            continue
        item = normalizar_item(
            {
                "id": f"extra_{indice}",
                "nivel": "painel",
                "dataset": dataset,
                "campo": bruto.get("campo"),
                "tipo": bruto["tipo"],
                "visivel": True,
                "travado": False,
                "padrao": bruto.get("valor"),
            }
        )
        resultado.append(item)
    return resultado


def normalizar_cruzado(bruto: Any) -> dict[str, Any] | None:
    if not isinstance(bruto, dict):
        return None
    campo = str(bruto.get("campo") or "")
    tile_id = str(bruto.get("tile_id") or "")
    dataset = str(bruto.get("dataset") or "")
    if not _CAMPO.fullmatch(campo) or not tile_id or len(tile_id) > 80 or not dataset.isdigit():
        return None
    valor = _escalar(bruto.get("valor"))
    if valor is None:
        return None
    granularidade = bruto.get("granularidade")
    if granularidade not in (None, "year", "quarter", "month", "week", "day", "hour"):
        return None
    resultado = {"tile_id": tile_id, "dataset": dataset, "campo": campo, "valor": valor, "granularidade": granularidade}
    # Clique em "Outros" (gráfico com corte em N categorias): tudo o que NÃO é uma das exibidas.
    excluir = bruto.get("excluir")
    if isinstance(excluir, list) and excluir:
        lista = [item for item in (_escalar(v) for v in excluir[:200]) if item is not None]
        if lista:
            resultado["excluir"] = lista
            resultado["granularidade"] = None
    return resultado


def _intervalo_da_categoria(valor: Any, granularidade: str) -> tuple[str, str] | None:
    """Categoria de período clicada (início do período) -> [início, fim)."""
    try:
        inicio = datetime.fromisoformat(str(valor).replace(" ", "T")[:19])
    except ValueError:
        return None
    if granularidade == "hour":
        inicio = inicio.replace(minute=0, second=0, microsecond=0)
        fim = inicio + timedelta(hours=1)
    elif granularidade == "day":
        inicio = inicio.replace(hour=0, minute=0, second=0, microsecond=0)
        fim = inicio + timedelta(days=1)
    elif granularidade == "week":
        inicio = inicio.replace(hour=0, minute=0, second=0, microsecond=0)
        fim = inicio + timedelta(days=7)
    else:
        meses = {"month": 1, "quarter": 3, "year": 12}[granularidade]
        inicio = inicio.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        total = inicio.year * 12 + inicio.month - 1 + meses
        fim = datetime(total // 12, total % 12 + 1, 1)
    return inicio.isoformat(timespec="seconds"), fim.isoformat(timespec="seconds")


def resolver_tile(
    config: dict[str, Any],
    *,
    tile_id: str,
    secao: str,
    dataset: Any,
    modelo: Any,
    escolhas: dict[str, dict[str, Any]] | None = None,
    extras: list[dict[str, Any]] | None = None,
    cruzado: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    """Filtros de runtime de um card + texto do período aplicado (aviso no card).
    Itens cujo campo não existe na fonte do card não se aplicam a ele."""
    escolhas = escolhas or {}
    filtros: list[dict[str, Any]] = []
    periodo: str | None = None
    for item in [*itens_do_tile(config, tile_id, secao), *(extras or [])]:
        valor = escolhas.get(item["id"], item["padrao"])
        campo = campo_no_dataset(item["dataset"], item["campo"], dataset, modelo, exigir_data=item["tipo"] == "data")
        if campo is None:
            continue
        do_item = filtros_do_valor(item["tipo"], valor, campo)
        if do_item and item["tipo"] == "data" and periodo is None:
            periodo = descrever_data(valor)
        filtros.extend(do_item)
    if cruzado and cruzado["tile_id"] != tile_id and filtra_no_cruzado(config, cruzado["tile_id"], tile_id):
        campo = campo_no_dataset(cruzado["dataset"], cruzado["campo"], dataset, modelo)
        if campo is not None:
            if cruzado.get("excluir"):
                filtros.append({"field": campo, "operator": "not_in", "value": list(cruzado["excluir"])})
            elif cruzado.get("granularidade"):
                intervalo = _intervalo_da_categoria(cruzado["valor"], cruzado["granularidade"])
                if intervalo:
                    filtros.append({"field": campo, "operator": "gte", "value": intervalo[0]})
                    filtros.append({"field": campo, "operator": "lt", "value": intervalo[1]})
            else:
                filtros.append({"field": campo, "operator": "eq", "value": cruzado["valor"]})
    return filtros, periodo


def parametros_do_painel(config: dict[str, Any], escolhas: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    """Primeiro filtro de data de "todas as páginas" alimenta :DT_INICIO/:DT_FIM (como o
    período do painel fazia antes)."""
    escolhas = escolhas or {}
    for item in config.get("itens", []):
        if item["nivel"] == "painel" and item["tipo"] == "data":
            return parametros_do_valor_data(escolhas.get(item["id"], item["padrao"]))
    return {}


def parametros_do_tile(
    config: dict[str, Any], tile_id: str, escolhas: dict[str, dict[str, Any]] | None = None
) -> dict[str, Any] | None:
    """:DT_INICIO/:DT_FIM deste card: o primeiro filtro de data de "todas as páginas" que
    vale para ele (cada filtro de data tem seu alvo). None = nenhum filtro de data de
    painel vale para o card; quem chama usa parametros_do_painel (fonte com bind de
    período não roda sem ele)."""
    escolhas = escolhas or {}
    for item in config.get("itens", []):
        if item["nivel"] == "painel" and item["tipo"] == "data" and aplica_ao_tile(item, tile_id):
            return parametros_do_valor_data(escolhas.get(item["id"], item["padrao"]))
    return None


def filtros_fixos_para_valores(
    config: dict[str, Any], *, excluir_id: str | None, secao: str | None, dataset: Any, modelo: Any
) -> list[dict[str, Any]]:
    """Filtros que a lista de valores de um chip respeita: os ocultos e os travados
    (regras fixas). Assim a lista nunca mostra o que uma regra oculta tira do painel."""
    filtros: list[dict[str, Any]] = []
    for item in config.get("itens", []):
        if item["id"] == excluir_id or item["nivel"] == "visual":
            continue
        if item["nivel"] == "pagina" and item.get("secao", "Geral") != (secao or "Geral"):
            continue
        if item["visivel"] and not item["travado"]:
            continue
        campo = campo_no_dataset(item["dataset"], item["campo"], dataset, modelo, exigir_data=item["tipo"] == "data")
        if campo is not None:
            filtros.extend(filtros_do_valor(item["tipo"], item["padrao"], campo))
    return filtros


def resumo_visivel(item: dict[str, Any], valor: dict[str, Any]) -> str:
    """Texto curto do chip: "Todos", "SUS", "SUS +2", "01/04/2026 – 23/10/2026"."""
    tipo = item["tipo"]
    if tipo == "lista":
        valores = valor.get("valores") or []
        if not valores:
            return "Todos"
        primeiro = "(Vazio)" if valores[0] in (None, "") else str(valores[0])
        texto = primeiro + (f" +{len(valores) - 1}" if len(valores) > 1 else "")
        return ("Exceto " + texto) if valor.get("excluir") else texto
    if tipo == "data":
        return descrever_data(valor) or "Todos"
    if tipo == "avancado":
        nomes = {
            "contains": "contém", "starts_with": "começa com", "eq": "é", "ne": "não é",
            "is_empty": "está vazio", "not_empty": "não está vazio", "gt": ">", "lt": "<",
            "gte": "≥", "lte": "≤",
        }
        operador = valor.get("operador")
        if operador in OPERADORES_SEM_VALOR:
            return nomes[operador]
        if valor.get("valor") in (None, ""):
            return "Todos"
        return f"{nomes.get(operador, operador)} {valor['valor']}"
    if tipo == "topn":
        return ("Top " if valor.get("direcao") == "top" else "Últimos ") + str(valor.get("n"))
    return ""
