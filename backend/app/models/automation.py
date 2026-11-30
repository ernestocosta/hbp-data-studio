from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.postgres.session import Base


class AutomationRule(Base):
    __tablename__ = "automation_rules"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(160))
    channel: Mapped[str] = mapped_column(
        String(16), default="whatsapp", server_default="whatsapp"
    )  # "whatsapp" | "telegram" | "webpush" — ver app/notify/registry.py
    metric_key: Mapped[str] = mapped_column(String(120), index=True)
    # "threshold" (compara o valor atual com threshold_value) ou "pct_change"
    # (compara a variação % do valor atual vs. a última execução desta regra com
    # threshold_value) — ver automation_service.execute_rule.
    condition_type: Mapped[str] = mapped_column(
        String(16), default="threshold", server_default="threshold"
    )
    operator: Mapped[str] = mapped_column(String(8))
    threshold_value: Mapped[float] = mapped_column(Float)
    schedule_label: Mapped[str] = mapped_column(String(100), default="Diariamente")
    schedule_interval_minutes: Mapped[int] = mapped_column(Integer, default=1440)
    timezone: Mapped[str] = mapped_column(String(64), default="America/Sao_Paulo")
    next_run_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    # Formato depende do channel: telefone com DDI (whatsapp), chat_id (telegram)
    # ou cd_usuario da plataforma (webpush).
    recipients: Mapped[list[str]] = mapped_column(JSON)
    # delivery_mode/template_* só têm efeito no channel "whatsapp" — os demais
    # notifiers ignoram esses campos (não têm conceito de template aprovado).
    delivery_mode: Mapped[str] = mapped_column(String(16), default="text")
    message_template: Mapped[str | None] = mapped_column(Text, nullable=True)
    template_name: Mapped[str | None] = mapped_column(String(512), nullable=True)
    template_language: Mapped[str | None] = mapped_column(String(16), nullable=True)
    template_components: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )
    created_by: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    deliveries: Mapped[list["AutomationDelivery"]] = relationship(
        back_populates="rule", cascade="all, delete-orphan"
    )


class AutomationDelivery(Base):
    __tablename__ = "automation_deliveries"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    rule_id: Mapped[int] = mapped_column(
        ForeignKey("automation_rules.id", ondelete="CASCADE"), index=True
    )
    triggered_by: Mapped[str] = mapped_column(String(20))
    metric_value: Mapped[float] = mapped_column(Float)
    threshold_matched: Mapped[bool] = mapped_column(Boolean)
    # 320 = tamanho máximo de um endereço de e-mail (RFC 3696); com 32 um
    # e-mail comum já estourava a coluna.
    recipient: Mapped[str | None] = mapped_column(String(320), nullable=True)
    status: Mapped[str] = mapped_column(String(24), index=True)
    provider_message_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    # O que de fato saiu (ou sairia, em dry-run) — com as variáveis já trocadas.
    rendered_subject: Mapped[str | None] = mapped_column(String(300), nullable=True)
    rendered_body: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    rule: Mapped[AutomationRule] = relationship(back_populates="deliveries")
