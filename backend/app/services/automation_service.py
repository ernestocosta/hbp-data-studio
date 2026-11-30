import base64
import logging
import operator
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.automation import AutomationDelivery, AutomationRule
from app.models.indicator import Indicator
from app.notify.base import InlineImage, Notifier, NotificationMessage, NotificationResult
from app.notify.registry import all_notifiers, get_notifier
from app.notify.whatsapp import WhatsAppNotifier
from app.schemas.automation import (
    AutomationRecipientRemoveResponse,
    AutomationRecipientResponse,
    AutomationRecipientRule,
    AutomationRunResponse,
    AutomationStatusResponse,
    ChannelStatus,
)
from app.schemas.indicator import PreviewRequest
from app.services import faturamento_service, indicator_service, prontuario_service
from app.services.dashboard_snapshot import DashboardSnapshot, snapshot_for_metric
from app.services.email_render import AlertEmailContext, format_number, render_alert_email
from app.services.chat_render import render_telegram, render_whatsapp

logger = logging.getLogger(__name__)

MetricLoader = Callable[[], float]


def _faturamento_metric(attribute: str) -> float:
    return float(getattr(faturamento_service.resumo_contas_retidas(), attribute))


def _prontuario_metric(attribute: str) -> float:
    return float(getattr(prontuario_service.resumo_tramites(), attribute))


KNOWN_METRICS: dict[str, tuple[str, MetricLoader]] = {
    "faturamento.qtd_contas": (
        "Faturamento · quantidade de contas retidas",
        lambda: _faturamento_metric("qtd_contas"),
    ),
    "faturamento.valor_total": (
        "Faturamento · valor total retido",
        lambda: _faturamento_metric("valor_total"),
    ),
    "faturamento.qtd_fora_prazo": (
        "Faturamento · contas fora do prazo",
        lambda: _faturamento_metric("qtd_fora_prazo"),
    ),
    "faturamento.valor_fora_prazo": (
        "Faturamento · valor fora do prazo",
        lambda: _faturamento_metric("valor_fora_prazo"),
    ),
    "prontuario.qtd_total": (
        "Prontuário · total em setores intermediários",
        lambda: _prontuario_metric("qtd_total"),
    ),
    "prontuario.qtd_atencao": (
        "Prontuário · fila em atenção (31–90 dias)",
        lambda: _prontuario_metric("qtd_atencao"),
    ),
    "prontuario.qtd_critico": (
        "Prontuário · fila crítica (90+ dias)",
        lambda: _prontuario_metric("qtd_critico"),
    ),
}

OPERATORS: dict[str, Callable[[float, float], bool]] = {
    ">": operator.gt,
    ">=": operator.ge,
    "<": operator.lt,
    "<=": operator.le,
    "==": operator.eq,
    "!=": operator.ne,
}


class _SafeFormat(dict):
    def __missing__(self, key: str) -> str:
        return "{" + key + "}"


def validate_metric(metric_key: str) -> None:
    if metric_key not in KNOWN_METRICS:
        raise ValueError(f"Métrica desconhecida: {metric_key}")


def evaluate_metric(metric_key: str) -> float:
    validate_metric(metric_key)
    return KNOWN_METRICS[metric_key][1]()


def _render_message(rule: AutomationRule, metric_value: float) -> str:
    template = (
        rule.message_template
        or "{name}: {metric_value} (limite {operator} {threshold_value})"
    )
    values = _SafeFormat(
        name=rule.name,
        metric_key=rule.metric_key,
        metric_value=format_number(metric_value),
        operator=rule.operator,
        threshold_value=format_number(rule.threshold_value),
    )
    return template.format_map(values)


# Painel aberto pelo botão "Abrir painel" do e-mail, pelo prefixo do metric_key.
_METRIC_DASHBOARD_PATH = {
    "faturamento": "/faturamento",
    "prontuario": "/prontuario/tramites",
}


def _dashboard_url(metric_key: str) -> str | None:
    path = _METRIC_DASHBOARD_PATH.get(metric_key.split(".", 1)[0])
    if path is None:
        return None
    return get_settings().public_base_url.rstrip("/") + path


@dataclass
class ComposedMessage:
    subject: str
    body: str  # texto puro — é o que fica em rendered_body
    html: str | None = None
    images: list[InlineImage] = field(default_factory=list)


