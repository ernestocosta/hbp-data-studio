"""Paineis por setor — vitrine so-leitura dos dashboards publicados, agrupados
pelo dominio (setor) do painel e, dentro do setor, pelas pastas.

Pensada pra quem so consome painel pronto (Presidencia/Diretoria): nao exige
papel creator/governance como o Studio, so que o painel esteja publicado e
dentro dos dominios liberados pro usuario (ou que ele seja colaborador).

Pastas (setor > pasta > paineis): criadas por quem usa o Studio. O painel aponta
pra pasta em "layout.pasta_id"; a categoria (setor) do painel passa a ser a da
pasta. Excluir uma pasta nao apaga os paineis — eles voltam a ficar sem pasta.

Categorias (setores) sao os dominios de acesso (access_domains). Quem usa o Studio
pode criar uma categoria nova e excluir uma categoria que ninguem usa (sem pasta,
painel, metadado, indicador, demanda ou acesso de usuario apontando pra ela).
O admin pode excluir qualquer categoria: as pastas, paineis, demandas e acessos
dela sao apagados juntos; metadados e indicadores ficam sem categoria."""

import re
import unicodedata
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies.access import (
    require_assigned_role,
    user_domain_ids,
    user_has_assigned_role,
)
from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes.public import PeriodoEscolhido, montar_painel, montar_visual, resposta_excel, valores_do_painel
from app.database.postgres.session import get_db
from app.models.access import AccessDomain, UserAccessAssignment
from app.models.indicator import (
    Dashboard,
    Indicator,
    IndicatorRequest,
    PastaPainel,
    SemanticDataset,
)
from app.schemas.indicator import (
    ConsultaPainelRequest,
    ConsultaVisualRequest,
    ExportarVisualRequest,
    PublicDashboardResponse,
    PublicDashboardTile,
    ValoresPainelRequest,
    ValoresResponse,
)
from app.services.usuarios_studio import (
    Liberacoes,
    liberacoes_do_usuario,
    pasta_id_do_layout,
)

router = APIRouter(prefix="/paineis", tags=["paineis"])
AuthenticatedUser = Annotated[CurrentUser, Depends(get_current_user)]
# Mesmo papel que cria/edita painel no Studio.
EditorUser = Annotated[CurrentUser, Depends(require_assigned_role("creator", "governance"))]
DbSession = Annotated[Session, Depends(get_db)]

SEM_SETOR_SLUG = "geral"
SEM_SETOR_NOME = "Geral"


class PainelSetorItem(BaseModel):
    id: int
    name: str
    description: str | None
    setor_slug: str
    setor_nome: str
    total_indicadores: int
    updated_at: datetime
    pasta_id: int | None = None
    pasta_nome: str | None = None
    # "published" para todo mundo; "draft" só aparece para quem edita (ver _pode_ver).
    status: str = "published"


class PastaItem(BaseModel):
    id: int
    nome: str
    domain_id: int | None
    setor_slug: str
    setor_nome: str
    created_by: str
    created_at: datetime


