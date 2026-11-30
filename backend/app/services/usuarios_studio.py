"""Contas do Studio (estilo weKnow): senha própria, papéis e liberações.

- Senha: PBKDF2-SHA256 (biblioteca padrão), nunca em texto puro.
- Papéis (iguais aos do weKnow): visualizador, desenvolvedor, administrador e
  contato (sempre marcado; sozinho não dá acesso ao sistema).
- Liberações: pastas e painéis de "Painéis por setor", diretas ou via grupo.
"""

import hashlib
import hmac
import secrets
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.platform import PlatformUser
from app.models.usuarios import PainelLiberacao, user_group_members

AUTH_SOURCE_STUDIO = "studio"
PAPEIS = ("visualizador", "desenvolvedor", "administrador", "contato")
PAPEIS_COM_LOGIN = frozenset({"visualizador", "desenvolvedor", "administrador"})
_ALGORITMO = "pbkdf2_sha256"
_ITERACOES = 390_000


class LoginStudioErro(Exception):
    """Conta do Studio existe, mas não pode entrar (senha, inativa, expirada...)."""


def hash_senha(senha: str) -> str:
    sal = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", senha.encode(), sal.encode(), _ITERACOES)
    return f"{_ALGORITMO}${_ITERACOES}${sal}${digest.hex()}"


def conferir_senha(senha: str, guardado: str | None) -> bool:
    if not guardado:
        return False
    try:
        algoritmo, iteracoes, sal, digest = guardado.split("$")
        if algoritmo != _ALGORITMO:
            return False
        calculado = hashlib.pbkdf2_hmac(
            "sha256", senha.encode(), sal.encode(), int(iteracoes)
        ).hex()
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(calculado, digest)


def normalizar_papeis(valores: Any) -> list[str]:
    """Na ordem do weKnow, sem repetidos, e sempre com "contato"."""
    lista = valores if isinstance(valores, list) else []
    return [papel for papel in PAPEIS if papel in lista or papel == "contato"]


def _com_fuso(valor: datetime | None) -> datetime | None:
    if valor is None or valor.tzinfo is not None:
        return valor
    return valor.replace(tzinfo=UTC)


def expirado(conta: PlatformUser) -> bool:
    limite = _com_fuso(conta.expires_at)
    return limite is not None and limite <= datetime.now(UTC)


def eh_conta_studio(conta: PlatformUser | None) -> bool:
    return conta is not None and conta.auth_source == AUTH_SOURCE_STUDIO


def conta_liberada(conta: PlatformUser) -> bool:
    return (
        conta.deleted_at is None
        and bool(conta.is_active)
        and not expirado(conta)
        and bool(PAPEIS_COM_LOGIN.intersection(normalizar_papeis(conta.papeis)))
    )


def buscar_conta(db: Session, login: str) -> PlatformUser | None:
    login = (login or "").strip()
    if not login:
        return None
    return db.scalar(
        select(PlatformUser).where(
            func.lower(PlatformUser.cd_usuario) == login.lower(),
            PlatformUser.auth_source == AUTH_SOURCE_STUDIO,
        )
    )


def autenticar(db: Session, login: str, senha: str) -> PlatformUser | None:
    """``None`` = não é conta do Studio (o login segue pro fluxo normal do MV).
    Se for conta do Studio e não puder entrar, levanta ``LoginStudioErro``."""
    conta = buscar_conta(db, login)
    if conta is None:
        return None
    if conta.deleted_at is not None or not conferir_senha(senha, conta.password_hash):
        raise LoginStudioErro("Credenciais inválidas.")
    if not conta.is_active:
        raise LoginStudioErro("Usuário inativo. Procure o administrador.")
    if expirado(conta):
        raise LoginStudioErro("Acesso expirado. Procure o administrador.")
    if not PAPEIS_COM_LOGIN.intersection(normalizar_papeis(conta.papeis)):
        raise LoginStudioErro(
            "Este cadastro é só de contato e não tem acesso ao sistema."
        )
    return conta


@dataclass
class Liberacoes:
    irrestrito: bool = False
    pastas: set[int] = field(default_factory=set)
    paineis: set[int] = field(default_factory=set)

    @property
    def alguma(self) -> bool:
        return self.irrestrito or bool(self.pastas or self.paineis)

    def permite(self, painel_id: int, pasta_id: int | None) -> bool:
        return (
            self.irrestrito
            or painel_id in self.paineis
            or (pasta_id is not None and pasta_id in self.pastas)
        )


def grupos_do_usuario(db: Session, cd_usuario: str) -> list[int]:
    return list(
        db.scalars(
            select(user_group_members.c.group_id).where(
                user_group_members.c.cd_usuario == cd_usuario
            )
        ).all()
    )


def liberacoes_do_usuario(db: Session, cd_usuario: str) -> Liberacoes:
    """Pastas/painéis liberados pro usuário (diretos + dos grupos dele). Conta do
    Studio inativa, excluída ou expirada não vê nada, mesmo com token válido."""
    conta = db.get(PlatformUser, cd_usuario)
    if conta is None or conta.deleted_at is not None:
        return Liberacoes()
    if eh_conta_studio(conta) and not conta_liberada(conta):
        return Liberacoes()
    resultado = Liberacoes(irrestrito=bool(conta.acesso_irrestrito))
    grupos = grupos_do_usuario(db, cd_usuario)
    filtro = PainelLiberacao.cd_usuario == cd_usuario
    if grupos:
        filtro = or_(filtro, PainelLiberacao.group_id.in_(grupos))
    for item in db.scalars(select(PainelLiberacao).where(filtro)).all():
        if item.tipo == "pasta":
            resultado.pastas.add(item.alvo_id)
        elif item.tipo == "painel":
            resultado.paineis.add(item.alvo_id)
    return resultado


def pasta_id_do_layout(layout: Any) -> int | None:
    valor = (layout or {}).get("pasta_id") if isinstance(layout, dict) else None
    if isinstance(valor, bool):
        return None
    if isinstance(valor, int):
        return valor
    if isinstance(valor, str) and valor.isdigit():
        return int(valor)
    return None


def extras_do_usuario(db: Session, conta: PlatformUser) -> dict[str, Any]:
    """Campos extras do /auth/login e /auth/me usados pelo front."""
    return {
        "paineis_liberados": liberacoes_do_usuario(db, conta.cd_usuario).alguma,
        "trocar_senha": eh_conta_studio(conta) and bool(conta.must_change_password),
        "origem": conta.auth_source or "soulmv",
    }