def _panel_snapshot(db: Session, metric_key: str) -> DashboardSnapshot | None:
    """Painel ligado à métrica (hoje só faturamento), com os mesmos indicadores
    e parâmetros padrão da tela. Falha aqui não pode impedir o alerta: o
    e-mail sai sem o painel."""

    def fetch_preview(slug: str) -> dict:
        indicator = db.scalar(select(Indicator).where(Indicator.slug == slug))
        if indicator is None:
            raise LookupError(f"Indicador {slug!r} não encontrado.")
        preview = indicator_service.preview_indicator(
            db, indicator.id, PreviewRequest(limit=100)
        )
        return preview.model_dump(mode="json")

    try:
        return snapshot_for_metric(
            metric_key, get_settings().public_base_url, fetch_preview
        )
    except Exception:
        logger.exception("dashboard_snapshot_failed", extra={"metric_key": metric_key})
        return None


def _compose(
    db: Session, rule: AutomationRule, metric_value: float, *, is_test: bool = False
) -> ComposedMessage:
    """Monta a mensagem uma vez por execução (o painel roda consultas no Oracle
    e gera PNGs — não dá pra repetir por destinatário). E-mail e Telegram
    ganham o layout completo com o painel; WhatsApp (texto livre) ganha valor,
    condição, os KPIs do painel e os mesmos gráficos do Telegram; Web Push e
    template Meta seguem com o nome da
    regra como título e a mensagem renderizada como corpo."""
    message = _render_message(rule, metric_value)
    whatsapp_text = rule.channel == "whatsapp" and rule.delivery_mode != "template"
    if rule.channel not in ("email", "telegram") and not whatsapp_text:
        return ComposedMessage(subject=rule.name, body=message)
    ctx = AlertEmailContext(
        rule_name=rule.name,
        indicator_label=KNOWN_METRICS[rule.metric_key][0],
        metric_value=metric_value,
        operator=rule.operator,
        threshold_value=rule.threshold_value,
        message=message,
        checked_at=datetime.now(UTC),
        dashboard_url=_dashboard_url(rule.metric_key),
        # execute_rule só envia com a condição atingida; o teste não avalia.
        condition_matched=True,
        is_test=is_test,
        created_by=rule.created_by,
        snapshot=_panel_snapshot(db, rule.metric_key),
    )
    if whatsapp_text:
        # Mesmos gráficos do Telegram (sem a logo): o n8n manda o texto e
        # depois uma imagem por gráfico, com o título como legenda.
        subject, body = render_whatsapp(ctx)
        charts = ctx.snapshot.charts if ctx.snapshot else []
        return ComposedMessage(subject=subject, body=body, images=charts)
    if rule.channel == "telegram":
        # Mesmos gráficos do e-mail, sem a logo (sendMediaGroup depois do texto).
        html, plain = render_telegram(ctx)
        charts = ctx.snapshot.charts if ctx.snapshot else []
        return ComposedMessage(subject=rule.name, body=plain, html=html, images=charts)
    subject, body, html, images = render_alert_email(ctx)
    return ComposedMessage(subject=subject, body=body, html=html, images=images)


def _data_uri(image: InlineImage) -> str:
    return "data:image/png;base64," + base64.b64encode(image.data).decode("ascii")


def html_with_data_uris(composed: ComposedMessage) -> str | None:
    """Prévia na tela: o navegador não resolve cid:, então as imagens entram
    como data: URI. Só pra exibição — o e-mail enviado continua com cid:."""
    if composed.html is None:
        return None
    html = composed.html
    for image in composed.images:
        html = html.replace(f'src="cid:{image.cid}"', f'src="{_data_uri(image)}"')
    return html


def preview_images(composed: ComposedMessage) -> list[str]:
    """Gráficos como data: URI pra prévia de canais sem HTML (Telegram e WhatsApp)."""
    return [_data_uri(image) for image in composed.images]


def _stored_body(rule: AutomationRule, body: str) -> str:
    # Template Meta ignora o body — o que sai é o template aprovado.
    if rule.channel == "whatsapp" and rule.delivery_mode == "template":
        return f"[template Meta {rule.template_name}]"
    return body


def delivery_status(result: NotificationResult) -> str:
    return "dry_run" if result.dry_run else ("sent" if result.ok else "failed")


def normalize_recipient(channel: str, recipient: str) -> str:
    # Só o WhatsApp normaliza pra dígitos de telefone — chat_id (Telegram)
    # e cd_usuario (Web Push) não são telefone, ficam como vieram.
    if channel == "whatsapp":
        return WhatsAppNotifier.normalize_recipient(recipient)
    return recipient


def _recipient_key(channel: str, recipient: str) -> str:
    # Mesma pessoa digitada de jeitos diferentes ("(91) 99999-0000" e
    # "5591999990000", ou e-mail com maiúscula) conta como um destinatário só.
    value = normalize_recipient(channel, recipient.strip())
    return value.lower() if channel == "email" else value


