import logging
import secrets
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, lazyload, load_only, selectinload

from app.api.dependencies.access import (
    require_assigned_role,
    user_domain_ids,
    user_has_domain_role,
    user_has_assigned_role,
)
from app.api.dependencies.auth import CurrentUser, get_current_user
from app.database.postgres.session import get_db
from app.models.access import AccessDomain, AccessRole, UserAccessAssignment
from app.models.conexao import DataConnection
from app.models.indicator import (
    Dashboard,
    DatasetField,
    Indicator,
    IndicatorChangeLog,
    IndicatorRequest,
    SemanticDataset,
    SemanticDatasetChangeLog,
)
from app.models.platform import PlatformUser
from app.schemas.indicator import (
    CatalogResponse,
    DashboardCollaboratorAdd,
    DashboardCreate,
    DashboardRead,
    DashboardScheduleUpdate,
    DashboardUpdate,
    DatasetCreate,
    DatasetRead,
    DatasetUpdate,
    DefinitionPreviewRequest,
    DomainOption,
    FieldValidationRequest,
    FieldValidationResult,
    IndicatorChangeLogRead,
    IndicatorCreate,
    IndicatorRead,
    IndicatorRequestCreate,
    IndicatorRequestRead,
    IndicatorRequestUpdate,
    IndicatorUpdate,
    CampoTipoUpdate,
    MudancaDeTipoRead,
    OracleSchemaResponse,
    PreviewRequest,
    PreviewResponse,
    RedeteccaoTiposRequest,
    RedeteccaoTiposResponse,
    RuntimeFilter,
    SqlPreviewRequest,
    SqlPreviewResponse,
    TilePreviewRequest,
    ValoresRequest,
    ValoresResponse,
)
from app.schemas.query_catalog import ResumoCampos, SincronizarCamposRequest
from app.services import (
    cache_consultas,
    dependentes_fonte,
    filtros_painel,
    fontes_externas,
    indicator_service,
    secoes_painel,
    sincronizar_campos,
    tipos_campo,
)
from app.services.weknow_formula import FormulaNaoSuportada, traduzir

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/studio", tags=["indicator-studio"])
editor_required = require_assigned_role("creator", "governance")
# "developer" só entra aqui — pode editar o SQL de datasets do SQL Lab (e testar
# SQL / ver o catálogo do Oracle, pré-requisitos disso), mas não ganha o direito
# mais amplo de criar/editar indicador ou dashboard que `editor_required` dá.
dataset_editor_required = require_assigned_role("creator", "governance", "developer")
AuthenticatedUser = Annotated[CurrentUser, Depends(get_current_user)]
EditorUser = Annotated[CurrentUser, Depends(editor_required)]
DatasetEditorUser = Annotated[CurrentUser, Depends(dataset_editor_required)]
DbSession = Annotated[Session, Depends(get_db)]


def _dataset(db: Session, dataset_id: int) -> SemanticDataset:
    dataset = db.scalar(
        select(SemanticDataset)
        .where(SemanticDataset.id == dataset_id)
        .options(selectinload(SemanticDataset.fields))
    )
    if dataset is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dataset nao encontrado.")
    return dataset


def _require_entity_domain(
    db: Session, user: CurrentUser, domain_id: int | None
) -> None:
    allowed = user_domain_ids(db, user)
    if allowed is not None and domain_id not in allowed:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recurso nao encontrado.")


def _resolve_write_domain(
    db: Session, user: CurrentUser, requested_domain_id: int | None
) -> int | None:
    allowed = user_domain_ids(db, user)
    if allowed is None:
        return requested_domain_id
    if requested_domain_id is not None:
        _require_entity_domain(db, user, requested_domain_id)
        return requested_domain_id
    if len(allowed) == 1:
        return next(iter(allowed))
    raise HTTPException(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "Informe o dominio do recurso.",
    )


def _slug_livre(db: Session, model: Any, slug: str, max_len: int = 100) -> str:
    """Devolve o slug pedido ou, se ja existir, o mesmo com sufixo -2, -3...

    O Studio gera o nome do visual a partir dos campos (ex.: "Contagem de X por Y"),
    entao dois visuais diferentes caem facilmente no mesmo slug e o POST dava 409.
    """
    base = slug[:max_len]
    candidato = base
    n = 2
    while db.scalar(select(model.id).where(model.slug == candidato).limit(1)) is not None:
        sufixo = f"-{n}"
        candidato = f"{base[: max_len - len(sufixo)]}{sufixo}"
        n += 1
    return candidato


def _indicador_igual(db: Session, user: CurrentUser, dados: dict[str, Any]) -> Indicator | None:
    """Rascunho identico que a mesma pessoa ja criou (clique duplo, requisicao repetida
    ou o mesmo visual montado de novo no Studio): mesmo metadado, nome, definicao e
    visual. O POST devolve esse em vez de criar um duplicado."""
    if dados.get("status", "draft") != "draft":
        return None
    candidatos = db.scalars(
        select(Indicator).where(
            Indicator.dataset_id == dados["dataset_id"],
            Indicator.name == dados["name"],
            Indicator.created_by == user.cd_usuario,
            Indicator.status == "draft",
        )
    ).all()
    for indicador in candidatos:
        if indicador.definition == dados.get("definition") and indicador.visualization == dados.get("visualization"):
            return indicador
    return None


def _commit(db: Session, duplicate_message: str) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, duplicate_message) from exc


def _validate_publish_role(db: Session, user: CurrentUser, new_status: str | None) -> None:
    if new_status not in {"approved", "published"}:
        return
    if user.role == "admin":
        return
    if not user_has_assigned_role(db, user.cd_usuario, {"governance"}):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Somente Administracao ou Governanca pode aprovar e publicar.",
        )


def _validate_publish_documentation(
    new_status: str | None, objective: str | None, formula_description: str | None
) -> None:
    """Portão de maturidade: sem objetivo e memoria de calculo preenchidos,
    o indicador nao pode virar 'aprovado'/'publicado' — ver
    docs/GOVERNANCA-DE-DADOS.md. Rascunho e revisao continuam livres pra nao
    atrapalhar quem esta so explorando no Studio."""
    if new_status not in {"approved", "published"}:
        return
    missing = [
        label
        for label, value in (("objetivo", objective), ("memoria de calculo", formula_description))
        if not (value or "").strip()
    ]
    if missing:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"Preencha {' e '.join(missing)} antes de aprovar/publicar este indicador.",
        )


