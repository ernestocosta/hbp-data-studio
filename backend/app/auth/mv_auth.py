import logging
import re
from dataclasses import dataclass

from app.database.oracle.client import get_oracle_client

logger = logging.getLogger(__name__)

# Mensagens conhecidas do MV são frases em maiúsculas com espaço (ex.: "SENHA
# INVALIDA", "USUARIO NAO CADASTRADO") — seguras para mostrar ao usuário. Qualquer
# retorno fora desse padrão (ex.: um token/senha temporária ligado a um TP_STATUS
# fora do comum) é tratado como opaco e NUNCA é repassado ao navegador — só fica no
# log do servidor. Confirmado em produção (2026-09-08): a conta F000126, com
# TP_STATUS='R' (fora do padrão 'A' das ~4000 contas normais), fez a função nativa
# devolver uma string de 31 caracteres alfanumérica mista, não uma mensagem legível.
_MENSAGEM_MV_SEGURA = re.compile(r"^[A-ZÇÃÕÁÉÍÓÚÂÊÔ\s\.,!?-]+$")


class MvAuthError(Exception):
    """Credenciais rejeitadas pelo MV — a mensagem já vem pronta para o usuário."""


@dataclass
class MvUserProfile:
    cd_usuario: str
    nm_usuario: str
    ds_email: str | None
    tp_privilegio: (
        str | None
    )  # valor bruto do MV — não usar diretamente como role da plataforma


def _raw_cripto_param(usuario: str, senha: str) -> str:
    """Monta o parâmetro usado por DBASGU.CRIPTO_DESCRIPTO(..., 'SMVCRIPTOS'):
    usuário + senha, ambos em maiúsculo, concatenados, cortados/preenchidos até
    30 caracteres com 'K' de padding — mesmo formato já validado em produção no
    CAF (ver caf-fornecedores/backend/src/services/oracle-mv.service.ts).
    """
    raw = (usuario.strip().upper() + senha.upper())[:30]
    return raw.ljust(30, "K")


def _authenticate_via_cripto(usuario_normalizado: str, senha: str) -> MvUserProfile:
    """Fallback para contas com TP_STATUS fora do padrão (ex.: 'R'), onde a
    função nativa FNC_MV2000_HMVPEP devolve um retorno opaco em vez de vazio/
    mensagem. Valida a senha comparando DBASGU.CRIPTO_DESCRIPTO(...) direto
    contra DBASGU.USUARIOS.CD_SENHA — mesmo padrão usado nos outros sistemas
    do hospital (GesConsult, CadNIR, CAF).
    """
    client = get_oracle_client()
    raw_param = _raw_cripto_param(usuario_normalizado, senha)

    resultado = client.execute_named(
        "login_validate_cripto",
        {"rawparam": raw_param, "cdusuario": usuario_normalizado},
    )
    if not resultado:
        raise MvAuthError("Usuário não encontrado ou inativo.")

    linha = resultado[0]
    if int(linha.get("senha_valida") or 0) != 1:
        raise MvAuthError("Usuário ou senha inválidos.")

    return MvUserProfile(
        cd_usuario=linha["cd_usuario"],
        nm_usuario=linha["nm_usuario"],
        ds_email=linha.get("ds_email"),
        tp_privilegio=linha.get("tp_privilegio"),
    )


def authenticate(usuario: str, senha: str) -> MvUserProfile:
    """Valida usuário/senha contra a função nativa do MV e busca o perfil.

    Não confiar em TP_PRIVILEGIO como role da plataforma: os valores encontrados em
    produção (U/NULL/C/A/S/L) não têm significado documentado confirmado. O papel na
    plataforma (ADMIN/GESTOR/USUARIO) é decidido à parte, em `platform_users.role`
    (ver docs/SEGURANCA.md) — por padrão todo login novo entra como "usuario".
    """
    client = get_oracle_client()
    usuario_normalizado = usuario.strip().upper()

    resultado = client.execute_named(
        "login_validate", {"usuario": usuario_normalizado, "senha": senha}
    )
    mensagem = (resultado[0].get("resultado") or "").strip() if resultado else ""
    if mensagem:
        if _MENSAGEM_MV_SEGURA.match(mensagem):
            raise MvAuthError(mensagem)

        # Resultado opaco — contas com TP_STATUS fora do padrão (ex.: 'R') fazem
        # a FNC_MV2000_HMVPEP devolver isso em vez de vazio/mensagem legível.
        # Em vez de bloquear sempre, cai pro mesmo padrão de validação de senha
        # usado nos outros sistemas do hospital (CRIPTO_DESCRIPTO x CD_SENHA).
        logger.warning(
            "mv_login_resultado_opaco_fallback_cripto",
            extra={
                "cd_usuario": usuario_normalizado,
                "tamanho_resultado": len(mensagem),
            },
        )
        return _authenticate_via_cripto(usuario_normalizado, senha)

    perfil = client.execute_named(
        "login_user_profile", {"usuario": usuario_normalizado}
    )
    if not perfil:
        raise MvAuthError("Usuário não encontrado ou inativo.")

    linha = perfil[0]
    return MvUserProfile(
        cd_usuario=linha["cd_usuario"],
        nm_usuario=linha["nm_usuario"],
        ds_email=linha.get("ds_email"),
        tp_privilegio=linha.get("tp_privilegio"),
    )
