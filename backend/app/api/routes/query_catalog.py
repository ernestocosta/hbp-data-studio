import logging
from datetime import UTC, datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies.access import (
    require_assigned_role,
    user_domain_ids,
    user_has_assigned_role,
)
from app.api.dependencies.auth import CurrentUser
from app.database.postgres.session import get_db
from app.models.conexao import DataConnection
from app.models.indicator import (
    DatasetField,
    Indicator,
    SemanticDataset,
    SemanticDatasetChangeLog,
)
from app.schemas.query_catalog import (
    CampoFonte,
    DatasetVersionRead,
    DependentDashboard,
    DependentIndicator,
    PreviaCamposRequest,
    QuerySourceDetail,
    QuerySourceSummary,
    ResumoCampos,
    SqlDraftReview,
    SqlDraftSubmit,
    SqlSave,
)
from app.services import (
    cache_consultas,
    dependentes_fonte,
    fontes_externas,
    indicator_service,
    query_catalog,
    sincronizar_campos,
    tipos_campo,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin/queries", tags=["admin-queries"])
# Ver tambem: governanca precisa enxergar a pagina (historico e dependentes), mesmo
# sem o papel "developer" — que e' quem edita e salva o SQL.
queries_required = require_assigned_role("developer", "governance")
submit_required = require_assigned_role("developer")
DeveloperUser = Annotated[CurrentUser, Depends(queries_required)]
SubmitterUser = Annotated[CurrentUser, Depends(submit_required)]
DbSession = Annotated[Session, Depends(get_db)]

# Belem nao tem horario de verao: UTC-3 fixo (evita depender do tzdata da imagem).
_HORA_LOCAL = timezone(timedelta(hours=-3))

# Entradas do historico que representam uma versao que ja esteve ativa — so essas
# podem ser restauradas (rascunho enviado/rejeitado nunca chegou a valer).
TIPOS_RESTAURAVEIS = {"created", "sql_updated", "sql_saved", "sql_restored"}


def _can_approve(db: Session, user: CurrentUser) -> bool:
    """Mesma regra de quem pode aprovar/publicar indicador (ver
    _validate_publish_role em indicators.py). Usada so pelas rotas antigas de
    rascunho (submit/approve/reject), mantidas por compatibilidade."""
    return user.role == "admin" or user_has_assigned_role(db, user.cd_usuario, {"governance"})


def _require_approver(db: Session, user: CurrentUser) -> None:
    if not _can_approve(db, user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Somente Administracao ou Governanca pode aprovar ou rejeitar uma versao.",
        )


def _formatar_quando(momento: datetime | None) -> str:
    if momento is None:
        return "horário desconhecido"
    if momento.tzinfo is None:
        momento = momento.replace(tzinfo=UTC)
    return momento.astimezone(_HORA_LOCAL).strftime("%H:%M de %d/%m/%Y")


def _dados_conexao(db: Session, connection_id: int | None) -> tuple[str | None, str | None]:
    """(nome, tipo) da conexão; 0/None = Oracle MV padrão do .env (nome vazio, tipo oracle)."""
    if not connection_id:
        return None, "oracle"
    conexao = db.get(DataConnection, connection_id)
    if conexao is None:
        return None, None
    return conexao.name, conexao.db_type


def _validar_banco_rascunho(db: Session, connection_id: int, sql_text: str) -> str:
    """Confere o banco escolhido no SQL Lab (Consultas SQL) e devolve o SQL pronto pra
    rodar nele. Oracle MV padrão (0) segue a validação do próprio client Oracle."""
    if not connection_id:
        return sql_text
    conexao = db.get(DataConnection, connection_id)
    if conexao is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conexão não encontrada.")
    if not conexao.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A conexão {conexao.name} está desativada.")
    if not fontes_externas.suporta_sql(conexao.db_type):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"A conexão {conexao.name} não aceita SQL no SQL Lab."
        )
    try:
        return fontes_externas.validar_select(sql_text)
    except PermissionError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


def _visible_datasets(db: Session, user: CurrentUser) -> list[SemanticDataset]:
    query = select(SemanticDataset).order_by(SemanticDataset.name)
    allowed = user_domain_ids(db, user)
    if allowed is not None:
        query = query.where(SemanticDataset.domain_id.in_(allowed))
    return list(db.scalars(query).all())