def _log_indicator_change(
    db: Session,
    indicator: Indicator,
    user: CurrentUser,
    *,
    change_type: str,
    previous_status: str | None,
    justification: str | None,
) -> None:
    db.add(
        IndicatorChangeLog(
            indicator_id=indicator.id,
            changed_by=user.cd_usuario,
            change_type=change_type,
            previous_status=previous_status,
            new_status=indicator.status,
            justification=justification,
        )
    )
    db.commit()


def _log_dataset_change(
    db: Session,
    dataset: SemanticDataset,
    user: CurrentUser,
    *,
    change_type: str,
    previous_sql_text: str | None,
    justification: str | None = None,
) -> None:
    db.add(
        SemanticDatasetChangeLog(
            dataset_id=dataset.id,
            changed_by=user.cd_usuario,
            change_type=change_type,
            previous_sql_text=previous_sql_text,
            new_sql_text=dataset.sql_text,
            justification=justification,
        )
    )
    db.commit()


def _can_edit_domain(db: Session, user: CurrentUser, domain_id: int | None) -> bool:
    return user.role == "admin" or user_has_domain_role(
        db, user.cd_usuario, {"creator", "governance"}, domain_id
    )


def _can_view_sensitive_data(db: Session, user: CurrentUser) -> bool:
    """`data_classification == 'sensivel_lgpd'` restringe visualização (não só
    edição) a Administração/Governança — ver docs/GOVERNANCA-DE-DADOS.md,
    item 5. Ter papel `creator` no domínio não basta: classificar como
    sensível é justamente pra isso não bastar."""
    return user.role == "admin" or user_has_assigned_role(db, user.cd_usuario, {"governance"})


def _visible_or_404(db: Session, user: CurrentUser, indicator: Indicator) -> None:
    if indicator.status != "published" and not _can_edit_domain(db, user, indicator.domain_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador nao encontrado.")
    if indicator.data_classification == "sensivel_lgpd" and not _can_view_sensitive_data(db, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador nao encontrado.")


def _replace_fields(dataset: SemanticDataset, fields: list[Any]) -> None:
    keys = [field.key for field in fields]
    if len(keys) != len(set(keys)):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Campos duplicados no dataset."
        )
    _validar_campos_derivados(fields)
    anteriores = {field.key: field for field in (dataset.fields or [])}
    novos = []
    for field in fields:
        dados = field.model_dump()
        enviados = field.model_fields_set
        antigo = anteriores.get(field.key)
        if antigo is not None:
            # O front antigo regrava a lista inteira sem conhecer tipo/marcas manuais:
            # preserva o que já estava salvo. Rótulo diferente do salvo = editado à mão.
            for chave in ("tipo", "tipo_manual", "rotulo_manual"):
                if chave not in enviados:
                    dados[chave] = getattr(antigo, chave)
            if "rotulo_manual" not in enviados and field.label != antigo.label:
                dados["rotulo_manual"] = True
        if "tipo" in enviados and dados.get("tipo"):
            # Tipo novo manda: data_type (o que as consultas usam) acompanha.
            dados["data_type"] = tipos_campo.tipo_legado(dados["tipo"])
        novos.append(DatasetField(**dados))
    dataset.fields = novos


def avaliar_campos_derivados(fields: list[Any]) -> list[FieldValidationResult]:
    """Status de cada campo com fórmula ou parte de data: traduz para SQL ou diz o motivo."""
    colunas = {f.key: f.data_type for f in fields if not f.formula and not f.derived_from}
    calculados = {f.key: f.formula for f in fields if f.formula}
    derivadas = {f.key: (f.derived_from, f.date_part) for f in fields if f.derived_from}
    resultado = []
    for key, (pai, _) in derivadas.items():
        ok = pai in colunas
        motivo = None if ok else f"coluna de origem {pai} não existe no dataset"
        resultado.append(FieldValidationResult(key=key, ok=ok, motivo=motivo))
    for key in calculados:
        try:
            t = traduzir(key, colunas, calculados, derivadas)
        except FormulaNaoSuportada as exc:
            resultado.append(FieldValidationResult(key=key, ok=False, motivo=str(exc)))
        else:
            resultado.append(
                FieldValidationResult(
                    key=key, ok=True, sql=t.sql, agregada=t.agregada, agregacao_implicita=t.implicita
                )
            )
    return resultado


def _validar_campos_derivados(fields: list[Any]) -> None:
    """Fórmula que não traduz para SQL, ou parte de data de coluna inexistente, é recusada
    ao salvar — senão vira campo selecionável no Studio que quebra na hora do gráfico. A
    mensagem lista todas de uma vez; para salvar só as boas, confira antes em
    POST /studio/catalog/validate-fields."""
    ruins = [r for r in avaliar_campos_derivados(fields) if not r.ok]
    if ruins:
        lista = "; ".join(f"{r.key}: {r.motivo}" for r in ruins)
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"{len(ruins)} campo(s) calculado(s) não suportado(s) — {lista}.",
        )


def _validate_dashboard_items(db: Session, items: list[dict[str, Any]]) -> None:
    ids = {item.get("indicatorId") for item in items}
    if None in ids:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Cada item do painel deve informar indicatorId.",
        )
    if not ids:
        return
    existing = set(db.scalars(select(Indicator.id).where(Indicator.id.in_(ids))).all())
    if existing != ids:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "O painel referencia um indicador inexistente.",
        )


@router.get("/catalog", response_model=CatalogResponse)
def catalog(user: AuthenticatedUser, db: DbSession) -> CatalogResponse:
    query = (
        select(SemanticDataset)
        .options(selectinload(SemanticDataset.fields))
        .order_by(SemanticDataset.name)
    )
    allowed = user_domain_ids(db, user)
    if allowed is not None:
        query = query.where(
            SemanticDataset.domain_id.in_(allowed), SemanticDataset.status == "active"
        )
    datasets = db.scalars(query).all()
    return CatalogResponse(datasets=list(datasets))


@router.get("/catalog/{dataset_slug}", response_model=DatasetRead)
def get_dataset(
    dataset_slug: str, user: AuthenticatedUser, db: DbSession
) -> SemanticDataset:
    dataset = db.scalar(
        select(SemanticDataset)
        .where(SemanticDataset.slug == dataset_slug)
        .options(selectinload(SemanticDataset.fields))
    )
    if dataset is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dataset nao encontrado.")
    _require_entity_domain(db, user, dataset.domain_id)
    return dataset


