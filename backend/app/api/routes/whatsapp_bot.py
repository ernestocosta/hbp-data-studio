import hmac
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies.auth import CurrentUser, require_role
from app.core.config import get_settings
from app.database.postgres.session import get_db
from app.models.whatsapp_bot import WhatsAppBotMessage, WhatsAppContact
from app.services import whatsapp_bot_service as bot

# ---------------------------------------------------------------------------
# Webhook do WAHA (rede interna do compose; protegido por token na URL)
# ---------------------------------------------------------------------------
inbound_router = APIRouter(prefix="/whatsapp", tags=["whatsapp-bot"])


def _inbound_token() -> str:
    settings = get_settings()
    return settings.whatsapp_bot_token or settings.n8n_whatsapp_token


@inbound_router.post("/inbound")
async def inbound(
    request: Request,
    background: BackgroundTasks,
    token: str = Query(default=""),
) -> dict:
    """Recebe os eventos do WAHA (WHATSAPP_HOOK_URL). Responde 200 na hora e
    processa em background — a consulta ao Oracle pode demorar, e o WAHA
    reenvia o evento se o webhook não responder rápido."""
    expected = _inbound_token()
    if not expected or not hmac.compare_digest(token, expected):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token inválido.")
    try:
        body = await request.json()
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "JSON inválido.") from exc
    # message = texto; poll.vote / poll.vote.failed = voto na enquete do menu.
    if not isinstance(body, dict) or body.get("event") not in ("message", "poll.vote", "poll.vote.failed"):
        return {"ok": True, "ignored": True}
    background.add_task(bot.handle_webhook, body)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Administração (tela Automações e WhatsApp)
# ---------------------------------------------------------------------------
router = APIRouter(prefix="/admin/whatsapp-bot", tags=["admin-whatsapp-bot"])
AdminUser = Annotated[CurrentUser, Depends(require_role("admin"))]
DbSession = Annotated[Session, Depends(get_db)]


def _validate_scopes(value: list[str]) -> list[str]:
    scopes = sorted({item.strip().lower() for item in value if item and item.strip()})
    invalid = [item for item in scopes if item not in bot.VALID_SCOPES]
    if invalid:
        raise ValueError(f"Escopo inválido: {', '.join(invalid)}")
    if not scopes:
        raise ValueError("Informe ao menos um escopo.")
    return ["*"] if "*" in scopes else scopes


class ContactCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    phone: str = Field(min_length=8, max_length=30)
    cd_usuario: str | None = Field(default=None, max_length=20)
    scopes: list[str] = Field(default_factory=lambda: ["*"])
    is_active: bool = True

    @field_validator("scopes")
    @classmethod
    def _scopes(cls, value: list[str]) -> list[str]:
        return _validate_scopes(value)


class ContactUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    phone: str | None = Field(default=None, min_length=8, max_length=30)
    cd_usuario: str | None = Field(default=None, max_length=20)
    scopes: list[str] | None = None
    is_active: bool | None = None

    @field_validator("scopes")
    @classmethod
    def _scopes(cls, value: list[str] | None) -> list[str] | None:
        return None if value is None else _validate_scopes(value)


class ContactResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    phone: str
    cd_usuario: str | None
    scopes: list[str]
    is_active: bool
    created_by: str
    created_at: datetime
    last_message_at: datetime | None


class BotMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    chat_id: str
    phone: str | None
    contact_id: int | None
    text_in: str | None
    command: str | None
    reply: str | None
    status: str
    detail: str | None
    created_at: datetime


class BotStatusResponse(BaseModel):
    configured: bool
    inbound_token: bool
    waha_base_url: str
    contacts_active: int


class SimulateRequest(BaseModel):
    contact_id: int
    text: str = Field(max_length=2000)


class SimulateResponse(BaseModel):
    command: str
    reply: str


def _normalized_phone(raw: str) -> str:
    phone = bot.normalize_phone(raw)
    if phone is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Telefone inválido — use 55 + DDD + número.",
        )
    return phone


def _ensure_unique(db: Session, phone: str, ignore_id: int | None = None) -> None:
    existing = db.scalar(
        select(WhatsAppContact).where(WhatsAppContact.phone_key == bot.phone_key(phone))
    )
    if existing is not None and existing.id != ignore_id:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Este número já está cadastrado para {existing.name}.",
        )


