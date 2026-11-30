import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    access_admin,
    ai,
    auth,
    automations,
    conexoes,
    faturamento,
    fila_indicadores,
    governance,
    indicators,
    paineis,
    prontuario,
    public,
    push,
    query_catalog,
    system,
    usuarios,
    whatsapp_bot,
)
from app.core.config import get_settings
from app.jobs.automation_scheduler import run_scheduler

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    scheduler_task: asyncio.Task | None = None
    if settings.automation_scheduler_enabled:
        scheduler_task = asyncio.create_task(
            run_scheduler(settings.automation_scheduler_interval_seconds)
        )
    yield
    if scheduler_task is not None:
        scheduler_task.cancel()
        with suppress(asyncio.CancelledError):
            await scheduler_task


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system.router, prefix="/api/v1")
app.include_router(auth.router, prefix="/api/v1")
app.include_router(faturamento.router, prefix="/api/v1")
app.include_router(fila_indicadores.router, prefix="/api/v1")
app.include_router(prontuario.router, prefix="/api/v1")
app.include_router(push.router, prefix="/api/v1")
app.include_router(access_admin.router, prefix="/api/v1")
app.include_router(indicators.router, prefix="/api/v1")
app.include_router(governance.router, prefix="/api/v1")
app.include_router(query_catalog.router, prefix="/api/v1")
app.include_router(conexoes.router, prefix="/api/v1")
app.include_router(automations.router, prefix="/api/v1")
app.include_router(ai.router, prefix="/api/v1")
app.include_router(public.router, prefix="/api/v1")
app.include_router(paineis.router, prefix="/api/v1")
app.include_router(usuarios.router, prefix="/api/v1")
app.include_router(usuarios.conta_router, prefix="/api/v1")
app.include_router(whatsapp_bot.inbound_router, prefix="/api/v1")
app.include_router(whatsapp_bot.router, prefix="/api/v1")