def _preparar_sql_externo(db: Session, payload: DatasetCreate) -> None:
    """Fonte do SQL Lab em outra conexão: roda o SELECT (1 linha) lá para validar e tipa
    os campos pelo data_type da prévia. Origem (source) = tipo do banco (postgresql…)."""
    conexao = db.get(DataConnection, payload.connection_id)
    if conexao is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Conexão não encontrada.")
    if not fontes_externas.suporta_sql(conexao.db_type):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"A conexão {conexao.name} não aceita SQL no SQL Lab."
        )
    try:
        fontes_externas.executar(conexao.id, payload.sql_text or "", 1)
        payload.sql_text = fontes_externas.validar_select(payload.sql_text or "")
    except PermissionError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"Erro ao executar o SQL em {conexao.name}: {exc}"
        ) from exc
    payload.source = conexao.db_type[:30]
    fontes_externas.tipar_campos(payload.fields)


@router.post(
    "/catalog", response_model=DatasetRead, status_code=status.HTTP_201_CREATED
)
def create_dataset(
    payload: DatasetCreate, user: DatasetEditorUser, db: DbSession
) -> SemanticDataset:
    domain_id = _resolve_write_domain(db, user, payload.domain_id)
    if payload.sql_text and payload.query_identifier:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Informe apenas um: query_identifier ou sql_text.",
        )
    query_identifier = payload.query_identifier
    if not payload.connection_id:
        payload.connection_id = None  # 0 = Oracle MV padrão (.env)
    elif not payload.sql_text:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Conexão só vale para fonte do SQL Lab."
        )
    if payload.sql_text and payload.connection_id:
        query_identifier = f"sql:{payload.slug}"
        _preparar_sql_externo(db, payload)
    elif payload.sql_text:
        # Dataset via SQL Lab: identificador sintetico, so pra manter a
        # coluna nao-nula; a execucao real usa `dataset.sql_text`, nunca
        # `SOURCE_EXECUTORS`.
        query_identifier = f"sql:{payload.slug}"
        # Apelido entre aspas ("CD Aviso", "Procedimento") vira identificador simples
        # (CD_AVISO, PROCEDIMENTO) — o mesmo nome que a previa do SQL Lab mostrou.
        try:
            payload.sql_text = indicator_service.normalizar_sql_dataset(payload.sql_text)
        except PermissionError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
        except Exception as exc:  # erro do driver/SQL: mesma superficie do sql-preview
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, f"Erro ao executar o SQL: {exc}"
            ) from exc
        # Tipo real de cada coluna (Oracle, só SELECT ... WHERE 1 = 0) em vez do valor da
        # primeira linha da prévia. Falha aqui não impede criar a fonte.
        try:
            indicator_service.tipar_campos_novos(
                payload.fields, indicator_service.descrever_colunas_do_sql(payload.sql_text)
            )
        except Exception:
            logger.warning("tipos_campo_deteccao_falhou", exc_info=True)
    elif query_identifier:
        try:
            indicator_service.validate_query_identifier(query_identifier)
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    else:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Informe query_identifier ou sql_text.",
        )
    dataset = SemanticDataset(
        **payload.model_dump(exclude={"fields", "domain_id", "query_identifier"}),
        domain_id=domain_id,
        query_identifier=query_identifier,
        created_by=user.cd_usuario,
    )
    _replace_fields(dataset, payload.fields)
    db.add(dataset)
    _commit(db, "Slug ou consulta ja cadastrada.")
    db.refresh(dataset)
    if dataset.sql_text:
        _log_dataset_change(
            db,
            dataset,
            user,
            change_type="created",
            previous_sql_text=None,
            justification="Criacao inicial da fonte via SQL Lab.",
        )
    return _dataset(db, dataset.id)


@router.patch("/catalog/{dataset_id}", response_model=DatasetRead)
def update_dataset(
    dataset_id: int, payload: DatasetUpdate, user: DatasetEditorUser, db: DbSession
) -> SemanticDataset:
    dataset = _dataset(db, dataset_id)
    _require_entity_domain(db, user, dataset.domain_id)
    if payload.domain_id is not None:
        _require_entity_domain(db, user, payload.domain_id)
    values = payload.model_dump(exclude_unset=True, exclude={"fields"})
    for key, value in values.items():
        setattr(dataset, key, value)
    if payload.fields is not None:
        _replace_fields(dataset, payload.fields)
    _commit(db, "Nao foi possivel atualizar o dataset.")
    cache_consultas.invalidar(f"dataset:{dataset_id}")
    db.refresh(dataset)
    return _dataset(db, dataset.id)


@router.patch("/catalog/{dataset_id}/campos/{field_key}", response_model=DatasetRead)
def update_dataset_field(
    dataset_id: int, field_key: str, payload: CampoTipoUpdate, user: DatasetEditorUser, db: DbSession
) -> SemanticDataset:
    """Troca o tipo e/ou o nome amigável de um campo (menu de tipo da coluna Dados do
    Studio). Grava só no PostgreSQL e marca como manual — a redetecção não mexe mais."""
    dataset = _dataset(db, dataset_id)
    _require_entity_domain(db, user, dataset.domain_id)
    campo = next((item for item in dataset.fields if item.key == field_key), None)
    if campo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Campo nao encontrado.")
    if payload.tipo is not None:
        campo.tipo = payload.tipo
        campo.tipo_manual = True
        campo.data_type = tipos_campo.tipo_legado(payload.tipo)
        if payload.tipo in tipos_campo.NUMERICOS and not tipos_campo.nunca_soma(campo.key, payload.tipo):
            campo.semantic_type = "measure"
            campo.default_aggregation = campo.default_aggregation or "sum"
        else:
            campo.semantic_type = "dimension"
            if campo.default_aggregation in tipos_campo.AGREGACOES_SO_NUMERICAS:
                campo.default_aggregation = None
    if payload.label is not None:
        campo.label = payload.label.strip() or campo.key
        campo.rotulo_manual = True
    _commit(db, "Nao foi possivel atualizar o campo.")
    cache_consultas.invalidar(f"dataset:{dataset_id}")
    return _dataset(db, dataset.id)


