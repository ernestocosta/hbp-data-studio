from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database.postgres.session import Base


class WhatsAppContact(Base):
    """Número autorizado a conversar com o bot de consultas do WhatsApp.

    Só quem está aqui (e ativo) recebe resposta. `scopes` limita o que a pessoa
    pode consultar pelo prefixo da métrica ("faturamento", "prontuario") —
    "*" libera tudo. `phone_key` é o número sem o 9 extra do celular, pra casar
    55 91 9xxxx-xxxx com o formato antigo que o WhatsApp às vezes devolve.
    """

    __tablename__ = "whatsapp_contacts"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(160))
    phone: Mapped[str] = mapped_column(String(20))
    phone_key: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    cd_usuario: Mapped[str | None] = mapped_column(String(20), nullable=True)
    scopes: Mapped[list[str]] = mapped_column(JSON)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    created_by: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    last_message_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class WhatsAppBotMessage(Base):
    """Auditoria do bot: toda mensagem recebida, o que foi respondido e por quê."""

    __tablename__ = "whatsapp_bot_messages"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    # id da mensagem no WAHA — o webhook pode reenviar o mesmo evento.
    message_id: Mapped[str | None] = mapped_column(String(200), nullable=True, index=True)
    chat_id: Mapped[str] = mapped_column(String(80), index=True)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    contact_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("whatsapp_contacts.id", ondelete="SET NULL"), nullable=True
    )
    text_in: Mapped[str | None] = mapped_column(Text, nullable=True)
    command: Mapped[str | None] = mapped_column(String(40), nullable=True)
    reply: Mapped[str | None] = mapped_column(Text, nullable=True)
    # answered | error | rate_limited | ignored | ignored_unauth | morning_sent |
    # morning_error  (unauthorized/unauth_notified: registros antigos)
    status: Mapped[str] = mapped_column(String(20), index=True)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )
