from datetime import UTC, datetime
from secrets import compare_digest
from typing import Annotated

import pyotp
from fastapi import APIRouter, Depends, HTTPException, Response, status
from jwt import PyJWTError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies.access import user_domain_slugs, user_role_slugs
from app.api.dependencies.auth import CurrentUser, get_current_user
from app.auth.mv_auth import MvAuthError, MvUserProfile, authenticate
from app.auth.security import create_token, decode_token
from app.core.config import get_settings
from app.database.postgres.session import get_db
from app.models.access import (
    AccessAuditEvent,
    AccessDomain,
    AccessRole,
    UserAccessAssignment,
)
from app.models.platform import PlatformUser
from app.services import access_request_service, usuarios_studio
from app.schemas.auth import (
    LoginRequest,
    LoginResponse,
    MfaEnableRequest,
    MfaRequiredResponse,
    MfaSetupResponse,
    MfaVerifyRequest,
    UsuarioResponse,
)

router = APIRouter(prefix="/auth", tags=["auth"])
DbSession = Annotated[Session, Depends(get_db)]
AuthenticatedUser = Annotated[CurrentUser, Depends(get_current_user)]
MFA_PENDING_EXPIRE_MINUTES = 5


def _authenticate_local_admin(payload: LoginRequest) -> MvUserProfile | None:
    settings = get_settings()
    if (
        settings.app_env.lower() != "development"
        or not settings.local_admin_user
        or not settings.local_admin_password
    ):
        return None

    usuario_configurado = settings.local_admin_user.strip().casefold()
    usuario_informado = payload.usuario.strip().casefold()
    if not compare_digest(usuario_informado, usuario_configurado):
        return None
    if not compare_digest(payload.senha, settings.local_admin_password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Credenciais inválidas.")

    return MvUserProfile(
        cd_usuario=settings.local_admin_user.strip(),
        nm_usuario=settings.local_admin_name,
        ds_email=None,
        tp_privilegio=None,
    )


def _authenticate_local_faturamento(payload: LoginRequest) -> MvUserProfile | None:
    settings = get_settings()
    if (
        settings.app_env.lower() != "development"
        or not settings.local_faturamento_user
        or not settings.local_faturamento_password
    ):
        return None
    configured = settings.local_faturamento_user.strip()
    if not compare_digest(payload.usuario.strip().casefold(), configured.casefold()):
        return None
    if not compare_digest(payload.senha, settings.local_faturamento_password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Credenciais invalidas.")
    return MvUserProfile(
        cd_usuario=configured,
        nm_usuario=settings.local_faturamento_name,
        ds_email=None,
        tp_privilegio=None,
    )


def _authenticate_local_bi(payload: LoginRequest) -> MvUserProfile | None:
    settings = get_settings()
    if (
        settings.app_env.lower() != "development"
        or not settings.local_bi_user
        or not settings.local_bi_password
    ):
        return None
    configured = settings.local_bi_user.strip()
    if not compare_digest(payload.usuario.strip().casefold(), configured.casefold()):
        return None
    if not compare_digest(payload.senha, settings.local_bi_password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Credenciais invalidas.")
    return MvUserProfile(
        cd_usuario=configured,
        nm_usuario=settings.local_bi_name,
        ds_email=None,
        tp_privilegio=None,
    )


def _ensure_admin_assignment(db: Session, platform_user: PlatformUser) -> None:
    role = db.scalar(select(AccessRole).where(AccessRole.slug == "admin"))
    if role is None:
        return

    assignment = db.scalar(
        select(UserAccessAssignment).where(
            UserAccessAssignment.cd_usuario == platform_user.cd_usuario,
            UserAccessAssignment.role_id == role.id,
            UserAccessAssignment.domain_id.is_(None),
            UserAccessAssignment.organizational_unit_id.is_(None),
        )
    )
    if assignment is not None:
        assignment.is_active = True
        assignment.revoked_at = None
        assignment.revoked_by = None
        return

    assignment = UserAccessAssignment(
        cd_usuario=platform_user.cd_usuario,
        role_id=role.id,
        granted_by=platform_user.cd_usuario,
    )
    db.add(assignment)
    db.flush()
    db.add(
        AccessAuditEvent(
            actor_cd_usuario=platform_user.cd_usuario,
            action="access.local_admin_bootstrap",
            target_type="user_access_assignment",
            target_id=str(assignment.id),
            details={"environment": "development"},
        )
    )


def _ensure_faturamento_assignment(db: Session, platform_user: PlatformUser) -> None:
    role = db.scalar(select(AccessRole).where(AccessRole.slug == "viewer"))
    domain = db.scalar(select(AccessDomain).where(AccessDomain.slug == "faturamento"))
    if role is None or domain is None:
        return
    assignment = db.scalar(
        select(UserAccessAssignment).where(
            UserAccessAssignment.cd_usuario == platform_user.cd_usuario,
            UserAccessAssignment.role_id == role.id,
            UserAccessAssignment.domain_id == domain.id,
            UserAccessAssignment.organizational_unit_id.is_(None),
        )
    )
    if assignment is None:
        assignment = UserAccessAssignment(
            cd_usuario=platform_user.cd_usuario,
            role_id=role.id,
            domain_id=domain.id,
            granted_by=platform_user.cd_usuario,
        )
        db.add(assignment)
        db.flush()
        db.add(
            AccessAuditEvent(
                actor_cd_usuario=platform_user.cd_usuario,
                action="access.local_faturamento_bootstrap",
                target_type="user_access_assignment",
                target_id=str(assignment.id),
                details={"environment": "development", "domain": "faturamento"},
            )
        )
    else:
        assignment.is_active = True
        assignment.revoked_at = None
        assignment.revoked_by = None


def _ensure_bi_assignment(db: Session, platform_user: PlatformUser) -> None:
    role = db.scalar(select(AccessRole).where(AccessRole.slug == "creator"))
    domain = db.scalar(select(AccessDomain).where(AccessDomain.slug == "faturamento"))
    if role is None or domain is None:
        return
    assignment = db.scalar(
        select(UserAccessAssignment).where(
            UserAccessAssignment.cd_usuario == platform_user.cd_usuario,
            UserAccessAssignment.role_id == role.id,
            UserAccessAssignment.domain_id == domain.id,
            UserAccessAssignment.organizational_unit_id.is_(None),
        )
    )
    if assignment is None:
        assignment = UserAccessAssignment(
            cd_usuario=platform_user.cd_usuario,
            role_id=role.id,
            domain_id=domain.id,
            granted_by=platform_user.cd_usuario,
        )
        db.add(assignment)
        db.flush()
        db.add(
            AccessAuditEvent(
                actor_cd_usuario=platform_user.cd_usuario,
                action="access.local_bi_bootstrap",
                target_type="user_access_assignment",
                target_id=str(assignment.id),
                details={"environment": "development", "domain": "faturamento"},
            )
        )
    else:
        assignment.is_active = True
        assignment.revoked_at = None
        assignment.revoked_by = None


def _authenticate_presidente(payload: LoginRequest) -> MvUserProfile | None:
    """Conta local da Presidencia. Diferente dos bypasses acima, vale em QUALQUER
    ambiente (inclusive producao), porque o presidente nao tem usuario no Soul MV.
    So enxerga paineis/indicadores (papel `manager` global) — nunca Studio,
    SQL Lab, weKnow nem administracao. Senha trocavel por PRESIDENTE_PASSWORD."""
    settings = get_settings()
    if not settings.presidente_user or not settings.presidente_password:
        return None
    configured = settings.presidente_user.strip()
    if not compare_digest(
        payload.usuario.strip().casefold().encode(), configured.casefold().encode()
    ):
        return None
    if not compare_digest(payload.senha.encode(), settings.presidente_password.encode()):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Credenciais invalidas.")
    return MvUserProfile(
        cd_usuario=configured,
        nm_usuario=settings.presidente_name,
        ds_email=None,
        tp_privilegio=None,
    )


def _ensure_presidente_assignment(db: Session, platform_user: PlatformUser) -> None:
    """Papel `manager` (consulta + exportacao) sem dominio = acesso global de
    leitura a todos os setores, sem nenhum papel de desenvolvimento."""
    role = db.scalar(select(AccessRole).where(AccessRole.slug == "manager"))
    if role is None:
        return
    assignment = db.scalar(
        select(UserAccessAssignment).where(
            UserAccessAssignment.cd_usuario == platform_user.cd_usuario,
            UserAccessAssignment.role_id == role.id,
            UserAccessAssignment.domain_id.is_(None),
            UserAccessAssignment.organizational_unit_id.is_(None),
        )
    )
    if assignment is None:
        assignment = UserAccessAssignment(
            cd_usuario=platform_user.cd_usuario,
            role_id=role.id,
            granted_by=platform_user.cd_usuario,
        )
        db.add(assignment)
        db.flush()
        db.add(
            AccessAuditEvent(
                actor_cd_usuario=platform_user.cd_usuario,
                action="access.presidente_bootstrap",
                target_type="user_access_assignment",
                target_id=str(assignment.id),
                details={"role": "manager", "scope": "global"},
            )
        )
    else:
        assignment.is_active = True
        assignment.revoked_at = None
        assignment.revoked_by = None
        assignment.expires_at = None


def _build_login_response(db: Session, platform_user: PlatformUser) -> LoginResponse:
    token = create_token(subject=platform_user.cd_usuario, role=platform_user.role)
    current_user = CurrentUser(cd_usuario=platform_user.cd_usuario, role=platform_user.role)
    return LoginResponse(
        access_token=token,
        usuario=UsuarioResponse(
            cd_usuario=platform_user.cd_usuario,
            nome=platform_user.nm_usuario,
            email=platform_user.ds_email,
            role=platform_user.role,
            domains=user_domain_slugs(db, current_user),
            roles=user_role_slugs(db, current_user),
            mfa_enabled=platform_user.totp_enabled,
            pending=access_request_service.is_pending(db, platform_user.cd_usuario),
            **usuarios_studio.extras_do_usuario(db, platform_user),
        ),
    )


@router.post("/login", response_model=LoginResponse | MfaRequiredResponse)
def login(payload: LoginRequest, db: DbSession) -> LoginResponse | MfaRequiredResponse:
    # Conta criada pelo admin em "Cadastro de usuários": senha própria, sem Soul MV.
    try:
        conta_studio = usuarios_studio.autenticar(db, payload.usuario, payload.senha)
    except usuarios_studio.LoginStudioErro as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(exc)) from exc
    if conta_studio is not None:
        conta_studio.last_login_at = datetime.now(UTC)
        db.commit()
        db.refresh(conta_studio)
        if conta_studio.totp_enabled:
            return MfaRequiredResponse(
                mfa_token=create_token(
                    subject=conta_studio.cd_usuario,
                    role=conta_studio.role,
                    kind="mfa_pending",
                    expires_minutes=MFA_PENDING_EXPIRE_MINUTES,
                )
            )
        return _build_login_response(db, conta_studio)

    perfil = _authenticate_local_admin(payload)
    is_local_admin = perfil is not None
    is_local_faturamento = False
    is_local_bi = False
    if perfil is None:
        perfil = _authenticate_local_faturamento(payload)
        is_local_faturamento = perfil is not None
    if perfil is None:
        perfil = _authenticate_local_bi(payload)
        is_local_bi = perfil is not None
    is_presidente = False
    if perfil is None:
        perfil = _authenticate_presidente(payload)
        is_presidente = perfil is not None
    is_local_bypass = is_local_admin or is_local_faturamento or is_local_bi or is_presidente
    if perfil is None:
        try:
            perfil = authenticate(payload.usuario, payload.senha)
        except MvAuthError as exc:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(exc)) from exc

    platform_user = db.get(PlatformUser, perfil.cd_usuario)
    is_new_user = platform_user is None
    if platform_user is None:
        platform_user = PlatformUser(
            cd_usuario=perfil.cd_usuario,
            nm_usuario=perfil.nm_usuario,
            ds_email=perfil.ds_email,
            tp_privilegio_mv=perfil.tp_privilegio,
            role="admin" if is_local_admin else "usuario",
            auth_source="local" if is_local_bypass else "soulmv",
        )
        db.add(platform_user)
    else:
        # Atualiza dados de cadastro a cada login, mas nunca sobrescreve `role`
        # (promoção a gestor/admin é manual, feita direto no Postgres).
        platform_user.nm_usuario = perfil.nm_usuario
        platform_user.ds_email = perfil.ds_email
        platform_user.tp_privilegio_mv = perfil.tp_privilegio
        if is_local_admin:
            platform_user.role = "admin"

    platform_user.last_login_at = datetime.now(UTC)
    db.flush()
    if not is_local_bypass:
        # Só logins reais no SoulMV passam pelo fluxo de aprovação — os bypasses
        # locais de desenvolvimento sempre têm acesso liberado.
        access_request_service.sync_soulmv_login(
            db, platform_user, is_new_user=is_new_user
        )
    if is_local_admin:
        _ensure_admin_assignment(db, platform_user)
    if is_local_faturamento:
        platform_user.role = "usuario"
        _ensure_faturamento_assignment(db, platform_user)
    if is_local_bi:
        platform_user.role = "usuario"
        _ensure_bi_assignment(db, platform_user)
    if is_presidente:
        platform_user.role = "usuario"
        _ensure_presidente_assignment(db, platform_user)
    db.commit()
    db.refresh(platform_user)

    if platform_user.totp_enabled:
        # Senha certa, mas falta o segundo fator — token de acesso normal só sai
        # depois de confirmar o codigo em /auth/mfa/verify.
        mfa_token = create_token(
            subject=platform_user.cd_usuario,
            role=platform_user.role,
            kind="mfa_pending",
            expires_minutes=MFA_PENDING_EXPIRE_MINUTES,
        )
        return MfaRequiredResponse(mfa_token=mfa_token)

    return _build_login_response(db, platform_user)


@router.post("/mfa/verify", response_model=LoginResponse)
def verify_mfa(payload: MfaVerifyRequest, db: DbSession) -> LoginResponse:
    try:
        token_payload = decode_token(payload.mfa_token)
    except PyJWTError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token invalido ou expirado.") from exc
    if token_payload.get("kind") != "mfa_pending":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token nao e de verificacao de MFA.")
    platform_user = db.get(PlatformUser, token_payload["sub"])
    if platform_user is None or not platform_user.totp_enabled or not platform_user.totp_secret:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "MFA nao configurado para este usuario.")
    if not pyotp.TOTP(platform_user.totp_secret).verify(payload.code, valid_window=1):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Codigo invalido.")
    return _build_login_response(db, platform_user)


