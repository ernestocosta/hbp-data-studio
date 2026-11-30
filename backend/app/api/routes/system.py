import os
import threading
import time
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text

from app.api.dependencies.auth import CurrentUser, require_role
from app.database.oracle.client import get_oracle_client
from app.database.postgres.session import SessionLocal
from app.schemas.indicator import (
    ConsultaPainelRequest,
    ConsultaVisualRequest,
    PublicDashboardResponse,
    PublicDashboardTile,
)
from app.services import cache_consultas

router = APIRouter(tags=["system"])
AdminUser = Annotated[CurrentUser, Depends(require_role("admin"))]

# O /health é chamado o tempo todo (healthcheck do Docker a cada 10s, cabeçalho do
# admin, CI). Antes cada chamada abria uma conexão no Oracle MV: com o servidor
# carregado, isso segurava threads/conexões e deixava o resto da API lento. O
# status do Oracle agora fica em cache e só uma thread por vez revalida.
ORACLE_HEALTH_TTL_SECONDS = 60
_oracle_cache: tuple[float, dict[str, Any]] | None = None
_oracle_lock = threading.Lock()


def _oracle_status() -> dict[str, Any]:
    global _oracle_cache
    cached = _oracle_cache
    if cached is not None and time.monotonic() - cached[0] < ORACLE_HEALTH_TTL_SECONDS:
        return cached[1]
    if not _oracle_lock.acquire(blocking=False):
        # Outra requisição já está consultando o Oracle: devolve o último valor.
        return (
            cached[1]
            if cached is not None
            else {"status": "checking", "read_only": True}
        )
    try:
        status = get_oracle_client().health()
        _oracle_cache = (time.monotonic(), status)
        return status
    finally:
        _oracle_lock.release()


@router.get("/health")
def health() -> dict:
    postgres_status = "healthy"
    try:
        db = SessionLocal()
        try:
            db.execute(text("SELECT 1"))
        finally:
            db.close()
    except Exception as exc:
        postgres_status = f"degraded: {exc}"

    return {
        "postgres": {"status": postgres_status},
        "oracle": _oracle_status(),
    }


@router.get("/system/cache")
def estado_do_cache(
    _: AdminUser,
    eventos: int = Query(default=100, ge=0, le=300),
) -> dict[str, Any]:
    """Cache dos visuais, filas por conexão e as últimas consultas (HIT/MISS/JUNTOU,
    consulta_banco com o tempo no banco). Só admin. Nada de linhas ou valores: só contagens."""
    return {
        **cache_consultas.estatisticas(eventos),
        "sqlserver_agregacao": os.getenv("SQLSERVER_AGREGACAO", "0") == "1",
    }


@router.post("/system/cache/limpar")
def limpar_cache(_: AdminUser) -> dict[str, Any]:
    """Esvazia o cache (linhas das fontes e resultado dos visuais). Só admin."""
    cache_consultas.limpar()
    return cache_consultas.estatisticas(0)


@router.post(
    "/system/medicao/paineis/{dashboard_id}/consulta",
    response_model=PublicDashboardResponse,
)
def medir_estrutura(
    dashboard_id: int,
    payload: ConsultaPainelRequest,
    _: AdminUser,
):
    """Prévia só de admin: permite medir rascunho sem publicar nem ampliar acesso."""
    from app.api.routes.public import montar_painel
    from app.models.indicator import Dashboard

    with SessionLocal() as db:
        painel = db.get(Dashboard, dashboard_id)
        if painel is None:
            raise HTTPException(404, "Painel não encontrado.")
        return montar_painel(
            db,
            painel,
            permitir_sensivel=True,
            permitir_rascunho=True,
            mensagem_indisponivel="Indicador indisponível.",
            consulta=payload,
            perfil="medicao-admin",
        )


@router.post(
    "/system/medicao/paineis/{dashboard_id}/visual/{tile_id}",
    response_model=PublicDashboardTile,
)
def medir_visual(
    dashboard_id: int,
    tile_id: str,
    payload: ConsultaVisualRequest,
    _: AdminUser,
):
    from app.api.routes.public import montar_visual
    from app.models.indicator import Dashboard

    with SessionLocal() as db:
        painel = db.get(Dashboard, dashboard_id)
        if painel is None:
            raise HTTPException(404, "Painel não encontrado.")
        return montar_visual(
            db,
            painel,
            tile_id,
            payload,
            permitir_sensivel=True,
            permitir_rascunho=True,
            mensagem_indisponivel="Indicador indisponível.",
            perfil="medicao-admin",
        )