def _resolved_sql(dataset: SemanticDataset) -> tuple[str | None, str]:
    """SQL que indicator_service.run_dataset de fato executa pra essa fonte,
    junto com a origem. SQL proprio no dataset (SQL Lab) sempre vence; sem ele,
    cai no arquivo .sql nativo do query_identifier (ver NATIVE_QUERY_SOURCES) —
    e' por isso que um dataset sem sql_text nao pode ser tratado como "sem SQL"."""
    if dataset.sql_text:
        return dataset.sql_text, "sql_lab"
    native = query_catalog.NATIVE_QUERY_SOURCES.get(dataset.query_identifier)
    if native is not None:
        return query_catalog.read_native_sql(dataset.query_identifier), "native"
    return None, "sql_lab"


def _summary(dataset: SemanticDataset) -> QuerySourceSummary:
    sql_text, origin = _resolved_sql(dataset)
    return QuerySourceSummary(
        dataset_id=dataset.id,
        name=dataset.name,
        domain_slug=dataset.domain_slug,
        origin=origin,
        has_sql=bool(sql_text),
        has_pending=dataset.pending_sql_text is not None,
    )


@router.get("", response_model=list[QuerySourceSummary])
def list_query_sources(user: DeveloperUser, db: DbSession) -> list[QuerySourceSummary]:
    return [_summary(dataset) for dataset in _visible_datasets(db, user)]


# Movidos para app.services.dependentes_fonte (a sincronização de campos também usa);
# os nomes antigos continuam valendo aqui.
_strings_do_json = dependentes_fonte.strings_do_json
_inteiro = dependentes_fonte.inteiro
_indicadores_do_painel = dependentes_fonte.indicadores_do_painel
_fontes_do_painel = dependentes_fonte.fontes_do_painel
paineis_dependentes = dependentes_fonte.paineis_dependentes


def _campos_da_fonte(dataset: SemanticDataset) -> list[CampoFonte]:
    """Colunas reais da versão salva (sem campos calculados nem partes de data, que
    não existem no SQL) — a tela compara com as colunas do teste atual."""
    return [
        CampoFonte(key=field.key, label=field.label)
        for field in dataset.fields
        if not field.formula and not field.derived_from
    ]


def _ultima_versao(db: Session, dataset_id: int) -> SemanticDatasetChangeLog | None:
    return db.scalar(
        select(SemanticDatasetChangeLog)
        .where(SemanticDatasetChangeLog.dataset_id == dataset_id)
        .order_by(SemanticDatasetChangeLog.id.desc())
        .limit(1)
    )


