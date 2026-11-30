"""Cadastro de usuários e grupos (estilo weKnow) — só admin.

O admin (desenvolvedor da TI) cria a conta com senha própria (nada de Soul MV),
marca os papéis e libera as pastas/painéis de "Painéis por setor" que a pessoa
pode abrir. Liberações também podem ser dadas a um grupo de usuários.

Papéis -> permissões da plataforma:
- visualizador: entra e vê só os painéis/pastas liberados;
- desenvolvedor: papéis creator + developer globais (Studio, metadados, SQL);
- administrador: platform_users.role = "admin" (vê e administra tudo);
- contato: sempre marcado; sozinho não entra no sistema (só recebe alertas).
"""

from datetime import UTC, date, datetime, time, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.dependencies.auth import CurrentUser, get_current_user, require_role
from app.database.postgres.session import get_db
from app.models.access import (
    AccessAuditEvent,
    AccessDomain,
    AccessRole,
    UserAccessAssignment,
)
from app.models.indicator import Dashboard, PastaPainel
from app.models.platform import PlatformUser
from app.models.usuarios import PainelLiberacao, UserGroup, user_group_members
from app.services.usuarios_studio import (
    AUTH_SOURCE_STUDIO,
    PAPEIS,
    PAPEIS_COM_LOGIN,
    conferir_senha,
    expirado,
    hash_senha,
    normalizar_papeis,
    pasta_id_do_layout,
)

router = APIRouter(prefix="/admin/usuarios", tags=["admin-usuarios"])
conta_router = APIRouter(prefix="/conta", tags=["conta"])
admin_required = require_role("admin")
AdminUser = Annotated[CurrentUser, Depends(admin_required)]
AuthenticatedUser = Annotated[CurrentUser, Depends(get_current_user)]
DbSession = Annotated[Session, Depends(get_db)]

FUSO_BELEM = timezone(timedelta(hours=-3))
PAPEIS_DESENVOLVEDOR = ("creator", "developer")
SENHA_MINIMA = 6


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class GrupoRef(BaseModel):
    id: int
    nome: str


class UsuarioRef(BaseModel):
    cd_usuario: str
    nome: str


class UsuarioItem(BaseModel):
    cd_usuario: str
    nome: str
    email: str | None
    celular: str | None
    ativo: bool
    expirado: bool
    papeis: list[str]
    expira_em: date | None
    grupos: list[GrupoRef]
    irrestrito: bool
    trocar_senha: bool
    pastas: list[int]
    paineis: list[int]
    criado_por: str | None


class UsuarioPayload(BaseModel):
    cd_usuario: str = Field(min_length=3, max_length=20, pattern=r"^[A-Za-z0-9._-]+$")
    nome: str = Field(min_length=2, max_length=200)
    email: str | None = Field(default=None, max_length=200)
    celular: str | None = Field(default=None, max_length=30)
    papeis: list[str] = Field(default_factory=lambda: ["visualizador", "contato"])
    ativo: bool = True
    # Em edição, vazio/None mantém a senha atual.
    senha: str | None = Field(default=None, max_length=128)
    trocar_senha: bool = False
    expira_em: date | None = None
    irrestrito: bool = False
    grupos: list[int] = Field(default_factory=list)
    pastas: list[int] = Field(default_factory=list)
    paineis: list[int] = Field(default_factory=list)


class GrupoItem(BaseModel):
    id: int
    nome: str
    descricao: str | None
    membros: list[UsuarioRef]
    pastas: list[int]
    paineis: list[int]


class GrupoPayload(BaseModel):
    nome: str = Field(min_length=2, max_length=100)
    descricao: str | None = Field(default=None, max_length=400)
    membros: list[str] = Field(default_factory=list)
    pastas: list[int] = Field(default_factory=list)
    paineis: list[int] = Field(default_factory=list)


class ArvorePainel(BaseModel):
    id: int
    nome: str
    publicado: bool


class ArvorePasta(BaseModel):
    id: int
    nome: str
    paineis: list[ArvorePainel]


