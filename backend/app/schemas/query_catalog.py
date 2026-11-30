from datetime import datetime
from typing import Any, Literal

from app.schemas.indicator import SQL_MAX_CHARS
from pydantic import BaseModel, ConfigDict, Field

QuerySourceOrigin = Literal["native", "sql_lab"]


class QuerySourceSummary(BaseModel):
    dataset_id: int
    name: str
    domain_slug: str | None
    origin: QuerySourceOrigin
    has_sql: bool
    has_pending: bool


class DependentIndicator(BaseModel):
    id: int
    slug: str
    name: str
    status: str
    # Colunas da fonte que a definição/visual do indicador referencia — a tela
    # destaca quando o SQL novo remove ou renomeia alguma delas.
    campos_usados: list[str] = Field(default_factory=list)


class DependentDashboard(BaseModel):
    id: int
    slug: str
    name: str
    status: str


class CampoFonte(BaseModel):
    """Coluna real da versão salva da fonte (sem campos calculados)."""

    key: str
    label: str


class UsoDoCampo(BaseModel):
    """Indicadores (blocos) e painéis que usam um campo."""

    indicadores: list[str] = Field(default_factory=list)
    paineis: list[str] = Field(default_factory=list)


class CampoSincronizado(BaseModel):
    """Um campo no resumo da sincronização com as colunas do SQL."""

    key: str
    label: str
    # novo | sem_mudanca | ausente (no SQL) | calculado | fora_do_padrao (nome só entre aspas)
    situacao: Literal["novo", "sem_mudanca", "ausente", "calculado", "fora_do_padrao"]
    tipo: str | None = None
    data_type: str
    semantic_type: str
    default_aggregation: str | None = None
    is_filterable: bool = True
    # Posição no SELECT (0, 1, …); None = não veio do SQL.
    posicao: int | None = None
    coluna_oracle: str | None = None
    motivo: str | None = None
    # Só nos ausentes: quem ainda usa o campo.
    uso: UsoDoCampo | None = None


class ResumoCampos(BaseModel):
    """Resumo do MERGE campos x colunas do SQL (prévia ou aplicado)."""

    dataset_id: int
    aplicado: bool
    novos: int
    sem_mudanca: int
    ausentes: int
    calculados: int
    fora_do_padrao: int
    removidos: list[str] = Field(default_factory=list)
    campos: list[CampoSincronizado]


class SincronizarCamposRequest(BaseModel):
    """Sem `aplicar` só devolve o resumo. `remover`: campos ausentes no SQL a apagar."""

    aplicar: bool = False
    remover: list[str] = Field(default_factory=list, max_length=500)


class PreviaCamposRequest(BaseModel):
    """SQL ainda não salvo (editor de Consultas SQL) para prever a sincronização."""

    sql_text: str = Field(min_length=10, max_length=SQL_MAX_CHARS)
    connection_id: int | None = Field(default=None, ge=0)


class DatasetVersionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    changed_by: str
    changed_at: datetime
    change_type: str
    previous_sql_text: str | None
    new_sql_text: str | None
    justification: str | None
    # Banco antes/depois (0 = Oracle MV padrão; None = entrada antiga, sem registro).
    previous_connection_id: int | None = None
    new_connection_id: int | None = None
    new_connection_name: str | None = None
    new_connection_type: str | None = None


class QuerySourceDetail(BaseModel):
    dataset_id: int
    name: str
    domain_slug: str | None
    query_identifier: str
    sql_text: str | None
    parameters: list[str]
    # Valores padrão cadastrados no dataset (ex. {"cd_multi_empresa": 1}) — a
    # tela usa isso pra pré-preencher o formulário de teste do SQL Lab, já que
    # a prévia não adivinha valor pra bind variable nenhuma.
    default_parameters: dict[str, Any]
    origin: QuerySourceOrigin
    editable: bool
    # Banco onde o SQL roda (0 = Oracle MV padrão do .env) — ver Administração › Conexões.
    connection_id: int = 0
    connection_name: str | None = None
    connection_type: str | None = None
    # Fluxo antigo de rascunho (POST .../submit, .../approve, .../reject) — sem uso na
    # tela; mantido por compatibilidade até o MR de remoção.
    pending_sql_text: str | None
    pending_submitted_by: str | None
    pending_submitted_at: datetime | None
    pending_justification: str | None
    pending_connection_id: int | None = None
    pending_connection_name: str | None = None
    pending_connection_type: str | None = None
    can_approve: bool
    dependent_indicators: list[DependentIndicator]
    dependent_dashboards: list[DependentDashboard]
    versions: list[DatasetVersionRead]
    # Colunas da versão salva (comparadas com as do teste antes de salvar).
    campos: list[CampoFonte] = Field(default_factory=list)
    # Id da última entrada do histórico: a tela devolve em POST .../save
    # (versao_base_id) pra detectar edição simultânea.
    ultima_versao_id: int | None = None
    # Só na resposta do POST .../save: o que a sincronização de campos fez, ou o aviso
    # quando não deu para ler as colunas (SQL salvo, campos sem mudança).
    resumo_campos: ResumoCampos | None = None
    aviso_campos: str | None = None


class SqlSave(BaseModel):
    sql_text: str = Field(min_length=10, max_length=SQL_MAX_CHARS)
    # Banco onde o SQL vai rodar (0 = Oracle MV padrão). Vazio = mantém o banco atual.
    connection_id: int | None = Field(default=None, ge=0)
    # Opcional, nunca obrigatório.
    observacao: str | None = Field(default=None, max_length=2000)
    # Última versão do histórico quando o editor foi aberto (None = fonte sem histórico).
    versao_base_id: int | None = None
    # Id da entrada do histórico sendo restaurada, quando for uma restauração.
    restaurada_de: int | None = None
    # Sincroniza os campos com as colunas do SQL novo (Oracle MV). Campos ausentes no SQL
    # só saem se listados em remover_campos.
    sincronizar_campos: bool = True
    remover_campos: list[str] = Field(default_factory=list, max_length=500)


class SqlDraftSubmit(BaseModel):
    sql_text: str = Field(min_length=10, max_length=SQL_MAX_CHARS)
    justification: str = Field(min_length=10, max_length=2000)
    # Banco onde o rascunho vai rodar (0 = Oracle MV padrão). Vazio = mantém o banco atual da fonte.
    connection_id: int | None = Field(default=None, ge=0)


class SqlDraftReview(BaseModel):
    note: str | None = Field(default=None, max_length=2000)