def _dataset_detail(db: Session, user: CurrentUser, dataset: SemanticDataset) -> QuerySourceDetail:
    sql_text, origin = _resolved_sql(dataset)
    native = query_catalog.NATIVE_QUERY_SOURCES.get(dataset.query_identifier)
    parameters = set(dataset.default_parameters or {})
    if native is not None:
        parameters |= set(native.parameters)

    campos = _campos_da_fonte(dataset)
    chaves_campos = [campo.key for campo in campos]

    dependent_indicators = list(
        db.scalars(
            select(Indicator)
            .where(Indicator.dataset_id == dataset.id)
            .order_by(Indicator.name)
        ).all()
    )
    indicator_ids = {item.id for item in dependent_indicators}
    dependent_dashboards = [
        DependentDashboard(
            id=dashboard.id,
            slug=dashboard.slug,
            name=dashboard.name,
            status=dashboard.status,
        )
        for dashboard in paineis_dependentes(db, dataset.id, indicator_ids)
    ]

    def _campos_usados(indicator: Indicator) -> list[str]:
        referencias = _strings_do_json(indicator.definition) | _strings_do_json(indicator.visualization)
        return sorted(chave for chave in chaves_campos if chave.lower() in referencias)

    versions = list(
        db.scalars(
            select(SemanticDatasetChangeLog)
            .where(SemanticDatasetChangeLog.dataset_id == dataset.id)
            .order_by(
                SemanticDatasetChangeLog.changed_at.desc(),
                SemanticDatasetChangeLog.id.desc(),
            )
        ).all()
    )
    conexoes: dict[int, tuple[str | None, str | None]] = {}

    def _conexao_cache(connection_id: int) -> tuple[str | None, str | None]:
        if connection_id not in conexoes:
            conexoes[connection_id] = _dados_conexao(db, connection_id)
        return conexoes[connection_id]

    versoes_lidas: list[DatasetVersionRead] = []
    for version in versions:
        lida = DatasetVersionRead.model_validate(version)
        if version.new_connection_id is not None:
            nome, tipo = _conexao_cache(version.new_connection_id)
            lida = lida.model_copy(update={"new_connection_name": nome, "new_connection_type": tipo})
        versoes_lidas.append(lida)

    pending_nome, pending_tipo = (
        _dados_conexao(db, dataset.pending_connection_id)
        if dataset.pending_connection_id is not None
        else (None, None)
    )
    return QuerySourceDetail(
        dataset_id=dataset.id,
        name=dataset.name,
        domain_slug=dataset.domain_slug,
        query_identifier=dataset.query_identifier,
        sql_text=sql_text,
        parameters=sorted(parameters),
        default_parameters=dataset.default_parameters or {},
        origin=origin,
        editable=True,
        connection_id=dataset.connection_id or 0,
        connection_name=dataset.connection_name,
        connection_type=dataset.connection_type or (None if dataset.connection_id else "oracle"),
        pending_connection_id=dataset.pending_connection_id,
        pending_connection_name=pending_nome,
        pending_connection_type=pending_tipo,
        pending_sql_text=dataset.pending_sql_text,
        pending_submitted_by=dataset.pending_submitted_by,
        pending_submitted_at=dataset.pending_submitted_at,
        pending_justification=dataset.pending_justification,
        can_approve=_can_approve(db, user),
        dependent_indicators=[
            DependentIndicator(
                id=i.id, slug=i.slug, name=i.name, status=i.status, campos_usados=_campos_usados(i)
            )
            for i in dependent_indicators
        ],
        dependent_dashboards=dependent_dashboards,
        versions=versoes_lidas,
        campos=campos,
        ultima_versao_id=max((version.id for version in versions), default=None),
    )


def _visible_dataset_or_404(
    db: Session, user: CurrentUser, dataset: SemanticDataset | None
) -> SemanticDataset:
    if dataset is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fonte nao encontrada.")
    allowed = user_domain_ids(db, user)
    if allowed is not None and dataset.domain_id not in allowed:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fonte nao encontrada.")
    return dataset


@router.get("/dataset/{dataset_id}", response_model=QuerySourceDetail)
def get_query_source(dataset_id: int, user: DeveloperUser, db: DbSession) -> QuerySourceDetail:
    dataset = _visible_dataset_or_404(db, user, db.get(SemanticDataset, dataset_id))
    return _dataset_detail(db, user, dataset)


@router.get("/by-native/{query_identifier}", response_model=QuerySourceDetail)
def get_query_source_by_native_identifier(
    query_identifier: str, user: DeveloperUser, db: DbSession
) -> QuerySourceDetail:
    """Atalho pras telas (ex. Faturamento) que so conhecem o identificador
    nativo (ex. 'faturamento.contas_retidas'), sem ter o id do dataset em
    maos — resolve pro dataset governado equivalente."""
    dataset = db.scalar(
        select(SemanticDataset).where(SemanticDataset.query_identifier == query_identifier)
    )
    dataset = _visible_dataset_or_404(db, user, dataset)
    return _dataset_detail(db, user, dataset)


def _log_dataset_change(
    db: Session,
    dataset: SemanticDataset,
    changed_by: str,
    *,
    change_type: str,
    previous_sql_text: str | None,
    new_sql_text: str | None,
    justification: str | None,
    previous_connection_id: int | None = None,
    new_connection_id: int | None = None,
) -> None:
    db.add(
        SemanticDatasetChangeLog(
            dataset_id=dataset.id,
            changed_by=changed_by,
            change_type=change_type,
            previous_sql_text=previous_sql_text,
            new_sql_text=new_sql_text,
            justification=justification,
            previous_connection_id=previous_connection_id,
            new_connection_id=new_connection_id,
        )
    )


