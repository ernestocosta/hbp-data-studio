from dataclasses import dataclass
from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.postgres.session import get_db
from app.models.indicator import Dashboard, Indicator, SemanticDataset
from app.schemas.indicator import (
    ConsultaPainelRequest,
    ConsultaVisualRequest,
    ExportarVisualRequest,
    PreviewRequest,
    PreviewResponse,
    PublicDashboardResponse,
    PublicDashboardTile,
    RuntimeFilter,
    ValoresPainelRequest,
    ValoresResponse,
)
from app.services import exportar_excel, filtros_painel, indicator_service, secoes_painel, tipos_campo
from app.services.sql_agregado import normalizar_limite_itens

router = APIRouter(prefix="/public", tags=["public"])
DbSession = Annotated[Session, Depends(get_db)]

UnidadeRelativa = Literal["day", "week", "month", "quarter", "year"]


def descrever_periodo(periodo: dict[str, Any] | None) -> str | None:
    """Compatibilidade: {"relativo"|"de"|"ate"} -> texto curto do período."""
    if not periodo:
        return None
    if periodo.get("relativo"):
        return filtros_painel.descrever_data({"modo": "relativo", "relativo": periodo["relativo"]})
    return filtros_painel.descrever_data({"modo": "absoluto", "de": periodo.get("de"), "ate": periodo.get("ate")})


def escolha_de_periodo(
    periodo_tipo: Literal["absoluto", "relativo", "nenhum"] | None = None,
    de: date | None = None,
    ate: date | None = None,
    n: int | None = Query(default=None, ge=1, le=1000),
    unidade: UnidadeRelativa | None = None,
    incluir_atual: bool = True,
) -> dict[str, Any] | None:
    """Período escolhido por quem só visualiza (links antigos com ?periodo_tipo=...).
    Vira a escolha do primeiro filtro de data visível de todas as páginas. Nunca gravado."""
    if periodo_tipo is None:
        return None
    if periodo_tipo == "relativo":
        if n is None or unidade is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Período relativo precisa de n e unidade.")
        return {"modo": "relativo", "relativo": {"n": n, "unidade": unidade, "incluir_atual": incluir_atual}}
    if periodo_tipo == "absoluto":
        return {"modo": "absoluto", "de": de.isoformat() if de else None, "ate": ate.isoformat() if ate else None}
    return {"modo": "nenhum"}


PeriodoEscolhido = Annotated[dict[str, Any] | None, Depends(escolha_de_periodo)]


# Planilha/tabela e gráfico com barra de rolagem mostram todas as linhas/categorias
# (como no weKnow); os outros visuais seguem com as 100 primeiras.
LIMITE_SEM_CORTE = 5000
LIMITE_PADRAO = 100
# Recarga periódica de um visual: nunca abaixo disto (ou do min_refresh_seconds da fonte).
RECARGA_MINIMA_S = 30


def limite_do_visual(visualization: dict[str, Any]) -> int:
    if visualization.get("type") in ("planilha", "table") or visualization.get("rolagem") is True or visualization.get("limite") == -1:
        return LIMITE_SEM_CORTE
    return LIMITE_PADRAO


def _ajustes_da_previa(visualization: dict[str, Any]) -> dict[str, Any]:
    """Mesma regra do Studio (pedeTotal / ordemDaMedida / limiteDoVisual): total geral
    para o "Outros", ordem da medida e o limite de itens do visual — corte no Oracle."""
    tipo = visualization.get("type")
    ordem = visualization.get("ordem")
    ajustes: dict[str, Any] = {}
    estilo_kpi = visualization.get("kpi")
    if tipo in ("bar", "donut") or (tipo == "kpi" and isinstance(estilo_kpi, dict) and estilo_kpi.get("mostrarTotal")):
        ajustes["incluir_total"] = True
    if tipo in ("bar", "line", "donut"):
        ajustes["ordem_medida"] = "desc" if tipo == "donut" or ordem == "maior" else "asc" if ordem == "menor" else "auto"
    try:
        ajustes["limite_itens"] = normalizar_limite_itens(visualization.get("limite"))
    except ValueError:
        pass
    return ajustes