class ArvoreCategoria(BaseModel):
    id: int | None
    nome: str
    pastas: list[ArvorePasta]
    # Painéis da categoria que não estão em nenhuma pasta.
    paineis: list[ArvorePainel]


class TrocaSenhaPayload(BaseModel):
    senha_atual: str = Field(min_length=1, max_length=128)
    nova_senha: str = Field(min_length=SENHA_MINIMA, max_length=128)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _auditar(db: Session, ator: str, acao: str, tipo: str, alvo: str, **detalhes) -> None:
    db.add(
        AccessAuditEvent(
            actor_cd_usuario=ator,
            action=acao,
            target_type=tipo,
            target_id=alvo,
            details=detalhes,
        )
    )


def _expira_em(conta: PlatformUser) -> date | None:
    if conta.expires_at is None:
        return None
    valor = conta.expires_at
    if valor.tzinfo is None:
        valor = valor.replace(tzinfo=UTC)
    return valor.astimezone(FUSO_BELEM).date()


def _limite_do_dia(dia: date | None) -> datetime | None:
    if dia is None:
        return None
    return datetime.combine(dia, time(23, 59, 59), tzinfo=FUSO_BELEM)


def _liberacoes_diretas(
    db: Session, *, cd_usuario: str | None = None, group_id: int | None = None
) -> tuple[list[int], list[int]]:
    filtro = (
        PainelLiberacao.cd_usuario == cd_usuario
        if cd_usuario is not None
        else PainelLiberacao.group_id == group_id
    )
    pastas: list[int] = []
    paineis: list[int] = []
    for item in db.scalars(select(PainelLiberacao).where(filtro)).all():
        (pastas if item.tipo == "pasta" else paineis).append(item.alvo_id)
    return sorted(pastas), sorted(paineis)


def _salvar_liberacoes(
    db: Session,
    *,
    pastas: list[int],
    paineis: list[int],
    cd_usuario: str | None = None,
    group_id: int | None = None,
) -> None:
    filtro = (
        PainelLiberacao.cd_usuario == cd_usuario
        if cd_usuario is not None
        else PainelLiberacao.group_id == group_id
    )
    db.execute(delete(PainelLiberacao).where(filtro))
    pastas_validas = (
        set(db.scalars(select(PastaPainel.id).where(PastaPainel.id.in_(set(pastas)))).all())
        if pastas
        else set()
    )
    paineis_validos = (
        set(db.scalars(select(Dashboard.id).where(Dashboard.id.in_(set(paineis)))).all())
        if paineis
        else set()
    )
    for tipo, ids in (("pasta", pastas_validas), ("painel", paineis_validos)):
        for alvo_id in sorted(ids):
            db.add(
                PainelLiberacao(
                    tipo=tipo, alvo_id=alvo_id, cd_usuario=cd_usuario, group_id=group_id
                )
            )


def _grupos_por_usuario(db: Session) -> dict[str, list[GrupoRef]]:
    linhas = db.execute(
        select(user_group_members.c.cd_usuario, UserGroup.id, UserGroup.nome)
        .join(UserGroup, UserGroup.id == user_group_members.c.group_id)
        .order_by(UserGroup.nome)
    ).all()
    resultado: dict[str, list[GrupoRef]] = {}
    for cd_usuario, group_id, nome in linhas:
        resultado.setdefault(cd_usuario, []).append(GrupoRef(id=group_id, nome=nome))
    return resultado


def _item_usuario(
    db: Session, conta: PlatformUser, grupos: dict[str, list[GrupoRef]]
) -> UsuarioItem:
    pastas, paineis = _liberacoes_diretas(db, cd_usuario=conta.cd_usuario)
    return UsuarioItem(
        cd_usuario=conta.cd_usuario,
        nome=conta.nm_usuario,
        email=conta.ds_email,
        celular=conta.ds_celular,
        ativo=bool(conta.is_active),
        expirado=expirado(conta),
        papeis=normalizar_papeis(conta.papeis),
        expira_em=_expira_em(conta),
        grupos=grupos.get(conta.cd_usuario, []),
        irrestrito=bool(conta.acesso_irrestrito),
        trocar_senha=bool(conta.must_change_password),
        pastas=pastas,
        paineis=paineis,
        criado_por=conta.created_by,
    )


