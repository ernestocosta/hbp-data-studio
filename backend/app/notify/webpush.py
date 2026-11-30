from app.core.config import get_settings
from app.database.postgres.session import SessionLocal
from app.notify.base import NotificationMessage, NotificationResult
from app.services import push_service


class WebPushNotifier:
    """`recipient` aqui é o `cd_usuario` — internamente busca todas as inscrições
    (navegadores/dispositivos) desse usuário no Postgres e envia pra cada uma.
    """

    provider = "web_push_vapid"
    simulates_when_unconfigured = False

    @property
    def configured(self) -> bool:
        return bool(get_settings().vapid_private_key)

    def send(self, message: NotificationMessage) -> NotificationResult:
        if not message.recipient:
            return NotificationResult(
                ok=False, detail="Web Push exige recipient=cd_usuario"
            )
        # Sem essa checagem, push_service levantava RuntimeError e a execução da
        # regra inteira terminava em 500, sem registrar nada no histórico.
        if not self.configured:
            return NotificationResult(
                ok=False, detail="VAPID_PRIVATE_KEY não configurada"
            )

        db = SessionLocal()
        try:
            enviados, falhas = push_service.enviar_para_usuario(
                db, message.recipient, message.title, message.body
            )
        finally:
            db.close()

        if enviados == 0:
            return NotificationResult(ok=False, detail=f"0 enviados, {falhas} falhas")
        return NotificationResult(
            ok=True, detail=f"{enviados} enviados, {falhas} falhas"
        )