def _visualizacao_do_item(item: dict[str, Any]) -> dict[str, Any]:
    """O Studio grava "visualization" como texto ("kpi", "bar"...) e os ajustes do card
    (meta, formato do numero, aparencia do KPI...) em "visualizationSettings". Junta os
    dois num dict so, que e o que o front do painel publicado le (PublicTileBody)."""
    bruto = item.get("visualization")
    if isinstance(bruto, dict):
        visualizacao: dict[str, Any] = dict(bruto)
    else:
        visualizacao = {"type": bruto if isinstance(bruto, str) and bruto else "kpi"}
    ajustes = item.get("visualizationSettings")
    if isinstance(ajustes, dict):
        visualizacao = {**ajustes, **visualizacao}
    return visualizacao


def _secao(item: dict[str, Any]) -> str:
    secao = item.get("section")
    return secao.strip()[:120] if isinstance(secao, str) and secao.strip() else "Geral"


def _itens_do_layout(dashboard: Dashboard) -> list[dict[str, Any]]:
    layout = dashboard.layout if isinstance(dashboard.layout, dict) else {}
    itens = [item for item in layout.get("items") or [] if isinstance(item, dict)]
    return sorted(itens, key=lambda item: item.get("order", 0))


def config_filtros(dashboard: Dashboard) -> dict[str, Any]:
    return filtros_painel.config_do_painel(dashboard.layout, dashboard.filters)


def _carregar_fontes(db: Session, ids: set[str]) -> dict[str, SemanticDataset]:
    fontes: dict[str, SemanticDataset] = {}
    for ident in ids:
        if ident.isdigit():
            fonte = db.get(SemanticDataset, int(ident))
            if fonte is not None:
                fontes[ident] = fonte
    return fontes


def fontes_do_painel(db: Session, dashboard: Dashboard) -> dict[str, SemanticDataset]:
    """Metadados do painel (layout.metadados) mais as fontes dos indicadores dos cards."""
    layout = dashboard.layout if isinstance(dashboard.layout, dict) else {}
    ids = {str(i) for i in layout.get("metadados") or [] if isinstance(i, (str, int))}
    for item in _itens_do_layout(dashboard):
        indicator_id = item.get("indicatorId")
        if isinstance(indicator_id, int):
            indicador = db.get(Indicator, indicator_id)
            if indicador is not None:
                ids.add(str(indicador.dataset_id))
    return _carregar_fontes(db, ids)


def _rotulo(item: dict[str, Any], fontes: dict[str, SemanticDataset]) -> str:
    if item.get("rotulo"):
        return str(item["rotulo"])
    candidatas = [fontes[item["dataset"]]] if item.get("dataset") in fontes else list(fontes.values())
    for fonte in candidatas:
        for campo in fonte.fields:
            if campo.key.lower() == str(item.get("campo")).lower():
                return campo.label
    return str(item.get("campo") or "Período")


def _tipo_campo(item: dict[str, Any], fontes: dict[str, SemanticDataset]) -> str | None:
    candidatas = [fontes[item["dataset"]]] if item.get("dataset") in fontes else list(fontes.values())
    for fonte in candidatas:
        for campo in fonte.fields:
            if campo.key.lower() == str(item.get("campo")).lower():
                return campo.tipo or tipos_campo_legado(campo.data_type)
    return None


def tipos_campo_legado(data_type: str | None) -> str | None:
    return {"date": "data", "datetime": "data_hora", "integer": "inteiro", "number": "decimal", "boolean": "booleano"}.get(
        data_type or "", "texto" if data_type else None
    )