def _redetectar_tipos(dataset: SemanticDataset) -> None:
    """SQL novo: relê o tipo real das colunas (Oracle, só SELECT ... WHERE 1 = 0) e
    atualiza os campos não manuais. Falha aqui não impede a gravação."""
    try:
        if not dataset.connection_id:  # só Oracle MV padrão; fontes externas tipam pelos valores
            tipos_campo.aplicar(list(dataset.fields), indicator_service.planejar_redeteccao(dataset))
    except Exception:
        logger.warning("tipos_campo_redeteccao_falhou", extra={"dataset_id": dataset.id}, exc_info=True)


@router.post("/dataset/{dataset_id}/save", response_model=QuerySourceDetail)
def save_sql(
    dataset_id: int, payload: SqlSave, user: SubmitterUser, db: DbSession
) -> QuerySourceDetail:
    """Grava o SQL (e o banco) da fonte na hora — sem rascunho nem aprovação — e
    registra uma nova entrada no histórico de versões. Indicadores e painéis da
    fonte passam a usar a versão nova imediatamente.

    - versao_base_id: id da última entrada do histórico quando a tela abriu o
      editor (None se não havia nenhuma). Se a fonte mudou nesse meio-tempo,
      responde 409 sem gravar.
    - Sem diferença de SQL/banco em relação à versão salva: 422, sem gravar (não
      gera versão repetida no histórico).
    - restaurada_de: id da versão do histórico sendo restaurada (vira
      change_type "sql_restored")."""
    dataset = _visible_dataset_or_404(db, user, db.get(SemanticDataset, dataset_id))

    ultima = _ultima_versao(db, dataset.id)
    if (ultima.id if ultima else None) != payload.versao_base_id:
        quem = ultima.changed_by if ultima else "outro usuário"
        quando = _formatar_quando(ultima.changed_at if ultima else dataset.updated_at)
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Esta fonte foi alterada por {quem} às {quando}. Recarregue antes de salvar.",
        )

    restaurada: SemanticDatasetChangeLog | None = None
    if payload.restaurada_de is not None:
        restaurada = db.get(SemanticDatasetChangeLog, payload.restaurada_de)
        if restaurada is None or restaurada.dataset_id != dataset.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Versão a restaurar não encontrada nesta fonte.")
        if restaurada.change_type not in TIPOS_RESTAURAVEIS or restaurada.new_sql_text is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "Esta entrada do histórico não é uma versão restaurável."
            )

    banco_atual = dataset.connection_id or 0
    destino = payload.connection_id if payload.connection_id is not None else banco_atual
    sql_text = _validar_banco_rascunho(db, destino, payload.sql_text)
    sql_atual, _ = _resolved_sql(dataset)
    if (sql_atual or "").strip() == sql_text.strip() and destino == banco_atual:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Nada mudou em relação à versão salva."
        )

    # Campos x colunas do SQL novo (só Oracle MV; só leitura, nenhuma linha). Lido antes
    # de mexer na fonte: nome longo demais (ORA-00972) barra o salvar com mensagem clara.
    plano_campos: sincronizar_campos.PlanoSincronizacao | None = None
    campos_a_remover: set[str] = set()
    aviso_campos: str | None = None
    if payload.sincronizar_campos and not destino:
        try:
            colunas = indicator_service.descrever_colunas_do_sql(sql_text)
        except PermissionError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
        except Exception as exc:
            nome_longo = sincronizar_campos.mensagem_nome_longo(exc, sql_text)
            if nome_longo:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, nome_longo) from exc
            # Oracle fora do ar/ocupado: o SQL é salvo mesmo assim (como antes) e a tela
            # avisa para usar "Atualizar campos" no metadado depois.
            logger.warning(
                "campos_sincronizacao_falhou", extra={"dataset_id": dataset.id}, exc_info=True
            )
            aviso_campos = (
                "O SQL foi salvo, mas não deu para ler as colunas no Oracle agora: os campos "
                'não foram atualizados. Use "Atualizar campos" no metadado depois.'
            )
        else:
            plano_campos = sincronizar_campos.planejar(dataset.fields, colunas)
            try:
                campos_a_remover = sincronizar_campos.validar_remocao(
                    plano_campos, payload.remover_campos
                )
            except ValueError as exc:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc

    if destino != banco_atual:
        conexao = db.get(DataConnection, destino) if destino else None
        dataset.connection_id = destino or None
        dataset.source = conexao.db_type[:30] if conexao else "mv_oracle"
    # O sql_text fica exatamente como o usuário escreveu (a normalização dos nomes das
    # colunas serve só para comparar com os campos). Campos existentes não são re-tipados.
    dataset.sql_text = sql_text
    if plano_campos is not None:
        dataset.fields = sincronizar_campos.aplicar(
            list(dataset.fields),
            plano_campos,
            campos_a_remover,
            lambda dados: DatasetField(**dados),
        )

    observacao = (payload.observacao or "").strip() or None
    if restaurada is not None:
        justification = f"Restaurada a versão de {_formatar_quando(restaurada.changed_at)} (#{restaurada.id})."
        if observacao:
            justification = f"{justification} {observacao}"
    else:
        justification = observacao

    _log_dataset_change(
        db,
        dataset,
        user.cd_usuario,
        change_type="sql_restored" if restaurada is not None else "sql_saved",
        previous_sql_text=sql_atual,
        new_sql_text=sql_text,
        justification=justification,
        previous_connection_id=banco_atual,
        new_connection_id=destino,
    )
    db.commit()
    # SQL novo: nada do cache da fonte vale mais (a chave já muda com o SQL; isto
    # libera a memória na hora).
    cache_consultas.invalidar(f"dataset:{dataset_id}")
    db.refresh(dataset)
    resumo = (
        ResumoCampos(
            **sincronizar_campos.montar_resumo(
                dataset.id, plano_campos, aplicado=True, removidos=campos_a_remover
            )
        )
        if plano_campos is not None
        else None
    )
    return _dataset_detail(db, user, dataset).model_copy(
        update={"resumo_campos": resumo, "aviso_campos": aviso_campos}
    )


