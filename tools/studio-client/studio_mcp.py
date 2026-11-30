"""Servidor MCP do BP Data Studio (stdio). Camada fina sobre studio_client.

Regras: usa o login do analista (STUDIO_USER/STUDIO_PASSWORD em .studio.env ou ambiente),
tudo que cria nasce como rascunho e toda escrita exige confirmar=True (senão devolve dry-run).
Não aprova, não publica, não apaga.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from mcp.server.fastmcp import FastMCP  # noqa: E402

from studio_client import Studio  # noqa: E402

mcp = FastMCP("bp-data-studio")
_cli: Studio | None = None


def studio() -> Studio:
    global _cli
    if _cli is None:
        _cli = Studio.entrar()
    return _cli


@mcp.tool()
def quem_sou_eu() -> dict:
    """Usuário, papel e domínios do login atual no Studio."""
    return studio().eu()


@mcp.tool()
def listar_dominios() -> list[dict]:
    """Domínios (setores) em que é possível criar fontes, indicadores e painéis."""
    return studio().dominios()


@mcp.tool()
def listar_fontes(dominio: str | None = None) -> list[dict]:
    """Fontes de dados (datasets) do catálogo: id, slug, domínio, se é SQL e nº de campos."""
    return [
        {"id": d["id"], "slug": d["slug"], "nome": d["name"], "dominio": d["domain_slug"],
         "sql": bool(d["sql_text"]), "campos": len(d["fields"])}
        for d in studio().fontes() if dominio is None or d["domain_slug"] == dominio
    ]


@mcp.tool()
def descrever_fonte(slug: str) -> dict:
    """Campos de uma fonte (chave, rótulo, tipo, medida/dimensão, agregação padrão)."""
    d = studio().fonte(slug)
    return {"id": d["id"], "slug": d["slug"], "nome": d["name"], "descricao": d["description"],
            "campos": [{k: f.get(k) for k in ("key", "label", "tipo", "data_type", "semantic_type",
                                              "default_aggregation", "format")} for f in d["fields"]]}


@mcp.tool()
def listar_indicadores(dominio: str | None = None) -> list[dict]:
    """Indicadores cadastrados (id, slug, status, fonte)."""
    return [{"id": i["id"], "slug": i["slug"], "nome": i["name"], "status": i["status"],
             "dataset_id": i["dataset_id"], "dominio": i.get("domain_slug")}
            for i in studio().indicadores() if dominio is None or i.get("domain_slug") == dominio]


@mcp.tool()
def listar_paineis() -> list[dict]:
    """Painéis (abas) cadastrados."""
    return [{"id": p["id"], "slug": p["slug"], "nome": p["name"], "status": p["status"]}
            for p in studio().paineis()]


@mcp.tool()
def previa_sql(sql: str, parametros: dict | None = None, limite: int = 10) -> dict:
    """Testa um SELECT no Oracle (somente leitura, mesma validação do SQL Lab). Máx. 200 linhas."""
    return studio().previa_sql(sql, parametros or {"cd_multi_empresa": 1}, limit=min(limite, 200))


@mcp.tool()
def previa_indicador(dataset_id: int, definition: dict, limite: int = 50) -> dict:
    """Pré-visualiza uma definição de indicador (dimensions/metric/sort) sem salvar."""
    return studio().previa_indicador(dataset_id, definition, limit=limite)


@mcp.tool()
def criar_fonte_sql(slug: str, nome: str, descricao: str, dominio: str, sql: str, campos: list,
                    confirmar: bool = False, parametros: dict | None = None, connection_id: int | None = None) -> dict:
    """Cria fonte SQL (SELECT, bind cd_multi_empresa). campos: key,label,data_type,semantic_type,
    default_aggregation,format,tipo. Sem confirmar=True devolve só o dry-run."""
    s = studio()
    dom = {d["slug"]: d["id"] for d in s.dominios()}
    if dominio not in dom:
        raise ValueError(f"Domínio inválido: {dominio}. Opções: {sorted(dom)}")
    return s.criar_fonte_sql(slug, nome, descricao, dom[dominio], sql, campos, parametros=parametros, apply=confirmar, connection_id=connection_id)


@mcp.tool()
def criar_indicador(slug: str, nome: str, dataset_id: int, definition: dict, visualization: dict,
                    dominio: str, objetivo: str | None = None, formula: str | None = None,
                    dono_negocio: str | None = None, frequencia: str | None = None,
                    limitacoes: str | None = None, descricao: str | None = None,
                    confirmar: bool = False) -> dict:
    """Cria indicador em RASCUNHO com documentação de governança. Sem confirmar=True: dry-run."""
    s = studio()
    dom = {d["slug"]: d["id"] for d in s.dominios()}
    return s.criar_indicador(slug, nome, dataset_id, definition, visualization, dom.get(dominio),
                             descricao, objetivo, formula, dono_negocio, frequencia,
                             "interno", limitacoes, apply=confirmar)


@mcp.tool()
def criar_painel(slug: str, nome: str, descricao: str, dominio: str, tiles: list,
                 pasta_id: int | None = None, confirmar: bool = False) -> dict:
    """Cria painel (aba) em RASCUNHO. tiles: indicatorId,title,visualization,section,x,y,w,h."""
    s = studio()
    dom = {d["slug"]: d["id"] for d in s.dominios()}
    return s.criar_painel(slug, nome, descricao, dom.get(dominio), tiles, pasta_id=pasta_id,
                          apply=confirmar)


@mcp.tool()
def organizar_painel(painel_id: int, fontes: list[int] | None = None, confirmar: bool = False, secao_inicial: str | None = None) -> dict:
    """Reorganiza um painel existente: empilha os cards de cada seção a partir de y=0 (cada seção
    é um canvas próprio no Studio) e registra as fontes (metadados) do painel. Não muda o status."""
    s = studio()
    layout = dict(s.painel(painel_id)["layout"])
    itens = [dict(i) for i in layout.get("items", [])]
    if secao_inicial and secao_inicial != "Geral":
        if any((i.get("section") or "Geral") == "Geral" for i in itens):
            raise ValueError("A secao Geral ja possui visuais; preservar o layout existente.")
        for item in itens:
            if item.get("section") == secao_inicial:
                item["section"] = "Geral"
    topo: dict[str, int] = {}
    for i in itens:
        sec = i.get("section") or "Geral"
        topo[sec] = min(topo.get(sec, i.get("y", 0)), i.get("y", 0))
    for i in itens:
        i["y"] = i.get("y", 0) - topo[i.get("section") or "Geral"]
    layout["items"] = itens
    if fontes is not None:
        layout["metadados"] = [str(f) for f in fontes]
    return s.atualizar_layout_painel(painel_id, layout, apply=confirmar)


@mcp.tool()
def criar_pasta(nome: str, dominio: str, confirmar: bool = False) -> dict:
    """Cria pasta de painéis num domínio. Sem confirmar=True: dry-run."""
    s = studio()
    dom = {d["slug"]: d["id"] for d in s.dominios()}
    return s.criar_pasta(nome, dom.get(dominio), apply=confirmar)




































@mcp.tool()
def criar_painel_nfse(competencia: str = "2026-11", dominio: str = "faturamento", confirmar: bool = False) -> dict:
    """Prepara/cria painel NATIVO de NFSe no BI SEU_SERVIDOR:8088, em RASCUNHO.
    Usa agregado da API local sem dados identificadores. Sem confirmar=True: previa.
    Repetir com confirmar=True atualiza a captura sem duplicar fontes/painel.
    Nao publica, nao emite notas, nao escreve no MV, nao agenda atualizacoes."""
    from nfse_dashboard import prepare_panel

    return prepare_panel(competencia, dominio, confirmar)


@mcp.tool()
def ajustar_apresentacao_nfse(painel_id: int, confirmar: bool = False) -> dict:
    """Formata BRL e exibe a tabela de captura na aba Geral do rascunho NFSe.
    Preserva indicadores, fontes e status. Recusa painel publicado/nao gerenciado.
    Sem confirmar=True retorna somente previa do PATCH de layout."""
    from nfse_dashboard import presentation_layout, correct_date_definitions

    s=studio()
    dashboard=s.painel(painel_id)
    catalog=s.indicadores()
    layout=presentation_layout(dashboard, catalog)
    correct_date_definitions(s, dashboard, catalog, apply=confirmar)
    return s.atualizar_layout_painel(painel_id, layout, apply=confirmar)


@mcp.tool()
def consultar_nfse_bi(tabela: str = "resumo", competencia: str | None = None) -> dict:
    """Consulta indicadores NFS-e/MV/nacional agregados. Tabelas: resumo, indicadores,
    pendencias, categorias, series, fontes. Nao recebe credenciais ou emite notas.
    Conferir fontes/capturado_em/desatualizada antes de apresentar como status atual."""
    from nfse_bi_client import consultar

    return consultar(tabela, competencia)


@mcp.tool()
def saude_nfse_bi() -> dict:
    """Heartbeat da automacao NFS-e. Nao consulta Oracle, transmite notas ou envia email."""
    from nfse_bi_client import consultar

    return consultar("saude")


if __name__ == "__main__":
    mcp.run()
