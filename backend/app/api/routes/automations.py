from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies.auth import CurrentUser, require_role
from app.database.postgres.session import get_db
from app.models.automation import AutomationDelivery, AutomationRule
from app.notify.telegram import TelegramError, TelegramNotifier
from app.schemas.automation import (
    AutomationDeliveryResponse,
    AutomationDueResponse,
    AutomationRecipientRemoveRequest,
    AutomationRecipientRemoveResponse,
    AutomationRecipientResponse,
    AutomationRuleCreate,
    AutomationRuleResponse,
    AutomationRuleUpdate,
    AutomationRunResponse,
    AutomationStatusResponse,
    AutomationTestRequest,
    AutomationTestResponse,
    AutomationTestResult,
    MetricOption,
    TelegramChatOption,
    TelegramChatsResponse,
)
from app.services import automation_service

router = APIRouter(prefix="/admin/automations", tags=["admin-automations"])
admin_required = require_role("admin")
AdminUser = Annotated[CurrentUser, Depends(admin_required)]
DbSession = Annotated[Session, Depends(get_db)]


@router.get("/status", response_model=AutomationStatusResponse)
def channels_status(_: AdminUser) -> AutomationStatusResponse:
    # Antes só olhava o WhatsApp — o selo "Modo simulação" aparecia igual pra
    # todos os canais, mesmo com o SMTP configurado.
    return automation_service.channel_statuses()


@router.get("/metrics", response_model=list[MetricOption])
def metrics(_: AdminUser) -> list[MetricOption]:
    return [
        MetricOption(key=key, label=label)
        for key, (label, _) in automation_service.KNOWN_METRICS.items()
    ]


@router.get("/rules", response_model=list[AutomationRuleResponse])
def list_rules(_: AdminUser, db: DbSession) -> list[AutomationRule]:
    return list(db.scalars(select(AutomationRule).order_by(AutomationRule.name)).all())


@router.post(
    "/rules", response_model=AutomationRuleResponse, status_code=status.HTTP_201_CREATED
)
def create_rule(
    payload: AutomationRuleCreate, current_user: AdminUser, db: DbSession
) -> AutomationRule:
    try:
        automation_service.validate_metric(payload.metric_key)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    # Sem essa checagem, o formulário deixava criar duas regras idênticas
    # (mesmo nome, canal, indicador, condição e intervalo) — reproduzido
    # no relatório de 16/09 testando o modo de template.
    nome_normalizado = payload.name.strip()
    existe = db.scalar(
        select(AutomationRule).where(func.lower(AutomationRule.name) == nome_normalizado.lower())
    )
    if existe is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Já existe uma automação chamada \"{existe.name}\". Escolha outro nome.",
        )
    rule = AutomationRule(**payload.model_dump(), created_by=current_user.cd_usuario)
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return rule


@router.patch("/rules/{rule_id}", response_model=AutomationRuleResponse)
def update_rule(
    rule_id: int,
    payload: AutomationRuleUpdate,
    _: AdminUser,
    db: DbSession,
) -> AutomationRule:
    rule = db.get(AutomationRule, rule_id)
    if rule is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Automação não encontrada.")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(rule, field, value)
    if rule.delivery_mode == "text" and not rule.message_template:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "message_template é obrigatório."
        )
    if rule.delivery_mode == "template" and not rule.template_name:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "template_name é obrigatório."
        )
    db.commit()
    db.refresh(rule)
    return rule


@router.get("/deliveries", response_model=list[AutomationDeliveryResponse])
def list_deliveries(
    _: AdminUser,
    db: DbSession,
    rule_id: int | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
) -> list[AutomationDelivery]:
    query = select(AutomationDelivery)
    if rule_id is not None:
        query = query.where(AutomationDelivery.rule_id == rule_id)
    return list(
        db.scalars(query.order_by(AutomationDelivery.id.desc()).limit(limit)).all()
    )


@router.get("/recipients", response_model=list[AutomationRecipientResponse])
def list_recipients(_: AdminUser, db: DbSession) -> list[AutomationRecipientResponse]:
    """Todos os destinatários cadastrados nas regras (sem repetir), com as
    regras em que cada um aparece — lista "Ver todos" da tela de automações."""
    return automation_service.list_recipients(db)