def _colunas_do_sql_ou_422(sql_text: str) -> list[tipos_campo.ColunaOracle]:
    """Colunas do SQL no Oracle MV (só SELECT ... WHERE 1 = 0, nenhuma linha, binds NULL)
    ou 422 com mensagem clara (ORA-00972 = nome com mais de 30 caracteres)."""
    try:
        return indicator_service.descrever_colunas_do_sql(sql_text)
    except PermissionError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    except Exception as exc:
        mensagem = sincronizar_campos.mensagem_nome_longo(exc, sql_text)
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            mensagem or f"Não foi possível ler as colunas no Oracle: {exc}",
        ) from exc


@router.post("/dataset/{dataset_id}/campos/previa", response_model=ResumoCampos)
def previa_campos(
    dataset_id: int, payload: PreviaCamposRequest, user: SubmitterUser, db: DbSession
) -> ResumoCampos:
    """Antes de salvar um SQL novo: o que a sincronização de campos faria (campos novos,
    sem mudança, ausentes no SQL e quem usa cada ausente). Não grava nada."""
    dataset = _visible_dataset_or_404(db, user, db.get(SemanticDataset, dataset_id))
    destino = (
        payload.connection_id if payload.connection_id is not None else (dataset.connection_id or 0)
    )
    if destino:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "A atualização de campos pelo SQL por enquanto só existe nas fontes do Oracle MV.",
        )
    plano = sincronizar_campos.planejar(dataset.fields, _colunas_do_sql_ou_422(payload.sql_text))
    uso = dependentes_fonte.uso_dos_campos(db, dataset.id, [item.key for item in plano.ausentes])
    return ResumoCampos(
        **sincronizar_campos.montar_resumo(dataset.id, plano, aplicado=False, uso=uso)
    )


# ---------------------------------------------------------------------------
# Fluxo antigo de rascunho/aprovação — sem uso na tela desde nov/2026 (a edição de
# fonte agora salva direto, ver save_sql). Mantido por compatibilidade até o MR de
# remoção.
# ---------------------------------------------------------------------------
@router.post("/dataset/{dataset_id}/submit", response_model=QuerySourceDetail)
def submit_sql_draft(
    dataset_id: int, payload: SqlDraftSubmit, user: SubmitterUser, db: DbSession
) -> QuerySourceDetail:
    """Propoe uma versao de SQL pra fonte — fica em pending_sql_text ate
    Governanca/Admin aprovar ou rejeitar. Nao muda o que os indicadores e
    paineis executam (isso continua em sql_text, so trocado em .../approve).
    Submeter de novo com um rascunho ja pendente substitui o anterior."""
    dataset = _visible_dataset_or_404(db, user, db.get(SemanticDataset, dataset_id))
    # Banco do rascunho: o escolhido na tela ou, sem escolha, o banco atual da fonte.
    destino = payload.connection_id if payload.connection_id is not None else (dataset.connection_id or 0)
    sql_text = _validar_banco_rascunho(db, destino, payload.sql_text)
    dataset.pending_sql_text = sql_text
    dataset.pending_connection_id = destino
    dataset.pending_submitted_by = user.cd_usuario
    dataset.pending_submitted_at = datetime.now(UTC)
    dataset.pending_justification = payload.justification
    _log_dataset_change(
        db,
        dataset,
        user.cd_usuario,
        change_type="sql_submitted",
        previous_sql_text=dataset.sql_text,
        new_sql_text=sql_text,
        justification=payload.justification,
        previous_connection_id=dataset.connection_id or 0,
        new_connection_id=destino,
    )
    db.commit()
    db.refresh(dataset)
    return _dataset_detail(db, user, dataset)