@router.post("/catalog/{dataset_id}/tipos/redetectar", response_model=RedeteccaoTiposResponse)
def redetectar_tipos(
    dataset_id: int, payload: RedeteccaoTiposRequest, user: DatasetEditorUser, db: DbSession
) -> RedeteccaoTiposResponse:
    """Relê o tipo real de cada coluna no Oracle (só SELECT ... WHERE 1 = 0, nenhuma
    linha) e mostra campo -> tipo antigo -> tipo novo. Com aplicar=true grava no
    PostgreSQL. Tipo marcado como manual e rótulos nunca mudam."""
    dataset = _dataset(db, dataset_id)
    _require_entity_domain(db, user, dataset.domain_id)
    try:
        plano = indicator_service.planejar_redeteccao(dataset)
    except (PermissionError, ValueError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    except Exception as exc:  # erro do driver/SQL ao ler as colunas
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"Não foi possível ler as colunas no Oracle: {exc}"
        ) from exc
    if payload.aplicar:
        alterados = tipos_campo.aplicar(list(dataset.fields), plano)
        _commit(db, "Nao foi possivel atualizar os tipos.")
        cache_consultas.invalidar(f"dataset:{dataset_id}")
    else:
        alterados = sum(1 for item in plano if item.muda)
    return RedeteccaoTiposResponse(
        dataset_id=dataset.id,
        aplicado=payload.aplicar,
        alterados=alterados,
        campos=[MudancaDeTipoRead(**vars(item), muda=item.muda) for item in plano],
    )


@router.post("/catalog/{dataset_id}/campos/sincronizar", response_model=ResumoCampos)
def sincronizar_campos_do_sql(
    dataset_id: int, payload: SincronizarCamposRequest, user: DatasetEditorUser, db: DbSession
) -> ResumoCampos:
    """Botão "Atualizar campos" do modal Editar metadado: MERGE entre as colunas que o SQL
    salvo devolve (Oracle, só SELECT ... WHERE 1 = 0, nenhuma linha) e os campos
    cadastrados. Coluna nova vira campo; campo existente não muda; campo ausente no SQL
    só sai se estiver em `remover`. Sem `aplicar` só devolve o resumo."""
    dataset = _dataset(db, dataset_id)
    _require_entity_domain(db, user, dataset.domain_id)
    if not dataset.sql_text:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Só metadados do SQL Lab têm campos lidos do SQL."
        )
    if dataset.connection_id:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "A atualização de campos pelo SQL por enquanto só existe nas fontes do Oracle MV.",
        )
    try:
        colunas = indicator_service.descrever_colunas_do_sql(dataset.sql_text)
    except PermissionError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    except Exception as exc:  # erro do driver/SQL ao ler as colunas
        mensagem = sincronizar_campos.mensagem_nome_longo(exc, dataset.sql_text)
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            mensagem or f"Não foi possível ler as colunas no Oracle: {exc}",
        ) from exc
    plano = sincronizar_campos.planejar(dataset.fields, colunas)
    try:
        remover = sincronizar_campos.validar_remocao(plano, payload.remover)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    uso = dependentes_fonte.uso_dos_campos(db, dataset.id, [item.key for item in plano.ausentes])
    if payload.aplicar:
        dataset.fields = sincronizar_campos.aplicar(
            list(dataset.fields), plano, remover, lambda dados: DatasetField(**dados)
        )
        _commit(db, "Nao foi possivel atualizar os campos.")
        cache_consultas.invalidar(f"dataset:{dataset_id}")
    return ResumoCampos(
        **sincronizar_campos.montar_resumo(
            dataset.id,
            plano,
            aplicado=payload.aplicar,
            uso=uso,
            removidos=remover if payload.aplicar else (),
        )
    )


@router.delete("/catalog/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dataset(dataset_id: int, user: EditorUser, db: DbSession) -> Response:
    dataset = _dataset(db, dataset_id)
    _require_entity_domain(db, user, dataset.domain_id)
    db.delete(dataset)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Dataset em uso por indicadores; inative-o em vez de excluir.",
        ) from exc
    cache_consultas.invalidar(f"dataset:{dataset_id}")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _editable_domain_ids(db: Session, user: CurrentUser) -> set[int] | None:
    """Domínios em que o usuário edita (creator/governance), numa consulta só.
    ``None`` = todos. Mesma regra de `_can_edit_domain`, sem uma consulta por item."""
    if user.role == "admin":
        return None
    now = datetime.now(UTC)
    domain_ids = db.scalars(
        select(UserAccessAssignment.domain_id)
        .join(AccessRole, UserAccessAssignment.role_id == AccessRole.id)
        .where(
            UserAccessAssignment.cd_usuario == user.cd_usuario,
            UserAccessAssignment.is_active.is_(True),
            or_(
                UserAccessAssignment.expires_at.is_(None),
                UserAccessAssignment.expires_at > now,
            ),
            AccessRole.slug.in_({"creator", "governance"}),
        )
    ).all()
    if any(domain_id is None for domain_id in domain_ids):
        return None
    return set(domain_ids)


@router.get("/indicators", response_model=list[IndicatorRead])
def list_indicators(user: AuthenticatedUser, db: DbSession) -> list[Indicator]:
    # A lista só precisa do dataset para achar a pasta (domínio) do indicador: não
    # carrega o SQL nem os campos de cada dataset (antes vinham junto, a cada item).
    query = (
        select(Indicator)
        .options(
            joinedload(Indicator.dataset).options(
                load_only(SemanticDataset.id, SemanticDataset.domain_id),
                lazyload(SemanticDataset.fields),
            ),
            selectinload(Indicator.domain),
        )
        .order_by(Indicator.name)
    )
    allowed = user_domain_ids(db, user)
    if allowed is not None:
        query = query.where(Indicator.domain_id.in_(allowed))
    indicators = list(db.scalars(query).unique().all())
    can_view_sensitive = _can_view_sensitive_data(db, user)
    editable = _editable_domain_ids(db, user)
    return [
        item
        for item in indicators
        if (item.status == "published" or editable is None or item.domain_id in editable)
        and (item.data_classification != "sensivel_lgpd" or can_view_sensitive)
    ]


@router.get("/indicators/{indicator_id}", response_model=IndicatorRead)
def get_indicator(indicator_id: int, user: AuthenticatedUser, db: DbSession) -> Indicator:
    indicator = db.get(Indicator, indicator_id)
    if indicator is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador nao encontrado.")
    _require_entity_domain(db, user, indicator.domain_id)
    _visible_or_404(db, user, indicator)
    return indicator


