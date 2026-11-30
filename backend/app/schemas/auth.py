from typing import Literal

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    usuario: str
    senha: str


class UsuarioResponse(BaseModel):
    cd_usuario: str
    nome: str
    email: str | None
    role: str
    domains: list[str] = Field(default_factory=list)
    roles: list[str] = Field(default_factory=list)
    mfa_enabled: bool = False
    # Recalculado a cada resposta a partir de `access_requests` — nunca confiar
    # em um valor de token antigo, já que uma aprovação pode ter acontecido
    # depois do login (ver GET /auth/me).
    pending: bool = False
    # Cadastro de usuários do Studio: tem pasta/painel liberado (ou acesso
    # irrestrito), precisa trocar a senha, e de onde vem a conta.
    paineis_liberados: bool = False
    trocar_senha: bool = False
    origem: str = "soulmv"


class LoginResponse(BaseModel):
    mfa_required: Literal[False] = False
    access_token: str
    token_type: str = "bearer"
    usuario: UsuarioResponse


class MfaRequiredResponse(BaseModel):
    """Senha certa, mas falta o segundo fator — `mfa_token` só serve pra provar
    isso em `/auth/mfa/verify`, não dá acesso a nenhuma rota protegida."""

    mfa_required: Literal[True] = True
    mfa_token: str


class MfaVerifyRequest(BaseModel):
    mfa_token: str
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class MfaSetupResponse(BaseModel):
    secret: str
    otpauth_url: str


class MfaEnableRequest(BaseModel):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