def _conta_studio(db: Session, cd_usuario: str) -> PlatformUser:
    conta = db.get(PlatformUser, cd_usuario)
    if conta is None or conta.auth_source != AUTH_SOURCE_STUDIO or conta.deleted_at is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuário não encontrado.")
    return conta


def _validar_papeis(valores: list[str]) -> list[str]:
    invalidos = [papel for papel in valores if papel not in PAPEIS]
    if invalidos:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"Papel inválido: {', '.join(invalidos)}."
        )
    return normalizar_papeis(valores)


def _aplicar_papeis(db: Session, conta: PlatformUser, papeis: list[str], ator: str) -> None:
    conta.papeis = papeis
    conta.role = "admin" if "administrador" in papeis else "usuario"
    agora = datetime.now(UTC)
    for role in db.scalars(
        select(AccessRole).where(AccessRole.slug.in_(PAPEIS_DESENVOLVEDOR))
    ).all():
        existente = db.scalar(
            select(UserAccessAssignment).where(
                UserAccessAssignment.cd_usuario == conta.cd_usuario,
                UserAccessAssignment.role_id == role.id,
                UserAccessAssignment.domain_id.is_(None),
                UserAccessAssignment.organizational_unit_id.is_(None),
            )
        )
        if "desenvolvedor" in papeis:
            if existente is None:
                db.add(
                    UserAccessAssignment(
                        cd_usuario=conta.cd_usuario, role_id=role.id, granted_by=ator
                    )
                )
            elif not existente.is_active:
                existente.is_active = True
                existente.granted_by = ator
                existente.granted_at = agora
                existente.expires_at = None
                existente.revoked_at = None
                existente.revoked_by = None
        elif existente is not None and existente.is_active:
            existente.is_active = False
            existente.revoked_at = agora
            existente.revoked_by = ator


def _salvar_grupos_do_usuario(db: Session, cd_usuario: str, grupos: list[int]) -> None:
    db.execute(delete(user_group_members).where(user_group_members.c.cd_usuario == cd_usuario))
    validos = (
        set(db.scalars(select(UserGroup.id).where(UserGroup.id.in_(set(grupos)))).all())
        if grupos
        else set()
    )
    for group_id in sorted(validos):
        db.execute(user_group_members.insert().values(group_id=group_id, cd_usuario=cd_usuario))


def _validar_senha(senha: str | None, obrigatoria: bool) -> str | None:
    senha = senha or None
    if senha is None:
        if obrigatoria:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Informe a senha.")
        return None
    if len(senha) < SENHA_MINIMA:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"A senha precisa ter pelo menos {SENHA_MINIMA} caracteres.",
        )
    return senha


def _limpar(texto: str | None) -> str | None:
    texto = (texto or "").strip()
    return texto or None


# ---------------------------------------------------------------------------
# Usuários
# ---------------------------------------------------------------------------
@router.get("", response_model=list[UsuarioItem])
def listar_usuarios(_: AdminUser, db: DbSession) -> list[UsuarioItem]:
    contas = db.scalars(
        select(PlatformUser)
        .where(
            PlatformUser.auth_source == AUTH_SOURCE_STUDIO,
            PlatformUser.deleted_at.is_(None),
        )
        .order_by(PlatformUser.nm_usuario)
    ).all()
    grupos = _grupos_por_usuario(db)
    return [_item_usuario(db, conta, grupos) for conta in contas]


