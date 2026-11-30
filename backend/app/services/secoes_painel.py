"""Seções (abas) do painel — regras aplicadas no PATCH/POST de /studio/dashboards.

Não existe tabela de seções: tudo fica em dashboards.layout (JSON).

    layout.secoes = ["Geral", "Visão detalhada"]   # ordem das abas
    layout.items[].section = "Visão detalhada"     # seção de cada card (vínculo pelo nome)
    layout.filtros.itens[].secao                   # filtros de nível "pagina"

O Studio renomeia, duplica, reordena e exclui seções só no estado da tela e manda o
layout inteiro no "Salvar painel"; aqui o layout é conferido e arrumado antes de gravar
(as mesmas regras de frontend/src/features/studio/secoes.ts):

- layout.secoes: texto, sem vazio, até 120 caracteres, sem nome repetido (sem
  diferenciar maiúsculas) e com pelo menos uma seção;
- seção usada por um card e ausente da lista entra no fim (ex.: roteiros do
  studio-client que só mexem em layout.items);
- filtros de página de seção que não existe mais, filtros de visual de card que não
  existe mais e referências a cards removidos ("Aplicar a" e "Editar interações")
  saem da configuração.

Painel antigo, sem layout.secoes: continua sem a lista (a ordem das abas é a de antes:
"Geral" e depois as seções na ordem dos cards). Só com a lista presente "Geral" vira uma
seção comum, que pode ser renomeada ou excluída.

Excluir uma seção nunca apaga indicadores: só tira os cards (vínculos) do layout.
"""

from __future__ import annotations

from typing import Any

SECAO_PADRAO = "Geral"
SECAO_MAX = 120
MSG_MINIMO = "O painel precisa ter pelo menos uma seção."


class SecaoInvalida(ValueError):
    pass


def chave(nome: str) -> str:
    """Comparação de nomes sem diferenciar maiúsculas."""
    return nome.casefold()


def secao_do_item(item: Any) -> str:
    secao = item.get("section") if isinstance(item, dict) else None
    return secao.strip() if isinstance(secao, str) and secao.strip() else SECAO_PADRAO


def _validar_nome(bruto: Any) -> str:
    if not isinstance(bruto, str) or not bruto.strip():
        raise SecaoInvalida("Seção sem nome.")
    nome = bruto.strip()
    if len(nome) > SECAO_MAX:
        raise SecaoInvalida(f"O nome da seção aceita no máximo {SECAO_MAX} caracteres.")
    return nome


def secoes_derivadas(items: list[Any]) -> list[str]:
    """Painel antigo (sem layout.secoes): "Geral" e as seções na ordem dos cards."""
    secoes = [SECAO_PADRAO]
    for item in items:
        secao = secao_do_item(item)
        if secao not in secoes:
            secoes.append(secao)
    return secoes


def secoes_do_layout(layout: Any) -> list[str]:
    """Ordem das abas de um layout já gravado (lista explícita ou a derivada)."""
    layout = layout if isinstance(layout, dict) else {}
    items = layout.get("items") if isinstance(layout.get("items"), list) else []
    lista = layout.get("secoes")
    if isinstance(lista, list):
        secoes = [s.strip() for s in lista if isinstance(s, str) and s.strip()]
        for item in items:
            secao = secao_do_item(item)
            if secao not in secoes:
                secoes.append(secao)
        return secoes or [SECAO_PADRAO]
    return secoes_derivadas(items)


def _limpar_tiles(lista: Any, tiles: set[str]) -> list[str]:
    return [t for t in lista if t in tiles] if isinstance(lista, list) else []


def limpar_filtros(config: dict[str, Any], secoes: list[str], tiles: set[str]) -> dict[str, Any]:
    """Tira da configuração (já normalizada por filtros_painel) o que aponta para seção
    ou card que não existe mais."""
    existentes = set(secoes)
    itens: list[dict[str, Any]] = []
    for item in config.get("itens") or []:
        if item.get("nivel") == "pagina" and item.get("secao", SECAO_PADRAO) not in existentes:
            continue
        if item.get("nivel") == "visual" and item.get("tile_id") not in tiles:
            continue
        item = dict(item)
        if "ignorar" in item:
            ignorar = _limpar_tiles(item["ignorar"], tiles)
            if ignorar:
                item["ignorar"] = ignorar
            else:
                del item["ignorar"]
        if "visuais" in item:
            item["visuais"] = _limpar_tiles(item["visuais"], tiles)
        itens.append(item)
    ids = {item["id"] for item in itens}
    limpo = {**config, "itens": itens, "barra": [i for i in config.get("barra") or [] if i in ids]}
    interacoes = {
        origem: destinos
        for origem, bruto in (config.get("interacoes") or {}).items()
        if origem in tiles and (destinos := _limpar_tiles(bruto, tiles))
    }
    if interacoes:
        limpo["interacoes"] = interacoes
    else:
        limpo.pop("interacoes", None)
    return limpo


def normalizar_layout(layout: Any) -> Any:
    """Confere e arruma as seções de um layout vindo do Studio. Levanta SecaoInvalida."""
    if not isinstance(layout, dict):
        return layout
    items_brutos = layout.get("items")
    items = items_brutos if isinstance(items_brutos, list) else []
    for item in items:
        if isinstance(item, dict) and isinstance(item.get("section"), str) and item["section"].strip():
            _validar_nome(item["section"])

    novo = dict(layout)
    if "secoes" in layout:
        bruto = layout["secoes"]
        if not isinstance(bruto, list):
            raise SecaoInvalida("layout.secoes deve ser uma lista de nomes.")
        secoes: list[str] = []
        vistas: dict[str, str] = {}
        for valor in bruto:
            nome = _validar_nome(valor)
            if chave(nome) in vistas:
                raise SecaoInvalida(f'Já existe uma seção chamada "{vistas[chave(nome)]}".')
            vistas[chave(nome)] = nome
            secoes.append(nome)
        novos_items: list[Any] = []
        for item in items:
            if not isinstance(item, dict):
                novos_items.append(item)
                continue
            secao = secao_do_item(item)
            if secao not in secoes:
                if chave(secao) in vistas:
                    raise SecaoInvalida(
                        f'O card "{item.get("title") or item.get("id")}" está na seção "{secao}", '
                        f'que repete o nome de "{vistas[chave(secao)]}".'
                    )
                vistas[chave(secao)] = secao
                secoes.append(secao)
            novos_items.append({**item, "section": secao})
        if not secoes:
            raise SecaoInvalida(MSG_MINIMO)
        novo["secoes"] = secoes
        if isinstance(items_brutos, list):
            novo["items"] = novos_items
    else:
        secoes = secoes_derivadas(items)

    if isinstance(novo.get("filtros"), dict):
        tiles = {str(item["id"]) for item in items if isinstance(item, dict) and item.get("id") is not None}
        novo["filtros"] = limpar_filtros(novo["filtros"], secoes, tiles)
    return novo