def filtros_para_barra(
    config: dict[str, Any], escolhas: dict[str, dict[str, Any]], fontes: dict[str, SemanticDataset]
) -> list[dict[str, Any]]:
    """Só os filtros visíveis, na ordem da barra, com o valor em vigor. Os ocultos
    nunca saem do servidor."""
    visiveis = [item for item in config["itens"] if item["visivel"]]
    ordem = {ident: indice for indice, ident in enumerate(config.get("barra") or [])}
    visiveis.sort(key=lambda item: ordem.get(item["id"], len(ordem) + config["itens"].index(item)))
    resultado = []
    for item in visiveis:
        valor = escolhas.get(item["id"], item["padrao"])
        resultado.append(
            {
                "id": item["id"],
                "nivel": item["nivel"],
                "secao": item.get("secao"),
                "tile_id": item.get("tile_id"),
                "dataset": item.get("dataset"),
                "campo": item["campo"],
                "rotulo": _rotulo(item, fontes),
                "tipo": item["tipo"],
                "tipo_campo": _tipo_campo(item, fontes),
                "travado": item["travado"],
                "valor": valor,
                "padrao": item["padrao"],
                "resumo": filtros_painel.resumo_visivel(item, valor),
                # "Aplicar a": a dica do chip mostra em quais visuais ele vale.
                "alvo": item.get("alvo", "todos"),
                "visuais": item.get("visuais", []),
                "ignorar": item.get("ignorar", []),
            }
        )
    return resultado


def campos_para_extras(config: dict[str, Any], fontes: dict[str, SemanticDataset]) -> list[dict[str, Any]]:
    if not config.get("permitir_extras"):
        return []
    campos = []
    for ident, fonte in fontes.items():
        for campo in fonte.fields:
            if campo.is_filterable and campo.is_visible and not campo.formula:
                campos.append(
                    {
                        "dataset": ident,
                        "fonte": fonte.name,
                        "campo": campo.key,
                        "rotulo": campo.label,
                        "tipo_campo": campo.tipo or tipos_campo_legado(campo.data_type),
                    }
                )
    return campos


def _escolhas_com_periodo(config: dict[str, Any], escolhas: dict[str, Any], periodo: dict[str, Any] | None) -> dict[str, Any]:
    if not periodo:
        return escolhas
    for item in config["itens"]:
        if item["nivel"] == "painel" and item["tipo"] == "data" and item["visivel"] and not item["travado"]:
            return {item["id"]: periodo, **escolhas}
    return escolhas


def _campo_dimensao(indicator: Indicator, campo: str) -> bool:
    definicao = indicator.definition if isinstance(indicator.definition, dict) else {}
    return any(str(d).lower() == campo.lower() for d in definicao.get("dimensions") or [])


def _disposicao_publica(layout: dict[str, Any]) -> dict[str, Any] | None:
    """Página fixa (layout.disposicao.modo == "fixo"): o visualizador desenha a página no
    mesmo tamanho do editor e escala, com os cards nas mesmas posições (px) e camadas."""
    disposicao = layout.get("disposicao") if isinstance(layout.get("disposicao"), dict) else {}
    if disposicao.get("modo") != "fixo":
        return None

    def _medida(valor: Any, padrao: int) -> int:
        if isinstance(valor, (int, float)) and not isinstance(valor, bool) and valor > 0:
            return int(min(7680, max(320, round(valor))))
        return padrao

    return {
        "modo": "fixo",
        "largura": _medida(disposicao.get("largura"), 1920),
        "altura": _medida(disposicao.get("altura"), 1080),
        "telasPequenas": "empilhar" if disposicao.get("telasPequenas") == "empilhar" else "fixa",
    }


def _pagina_do_item(item: dict[str, Any]) -> dict[str, int] | None:
    """Posição livre do card na página fixa, em px (layout.items[].pagina)."""
    pagina = item.get("pagina")
    if not isinstance(pagina, dict):
        return None
    valores: dict[str, int] = {}
    for chave in ("x", "y", "w", "h"):
        valor = pagina.get(chave)
        if not isinstance(valor, (int, float)) or isinstance(valor, bool):
            return None
        valores[chave] = int(round(valor))
    if valores["w"] <= 0 or valores["h"] <= 0:
        return None
    return valores


def _posicao_das_abas(layout: dict[str, Any]) -> str:
    disposicao = layout.get("disposicao") if isinstance(layout.get("disposicao"), dict) else {}
    return "embaixo" if disposicao.get("abas") == "embaixo" else "topo"