# POST com corpo em vez de DELETE com query string: e-mail/telefone não vão
# parar na URL (nem no log de acesso do nginx).
@router.post("/recipients/remove", response_model=AutomationRecipientRemoveResponse)
def remove_recipient(
    payload: AutomationRecipientRemoveRequest, current_user: AdminUser, db: DbSession
) -> AutomationRecipientRemoveResponse:
    try:
        return automation_service.remove_recipient(
            db, payload.channel, payload.recipient, removed_by=current_user.cd_usuario
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc


@router.post("/rules/{rule_id}/run", response_model=AutomationRunResponse)
def run_now(
    rule_id: int, current_user: AdminUser, db: DbSession
) -> AutomationRunResponse:
    rule = db.get(AutomationRule, rule_id)
    if rule is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Automação não encontrada.")
    try:
        return automation_service.execute_rule(
            db, rule, triggered_by=current_user.cd_usuario
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


@router.post("/test", response_model=AutomationTestResponse)
def send_test(
    payload: AutomationTestRequest, current_user: AdminUser, db: DbSession
) -> AutomationTestResponse:
    """Envia (ou só pré-visualiza, com send=false) a mensagem de uma regra
    salva ou do formulário ainda não salvo, com o valor real do indicador e
    sem avaliar a condição. Não grava no histórico de entregas."""
    if payload.rule_id is not None:
        rule = db.get(AutomationRule, payload.rule_id)
        if rule is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Automação não encontrada.")
    else:
        missing = [
            field
            for field in ("name", "channel", "metric_key")
            if not getattr(payload, field)
        ]
        if missing:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"Campos obrigatórios sem rule_id: {', '.join(missing)}.",
            )
        # Regra transitória: nunca é adicionada à sessão, só serve pra renderizar.
        rule = AutomationRule(
            name=payload.name,
            channel=payload.channel,
            metric_key=payload.metric_key,
            operator=payload.operator,
            threshold_value=payload.threshold_value,
            recipients=[item.strip() for item in payload.recipients if item.strip()],
            delivery_mode=payload.delivery_mode,
            message_template=payload.message_template,
            template_name=payload.template_name,
            template_language=payload.template_language,
            template_components=payload.template_components,
        )
    if payload.send and not rule.recipients:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Informe ao menos um destinatário."
        )

    try:
        metric_value, composed, results = automation_service.send_test(
            db, rule, send=payload.send, triggered_by=current_user.cd_usuario
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    except Exception as exc:  # consulta do indicador (Oracle) fora do ar etc.
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            "Não foi possível ler o valor atual do indicador.",
        ) from exc

    return AutomationTestResponse(
        channel=rule.channel,
        metric_value=metric_value,
        rendered_subject=composed.subject,
        rendered_body=composed.body,
        rendered_html=(
            automation_service.html_with_data_uris(composed)
            if rule.channel == "email"
            else None
        ),
        preview_images=(
            automation_service.preview_images(composed)
            if rule.channel in ("telegram", "whatsapp")
            else []
        ),
        sent=payload.send,
        results=[
            AutomationTestResult(
                recipient=automation_service.normalize_recipient(rule.channel, recipient),
                status=automation_service.delivery_status(result),
                detail=result.detail,
            )
            for recipient, result in results
        ],
    )


@router.get("/telegram/chats", response_model=TelegramChatsResponse)
def telegram_chats(_: AdminUser) -> TelegramChatsResponse:
    """Chats que mandaram /start pro bot (ou grupos onde ele foi adicionado)
    nas últimas 24h — preenche o destinatário sem caçar chat_id na mão."""
    try:
        username, chats = TelegramNotifier().discover_chats()
    except TelegramError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    return TelegramChatsResponse(
        bot_username=username,
        chats=[TelegramChatOption(**vars(chat)) for chat in chats],
    )


@router.post("/run-due", response_model=AutomationDueResponse)
def run_due(_: AdminUser, db: DbSession) -> AutomationDueResponse:
    results = automation_service.run_due_rules(db, now=datetime.now(UTC))
    return AutomationDueResponse(processed=len(results), results=results)