@router.post("/mfa/setup", response_model=MfaSetupResponse)
def setup_mfa(user: AuthenticatedUser, db: DbSession) -> MfaSetupResponse:
    """Gera um novo segredo TOTP (ainda nao habilita) — o app autenticador (Google
    Authenticator, Authy...) le o `otpauth_url` (QR code) ou digita o `secret` a mao.
    Chamar de novo antes de confirmar em /mfa/enable troca o segredo pendente."""
    platform_user = db.get(PlatformUser, user.cd_usuario)
    if platform_user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuario nao encontrado.")
    secret = pyotp.random_base32()
    platform_user.totp_secret = secret
    platform_user.totp_enabled = False
    db.commit()
    otpauth_url = pyotp.TOTP(secret).provisioning_uri(
        name=platform_user.cd_usuario, issuer_name=get_settings().app_name
    )
    return MfaSetupResponse(secret=secret, otpauth_url=otpauth_url)


@router.post("/mfa/enable", status_code=status.HTTP_204_NO_CONTENT)
def enable_mfa(payload: MfaEnableRequest, user: AuthenticatedUser, db: DbSession) -> Response:
    platform_user = db.get(PlatformUser, user.cd_usuario)
    if platform_user is None or not platform_user.totp_secret:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Gere o segredo em /auth/mfa/setup antes de habilitar.",
        )
    if not pyotp.TOTP(platform_user.totp_secret).verify(payload.code, valid_window=1):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Codigo invalido.")
    platform_user.totp_enabled = True
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/mfa/disable", status_code=status.HTTP_204_NO_CONTENT)
def disable_mfa(user: AuthenticatedUser, db: DbSession) -> Response:
    platform_user = db.get(PlatformUser, user.cd_usuario)
    if platform_user is not None:
        platform_user.totp_enabled = False
        platform_user.totp_secret = None
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UsuarioResponse)
def me(
    current_user: AuthenticatedUser,
    db: DbSession,
) -> UsuarioResponse:
    platform_user = db.get(PlatformUser, current_user.cd_usuario)
    if platform_user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuário não encontrado.")
    return UsuarioResponse(
        cd_usuario=platform_user.cd_usuario,
        nome=platform_user.nm_usuario,
        email=platform_user.ds_email,
        role=platform_user.role,
        domains=user_domain_slugs(db, current_user),
        roles=user_role_slugs(db, current_user),
        mfa_enabled=platform_user.totp_enabled,
        pending=access_request_service.is_pending(db, platform_user.cd_usuario),
        **usuarios_studio.extras_do_usuario(db, platform_user),
    )