@dataclass
class _ContextoPainel:
    """O que vale para todos os visuais de uma consulta ao painel (resolvido uma vez)."""

    config: dict[str, Any]
    escolhas: dict[str, Any]
    extras: list[dict[str, Any]]
    cruzado: dict[str, Any] | None
    parametros: dict[str, Any]
    modelo: Any
    fontes: dict[str, SemanticDataset]
    items: list[dict[str, Any]]


def _contexto_do_painel(
    db: Session,
    dashboard: Dashboard,
    escolha: dict[str, Any] | None,
    consulta: ConsultaPainelRequest,
) -> _ContextoPainel:
    config = config_filtros(dashboard)
    try:
        escolhas = filtros_painel.normalizar_escolhas(
            config, _escolhas_com_periodo(config, dict(consulta.escolhas), escolha)
        )
        fontes = fontes_do_painel(db, dashboard)
        extras = filtros_painel.normalizar_extras(config, consulta.extras, set(fontes))
        cruzado = filtros_painel.normalizar_cruzado(consulta.cruzado)
    except filtros_painel.FiltroInvalido as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    # dt_inicio/dt_fim das fontes com binds :DT_INICIO/:DT_FIM (como o período fazia).
    parametros = filtros_painel.parametros_do_painel(config, escolhas)
    layout = dashboard.layout if isinstance(dashboard.layout, dict) else {}
    items = _itens_do_layout(dashboard)

    # Filtro cruzado: só vale se a categoria clicada é do Eixo do card de origem.
    if cruzado is not None:
        origem = next((item for item in items if str(item.get("id") or item.get("indicatorId")) == cruzado["tile_id"]), None)
        indicador_origem = db.get(Indicator, origem["indicatorId"]) if origem and isinstance(origem.get("indicatorId"), int) else None
        if (
            indicador_origem is None
            or str(indicador_origem.dataset_id) != cruzado["dataset"]
            or not _campo_dimensao(indicador_origem, cruzado["campo"])
        ):
            cruzado = None
    return _ContextoPainel(config, escolhas, extras, cruzado, parametros, layout.get("modelo"), fontes, items)


def _dados_do_item(item: dict[str, Any]) -> dict[str, Any] | None:
    """Aba "Dados" do visual (carregamento, recarga, cache) — só o que o front usa."""
    dados = item.get("dados")
    if not isinstance(dados, dict):
        return None
    saida: dict[str, Any] = {}
    if dados.get("carregamento") in ("imediato", "visivel", "clique"):
        saida["carregamento"] = dados["carregamento"]
    for chave in ("recarga", "cache"):
        if isinstance(dados.get(chave), dict):
            saida[chave] = {k: v for k, v in dados[chave].items() if k in ("ligada", "ligado", "segundos", "minutos")}
    return saida or None


_PARTICULAS = {"DE", "DA", "DO", "DAS", "DOS", "E", "D", "DI", "DU"}


def abreviar_nome(nome: Any) -> Any:
    """'JOSE RICARDO DE SOUZA CARNEIRO' -> 'JOSE R. S. C.' (primeiro nome + iniciais, sem 'de/da/dos')."""
    if not isinstance(nome, str) or not nome.strip():
        return nome
    partes = nome.split()
    iniciais = [parte[0].upper() + "." for parte in partes[1:] if parte.upper().strip(".") not in _PARTICULAS and parte[0].isalpha()]
    return " ".join([partes[0], *iniciais])


def _coluna_de_nome_do_paciente(coluna: Any) -> bool:
    texto = f"{getattr(coluna, 'key', '')} {getattr(coluna, 'label', '')}".lower()
    return "paciente" in texto and getattr(coluna, "data_type", "string") in ("string", "text", None, "")


def anonimizar_nomes(preview: PreviewResponse) -> PreviewResponse:
    """Link sem permissão para dado sensível: colunas de nome do paciente saem abreviadas. Feito
    depois do cache (o cache guarda o dado do banco; a máscara vale para esta resposta)."""
    chaves = [coluna.key for coluna in preview.columns if _coluna_de_nome_do_paciente(coluna)]
    if not chaves:
        return preview
    linhas = [{**linha, **{chave: abreviar_nome(linha.get(chave)) for chave in chaves if chave in linha}} for linha in preview.rows]
    return preview.model_copy(update={"rows": linhas})