@router.get("/status", response_model=BotStatusResponse)
def bot_status(_: AdminUser, db: DbSession) -> BotStatusResponse:
    settings = get_settings()
    ativos = db.scalars(select(WhatsAppContact.id).where(WhatsAppContact.is_active.is_(True))).all()
    return BotStatusResponse(
        configured=bot.configured(),
        inbound_token=bool(_inbound_token()),
        waha_base_url=settings.waha_base_url,
        contacts_active=len(ativos),
    )


@router.get("/contacts", response_model=list[ContactResponse])
def list_contacts(_: AdminUser, db: DbSession) -> list[WhatsAppContact]:
    return list(db.scalars(select(WhatsAppContact).order_by(WhatsAppContact.name)).all())


@router.post("/contacts", response_model=ContactResponse, status_code=status.HTTP_201_CREATED)
def create_contact(
    payload: ContactCreate, current_user: AdminUser, db: DbSession
) -> WhatsAppContact:
    phone = _normalized_phone(payload.phone)
    _ensure_unique(db, phone)
    contact = WhatsAppContact(
        name=payload.name.strip(),
        phone=phone,
        phone_key=bot.phone_key(phone),
        cd_usuario=(payload.cd_usuario or "").strip().upper() or None,
        scopes=payload.scopes,
        is_active=payload.is_active,
        created_by=current_user.cd_usuario,
    )
    db.add(contact)
    db.commit()
    db.refresh(contact)
    return contact


@router.patch("/contacts/{contact_id}", response_model=ContactResponse)
def update_contact(
    contact_id: int, payload: ContactUpdate, _: AdminUser, db: DbSession
) -> WhatsAppContact:
    contact = db.get(WhatsAppContact, contact_id)
    if contact is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Contato não encontrado.")
    data = payload.model_dump(exclude_unset=True)
    if data.get("phone"):
        phone = _normalized_phone(data.pop("phone"))
        _ensure_unique(db, phone, ignore_id=contact.id)
        contact.phone = phone
        contact.phone_key = bot.phone_key(phone)
    data.pop("phone", None)
    if "cd_usuario" in data:
        data["cd_usuario"] = (data["cd_usuario"] or "").strip().upper() or None
    if data.get("name"):
        data["name"] = data["name"].strip()
    for field, value in data.items():
        if value is not None or field == "cd_usuario":
            setattr(contact, field, value)
    db.commit()
    db.refresh(contact)
    return contact


@router.delete("/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact(contact_id: int, _: AdminUser, db: DbSession) -> None:
    contact = db.get(WhatsAppContact, contact_id)
    if contact is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Contato não encontrado.")
    db.delete(contact)
    db.commit()


class WelcomeResponse(BaseModel):
    ok: bool
    detail: str | None = None


@router.post("/contacts/{contact_id}/welcome", response_model=WelcomeResponse)
def welcome_contact(contact_id: int, _: AdminUser, db: DbSession) -> WelcomeResponse:
    """Manda agora a mensagem de boas-vindas (apresentação + resumo dos
    indicadores) pro contato — pra ele não esperar o resumo da manhã."""
    contact = db.get(WhatsAppContact, contact_id)
    if contact is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Contato não encontrado.")
    if not contact.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, "Contato pausado — ative antes de enviar.")
    if not bot.configured():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "WAHA não configurado.")
    log = bot.send_welcome(db, contact)
    return WelcomeResponse(ok=log.status == bot.STATUS_ANSWERED, detail=log.detail)


@router.get("/messages", response_model=list[BotMessageResponse])
def list_messages(
    _: AdminUser,
    db: DbSession,
    limit: int = Query(default=50, ge=1, le=500),
) -> list[WhatsAppBotMessage]:
    return list(
        db.scalars(
            select(WhatsAppBotMessage).order_by(WhatsAppBotMessage.id.desc()).limit(limit)
        ).all()
    )


@router.post("/simulate", response_model=SimulateResponse)
def simulate(payload: SimulateRequest, _: AdminUser, db: DbSession) -> SimulateResponse:
    """Mostra o que o bot responderia para este contato (o bot é sempre ativo:
    responde qualquer mensagem), sem enviar pelo WhatsApp nem gravar no histórico."""
    contact = db.get(WhatsAppContact, payload.contact_id)
    if contact is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Contato não encontrado.")
    command, reply = bot.build_reply(
        contact.name,
        list(contact.scopes or []),
        payload.text,
        ai_answerer=bot.default_ai_answerer(),
    )
    return SimulateResponse(command=command, reply=reply)
