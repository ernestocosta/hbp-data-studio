from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Operator = Literal[">", ">=", "<", "<=", "==", "!="]
DeliveryMode = Literal["text", "template"]
Channel = Literal["whatsapp", "telegram", "webpush", "email"]
ConditionType = Literal["threshold", "pct_change"]


class AutomationRuleCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    channel: Channel = "whatsapp"
    metric_key: str = Field(min_length=2, max_length=120)
    condition_type: ConditionType = "threshold"
    operator: Operator
    threshold_value: float
    schedule_label: str = Field(default="Diariamente", max_length=100)
    schedule_interval_minutes: int = Field(default=1440, ge=1, le=525600)
    timezone: str = Field(default="America/Sao_Paulo", max_length=64)
    next_run_at: datetime | None = None
    recipients: list[str] = Field(min_length=1, max_length=100)
    delivery_mode: DeliveryMode = "text"
    message_template: str | None = Field(default=None, max_length=4096)
    template_name: str | None = Field(default=None, max_length=512)
    template_language: str | None = Field(default=None, max_length=16)
    template_components: list[dict] | None = None
    is_active: bool = True

    @model_validator(mode="after")
    def validate_delivery(self) -> "AutomationRuleCreate":
        if self.delivery_mode == "text" and not self.message_template:
            raise ValueError("message_template é obrigatório no modo text")
        if self.delivery_mode == "template" and not self.template_name:
            raise ValueError("template_name é obrigatório no modo template")
        return self


class AutomationRuleUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    channel: Channel | None = None
    condition_type: ConditionType | None = None
    operator: Operator | None = None
    threshold_value: float | None = None
    schedule_label: str | None = Field(default=None, max_length=100)
    schedule_interval_minutes: int | None = Field(default=None, ge=1, le=525600)
    timezone: str | None = Field(default=None, max_length=64)
    next_run_at: datetime | None = None
    recipients: list[str] | None = Field(default=None, min_length=1, max_length=100)
    delivery_mode: DeliveryMode | None = None
    message_template: str | None = Field(default=None, max_length=4096)
    template_name: str | None = Field(default=None, max_length=512)
    template_language: str | None = Field(default=None, max_length=16)
    template_components: list[dict] | None = None
    is_active: bool | None = None


class AutomationRuleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    channel: str
    metric_key: str
    condition_type: str
    operator: str
    threshold_value: float
    schedule_label: str
    schedule_interval_minutes: int
    timezone: str
    next_run_at: datetime | None
    recipients: list[str]
    delivery_mode: str
    message_template: str | None
    template_name: str | None
    template_language: str | None
    template_components: list[dict] | None
    is_active: bool
    created_by: str
    created_at: datetime
    updated_at: datetime


class AutomationDeliveryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    rule_id: int
    triggered_by: str
    metric_value: float
    threshold_matched: bool
    recipient: str | None
    status: str
    provider_message_id: str | None
    detail: str | None
    rendered_subject: str | None
    rendered_body: str | None
    created_at: datetime


class AutomationRunResponse(BaseModel):
    rule_id: int
    metric_key: str
    metric_value: float
    threshold_matched: bool
    deliveries: list[AutomationDeliveryResponse]


class AutomationDueResponse(BaseModel):
    processed: int
    results: list[AutomationRunResponse]


ChannelState = Literal["ready", "dry_run", "not_configured"]


class ChannelStatus(BaseModel):
    configured: bool
    # ready = envia de verdade; dry_run = simula sem enviar;
    # not_configured = o envio falha (canal sem modo de simulação).
    state: ChannelState
    provider: str
    sender: str | None = None


class AutomationStatusResponse(BaseModel):
    channels: dict[Channel, ChannelStatus]


class AutomationTestRequest(BaseModel):
    """Envio de teste avulso. Com rule_id, usa a regra salva (os demais campos
    são ignorados); sem ele, usa os campos do formulário ainda não salvo."""

    rule_id: int | None = None
    name: str | None = Field(default=None, max_length=160)
    channel: Channel | None = None
    metric_key: str | None = Field(default=None, max_length=120)
    operator: Operator = ">"
    threshold_value: float = 0
    recipients: list[str] = Field(default_factory=list, max_length=100)
    delivery_mode: DeliveryMode = "text"
    message_template: str | None = Field(default=None, max_length=4096)
    template_name: str | None = Field(default=None, max_length=512)
    template_language: str | None = Field(default=None, max_length=16)
    template_components: list[dict] | None = None
    # False = só monta a prévia, não envia nada.
    send: bool = True


class AutomationTestResult(BaseModel):
    recipient: str | None
    status: str
    detail: str | None


class AutomationTestResponse(BaseModel):
    channel: str
    metric_value: float
    rendered_subject: str
    rendered_body: str
    # Só no canal e-mail — a tela mostra a prévia num iframe isolado.
    rendered_html: str | None = None
    # Gráficos (data: URI) dos canais sem HTML que também levam o painel (Telegram).
    preview_images: list[str] = Field(default_factory=list)
    sent: bool
    results: list[AutomationTestResult]


class TelegramChatOption(BaseModel):
    chat_id: str
    type: str
    name: str
    username: str | None = None


class TelegramChatsResponse(BaseModel):
    bot_username: str | None
    chats: list[TelegramChatOption]


class MetricOption(BaseModel):
    key: str
    label: str


class AutomationRecipientRule(BaseModel):
    id: int
    name: str
    is_active: bool


class AutomationRecipientResponse(BaseModel):
    """Um destinatário (e-mail, telefone, chat_id ou cd_usuario) e as regras
    em que ele está cadastrado."""

    channel: str
    recipient: str
    rules: list[AutomationRecipientRule]


class AutomationRecipientRemoveRequest(BaseModel):
    channel: Channel
    recipient: str = Field(min_length=1, max_length=320)


class AutomationRecipientRemoveResponse(BaseModel):
    channel: str
    recipient: str
    updated_rules: list[AutomationRecipientRule]
    paused_rules: list[AutomationRecipientRule]
