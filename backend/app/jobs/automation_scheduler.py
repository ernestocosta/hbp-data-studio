import asyncio
import logging

from app.database.postgres.session import SessionLocal
from app.services.automation_service import run_due_rules
from app.services.dashboard_schedule_service import run_due_dashboard_schedules
from app.services.whatsapp_bot_service import run_morning_messages

logger = logging.getLogger(__name__)


def run_cycle() -> int:
    """Processa uma rodada em sessão própria para não reutilizar sessão HTTP.

    Cobre tanto as regras de automação (limiar num indicador) quanto o envio
    agendado de painéis por e-mail (`layout.schedule`, ver
    dashboard_schedule_service.py) — mesmo ciclo, pra não duplicar a
    infraestrutura de agendador só pra isso. Uma falha num dos dois não deve
    impedir o outro de rodar, por isso sessões e try/except separados.
    """
    rules_processed = 0
    with SessionLocal() as db:
        try:
            rules_processed = len(run_due_rules(db))
        except Exception:
            db.rollback()
            logger.exception("automation_scheduler_cycle_failed")

    dashboards_processed = 0
    with SessionLocal() as db:
        try:
            dashboards_processed = run_due_dashboard_schedules(db)
        except Exception:
            db.rollback()
            logger.exception("dashboard_schedule_cycle_failed")

    # Mensagem da manhã do bot do WhatsApp (só faz algo no horário configurado).
    morning_sent = 0
    with SessionLocal() as db:
        try:
            morning_sent = run_morning_messages(db)
        except Exception:
            db.rollback()
            logger.exception("whatsapp_morning_cycle_failed")

    return rules_processed + dashboards_processed + morning_sent


async def run_scheduler(interval_seconds: int) -> None:
    """Agendador leve do piloto; produção multi-worker exigirá fila distribuída."""
    while True:
        await asyncio.sleep(interval_seconds)
        processed = await asyncio.to_thread(run_cycle)
        if processed:
            logger.info("automation_scheduler_processed", extra={"rules": processed})