@router.post("", response_model=UsuarioItem, status_code=status.HTTP_201_CREATED)
def criar_usuario(payload: UsuarioPayload, current_user: AdminUser, db: DbSession) -> UsuarioItem:
    login = payload.cd_usuario.strip()
    papeis = _validar_papeis(payload.papeis)
    senha = _validar_senha(
        payload.senha, obrigatoria=bool(PAPEIS_COM_LOGIN.intersection(papeis))
    )
    existente = db.scalar(
        select(PlatformUser).where(func.lower(PlatformUser.cd_usuario) == login.lower())
    )
    if existente is not None and not (
        existente.auth_source == AUTH_SOURCE_STUDIO and existente.deleted_at is not None
    ):
        origem = "do Studio" if existente.auth_source == AUTH_SOURCE_STUDIO else "do Soul MV"
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"Já existe um usuário {origem} com esse nome de acesso."
        )

    if existente is not None:
        # Conta do Studio excluída antes: reaproveita o mesmo nome de acesso.
        conta = existente
        conta.deleted_at = None
        conta.totp_enabled = False
        conta.totp_secret = None
    else:
        conta = PlatformUser(
            cd_usuario=login,
            nm_usuario=payload.nome.strip(),
            auth_source=AUTH_SOURCE_STUDIO,
            role="usuario",
        )
        db.add(conta)
    conta.nm_usuario = payload.nome.strip()
    conta.ds_email = _limpar(payload.email)
    conta.ds_celular = _limpar(payload.celular)
    conta.tp_privilegio_mv = None
    conta.is_active = payload.ativo
    conta.password_hash = hash_senha(senha) if senha else None
    conta.must_change_password = payload.trocar_senha
    conta.expires_at = _limite_do_dia(payload.expira_em)
    conta.acesso_irrestrito = payload.irrestrito
    conta.created_by = current_user.cd_usuario
    db.flush()

    _aplicar_papeis(db, conta, papeis, current_user.cd_usuario)
    _salvar_grupos_do_usuario(db, conta.cd_usuario, payload.grupos)
    _salvar_liberacoes(
        db, cd_usuario=conta.cd_usuario, pastas=payload.pastas, paineis=payload.paineis
    )
    _auditar(
        db,
        current_user.cd_usuario,
        "usuario.criado",
        "platform_user",
        conta.cd_usuario,
        papeis=papeis,
        pastas=sorted(set(payload.pastas)),
        paineis=sorted(set(payload.paineis)),
    )
    db.commit()
    db.refresh(conta)
    return _item_usuario(db, conta, _grupos_por_usuario(db))


@router.put("/{cd_usuario}", response_model=UsuarioItem)
def editar_usuario(
    cd_usuario: str, payload: UsuarioPayload, current_user: AdminUser, db: DbSession
) -> UsuarioItem:
    conta = _conta_studio(db, cd_usuario)
    papeis = _validar_papeis(payload.papeis)
    if conta.cd_usuario == current_user.cd_usuario and (
        "administrador" not in papeis or not payload.ativo
    ):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Você não pode tirar o seu próprio papel de Administrador nem se desativar.",
        )
    precisa_senha = bool(PAPEIS_COM_LOGIN.intersection(papeis)) and not conta.password_hash
    senha = _validar_senha(payload.senha, obrigatoria=precisa_senha)

    conta.nm_usuario = payload.nome.strip()
    conta.ds_email = _limpar(payload.email)
    conta.ds_celular = _limpar(payload.celular)
    conta.is_active = payload.ativo
    if senha:
        conta.password_hash = hash_senha(senha)
    conta.must_change_password = payload.trocar_senha
    conta.expires_at = _limite_do_dia(payload.expira_em)
    conta.acesso_irrestrito = payload.irrestrito

    _aplicar_papeis(db, conta, papeis, current_user.cd_usuario)
    _salvar_grupos_do_usuario(db, conta.cd_usuario, payload.grupos)
    _salvar_liberacoes(
        db, cd_usuario=conta.cd_usuario, pastas=payload.pastas, paineis=payload.paineis
    )
    _auditar(
        db,
        current_user.cd_usuario,
        "usuario.alterado",
        "platform_user",
        conta.cd_usuario,
        papeis=papeis,
        senha_alterada=bool(senha),
        pastas=sorted(set(payload.pastas)),
        paineis=sorted(set(payload.paineis)),
    )
    db.commit()
    db.refresh(conta)
    return _item_usuario(db, conta, _grupos_por_usuario(db))