def _rule_ref(rule: AutomationRule) -> AutomationRecipientRule:
    return AutomationRecipientRule(id=rule.id, name=rule.name, is_active=rule.is_active)


def list_recipients(db: Session) -> list[AutomationRecipientResponse]:
    """Destinatários cadastrados em todas as regras — uma linha por destinatário
    e canal, com as regras em que ele aparece."""
    grouped: dict[tuple[str, str], AutomationRecipientResponse] = {}
    rules = db.scalars(select(AutomationRule).order_by(AutomationRule.name)).all()
    for rule in rules:
        seen: set[str] = set()
        for raw in rule.recipients or []:
            if not raw or not raw.strip():
                continue
            key = _recipient_key(rule.channel, raw)
            if not key or key in seen:
                continue
            seen.add(key)
            item = grouped.get((rule.channel, key))
            if item is None:
                item = AutomationRecipientResponse(
                    channel=rule.channel,
                    recipient=normalize_recipient(rule.channel, raw.strip()),
                    rules=[],
                )
                grouped[(rule.channel, key)] = item
            item.rules.append(_rule_ref(rule))
    return sorted(grouped.values(), key=lambda item: (item.channel, item.recipient.lower()))


def remove_recipient(
    db: Session, channel: str, recipient: str, *, removed_by: str
) -> AutomationRecipientRemoveResponse:
    """Tira o destinatário de todas as regras do canal. Regra que fica sem
    nenhum destinatário é pausada, não apagada: o histórico continua e dá pra
    reativar depois de cadastrar outro destinatário."""
    key = _recipient_key(channel, recipient)
    if not key:
        raise ValueError("Destinatário inválido.")
    updated: list[AutomationRecipientRule] = []
    paused: list[AutomationRecipientRule] = []
    rules = db.scalars(
        select(AutomationRule)
        .where(AutomationRule.channel == channel)
        .order_by(AutomationRule.name)
    ).all()
    for rule in rules:
        current = list(rule.recipients or [])
        remaining = [
            item
            for item in current
            if not (item and item.strip() and _recipient_key(channel, item) == key)
        ]
        if len(remaining) == len(current):
            continue
        # Lista nova: a coluna JSON não rastreia alteração in-place.
        rule.recipients = remaining
        if not remaining and rule.is_active:
            rule.is_active = False
            paused.append(_rule_ref(rule))
        updated.append(_rule_ref(rule))
    if not updated:
        raise ValueError("Destinatário não encontrado em nenhuma regra.")
    db.commit()
    logger.info(
        "Destinatário removido por %s: canal=%s regras=%s pausadas=%s",
        removed_by,
        channel,
        [item.id for item in updated],
        [item.id for item in paused],
    )
    return AutomationRecipientRemoveResponse(
        channel=channel,
        recipient=normalize_recipient(channel, recipient.strip()),
        updated_rules=updated,
        paused_rules=paused,
    )


def _send_all(
    rule: AutomationRule, sender: Notifier, composed: ComposedMessage
) -> list[tuple[str, NotificationResult]]:
    metadata = {
        "delivery_mode": rule.delivery_mode,
        "template_name": rule.template_name,
        "template_language": rule.template_language,
        "template_components": rule.template_components,
    }
    return [
        (
            recipient,
            sender.send(
                NotificationMessage(
                    title=composed.subject,
                    body=composed.body,
                    severity="warning",
                    recipient=recipient,
                    metadata=metadata,
                    html_body=composed.html,
                    inline_images=composed.images,
                )
            ),
        )
        for recipient in rule.recipients
    ]


def channel_statuses() -> AutomationStatusResponse:
    channels = {}
    for channel, notifier in all_notifiers().items():
        configured = notifier.configured
        if configured:
            state = "ready"
        elif notifier.simulates_when_unconfigured:
            state = "dry_run"
        else:
            state = "not_configured"
        channels[channel] = ChannelStatus(
            configured=configured,
            state=state,
            provider=notifier.provider,
            sender=getattr(notifier, "sender_address", None) if configured else None,
        )
    return AutomationStatusResponse(channels=channels)


def send_test(
    db: Session,
    rule: AutomationRule,
    *,
    send: bool,
    triggered_by: str,
    notifier: Notifier | None = None,
) -> tuple[float, ComposedMessage, list[tuple[str, NotificationResult]]]:
    """Envio de teste: lê o valor real do indicador, renderiza e (se send)
    envia, sem avaliar a condição e sem gravar entrega — gravar poluiria a
    referência da condição de variação % (_previous_metric_value).
    Retorna (valor, mensagem montada, resultados)."""
    metric_value = evaluate_metric(rule.metric_key)
    composed = _compose(db, rule, metric_value, is_test=True)
    results: list[tuple[str, NotificationResult]] = []
    if send:
        results = _send_all(rule, notifier or get_notifier(rule.channel), composed)
        logger.info(
            "automation_test_send",
            extra={
                "triggered_by": triggered_by,
                "channel": rule.channel,
                "rule_id": rule.id,
                "recipients": len(rule.recipients),
                "statuses": [delivery_status(result) for _, result in results],
            },
        )
    composed.body = _stored_body(rule, composed.body)
    return metric_value, composed, results