def _recarga_minima(dataset: SemanticDataset | None) -> int:
    valor = getattr(dataset, "min_refresh_seconds", None) if dataset is not None else None
    return max(RECARGA_MINIMA_S, int(valor)) if isinstance(valor, int) and not isinstance(valor, bool) else RECARGA_MINIMA_S


def _montar_tile(
    db: Session,
    ctx: _ContextoPainel,
    item: dict[str, Any],
    *,
    permitir_sensivel: bool,
    permitir_rascunho: bool,
    mensagem_indisponivel: str,
    com_dados: bool,
    perfil: str,
    forcar: bool = False,
) -> PublicDashboardTile:
    indicator_id = item.get("indicatorId")
    tile_id = str(item.get("id") or indicator_id)
    title = str(item.get("title") or "Indicador")
    visualization = _visualizacao_do_item(item)
    size = str(item.get("size") or "wide")
    secao = _secao(item)
    # x/y/w/h: coordenadas livres do grid do builder (ver DashboardComposer no
    # front) — quando presentes, o painel reproduz a mesma posicao/tamanho
    # exatos do painel editado, em vez de cair no layout de 3 tamanhos fixos.
    layout_coords: dict[str, Any] = {
        key: item.get(key)
        for key in ("x", "y", "w", "h")
        if isinstance(item.get(key), (int, float))
    }
    layout_coords["section"] = secao
    # Página fixa (estilo Power BI): posição em px e camada do card.
    layout_coords["pagina"] = _pagina_do_item(item)
    camada = item.get("z")
    layout_coords["z"] = int(camada) if isinstance(camada, (int, float)) and not isinstance(camada, bool) else None
    dados = _dados_do_item(item)
    layout_coords["dados"] = dados
    # Formatacao do card (aba Formatar -> Geral do Studio: titulo, subtitulo,
    # divisor) — o painel publicado mostra o cabecalho igual ao do Studio.
    if isinstance(item.get("estilo"), dict):
        layout_coords["estilo"] = item["estilo"]
    if not isinstance(indicator_id, int):
        return PublicDashboardTile(
            id=tile_id, title=title, visualization=visualization,
            size=size, preview=None, preview_error="Indicador invalido.", **layout_coords,
        )
    indicator = db.get(Indicator, indicator_id)
    # Indicador sensível para quem não pode vê-lo: bloqueado, salvo quando o visual foi marcado
    # (por decisão do responsável) para sair com o nome do paciente abreviado — ver anonimizar_nomes.
    sensivel_restrito = indicator is not None and indicator.data_classification == "sensivel_lgpd" and not permitir_sensivel
    abreviar_nomes = sensivel_restrito and item.get("lgpd_publico") == "abreviar_nome"
    if (
        indicator is None
        or (indicator.status != "published" and not permitir_rascunho)
        or (sensivel_restrito and not abreviar_nomes)
    ):
        # Defesa em profundidade: mesmo com o painel publicado, um tile que
        # aponte pra um indicador ainda em rascunho, ou classificado como
        # sensivel_lgpd, nao aparece pra quem nao pode ve-lo — ver
        # docs/GOVERNANCA-DE-DADOS.md, item 5.
        return PublicDashboardTile(
            id=tile_id, title=title, visualization=visualization, size=size,
            preview=None, preview_error=mensagem_indisponivel, **layout_coords,
        )
    layout_coords["dataset"] = str(indicator.dataset_id)
    layout_coords["recarga_minima_s"] = _recarga_minima(indicator.dataset)
    ignora = [
        _rotulo(ignorado, ctx.fontes)
        for ignorado in filtros_painel.ignorados_do_tile(
            ctx.config, tile_id, secao, dataset=indicator.dataset, modelo=ctx.modelo
        )
        if ignorado["visivel"]
    ]
    try:
        filtros, periodo_aplicado = filtros_painel.resolver_tile(
            ctx.config,
            tile_id=tile_id,
            secao=secao,
            dataset=indicator.dataset,
            modelo=ctx.modelo,
            escolhas=ctx.escolhas,
            extras=ctx.extras,
            cruzado=ctx.cruzado,
        )
        layout_coords["filtros_aplicados"] = filtros_painel.descrever_filtros(filtros, indicator.dataset, pular_datas=periodo_aplicado is not None)
        layout_coords["regras_indicador"] = filtros_painel.descrever_filtros(list((indicator.definition or {}).get("filters") or []), indicator.dataset)
        if not com_dados:
            return PublicDashboardTile(
                id=tile_id, title=title, visualization=visualization, size=size, preview=None,
                pendente=True, periodo_aplicado=periodo_aplicado, ignora=ignora, **layout_coords,
            )
        # Cada filtro de data tem seu alvo: o período (:DT_INICIO/:DT_FIM) é o do
        # filtro que vale para este card.
        parametros_tile = filtros_painel.parametros_do_tile(ctx.config, tile_id, ctx.escolhas)
        pedido = PreviewRequest(
            parameters=parametros_tile if parametros_tile is not None else ctx.parametros,
            filters=[RuntimeFilter(**filtro) for filtro in filtros],
            limit=limite_do_visual(visualization),
            **_ajustes_da_previa(visualization),
        )
        preview = indicator_service.preview_indicator_em_cache(
            db,
            indicator_id,
            pedido,
            perfil=f"{perfil}|sens={int(permitir_sensivel)}|rasc={int(permitir_rascunho)}",
            cache_visual=(dados or {}).get("cache"),
            forcar=forcar,
        )
        if abreviar_nomes:
            preview = anonimizar_nomes(preview)
    except (LookupError, ValueError) as exc:
        return PublicDashboardTile(
            id=tile_id, title=title, visualization=visualization, size=size,
            preview=None, preview_error=str(exc), **layout_coords,
        )
    return PublicDashboardTile(
        id=tile_id, title=title, visualization=visualization, size=size, preview=preview,
        periodo_aplicado=periodo_aplicado, ignora=ignora, **layout_coords,
    )