@router.delete("/{cd_usuario}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_usuario(cd_usuario: str, current_user: AdminUser, db: DbSession) -> Response:
    conta = _conta_studio(db, cd_usuario)
    if conta.cd_usuario == current_user.cd_usuario:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Você não pode excluir o seu próprio usuário."
        )
    # Soft-delete: mantém o histórico (auditoria, painéis criados) e libera o nome
    # de acesso para ser recriado depois.
    _aplicar_papeis(db, conta, ["contato"], current_user.cd_usuario)
    _salvar_grupos_do_usuario(db, conta.cd_usuario, [])
    _salvar_liberacoes(db, cd_usuario=conta.cd_usuario, pastas=[], paineis=[])
    conta.is_active = False
    conta.deleted_at = datetime.now(UTC)
    conta.password_hash = None
    conta.acesso_irrestrito = False
    _auditar(db, current_user.cd_usuario, "usuario.excluido", "platform_user", conta.cd_usuario)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Árvore Categoria › Pasta › Painéis (para marcar as liberações)
# ---------------------------------------------------------------------------
@router.get("/arvore", response_model=list[ArvoreCategoria])
def arvore_liberacoes(_: AdminUser, db: DbSession) -> list[ArvoreCategoria]:
    dominios = {item.id: item for item in db.scalars(select(AccessDomain)).all()}
    pastas = db.scalars(select(PastaPainel).order_by(PastaPainel.nome)).all()
    paineis = db.scalars(select(Dashboard).order_by(Dashboard.name)).all()

    categorias: dict[int | None, ArvoreCategoria] = {}

    def categoria(domain_id: int | None) -> ArvoreCategoria:
        if domain_id not in categorias:
            dominio = dominios.get(domain_id) if domain_id is not None else None
            categorias[domain_id] = ArvoreCategoria(
                id=dominio.id if dominio else None,
                nome=dominio.name if dominio else "Geral",
                pastas=[],
                paineis=[],
            )
        return categorias[domain_id]

    nos_pasta: dict[int, ArvorePasta] = {}
    for pasta in pastas:
        no = ArvorePasta(id=pasta.id, nome=pasta.nome, paineis=[])
        nos_pasta[pasta.id] = no
        dono = pasta.domain_id if pasta.domain_id in dominios else None
        categoria(dono).pastas.append(no)

    for painel in paineis:
        item = ArvorePainel(id=painel.id, nome=painel.name, publicado=painel.status == "published")
        pasta_id = pasta_id_do_layout(painel.layout)
        if pasta_id is not None and pasta_id in nos_pasta:
            nos_pasta[pasta_id].paineis.append(item)
        else:
            dono = painel.domain_id if painel.domain_id in dominios else None
            categoria(dono).paineis.append(item)

    return sorted(
        categorias.values(), key=lambda item: (item.id is None, item.nome.casefold())
    )


# ---------------------------------------------------------------------------
# Grupos de usuários
# ---------------------------------------------------------------------------
def _item_grupo(db: Session, grupo: UserGroup) -> GrupoItem:
    membros = db.execute(
        select(PlatformUser.cd_usuario, PlatformUser.nm_usuario)
        .join(user_group_members, user_group_members.c.cd_usuario == PlatformUser.cd_usuario)
        .where(user_group_members.c.group_id == grupo.id)
        .order_by(PlatformUser.nm_usuario)
    ).all()
    pastas, paineis = _liberacoes_diretas(db, group_id=grupo.id)
    return GrupoItem(
        id=grupo.id,
        nome=grupo.nome,
        descricao=grupo.descricao,
        membros=[UsuarioRef(cd_usuario=cd, nome=nome) for cd, nome in membros],
        pastas=pastas,
        paineis=paineis,
    )


def _nome_grupo_repetido(db: Session, nome: str, ignorar_id: int | None = None) -> bool:
    for grupo in db.scalars(select(UserGroup)).all():
        if grupo.id != ignorar_id and grupo.nome.strip().casefold() == nome.casefold():
            return True
    return False