def _previous_metric_value(db: Session, rule_id: int) -> float | None:
    """Valor da última execução desta regra (qualquer status) — usado como
    referência pra condição de variação percentual, já que não existe uma série
    temporal de métricas independente das execuções de regra."""
    delivery = db.scalar(
        select(AutomationDelivery)
        .where(AutomationDelivery.rule_id == rule_id)
        .order_by(AutomationDelivery.created_at.desc(), AutomationDelivery.id.desc())
        .limit(1)
    )
    return delivery.metric_value if delivery is not None else None


def _evaluate_condition(
    db: Session, rule: AutomationRule, metric_value: float
) -> tuple[bool, str | None]:
    """Retorna (matched, nota) — nota explica quando a condição não pôde ser
    avaliada de verdade (ex.: variação % sem execução anterior pra comparar)."""
    if rule.condition_type != "pct_change":
        return OPERATORS[rule.operator](metric_value, rule.threshold_value), None

    previous = _previous_metric_value(db, rule.id)
    if previous is None:
        return False, "Primeira execução desta regra — sem valor anterior pra comparar a variação."
    if previous == 0:
        if metric_value == 0:
            return False, None
        # Sem base pra calcular %, mas houve mudança de 0 pra algo — só reporta.
        return False, f"Valor anterior era 0; valor atual {metric_value}. Variação percentual indefinida."
    pct_change = (metric_value - previous) / abs(previous) * 100
    return OPERATORS[rule.operator](pct_change, rule.threshold_value), None


def execute_rule(
    db: Session,
    rule: AutomationRule,
    *,
    triggered_by: str,
    notifier: Notifier | None = None,
) -> AutomationRunResponse:
    metric_value = evaluate_metric(rule.metric_key)
    matched, condition_note = _evaluate_condition(db, rule, metric_value)
    deliveries: list[AutomationDelivery] = []

    if not matched:
        delivery = AutomationDelivery(
            rule_id=rule.id,
            triggered_by=triggered_by,
            metric_value=metric_value,
            threshold_matched=False,
            recipient=None,
            status="not_triggered",
            detail=condition_note or "Condição não atingida; nenhuma mensagem enviada.",
        )
        db.add(delivery)
        deliveries.append(delivery)
    else:
        sender = notifier or get_notifier(rule.channel)
        composed = _compose(db, rule, metric_value)
        # rendered_body guarda a versão em texto — é o que a tela do histórico
        # mostra, e ela tem o mesmo conteúdo do html (menos os gráficos).
        for recipient, result in _send_all(rule, sender, composed):
            delivery = AutomationDelivery(
                rule_id=rule.id,
                triggered_by=triggered_by,
                metric_value=metric_value,
                threshold_matched=True,
                recipient=normalize_recipient(rule.channel, recipient),
                status=delivery_status(result),
                provider_message_id=result.provider_message_id,
                detail=result.detail,
                rendered_subject=composed.subject,
                rendered_body=_stored_body(rule, composed.body),
            )
            db.add(delivery)
            deliveries.append(delivery)

    db.commit()
    for delivery in deliveries:
        db.refresh(delivery)
    return AutomationRunResponse(
        rule_id=rule.id,
        metric_key=rule.metric_key,
        metric_value=metric_value,
        threshold_matched=matched,
        deliveries=deliveries,
    )


def run_due_rules(
    db: Session,
    *,
    triggered_by: str = "scheduler",
    now: datetime | None = None,
    notifier: WhatsAppNotifier | None = None,
) -> list[AutomationRunResponse]:
    current_time = now or datetime.now(UTC)
    rules = db.scalars(
        select(AutomationRule)
        .where(
            AutomationRule.is_active.is_(True),
            AutomationRule.next_run_at.is_not(None),
            AutomationRule.next_run_at <= current_time,
        )
        .order_by(AutomationRule.next_run_at, AutomationRule.id)
    ).all()
    results = []
    for rule in rules:
        results.append(
            execute_rule(db, rule, triggered_by=triggered_by, notifier=notifier)
        )
        rule.next_run_at = current_time + timedelta(
            minutes=rule.schedule_interval_minutes
        )
        db.commit()
    return results