def montar_painel(
    db: Session,
    dashboard: Dashboard,
    *,
    permitir_sensivel: bool = False,
    permitir_rascunho: bool = False,
    mensagem_indisponivel: str = "Indicador nao disponivel publicamente.",
    escolha: dict[str, Any] | None = None,
    consulta: ConsultaPainelRequest | None = None,
    perfil: str = "publico",
) -> PublicDashboardResponse:
    """Resolve os tiles de um painel publicado (previa calculada no servidor).

    Usado pelo link publico (sem login) e pela tela "Paineis por setor"
    (app/api/routes/paineis.py), que e so-leitura mas autenticada — por isso
    permitir_sensivel (indicador sensivel_lgpd) e permitir_rascunho (indicador
    ainda em draft) sao decididos por quem chama — o link publico nunca libera nenhum
    dos dois. "consulta" (escolhas da barra, filtros extras, filtro cruzado) e "escolha"
    (período por parâmetro de URL) valem só para esta consulta: nada é gravado.
    Com consulta.sem_dados, devolve só a estrutura (tiles "pendente") e cada visual
    busca os dados em montar_visual — assim um visual lento não segura os outros.

    Filtros ocultos valem sempre e nunca vão na resposta."""
    consulta = consulta or ConsultaPainelRequest()
    ctx = _contexto_do_painel(db, dashboard, escolha, consulta)
    layout = dashboard.layout if isinstance(dashboard.layout, dict) else {}
    tiles: list[PublicDashboardTile] = []
    secoes: list[str] = []
    for item in ctx.items:
        secao = _secao(item)
        if secao not in secoes:
            secoes.append(secao)
        tiles.append(
            _montar_tile(
                db, ctx, item,
                permitir_sensivel=permitir_sensivel,
                permitir_rascunho=permitir_rascunho,
                mensagem_indisponivel=mensagem_indisponivel,
                com_dados=not consulta.sem_dados,
                perfil=perfil,
            )
        )

    # Abas na ordem de layout.secoes (Studio); só as que têm card: seção vazia não
    # aparece para quem visualiza. Painel antigo sem a lista: ordem dos cards.
    if isinstance(layout.get("secoes"), list):
        ordem = {nome: indice for indice, nome in enumerate(secoes_painel.secoes_do_layout(layout))}
        secoes.sort(key=lambda nome: ordem.get(nome, len(ordem)))

    barra = filtros_para_barra(ctx.config, ctx.escolhas, ctx.fontes)
    periodo_legado = next((f for f in barra if f["nivel"] == "painel" and f["tipo"] == "data"), None)
    return PublicDashboardResponse(
        name=dashboard.name,
        description=dashboard.description,
        # Nunca a lista crua do painel: podia ter filtro oculto.
        filters=[],
        tiles=tiles,
        periodo=(
            {
                "campo": {"dataset": periodo_legado["dataset"], "campo": periodo_legado["campo"]},
                "relativo": periodo_legado["valor"].get("relativo"),
                "de": periodo_legado["valor"].get("de"),
                "ate": periodo_legado["valor"].get("ate"),
                "descricao": periodo_legado["resumo"],
            }
            if periodo_legado
            else None
        ),
        filtros=barra,
        secoes=secoes or ["Geral"],
        abas_posicao=_posicao_das_abas(layout),
        disposicao=_disposicao_publica(layout),
        permitir_extras=bool(ctx.config.get("permitir_extras")),
        campos_extras=campos_para_extras(ctx.config, ctx.fontes),
    )