def _salvar_membros(db: Session, group_id: int, membros: list[str]) -> None:
    db.execute(delete(user_group_members).where(user_group_members.c.group_id == group_id))
    validos = (
        set(
            db.scalars(
                select(PlatformUser.cd_usuario).where(
                    PlatformUser.cd_usuario.in_(set(membros)),
                    PlatformUser.deleted_at.is_(None),
                )
            ).all()
        )
        if membros
        else set()
    )
    for cd_usuario in sorted(validos):
        db.execute(user_group_members.insert().values(group_id=group_id, cd_usuario=cd_usuario))


@router.get("/grupos", response_model=list[GrupoItem])
def listar_grupos(_: AdminUser, db: DbSession) -> list[GrupoItem]:
    grupos = db.scalars(select(UserGroup).order_by(UserGroup.nome)).all()
    return [_item_grupo(db, grupo) for grupo in grupos]


@router.post("/grupos", response_model=GrupoItem, status_code=status.HTTP_201_CREATED)
def criar_grupo(payload: GrupoPayload, current_user: AdminUser, db: DbSession) -> GrupoItem:
    nome = payload.nome.strip()
    if len(nome) < 2:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Informe o nome do grupo.")
    if _nome_grupo_repetido(db, nome):
        raise HTTPException(status.HTTP_409_CONFLICT, "Já existe um grupo com esse nome.")
    grupo = UserGroup(nome=nome, descricao=_limpar(payload.descricao))
    db.add(grupo)
    db.flush()
    _salvar_membros(db, grupo.id, payload.membros)
    _salvar_liberacoes(db, group_id=grupo.id, pastas=payload.pastas, paineis=payload.paineis)
    _auditar(db, current_user.cd_usuario, "grupo.criado", "user_group", str(grupo.id), nome=nome)
    db.commit()
    db.refresh(grupo)
    return _item_grupo(db, grupo)


@router.put("/grupos/{group_id}", response_model=GrupoItem)
def editar_grupo(
    group_id: int, payload: GrupoPayload, current_user: AdminUser, db: DbSession
) -> GrupoItem:
    grupo = db.get(UserGroup, group_id)
    if grupo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Grupo não encontrado.")
    nome = payload.nome.strip()
    if len(nome) < 2:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Informe o nome do grupo.")
    if _nome_grupo_repetido(db, nome, ignorar_id=grupo.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Já existe um grupo com esse nome.")
    grupo.nome = nome
    grupo.descricao = _limpar(payload.descricao)
    _salvar_membros(db, grupo.id, payload.membros)
    _salvar_liberacoes(db, group_id=grupo.id, pastas=payload.pastas, paineis=payload.paineis)
    _auditar(db, current_user.cd_usuario, "grupo.alterado", "user_group", str(grupo.id), nome=nome)
    db.commit()
    db.refresh(grupo)
    return _item_grupo(db, grupo)


@router.delete("/grupos/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_grupo(group_id: int, current_user: AdminUser, db: DbSession) -> Response:
    grupo = db.get(UserGroup, group_id)
    if grupo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Grupo não encontrado.")
    db.execute(delete(user_group_members).where(user_group_members.c.group_id == grupo.id))
    db.execute(delete(PainelLiberacao).where(PainelLiberacao.group_id == grupo.id))
    _auditar(db, current_user.cd_usuario, "grupo.excluido", "user_group", str(grupo.id), nome=grupo.nome)
    db.delete(grupo)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Troca de senha da própria conta (contas do Studio)
# ---------------------------------------------------------------------------
@conta_router.post("/senha", status_code=status.HTTP_204_NO_CONTENT)
def trocar_senha(payload: TrocaSenhaPayload, user: AuthenticatedUser, db: DbSession) -> Response:
    conta = db.get(PlatformUser, user.cd_usuario)
    if conta is None or conta.auth_source != AUTH_SOURCE_STUDIO:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "A senha desta conta é a do Soul MV — troque por lá."
        )
    if not conferir_senha(payload.senha_atual, conta.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Senha atual incorreta.")
    if payload.nova_senha == payload.senha_atual:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "A nova senha precisa ser diferente da atual."
        )
    conta.password_hash = hash_senha(payload.nova_senha)
    conta.must_change_password = False
    _auditar(db, conta.cd_usuario, "usuario.senha_trocada", "platform_user", conta.cd_usuario)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