@router.post(
    "/indicators", response_model=IndicatorRead, status_code=status.HTTP_201_CREATED
)
def create_indicator(
    payload: IndicatorCreate, user: EditorUser, db: DbSession
) -> Indicator:
    _validate_publish_role(db, user, payload.status)
    _validate_publish_documentation(payload.status, payload.objective, payload.formula_description)
    dataset = _dataset(db, payload.dataset_id)
    _require_entity_domain(db, user, dataset.domain_id)
    domain_id = _resolve_write_domain(db, user, payload.domain_id or dataset.domain_id)
    try:
        indicator_service.validate_definition(dataset, payload.definition)
        indicator_service.validar_agregacoes(dataset, payload.definition)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    dados = payload.model_dump(exclude={"domain_id"})
    existente = _indicador_igual(db, user, dados)
    if existente is not None:
        return existente
    dados["slug"] = _slug_livre(db, Indicator, dados["slug"])
    indicator = Indicator(
        **dados,
        domain_id=domain_id,
        created_by=user.cd_usuario,
        updated_by=user.cd_usuario,
    )
    db.add(indicator)
    _commit(db, "Ja existe um indicador com este slug.")
    db.refresh(indicator)
    _log_indicator_change(
        db,
        indicator,
        user,
        change_type="created",
        previous_status=None,
        justification="Criacao inicial do indicador.",
    )
    return indicator


@router.patch("/indicators/{indicator_id}", response_model=IndicatorRead)
def update_indicator(
    indicator_id: int, payload: IndicatorUpdate, user: EditorUser, db: DbSession
) -> Indicator:
    indicator = db.get(Indicator, indicator_id)
    if indicator is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador nao encontrado.")
    _require_entity_domain(db, user, indicator.domain_id)
    _validate_publish_role(db, user, payload.status)
    values = payload.model_dump(exclude_unset=True, exclude={"change_justification"})
    if values.get("dataset_id", indicator.dataset_id) is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "dataset_id e obrigatorio."
        )
    target_dataset_id = values.get("dataset_id", indicator.dataset_id)
    target_dataset = _dataset(db, target_dataset_id)
    _require_entity_domain(db, user, target_dataset.domain_id)
    if values.get("domain_id") is not None:
        _require_entity_domain(db, user, values["domain_id"])
    definition = values.get("definition", indicator.definition)
    try:
        indicator_service.validate_definition(
            target_dataset, definition
        )
        if "definition" in values:
            indicator_service.validar_agregacoes(target_dataset, definition)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    target_status = values.get("status", indicator.status)
    _validate_publish_documentation(
        target_status,
        values.get("objective", indicator.objective),
        values.get("formula_description", indicator.formula_description),
    )
    if (
        target_status in {"approved", "published"}
        and target_status != indicator.status
        and not (payload.change_justification or "").strip()
    ):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Informe uma justificativa para aprovar/publicar este indicador.",
        )
    previous_status = indicator.status
    for key, value in values.items():
        setattr(indicator, key, value)
    indicator.updated_by = user.cd_usuario
    _commit(db, "Nao foi possivel atualizar o indicador.")
    db.refresh(indicator)
    if values:
        _log_indicator_change(
            db,
            indicator,
            user,
            change_type="status_changed" if indicator.status != previous_status else "updated",
            previous_status=previous_status,
            justification=payload.change_justification,
        )
    return indicator


@router.get("/indicators/{indicator_id}/history", response_model=list[IndicatorChangeLogRead])
def indicator_history(
    indicator_id: int, user: AuthenticatedUser, db: DbSession
) -> list[IndicatorChangeLog]:
    indicator = db.get(Indicator, indicator_id)
    if indicator is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador nao encontrado.")
    _require_entity_domain(db, user, indicator.domain_id)
    _visible_or_404(db, user, indicator)
    return list(
        db.scalars(
            select(IndicatorChangeLog)
            .where(IndicatorChangeLog.indicator_id == indicator_id)
            .order_by(IndicatorChangeLog.changed_at.desc(), IndicatorChangeLog.id.desc())
        ).all()
    )