def montar_visual(
    db: Session,
    dashboard: Dashboard,
    tile_id: str,
    consulta: ConsultaVisualRequest,
    *,
    permitir_sensivel: bool = False,
    permitir_rascunho: bool = False,
    mensagem_indisponivel: str = "Indicador nao disponivel publicamente.",
    perfil: str = "publico",
    permitir_forcar: bool = True,
) -> PublicDashboardTile:
    """Um visual do painel, com as escolhas da barra (mesmas regras de montar_painel).
    O visual vem do painel salvo — quem chama só escolhe qual dos visuais dele."""
    ctx = _contexto_do_painel(db, dashboard, None, consulta)
    item = next((i for i in ctx.items if str(i.get("id") or i.get("indicatorId")) == tile_id), None)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Visual nao encontrado neste painel.")
    return _montar_tile(
        db, ctx, item,
        permitir_sensivel=permitir_sensivel,
        permitir_rascunho=permitir_rascunho,
        mensagem_indisponivel=mensagem_indisponivel,
        com_dados=True,
        perfil=perfil,
        forcar=bool(consulta.forcar and permitir_forcar),
    )


def valores_do_painel(db: Session, dashboard: Dashboard, pedido: ValoresPainelRequest) -> ValoresResponse:
    """Lista de valores de um chip visível e destravado, ou de um campo para o "+" (só
    com a opção ligada). Respeita os filtros ocultos/travados, então a lista nunca
    mostra o que uma regra oculta tira do painel."""
    config = config_filtros(dashboard)
    fontes = fontes_do_painel(db, dashboard)
    layout = dashboard.layout if isinstance(dashboard.layout, dict) else {}
    modelo = layout.get("modelo")
    if pedido.filtro_id:
        item = next((i for i in config["itens"] if i["id"] == pedido.filtro_id), None)
        if item is None or not item["visivel"] or item["travado"]:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Filtro nao encontrado.")
        candidatas = [fontes[item["dataset"]]] if item.get("dataset") in fontes else list(fontes.values())
        fonte = next(
            (f for f in candidatas if filtros_painel.campo_no_dataset(item["dataset"], item["campo"], f, modelo)),
            None,
        )
        if fonte is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Campo do filtro nao encontrado nas fontes do painel.")
        campo = filtros_painel.campo_no_dataset(item["dataset"], item["campo"], fonte, modelo)
        secao = item.get("secao") or pedido.secao
        excluir = item["id"]
    else:
        if not config.get("permitir_extras"):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Este painel nao permite filtros extras.")
        fonte = fontes.get(str(pedido.dataset or ""))
        if fonte is None or not pedido.campo:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Campo nao encontrado.")
        definicao = next((c for c in fonte.fields if c.key.lower() == pedido.campo.lower()), None)
        if definicao is None or not definicao.is_filterable or not definicao.is_visible:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Campo nao encontrado.")
        campo, secao, excluir = definicao.key, pedido.secao, None
    fixos = filtros_painel.filtros_fixos_para_valores(
        config, excluir_id=excluir, secao=secao, dataset=fonte, modelo=modelo
    )
    try:
        resultado = indicator_service.valores_distintos(
            fonte,
            str(campo),
            busca=pedido.busca,
            filtros=fixos,
            parametros=filtros_painel.parametros_do_painel(config),
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return ValoresResponse(**resultado)


def _painel_publico(db: Session, token: str) -> Dashboard:
    dashboard = db.scalar(select(Dashboard).where(Dashboard.share_token == token))
    if dashboard is None or dashboard.status != "published":
        # Mesma mensagem pra token inexistente e painel despublicado/revogado —
        # nao da pra distinguir "nao existe" de "nao esta mais disponivel".
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Link nao encontrado ou nao esta mais disponivel.")
    return dashboard


@router.get("/dashboards/{token}", response_model=PublicDashboardResponse)
def get_public_dashboard(token: str, db: DbSession, escolha: PeriodoEscolhido) -> PublicDashboardResponse:
    """Painel so-leitura, sem login. Alem do token so aceita o periodo (lista fechada,
    nunca gravado): o visitante nunca escolhe qual indicador consultar, so ve os tiles
    que a pessoa que compartilhou ja tinha no painel."""
    return montar_painel(db, _painel_publico(db, token), escolha=escolha)


@router.post("/dashboards/{token}/consulta", response_model=PublicDashboardResponse)
def consultar_public_dashboard(token: str, payload: ConsultaPainelRequest, db: DbSession) -> PublicDashboardResponse:
    """Mesma vitrine, com as escolhas da barra de filtros (só para esta consulta)."""
    return montar_painel(db, _painel_publico(db, token), consulta=payload)


@router.post("/dashboards/{token}/visual/{tile_id}", response_model=PublicDashboardTile)
def visual_public_dashboard(token: str, tile_id: str, payload: ConsultaVisualRequest, db: DbSession) -> PublicDashboardTile:
    """Um visual do link público. Sem login, o "forçar" (ignorar o cache) não vale:
    quem tem o link nunca dispara consulta extra no banco de origem."""
    return montar_visual(db, _painel_publico(db, token), tile_id, payload, permitir_forcar=False)


@router.post("/dashboards/{token}/visual/{tile_id}/excel")
def excel_public_dashboard(token: str, tile_id: str, payload: ExportarVisualRequest, db: DbSession) -> Response:
    """Tabela/planilha do link público em Excel formatado (mesmos dados da tela, sem forçar o banco)."""
    painel = _painel_publico(db, token)
    tile = montar_visual(db, painel, tile_id, payload, permitir_forcar=False)
    return resposta_excel(tile, painel.name, payload.filtros_texto)


def resposta_excel(tile: PublicDashboardTile, painel_nome: str, filtros_texto: list[str]) -> Response:
    """Resposta HTTP com o .xlsx do visual (nome do arquivo com acento via filename*)."""
    from urllib.parse import quote

    conteudo = exportar_excel.gerar_excel(tile, painel_nome, [texto[:300] for texto in filtros_texto])
    nome = exportar_excel.nome_do_arquivo(painel_nome, tile.title)
    ascii_nome = nome.encode("ascii", "ignore").decode() or "painel.xlsx"
    return Response(
        content=conteudo,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=\"{ascii_nome}\"; filename*=UTF-8''{quote(nome)}"},
    )


@router.post("/dashboards/{token}/valores", response_model=ValoresResponse)
def valores_public_dashboard(token: str, payload: ValoresPainelRequest, db: DbSession) -> ValoresResponse:
    return valores_do_painel(db, _painel_publico(db, token), payload)
