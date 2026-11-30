from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database.postgres.session import Base


class PushSubscription(Base):
    """Uma inscrição de Web Push por navegador/dispositivo — um usuário pode ter
    várias (celular, desktop, ...). `endpoint` é único por navegador/instalação.
    """

    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    cd_usuario: Mapped[str] = mapped_column(
        String(20), ForeignKey("platform_users.cd_usuario"), index=True
    )
    endpoint: Mapped[str] = mapped_column(String(500), unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