@router.post("/dataset/{dataset_id}/approve", response_model=QuerySourceDetail)
def approve_sql_draft(
    dataset_id: int, payload: SqlDraftReview, user: DeveloperUser, db: DbSession
) -> QuerySourceDetail:
    _require_approver(db, user)
    dataset = _visible_dataset_or_404(db, user, db.get(SemanticDataset, dataset_id))
    if dataset.pending_sql_text is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Esta fonte nao tem rascunho pendente.")
    previous_sql_text = dataset.sql_text
    previous_connection_id = dataset.connection_id or 0
    submitted_by = dataset.pending_submitted_by
    submitted_justification = dataset.pending_justification
    destino = dataset.pending_connection_id
    if destino is not None and destino != (dataset.connection_id or 0):
        # Troca de banco aprovada junto com o SQL: a fonte passa a rodar na conexão nova.
        _validar_banco_rascunho(db, destino, dataset.pending_sql_text)
        conexao = db.get(DataConnection, destino) if destino else None
        dataset.connection_id = destino or None
        dataset.source = conexao.db_type[:30] if conexao else "mv_oracle"
    dataset.sql_text = dataset.pending_sql_text
    dataset.pending_sql_text = None
    dataset.pending_submitted_by = None
    dataset.pending_submitted_at = None
    dataset.pending_justification = None
    dataset.pending_connection_id = None
    _redetectar_tipos(dataset)
    note = f" Nota: {payload.note}" if payload.note else ""
    _log_dataset_change(
        db,
        dataset,
        user.cd_usuario,
        change_type="sql_updated",
        previous_sql_text=previous_sql_text,
        new_sql_text=dataset.sql_text,
        justification=(
            f"Aprovado por {user.cd_usuario}.{note} Enviado por {submitted_by}: {submitted_justification}"
        ),
        previous_connection_id=previous_connection_id,
        new_connection_id=dataset.connection_id or 0,
    )
    db.commit()
    cache_consultas.invalidar(f"dataset:{dataset_id}")
    db.refresh(dataset)
    return _dataset_detail(db, user, dataset)


@router.post("/dataset/{dataset_id}/reject", response_model=QuerySourceDetail)
def reject_sql_draft(
    dataset_id: int, payload: SqlDraftReview, user: DeveloperUser, db: DbSession
) -> QuerySourceDetail:
    _require_approver(db, user)
    if not (payload.note or "").strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Informe o motivo da rejeicao.")
    dataset = _visible_dataset_or_404(db, user, db.get(SemanticDataset, dataset_id))
    if dataset.pending_sql_text is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Esta fonte nao tem rascunho pendente.")
    rejected_sql_text = dataset.pending_sql_text
    submitted_by = dataset.pending_submitted_by
    submitted_justification = dataset.pending_justification
    dataset.pending_sql_text = None
    dataset.pending_submitted_by = None
    dataset.pending_submitted_at = None
    dataset.pending_justification = None
    dataset.pending_connection_id = None
    _log_dataset_change(
        db,
        dataset,
        user.cd_usuario,
        change_type="sql_rejected",
        previous_sql_text=dataset.sql_text,
        new_sql_text=rejected_sql_text,
        justification=(
            f"Rejeitado por {user.cd_usuario}: {payload.note} "
            f"Enviado por {submitted_by}: {submitted_justification}"
        ),
    )
    db.commit()
    db.refresh(dataset)
    return _dataset_detail(db, user, dataset)
