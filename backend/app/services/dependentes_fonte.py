"""Quem depende de uma fonte (metadado): indicadores, painéis e os campos que cada um usa.

Antes vivia só em app/api/routes/query_catalog.py (tela Consultas SQL). Agora também é
usado pela sincronização de campos (aviso de campo ausente no SQL que ainda está em uso),
nas duas rotas — por isso veio para cá. query_catalog.py reexporta os nomes antigos.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.indicator import Dashboard, Indicator


def strings_do_json(valor: Any) -> set[str]:
    """Todas as strings (chaves e valores) de um JSON, em minúsculas — usado pra
    descobrir quais colunas da fonte a definição de um indicador referencia, sem
    depender do formato exato de cada tipo de visual."""
    achados: set[str] = set()
    pilha: list[Any] = [valor]
    while pilha:
        atual = pilha.pop()
        if isinstance(atual, str):
            achados.add(atual.lower())
        elif isinstance(atual, dict):
            pilha.extend(atual.keys())
            pilha.extend(atual.values())
        elif isinstance(atual, (list, tuple)):
            pilha.extend(atual)
    return achados


def inteiro(valor: Any) -> int | None:
    if isinstance(valor, bool):
        return None
    if isinstance(valor, dict):
        valor = valor.get("id", valor.get("dataset_id"))
    try:
        return int(valor)
    except (TypeError, ValueError):
        return None


def indicadores_do_painel(dashboard: Dashboard) -> set[int]:
    """Indicadores usados nos visuais do painel. O Studio grava os visuais em
    layout["items"]; painéis antigos (e os criados direto pela API) usam
    dashboard.items. Lê os dois."""
    layout = dashboard.layout if isinstance(dashboard.layout, dict) else {}
    itens = [*(dashboard.items or []), *(layout.get("items") or [])]
    ids: set[int] = set()
    for item in itens:
        if isinstance(item, dict):
            indicador_id = inteiro(item.get("indicatorId"))
            if indicador_id is not None:
                ids.add(indicador_id)
    return ids


def fontes_do_painel(dashboard: Dashboard) -> set[int]:
    """Fontes ligadas direto ao painel na etapa de metadados (layout["metadados"],
    ids gravados como texto), mesmo que nenhum visual use a fonte ainda."""
    layout = dashboard.layout if isinstance(dashboard.layout, dict) else {}
    ids = {inteiro(valor) for valor in (layout.get("metadados") or [])}
    return {valor for valor in ids if valor is not None}


def paineis_dependentes(
    db: Session, dataset_id: int, indicator_ids: set[int]
) -> list[Dashboard]:
    """Painéis que dependem da fonte, cada um uma vez só:
    - por indicador: algum visual (layout.items ou items) usa indicador desta fonte;
    - direto: a fonte está nos metadados do painel (layout.metadados)."""
    return [
        dashboard
        for dashboard in db.scalars(select(Dashboard).order_by(Dashboard.name, Dashboard.id)).all()
        if (indicadores_do_painel(dashboard) & indicator_ids)
        or dataset_id in fontes_do_painel(dashboard)
    ]


def uso_dos_campos(
    db: Session, dataset_id: int, chaves: Iterable[str]
) -> dict[str, dict[str, list[str]]]:
    """Para cada campo: indicadores (blocos) da fonte que o referenciam e painéis onde ele
    aparece — num visual que o usa ou no layout/filtros do painel."""
    por_minuscula = {chave.lower(): chave for chave in chaves}
    if not por_minuscula:
        return {}
    uso: dict[str, dict[str, list[str]]] = {
        chave: {"indicadores": [], "paineis": []} for chave in por_minuscula.values()
    }
    indicadores = list(
        db.scalars(
            select(Indicator).where(Indicator.dataset_id == dataset_id).order_by(Indicator.name)
        ).all()
    )
    indicadores_por_campo: dict[str, set[int]] = {chave: set() for chave in uso}
    for indicador in indicadores:
        referencias = strings_do_json(indicador.definition) | strings_do_json(indicador.visualization)
        for minuscula, chave in por_minuscula.items():
            if minuscula in referencias:
                uso[chave]["indicadores"].append(indicador.name)
                indicadores_por_campo[chave].add(indicador.id)
    for painel in paineis_dependentes(db, dataset_id, {indicador.id for indicador in indicadores}):
        do_painel = indicadores_do_painel(painel)
        no_layout = strings_do_json(painel.layout) | strings_do_json(painel.filters)
        for minuscula, chave in por_minuscula.items():
            if do_painel & indicadores_por_campo[chave] or minuscula in no_layout:
                uso[chave]["paineis"].append(painel.name)
    return uso
