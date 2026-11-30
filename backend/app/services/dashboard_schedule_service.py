import logging
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.indicator import Dashboard
from app.notify.base import NotificationMessage
from app.notify.registry import get_notifier

logger = logging.getLogger(__name__)

_FREQUENCY_DAYS = {"weekly": 7, "monthly": 30}


def _is_due(schedule: dict, now: datetime) -> bool:
    if not schedule.get("enabled"):
        return False
    days = _FREQUENCY_DAYS.get(schedule.get("frequency"))
    if days is None:
        return False
    last_sent_at = schedule.get("last_sent_at")
    if not last_sent_at:
        return True
    try:
        last = datetime.fromisoformat(last_sent_at)
    except ValueError:
        return True
    return now - last >= timedelta(days=days)


def run_due_dashboard_schedules(db: Session) -> int:
    """Manda por e-mail o link do painel pros destinatários configurados em
    `layout.schedule` (ver `PATCH /studio/dashboards/{id}/schedule`).

    Roda no mesmo ciclo do agendador de automações (`app/jobs/automation_scheduler.py`)
    em vez de ter fila própria — não existe renderização de PDF no backend (exigiria
    um navegador headless tipo Playwright, dependência nova e pesada pro projeto);
    o e-mail leva o link do painel público, não um anexo. "Exportar PDF" sob
    demanda é resolvido no navegador via impressão (ver botão no Studio).

    Só cobre painéis já publicados — um agendamento numa aba ainda em rascunho
    fica parado até publicar, porque não existe link público pra mandar antes disso.
    """
    now = datetime.now(UTC)
    processed = 0
    dashboards = db.scalars(select(Dashboard).where(Dashboard.status == "published")).all()
    notifier = get_notifier("email")
    base_url = get_settings().public_base_url.rstrip("/")

    for dashboard in dashboards:
        layout = dict(dashboard.layout or {})
        schedule = dict(layout.get("schedule") or {})
        if not _is_due(schedule, now):
            continue

        if not dashboard.share_token:
            dashboard.share_token = secrets.token_urlsafe(32)
        link = f"{base_url}/painel-publico/{dashboard.share_token}"

        recipients = [r for r in (schedule.get("recipients") or []) if r]
        any_ok = False
        for recipient in recipients:
            result = notifier.send(
                NotificationMessage(
                    title=f"Painel: {dashboard.name}",
                    body=f'O painel "{dashboard.name}" está disponível em: {link}',
                    recipient=recipient,
                )
            )
            if result.ok:
                any_ok = True
            else:
                logger.warning(
                    "dashboard_schedule_send_failed",
                    extra={"dashboard_id": dashboard.id, "detail": result.detail},
                )

        if any_ok or not recipients:
            schedule["last_sent_at"] = now.isoformat()
            layout["schedule"] = schedule
            dashboard.layout = layout
            processed += 1

    if processed:
        db.commit()
    return processed