@router.delete("/indicators/{indicator_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_indicator(indicator_id: int, user: EditorUser, db: DbSession) -> Response:
    indicator = db.get(Indicator, indicator_id)
    if indicator is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador nao encontrado.")
    _require_entity_domain(db, user, indicator.domain_id)
    db.delete(indicator)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/indicators/preview", response_model=PreviewResponse)
def preview_indicator_definition(
    payload: DefinitionPreviewRequest, user: EditorUser, db: DbSession
) -> PreviewResponse:
    """Roda uma prévia a partir de uma definição ainda não salva (dataset +
    dimensões/métricas/filtros escolhidos no builder) — permite testar antes de
    salvar o indicador, sem persistir nada."""
    dataset = _dataset(db, payload.dataset_id)
    _require_entity_domain(db, user, dataset.domain_id)
    preview_request = PreviewRequest(
        parameters=payload.parameters,
        filters=payload.filters,
        limit=payload.limit,
        incluir_total=payload.incluir_total,
        granularidades=payload.granularidades,
        ordem_medida=payload.ordem_medida,
        limite_itens=payload.limite_itens,
    )
    try:
        return indicator_service.preview_definition(dataset, payload.definition, preview_request)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


def _pedido_com_filtros_do_painel(indicator: Indicator, payload: TilePreviewRequest) -> PreviewRequest:
    """Card do Studio: o backend resolve os filtros do painel (níveis, cruzado e
    escolhas da Apresentação) que valem para este card — mesma regra do visualizador."""
    contexto = payload.contexto_filtros
    base = PreviewRequest(**payload.model_dump(exclude={"contexto_filtros", "forcar", "cache_visual"}))
    if contexto is None:
        return base
    config = filtros_painel.normalizar_config(contexto.config)
    escolhas = filtros_painel.normalizar_escolhas(config, contexto.escolhas)
    permitidos = {str(item.get("dataset")) for item in contexto.extras if isinstance(item, dict)}
    extras = filtros_painel.normalizar_extras(config, contexto.extras, permitidos)
    filtros, _ = filtros_painel.resolver_tile(
        config,
        tile_id=contexto.tile_id,
        secao=contexto.secao,
        dataset=indicator.dataset,
        modelo=contexto.modelo,
        escolhas=escolhas,
        extras=extras,
        cruzado=filtros_painel.normalizar_cruzado(contexto.cruzado),
    )
    do_tile = filtros_painel.parametros_do_tile(config, contexto.tile_id, escolhas)
    periodo = do_tile if do_tile is not None else filtros_painel.parametros_do_painel(config, escolhas)
    return base.model_copy(
        update={
            "parameters": {**periodo, **base.parameters},
            "filters": [*base.filters, *(RuntimeFilter(**item) for item in filtros)],
        }
    )


@router.post("/indicators/{indicator_id}/preview", response_model=PreviewResponse)
def preview_indicator(
    indicator_id: int, payload: TilePreviewRequest, user: AuthenticatedUser, db: DbSession
) -> PreviewResponse:
    indicator = db.get(Indicator, indicator_id)
    if indicator is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador nao encontrado.")
    _require_entity_domain(db, user, indicator.domain_id)
    _visible_or_404(db, user, indicator)
    dominios = user_domain_ids(db, user)
    # Chave do cache: papel, domínios e LGPD de quem pede (perfis diferentes nunca
    # dividem resultado) — os filtros resolvidos do card já entram pelo pedido.
    perfil = (
        f"studio|{user.role}|dom={'todos' if dominios is None else sorted(dominios)}"
        f"|sens={int(_can_view_sensitive_data(db, user))}"
    )
    try:
        return indicator_service.preview_indicator_em_cache(
            db,
            indicator_id,
            _pedido_com_filtros_do_painel(indicator, payload),
            perfil=perfil,
            cache_visual=payload.cache_visual.model_dump() if payload.cache_visual else None,
            forcar=payload.forcar,
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    except (TypeError, ValueError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


@router.post("/catalog/{dataset_id}/valores", response_model=ValoresResponse)
def valores_do_campo(
    dataset_id: int, payload: ValoresRequest, user: AuthenticatedUser, db: DbSession
) -> ValoresResponse:
    """Lista de valores de um campo (filtro de lista): SELECT DISTINCT no Oracle, com
    limite de 500 e cache de 60 s. Só SELECT, pela trava somente leitura do client."""
    dataset = _dataset(db, dataset_id)
    _require_entity_domain(db, user, dataset.domain_id)
    try:
        return ValoresResponse(
            **indicator_service.valores_distintos(
                dataset,
                payload.campo,
                busca=payload.busca,
                filtros=[item.model_dump() for item in payload.filters],
                parametros=payload.parameters,
                limite=payload.limite,
            )
        )
    except (TypeError, ValueError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


@router.post("/catalog/validate-fields", response_model=list[FieldValidationResult])
def validate_dataset_fields(
    payload: FieldValidationRequest, _: DatasetEditorUser
) -> list[FieldValidationResult]:
    """Confere fórmulas e partes de data sem salvar nada. Uma fórmula ruim recusa a fonte
    inteira no POST /catalog; aqui o chamador descobre quais são e manda só as boas."""
    return avaliar_campos_derivados(payload.fields)


@router.post("/catalog/sql-preview", response_model=SqlPreviewResponse)
def preview_sql(payload: SqlPreviewRequest, _: DatasetEditorUser) -> SqlPreviewResponse:
    """Testa um SQL do SQL Lab antes de salva-lo como dataset. Restrito a
    creator/governance/developer — mesma trilha de quem pode editar datasets."""
    try:
        return indicator_service.preview_sql(payload)
    except PermissionError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    except Exception as exc:  # driver/circuit-breaker errors, superficie controlada
        # ORA-00972 (nome com mais de 30 caracteres) ganha mensagem clara.
        mensagem = sincronizar_campos.mensagem_nome_longo(exc, payload.sql_text)
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, mensagem or f"Erro ao executar o SQL: {exc}"
        ) from exc


@router.get("/oracle-schema", response_model=OracleSchemaResponse)
def oracle_schema(_: DatasetEditorUser) -> OracleSchemaResponse:
    """Catálogo de tabelas/colunas do MV pro painel lateral do SQL Lab. Mesma
    trilha de quem pode editar datasets — não é exposto pra todo usuário autenticado."""
    try:
        return indicator_service.oracle_schema_catalog()
    except Exception as exc:  # driver/circuit-breaker errors, superficie controlada
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"Erro ao consultar o catálogo: {exc}"
        ) from exc


@router.get("/domains", response_model=list[DomainOption])
def list_assignable_domains(user: EditorUser, db: DbSession) -> list[DomainOption]:
    """Domínios que esse usuário pode atribuir a uma fonte nova no SQL Lab (a
    tag/categoria — FATURAMENTO, ASSISTENCIAL etc. — que as fontes prontas já têm).
    Restrito ao que ``user_domain_ids`` libera pra ele, não o catálogo inteiro."""
    allowed = user_domain_ids(db, user)
    query = select(AccessDomain).where(AccessDomain.is_active.is_(True))
    if allowed is not None:
        if not allowed:
            return []
        query = query.where(AccessDomain.id.in_(allowed))
    domains = db.scalars(query.order_by(AccessDomain.name)).all()
    return [DomainOption(id=d.id, slug=d.slug, name=d.name) for d in domains]


def _dashboard_collaborators(dashboard: Dashboard) -> list[dict[str, Any]]:
    return list((dashboard.layout or {}).get("collaborators") or [])


def _is_dashboard_collaborator(dashboard: Dashboard, cd_usuario: str) -> bool:
    return any(item.get("cd_usuario") == cd_usuario for item in _dashboard_collaborators(dashboard))


def _validar_layout(layout: Any) -> Any:
    """layout.filtros (filtros em níveis) normalizado pela lista fechada — ver
    app/services/filtros_painel.py — e as seções (abas) conferidas e arrumadas: ordem,
    nomes únicos, pelo menos uma, filtros/interações sem seção ou card que não existe
    mais — ver app/services/secoes_painel.py. Inválido -> 422, nada é gravado."""
    if not isinstance(layout, dict):
        return layout
    if "filtros" in layout:
        try:
            layout = {**layout, "filtros": filtros_painel.normalizar_config(layout["filtros"])}
        except filtros_painel.FiltroInvalido as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Filtros do painel: {exc}") from exc
    try:
        return secoes_painel.normalizar_layout(layout)
    except secoes_painel.SecaoInvalida as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


def _leitura_sem_ocultos(dashboard: Dashboard) -> DashboardRead:
    """Quem só visualiza nunca recebe filtro oculto (nem a lista crua antiga)."""
    leitura = DashboardRead.model_validate(dashboard)
    layout = dict(leitura.layout or {})
    layout["filtros"] = filtros_painel.config_sem_ocultos(
        filtros_painel.config_do_painel(dashboard.layout, dashboard.filters)
    )
    layout["items"] = [
        {chave: valor for chave, valor in item.items() if chave != "filters"}
        for item in layout.get("items") or []
        if isinstance(item, dict)
    ]
    return leitura.model_copy(update={"layout": layout, "filters": []})


@router.get("/dashboards", response_model=list[DashboardRead])
def list_dashboards(user: AuthenticatedUser, db: DbSession) -> list[Any]:
    query = select(Dashboard).order_by(Dashboard.name)
    allowed = user_domain_ids(db, user)
    if allowed is not None:
        query = query.where(Dashboard.domain_id.in_(allowed))
    dashboards = {
        item.id: item
        for item in db.scalars(query).all()
        if item.status == "published" or _can_edit_domain(db, user, item.domain_id)
    }
    # Painéis publicados onde a pessoa foi convidada como colaboradora (ver
    # POST .../collaborators) aparecem mesmo fora do domínio normal dela.
    published = db.scalars(select(Dashboard).where(Dashboard.status == "published")).all()
    for item in published:
        if item.id not in dashboards and _is_dashboard_collaborator(item, user.cd_usuario):
            dashboards[item.id] = item
    return [
        item if _can_edit_domain(db, user, item.domain_id) else _leitura_sem_ocultos(item)
        for item in sorted(dashboards.values(), key=lambda d: d.name)
    ]


@router.get("/dashboards/{dashboard_id}", response_model=DashboardRead)
def get_dashboard(dashboard_id: int, user: AuthenticatedUser, db: DbSession) -> Any:
    dashboard = db.get(Dashboard, dashboard_id)
    if dashboard is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    # Colaborador convidado (só-leitura, só em painel publicado) enxerga mesmo
    # fora do domínio — sem isso, o link "Convidar por e-mail" não serviria pra
    # nada fora do RBAC normal, que barra pelo domínio antes de qualquer outra
    # checagem.
    if dashboard.status == "published" and _is_dashboard_collaborator(dashboard, user.cd_usuario):
        if not _can_edit_domain(db, user, dashboard.domain_id):
            return _leitura_sem_ocultos(dashboard)
        return dashboard
    _require_entity_domain(db, user, dashboard.domain_id)
    if not _can_edit_domain(db, user, dashboard.domain_id):
        if dashboard.status != "published":
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
        return _leitura_sem_ocultos(dashboard)
    return dashboard


@router.post(
    "/dashboards", response_model=DashboardRead, status_code=status.HTTP_201_CREATED
)
def create_dashboard(
    payload: DashboardCreate, user: EditorUser, db: DbSession
) -> Dashboard:
    _validate_publish_role(db, user, payload.status)
    domain_id = _resolve_write_domain(db, user, payload.domain_id)
    _validate_dashboard_items(db, payload.items)
    dados = payload.model_dump(exclude={"domain_id"})
    dados["layout"] = _validar_layout(dados.get("layout"))
    dados["slug"] = _slug_livre(db, Dashboard, dados["slug"])
    dashboard = Dashboard(
        **dados,
        domain_id=domain_id,
        created_by=user.cd_usuario,
        updated_by=user.cd_usuario,
    )
    db.add(dashboard)
    _commit(db, "Ja existe um painel com este slug.")
    db.refresh(dashboard)
    return dashboard


@router.patch("/dashboards/{dashboard_id}", response_model=DashboardRead)
def update_dashboard(
    dashboard_id: int, payload: DashboardUpdate, user: EditorUser, db: DbSession
) -> Dashboard:
    dashboard = db.get(Dashboard, dashboard_id)
    if dashboard is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    _require_entity_domain(db, user, dashboard.domain_id)
    _validate_publish_role(db, user, payload.status)
    values = payload.model_dump(exclude_unset=True)
    if values.get("domain_id") is not None:
        _require_entity_domain(db, user, values["domain_id"])
    if "items" in values:
        _validate_dashboard_items(db, values["items"])
    if values.get("layout") is not None:
        values["layout"] = _validar_layout(values["layout"])
    for key, value in values.items():
        setattr(dashboard, key, value)
    dashboard.updated_by = user.cd_usuario
    _commit(db, "Nao foi possivel atualizar o painel.")
    db.refresh(dashboard)
    return dashboard


@router.delete("/dashboards/{dashboard_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dashboard(dashboard_id: int, user: EditorUser, db: DbSession) -> Response:
    dashboard = db.get(Dashboard, dashboard_id)
    if dashboard is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    _require_entity_domain(db, user, dashboard.domain_id)
    db.delete(dashboard)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/dashboards/{dashboard_id}/share", response_model=DashboardRead)
def share_dashboard(dashboard_id: int, user: EditorUser, db: DbSession) -> Dashboard:
    """Gera (ou renova) o link publico so-leitura do painel. O painel so fica
    acessivel pelo link enquanto estiver `published` (ver rota publica) — gerar o
    token aqui nao contorna essa checagem, so prepara o link pra quando publicar."""
    dashboard = db.get(Dashboard, dashboard_id)
    if dashboard is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    _require_entity_domain(db, user, dashboard.domain_id)
    dashboard.share_token = secrets.token_urlsafe(32)
    _commit(db, "Nao foi possivel gerar o link publico.")
    db.refresh(dashboard)
    return dashboard


@router.delete("/dashboards/{dashboard_id}/share", response_model=DashboardRead)
def revoke_dashboard_share(dashboard_id: int, user: EditorUser, db: DbSession) -> Dashboard:
    dashboard = db.get(Dashboard, dashboard_id)
    if dashboard is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    _require_entity_domain(db, user, dashboard.domain_id)
    dashboard.share_token = None
    _commit(db, "Nao foi possivel revogar o link publico.")
    db.refresh(dashboard)
    return dashboard


@router.post("/dashboards/{dashboard_id}/collaborators", response_model=DashboardRead)
def add_dashboard_collaborator(
    dashboard_id: int, payload: DashboardCollaboratorAdd, user: EditorUser, db: DbSession
) -> Dashboard:
    """Convida um usuário específico a ver este painel (só-leitura), mesmo fora
    do domínio dele — complementa o link público, que é anônimo e sem controle
    de quem acessa. `cd_usuario` precisa já ter logado pelo menos uma vez (só
    existe cadastro em `platform_users` depois do primeiro login no MV)."""
    dashboard = db.get(Dashboard, dashboard_id)
    if dashboard is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    _require_entity_domain(db, user, dashboard.domain_id)
    cd_usuario = payload.cd_usuario.strip().upper()
    target = db.get(PlatformUser, cd_usuario)
    if target is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "Usuario nao encontrado — precisa ja ter feito login no sistema pelo menos uma vez.",
        )
    layout = dict(dashboard.layout or {})
    collaborators = list(layout.get("collaborators") or [])
    if not any(item.get("cd_usuario") == cd_usuario for item in collaborators):
        collaborators.append(
            {
                "cd_usuario": cd_usuario,
                "role": "viewer",
                "added_by": user.cd_usuario,
                "added_at": datetime.now(UTC).isoformat(),
            }
        )
        layout["collaborators"] = collaborators
        dashboard.layout = layout
        dashboard.updated_by = user.cd_usuario
        _commit(db, "Nao foi possivel adicionar o colaborador.")
        db.refresh(dashboard)
    return dashboard


@router.delete(
    "/dashboards/{dashboard_id}/collaborators/{cd_usuario}", response_model=DashboardRead
)
def remove_dashboard_collaborator(
    dashboard_id: int, cd_usuario: str, user: EditorUser, db: DbSession
) -> Dashboard:
    dashboard = db.get(Dashboard, dashboard_id)
    if dashboard is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    _require_entity_domain(db, user, dashboard.domain_id)
    alvo = cd_usuario.strip().upper()
    layout = dict(dashboard.layout or {})
    layout["collaborators"] = [
        item for item in (layout.get("collaborators") or []) if item.get("cd_usuario") != alvo
    ]
    dashboard.layout = layout
    dashboard.updated_by = user.cd_usuario
    _commit(db, "Nao foi possivel remover o colaborador.")
    db.refresh(dashboard)
    return dashboard


@router.patch("/dashboards/{dashboard_id}/schedule", response_model=DashboardRead)
def update_dashboard_schedule(
    dashboard_id: int, payload: DashboardScheduleUpdate, user: EditorUser, db: DbSession
) -> Dashboard:
    """Liga/desliga o envio periódico do link deste painel por e-mail — ver
    `app/services/dashboard_schedule_service.py`. Não reseta `last_sent_at`:
    trocar a lista de destinatários não força um envio imediato extra."""
    dashboard = db.get(Dashboard, dashboard_id)
    if dashboard is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Painel nao encontrado.")
    _require_entity_domain(db, user, dashboard.domain_id)
    layout = dict(dashboard.layout or {})
    previous = dict(layout.get("schedule") or {})
    layout["schedule"] = {
        "enabled": payload.enabled,
        "frequency": payload.frequency,
        "recipients": payload.recipients,
        "last_sent_at": previous.get("last_sent_at"),
    }
    dashboard.layout = layout
    dashboard.updated_by = user.cd_usuario
    _commit(db, "Nao foi possivel atualizar o agendamento.")
    db.refresh(dashboard)
    return dashboard


def _validate_request_domain(db: Session, domain_slug: str) -> None:
    domain = db.scalar(
        select(AccessDomain).where(
            AccessDomain.slug == domain_slug, AccessDomain.is_active.is_(True)
        )
    )
    if domain is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Dominio inexistente ou inativo.",
        )


@router.get("/requests", response_model=list[IndicatorRequestRead])
def list_indicator_requests(
    user: AuthenticatedUser, db: DbSession
) -> list[IndicatorRequest]:
    query = select(IndicatorRequest)
    can_manage = user.role == "admin" or user_has_assigned_role(
        db, user.cd_usuario, {"creator", "governance"}
    )
    if not can_manage:
        query = query.where(IndicatorRequest.requested_by == user.cd_usuario)
    return list(
        db.scalars(
            query.order_by(
                IndicatorRequest.created_at.desc(), IndicatorRequest.id.desc()
            )
        ).all()
    )


@router.post(
    "/requests",
    response_model=IndicatorRequestRead,
    status_code=status.HTTP_201_CREATED,
)
def create_indicator_request(
    payload: IndicatorRequestCreate, user: AuthenticatedUser, db: DbSession
) -> IndicatorRequest:
    _validate_request_domain(db, payload.domain_slug)
    request = IndicatorRequest(
        **payload.model_dump(),
        requested_by=user.cd_usuario,
        status="requested",
    )
    db.add(request)
    db.commit()
    db.refresh(request)
    return request


_REQUEST_STATUS_LABEL = {
    "requested": "Solicitado",
    "triage": "Em triagem",
    "discovery": "Em descoberta",
    "development": "Em construcao",
    "validation": "Em validacao",
    "published": "Publicado",
}


def _notify_status_change(db: Session, request: IndicatorRequest) -> None:
    """Avisa quem pediu quando o status muda no kanban — sem isso, a pessoa
    precisava voltar na tela e checar manualmente. Push é best-effort: nao ter
    inscricao ativa (ou VAPID nao configurada em dev) nao pode quebrar o PATCH."""
    try:
        from app.services import push_service

        label = _REQUEST_STATUS_LABEL.get(request.status, request.status)
        push_service.enviar_para_usuario(
            db,
            request.requested_by,
            "Sua solicitacao de indicador mudou de status",
            f'"{request.title}" agora esta: {label}.',
        )
    except Exception:  # notificacao nunca pode derrubar a atualizacao do pedido
        pass


@router.patch("/requests/{request_id}", response_model=IndicatorRequestRead)
def update_indicator_request(
    request_id: int,
    payload: IndicatorRequestUpdate,
    _: EditorUser,
    db: DbSession,
) -> IndicatorRequest:
    request = db.get(IndicatorRequest, request_id)
    if request is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Solicitacao nao encontrada.")
    values = payload.model_dump(exclude_unset=True)
    if "domain_slug" in values:
        if values["domain_slug"] is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "domain_slug e obrigatorio."
            )
        _validate_request_domain(db, values["domain_slug"])
    status_changed = "status" in values and values["status"] != request.status
    for key, value in values.items():
        setattr(request, key, value)
    db.commit()
    if status_changed:
        _notify_status_change(db, request)
    db.refresh(request)
    return request
