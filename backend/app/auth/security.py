from datetime import datetime, timedelta, timezone
from typing import Any, Literal

import jwt

from app.core.config import get_settings

TokenKind = Literal["access", "refresh", "mfa_pending"]


def create_token(
    subject: str,
    role: str,
    kind: TokenKind = "access",
    expires_minutes: int | None = None,
) -> str:
    settings = get_settings()
    minutes = expires_minutes or (
        settings.jwt_access_expire_minutes
        if kind == "access"
        else settings.jwt_access_expire_minutes * 3
    )
    now = datetime.now(timezone.utc)
    payload = {
        "sub": subject,
        "role": role,
        "kind": kind,
        "iat": now,
        "exp": now + timedelta(minutes=minutes),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)


def decode_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    return jwt.decode(token, settings.secret_key, algorithms=[settings.jwt_algorithm])