class PastaCreate(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    domain_id: int | None = None


class PastaUpdate(BaseModel):
    nome: str | None = Field(default=None, min_length=1, max_length=120)
    # Mandar "domain_id: null" de proposito move a pasta pra "Geral".
    domain_id: int | None = None


def _colaboradores(dashboard: Dashboard) -> list[dict[str, Any]]:
    return list((dashboard.layout or {}).get("collaborators") or [])


def _eh_editor(db: Session, user: CurrentUser) -> bool:
    """Admin, creator ou governance: quem monta painel no Studio. É quem enxerga
    também os rascunhos em Painéis por setor (o consumidor só vê publicado)."""
    return user.role == "admin" or user_has_assigned_role(db, user.cd_usuario, {"creator", "governance"})


def _pode_ver(
    dashboard: Dashboard,
    user: CurrentUser,
    allowed: set[int] | None,
    liberadas: Liberacoes | None = None,
    ver_rascunhos: bool = False,
) -> bool:
    # Rascunho (e painel em revisão) só para editor, dentro dos domínios dele; arquivado nunca.
    if dashboard.status != "published" and not (ver_rascunhos and dashboard.status != "archived"):
        return False
    if allowed is None or dashboard.domain_id in allowed:
        return True
    # Cadastro de usuários (estilo weKnow): pasta ou painel liberado pro usuário
    # ou pra um grupo dele.
    if liberadas is not None and liberadas.permite(dashboard.id, _pasta_id_do_painel(dashboard)):
        return True
    return any(item.get("cd_usuario") == user.cd_usuario for item in _colaboradores(dashboard))


def _pasta_visivel(pasta: PastaPainel, allowed: set[int] | None) -> bool:
    return allowed is None or pasta.domain_id is None or pasta.domain_id in allowed


def _pastas_com_painel_liberado(db: Session, liberadas: Liberacoes) -> set[int]:
    """Pastas liberadas + pastas que têm algum painel liberado avulso (pro usuário
    enxergar a pasta em Painéis por setor e chegar no painel)."""
    pastas = set(liberadas.pastas)
    if liberadas.paineis:
        for painel in db.scalars(select(Dashboard).where(Dashboard.id.in_(liberadas.paineis))).all():
            pasta_id = pasta_id_do_layout(painel.layout)
            if pasta_id is not None:
                pastas.add(pasta_id)
    return pastas


def _pasta_id_do_painel(dashboard: Dashboard) -> int | None:
    valor = (dashboard.layout or {}).get("pasta_id")
    if isinstance(valor, bool):
        return None
    if isinstance(valor, int):
        return valor
    if isinstance(valor, str) and valor.isdigit():
        return int(valor)
    return None


def _item_pasta(pasta: PastaPainel, dominios: dict[int, AccessDomain]) -> PastaItem:
    dominio = dominios.get(pasta.domain_id) if pasta.domain_id is not None else None
    return PastaItem(
        id=pasta.id,
        nome=pasta.nome,
        domain_id=pasta.domain_id,
        setor_slug=dominio.slug if dominio else SEM_SETOR_SLUG,
        setor_nome=dominio.name if dominio else SEM_SETOR_NOME,
        created_by=pasta.created_by,
        created_at=pasta.created_at,
    )


def _validar_dominio(db: Session, user: CurrentUser, domain_id: int | None) -> None:
    if domain_id is None:
        return
    if db.get(AccessDomain, domain_id) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Categoria nao encontrada.")
    allowed = user_domain_ids(db, user)
    if allowed is not None and domain_id not in allowed:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Sem acesso a esta categoria.")


def _nome_repetido(db: Session, nome: str, domain_id: int | None, ignorar_id: int | None = None) -> bool:
    for pasta in db.scalars(select(PastaPainel).where(PastaPainel.domain_id.is_(domain_id) if domain_id is None else PastaPainel.domain_id == domain_id)):
        if pasta.id != ignorar_id and pasta.nome.strip().lower() == nome.strip().lower():
            return True
    return False


@router.get("", response_model=list[PainelSetorItem])
def listar_paineis(user: AuthenticatedUser, db: DbSession) -> list[PainelSetorItem]:
    allowed = user_domain_ids(db, user)
    liberadas = liberacoes_do_usuario(db, user.cd_usuario)
    dominios = {item.id: item for item in db.scalars(select(AccessDomain)).all()}
    pastas = {item.id: item for item in db.scalars(select(PastaPainel)).all()}
    editor = _eh_editor(db, user)
    consulta = select(Dashboard).order_by(Dashboard.name)
    # Quem edita enxerga também os rascunhos (com etiqueta na tela); os demais, só publicados.
    consulta = consulta.where(Dashboard.status != "archived") if editor else consulta.where(Dashboard.status == "published")
    publicados = db.scalars(consulta).all()

    resultado: list[PainelSetorItem] = []
    for painel in publicados:
        if not _pode_ver(painel, user, allowed, liberadas, ver_rascunhos=editor):
            continue
        pasta = pastas.get(_pasta_id_do_painel(painel) or -1)
        # Com pasta, a categoria do painel e a da pasta; sem pasta, o setor do painel.
        domain_id = pasta.domain_id if pasta is not None else painel.domain_id
        dominio = dominios.get(domain_id) if domain_id is not None else None
        itens = (painel.layout or {}).get("items") or []
        resultado.append(
            PainelSetorItem(
                id=painel.id,
                name=painel.name,
                description=painel.description,
                setor_slug=dominio.slug if dominio else SEM_SETOR_SLUG,
                setor_nome=dominio.name if dominio else SEM_SETOR_NOME,
                total_indicadores=len(itens),
                updated_at=painel.updated_at,
                pasta_id=pasta.id if pasta is not None else None,
                pasta_nome=pasta.nome if pasta is not None else None,
                status=painel.status,
            )
        )
    return resultado


@router.get("/pastas", response_model=list[PastaItem])
def listar_pastas(user: AuthenticatedUser, db: DbSession) -> list[PastaItem]:
    allowed = user_domain_ids(db, user)
    dominios = {item.id: item for item in db.scalars(select(AccessDomain)).all()}
    pastas = db.scalars(select(PastaPainel).order_by(PastaPainel.nome)).all()
    liberadas = liberacoes_do_usuario(db, user.cd_usuario)
    pastas_liberadas = _pastas_com_painel_liberado(db, liberadas)
    return [
        _item_pasta(pasta, dominios)
        for pasta in pastas
        if _pasta_visivel(pasta, allowed)
        or liberadas.irrestrito
        or pasta.id in pastas_liberadas
    ]


@router.post("/pastas", response_model=PastaItem, status_code=status.HTTP_201_CREATED)
def criar_pasta(payload: PastaCreate, user: EditorUser, db: DbSession) -> PastaItem:
    nome = payload.nome.strip()
    if not nome:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Informe o nome da pasta.")
    _validar_dominio(db, user, payload.domain_id)
    if _nome_repetido(db, nome, payload.domain_id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ja existe uma pasta com esse nome nesta categoria.")
    pasta = PastaPainel(nome=nome, domain_id=payload.domain_id, created_by=user.cd_usuario)
    db.add(pasta)
    db.commit()
    db.refresh(pasta)
    dominios = {item.id: item for item in db.scalars(select(AccessDomain)).all()}
    return _item_pasta(pasta, dominios)


@router.patch("/pastas/{pasta_id}", response_model=PastaItem)
def editar_pasta(pasta_id: int, payload: PastaUpdate, user: EditorUser, db: DbSession) -> PastaItem:
    pasta = db.get(PastaPainel, pasta_id)
    if pasta is None or not _pasta_visivel(pasta, user_domain_ids(db, user)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pasta nao encontrada.")
    nome = payload.nome.strip() if payload.nome is not None else pasta.nome
    domain_id = payload.domain_id if "domain_id" in payload.model_fields_set else pasta.domain_id
    if not nome:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Informe o nome da pasta.")
    _validar_dominio(db, user, domain_id)
    if _nome_repetido(db, nome, domain_id, ignorar_id=pasta.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ja existe uma pasta com esse nome nesta categoria.")
    pasta.nome = nome
    pasta.domain_id = domain_id
    db.commit()
    db.refresh(pasta)
    dominios = {item.id: item for item in db.scalars(select(AccessDomain)).all()}
    return _item_pasta(pasta, dominios)


@router.delete("/pastas/{pasta_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_pasta(pasta_id: int, user: EditorUser, db: DbSession) -> Response:
    pasta = db.get(PastaPainel, pasta_id)
    if pasta is None or not _pasta_visivel(pasta, user_domain_ids(db, user)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pasta nao encontrada.")
    db.delete(pasta)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class CategoriaItem(BaseModel):
    id: int
    slug: str
    nome: str
    total_pastas: int
    total_paineis: int
    # Motivos que impedem excluir (vazio = pode excluir).
    em_uso: list[str]


class CategoriaCreate(BaseModel):
    nome: str = Field(min_length=2, max_length=100)


def _slug(nome: str) -> str:
    base = unicodedata.normalize("NFD", nome).encode("ascii", "ignore").decode("ascii").lower()
    base = re.sub(r"[^a-z0-9]+", "-", base).strip("-")[:40] or "categoria"
    return base if base[0].isalpha() else "c-" + base


def _contar(db: Session, coluna: Any, valor: Any) -> int:
    return int(db.scalar(select(func.count()).where(coluna == valor)) or 0)


def _uso_da_categoria(db: Session, dominio: AccessDomain) -> tuple[int, int, list[str]]:
    pastas = _contar(db, PastaPainel.domain_id, dominio.id)
    paineis = _contar(db, Dashboard.domain_id, dominio.id)
    motivos: list[str] = []
    for quantidade, rotulo in (
        (pastas, "pasta(s)"),
        (paineis, "painel(is)"),
        (_contar(db, SemanticDataset.domain_id, dominio.id), "metadado(s)"),
        (_contar(db, Indicator.domain_id, dominio.id), "indicador(es)"),
        (_contar(db, IndicatorRequest.domain_slug, dominio.slug), "demanda(s) de indicador"),
        (_contar(db, UserAccessAssignment.domain_id, dominio.id), "acesso(s) de usuario"),
    ):
        if quantidade:
            motivos.append(f"{quantidade} {rotulo}")
    return pastas, paineis, motivos


def _item_categoria(db: Session, dominio: AccessDomain) -> CategoriaItem:
    pastas, paineis, motivos = _uso_da_categoria(db, dominio)
    return CategoriaItem(id=dominio.id, slug=dominio.slug, nome=dominio.name, total_pastas=pastas, total_paineis=paineis, em_uso=motivos)


@router.get("/categorias", response_model=list[CategoriaItem])
def listar_categorias(user: EditorUser, db: DbSession) -> list[CategoriaItem]:
    allowed = user_domain_ids(db, user)
    dominios = db.scalars(select(AccessDomain).where(AccessDomain.is_active.is_(True)).order_by(AccessDomain.name)).all()
    return [_item_categoria(db, dominio) for dominio in dominios if allowed is None or dominio.id in allowed]


@router.post("/categorias", response_model=CategoriaItem, status_code=status.HTTP_201_CREATED)
def criar_categoria(payload: CategoriaCreate, user: EditorUser, db: DbSession) -> CategoriaItem:
    nome = payload.nome.strip()
    if len(nome) < 2:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Informe o nome da categoria.")
    existentes = db.scalars(select(AccessDomain)).all()
    if any(item.name.strip().lower() == nome.lower() for item in existentes):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ja existe uma categoria com esse nome.")
    slugs = {item.slug for item in existentes}
    base = _slug(nome)
    slug = base
    numero = 2
    while slug in slugs:
        slug = f"{base}-{numero}"
        numero += 1
    dominio = AccessDomain(slug=slug, name=nome, description="Criada em Paineis por setor.", is_active=True)
    db.add(dominio)
    db.commit()
    db.refresh(dominio)
    return _item_categoria(db, dominio)


def _esvaziar_categoria(db: Session, dominio: AccessDomain) -> None:
    """Exclusao forcada (so admin): apaga pastas, paineis, demandas e acessos da
    categoria; metadados e indicadores nao sao apagados, so ficam sem categoria."""
    for painel in db.scalars(select(Dashboard).where(Dashboard.domain_id == dominio.id)).all():
        db.delete(painel)
    for pasta in db.scalars(select(PastaPainel).where(PastaPainel.domain_id == dominio.id)).all():
        db.delete(pasta)
    db.execute(delete(UserAccessAssignment).where(UserAccessAssignment.domain_id == dominio.id))
    db.execute(delete(IndicatorRequest).where(IndicatorRequest.domain_slug == dominio.slug))
    db.execute(update(SemanticDataset).where(SemanticDataset.domain_id == dominio.id).values(domain_id=None))
    db.execute(update(Indicator).where(Indicator.domain_id == dominio.id).values(domain_id=None))
    db.flush()


@router.delete("/categorias/{categoria_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_categoria(categoria_id: int, user: EditorUser, db: DbSession) -> Response:
    dominio = db.get(AccessDomain, categoria_id)
    allowed = user_domain_ids(db, user)
    if dominio is None or (allowed is not None and dominio.id not in allowed):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Categoria nao encontrada.")
    _, _, motivos = _uso_da_categoria(db, dominio)
    if motivos and user.role == "admin":
        _esvaziar_categoria(db, dominio)
    elif motivos:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "A categoria ainda tem " + ", ".join(motivos) + ". Mova ou exclua antes de apagar a categoria.",
        )
    db.delete(dominio)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Nao foi possivel excluir a categoria: ainda ha registros ligados a ela.",
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _painel_e_permissoes(db: Session, dashboard_id: int, user: CurrentUser) -> tuple[Dashboard, bool, bool]:
    painel = db.get(Dashboard, dashboard_id)
    if painel is None or not _pode_ver(
        painel,
        user,
        user_domain_ids(db, user),
        liberacoes_do_usuario(db, user.cd_usuario),
        ver_rascunhos=_eh_editor(db, user),
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    # Mesma regra do Studio (_can_view_sensitive_data): sensivel_lgpd so pra
    # Administracao/Governanca.
    permitir_sensivel = user.role == "admin" or user_has_assigned_role(
        db, user.cd_usuario, {"governance"}
    )
    # Admin e quem monta indicadores (creator/governance) ve os tiles mesmo com o
    # indicador ainda em rascunho — o Studio salva o visual como draft e o painel
    # mostrava "Indicador nao disponivel para o seu perfil" ate alguem publicar.
    permitir_rascunho = user.role == "admin" or user_has_assigned_role(
        db, user.cd_usuario, {"creator", "governance"}
    )
    return painel, permitir_sensivel, permitir_rascunho


def _perfil(db: Session, user: CurrentUser) -> str:
    """Parte da chave do cache dos visuais: papel e domínios de quem pede. Perfis
    diferentes nunca dividem o mesmo resultado."""
    dominios = user_domain_ids(db, user)
    return f"paineis|{user.role}|dom={'todos' if dominios is None else sorted(dominios)}"


@router.get("/{dashboard_id}", response_model=PublicDashboardResponse)
def abrir_painel(
    dashboard_id: int, user: AuthenticatedUser, db: DbSession, escolha: PeriodoEscolhido
) -> PublicDashboardResponse:
    """Painel publicado, só leitura. Quem vê pode trocar o período (escolha): vale só
    para esta consulta e não altera o painel salvo."""
    painel, permitir_sensivel, permitir_rascunho = _painel_e_permissoes(db, dashboard_id, user)
    return montar_painel(
        db,
        painel,
        permitir_sensivel=permitir_sensivel,
        permitir_rascunho=permitir_rascunho,
        mensagem_indisponivel="Indicador nao disponivel para o seu perfil.",
        escolha=escolha,
        perfil=_perfil(db, user),
    )


@router.post("/{dashboard_id}/consulta", response_model=PublicDashboardResponse)
def consultar_painel(
    dashboard_id: int, payload: ConsultaPainelRequest, user: AuthenticatedUser, db: DbSession
) -> PublicDashboardResponse:
    """Barra de filtros de quem visualiza: escolhas, filtros extras (+) e filtro
    cruzado. Vale só para esta consulta — o painel salvo não muda."""
    painel, permitir_sensivel, permitir_rascunho = _painel_e_permissoes(db, dashboard_id, user)
    return montar_painel(
        db,
        painel,
        permitir_sensivel=permitir_sensivel,
        permitir_rascunho=permitir_rascunho,
        mensagem_indisponivel="Indicador nao disponivel para o seu perfil.",
        consulta=payload,
        perfil=_perfil(db, user),
    )


@router.post("/{dashboard_id}/visual/{tile_id}", response_model=PublicDashboardTile)
def consultar_visual(
    dashboard_id: int, tile_id: str, payload: ConsultaVisualRequest, user: AuthenticatedUser, db: DbSession
) -> PublicDashboardTile:
    """Dados de um visual do painel (cada visual carrega sozinho, sem esperar os outros).
    "forcar" (botão atualizar) ignora o cache."""
    painel, permitir_sensivel, permitir_rascunho = _painel_e_permissoes(db, dashboard_id, user)
    return montar_visual(
        db,
        painel,
        tile_id,
        payload,
        permitir_sensivel=permitir_sensivel,
        permitir_rascunho=permitir_rascunho,
        mensagem_indisponivel="Indicador nao disponivel para o seu perfil.",
        perfil=_perfil(db, user),
    )


@router.post("/{dashboard_id}/visual/{tile_id}/excel")
def excel_do_visual(
    dashboard_id: int, tile_id: str, payload: ExportarVisualRequest, user: AuthenticatedUser, db: DbSession
) -> Response:
    """Tabela/planilha do painel em Excel formatado — mesmos filtros, permissões e cache da tela."""
    painel, permitir_sensivel, permitir_rascunho = _painel_e_permissoes(db, dashboard_id, user)
    payload.forcar = False
    tile = montar_visual(
        db,
        painel,
        tile_id,
        payload,
        permitir_sensivel=permitir_sensivel,
        permitir_rascunho=permitir_rascunho,
        mensagem_indisponivel="Indicador nao disponivel para o seu perfil.",
        perfil=_perfil(db, user),
    )
    return resposta_excel(tile, painel.name, payload.filtros_texto)


@router.post("/{dashboard_id}/valores", response_model=ValoresResponse)
def valores_do_filtro(
    dashboard_id: int, payload: ValoresPainelRequest, user: AuthenticatedUser, db: DbSession
) -> ValoresResponse:
    painel, _, _ = _painel_e_permissoes(db, dashboard_id, user)
    return valores_do_painel(db, painel, payload)
