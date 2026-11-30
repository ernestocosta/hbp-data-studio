from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database.postgres.session import Base


class PlatformUser(Base):
    """Cache do perfil do usuário autenticado no MV — nunca guarda senha.

    O papel (`role`) é decidido aqui, não a partir de TP_PRIVILEGIO do MV (ver
    app/auth/mv_auth.py) — todo login novo entra como "usuario"; promoção para
    "gestor"/"admin" é manual, feita diretamente nesta tabela.
    """

    __tablename__ = "platform_users"

    cd_usuario: Mapped[str] = mapped_column(String(20), primary_key=True)
    nm_usuario: Mapped[str] = mapped_column(String(200))
    ds_email: Mapped[str | None] = mapped_column(String(200), nullable=True)
    tp_privilegio_mv: Mapped[str | None] = mapped_column(String(5), nullable=True)
    role: Mapped[str] = mapped_column(
        String(20), default="usuario", server_default="usuario"
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )
    # "soulmv" (default) para contas validadas no MV; "local" só para os bypasses
    # de desenvolvimento (LOCAL_ADMIN_USER e afins) — usado hoje só para
    # referência/auditoria, já que nenhum dos dois guarda senha nesta tabela.
    auth_source: Mapped[str] = mapped_column(
        String(10), default="soulmv", server_default="soulmv"
    )
    # Soft-delete: preenchido quando um admin remove o acesso da conta (distinto
    # de `is_active=False`, que é uma desativação simples sem remoção). Uma conta
    # com `deleted_at` setado que volta a logar no MV é reativada automaticamente,
    # mas exige nova solicitação de acesso (ver access_request_service).
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_login_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # TOTP (autenticacao de dois fatores) — secret so existe depois de /auth/mfa/setup;
    # totp_enabled so vira true depois que o codigo é confirmado em /auth/mfa/enable
    # (ver app/api/routes/auth.py). Nao guarda senha aqui tambem — so o segredo do
    # gerador de codigo, que nao serve pra logar sozinho sem a senha do MV.
    totp_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)
    totp_enabled: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    # Cadastro de usuários do Studio (auth_source="studio", estilo weKnow): conta
    # criada pelo admin, com senha própria (hash PBKDF2 — nunca texto puro), sem
    # nada a ver com o Soul MV. Ver app/services/usuarios_studio.py.
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    must_change_password: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    ds_celular: Mapped[str | None] = mapped_column(String(30), nullable=True)
    acesso_irrestrito: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    # Papéis do weKnow: visualizador, desenvolvedor, administrador, contato.
    papeis: Mapped[list | None] = mapped_column(JSON, nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(20), nullable=True)
