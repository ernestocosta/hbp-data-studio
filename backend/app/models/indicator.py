from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.postgres.session import Base
from app.models.conexao import DataConnection

if TYPE_CHECKING:
    from app.models.access import AccessDomain


class SemanticDataset(Base):
    """Fonte governada que aponta para um executor conhecido pelo backend.

    ``query_identifier`` nunca contem SQL. Ele e uma chave para a lista fechada de
    executores em ``indicator_service``.
    """

    __tablename__ = "semantic_datasets"
    __table_args__ = (UniqueConstraint("slug"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(80), index=True)
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    domain_id: Mapped[int | None] = mapped_column(
        ForeignKey("access_domains.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # Conexão (Administração › Conexões de dados) onde o SQL do SQL Lab roda.
    # Vazio = Oracle MV padrão do .env (caminho agregado no próprio Oracle).
    connection_id: Mapped[int | None] = mapped_column(
        ForeignKey("data_connections.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    query_identifier: Mapped[str] = mapped_column(String(120), index=True)
    source: Mapped[str] = mapped_column(
        String(30), default="mv_oracle", server_default="mv_oracle"
    )
    status: Mapped[str] = mapped_column(
        String(20), default="active", server_default="active", index=True
    )
    default_parameters: Mapped[dict] = mapped_column(JSON, default=dict)
    sql_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    # SQL proposto no SQL Lab, aguardando aprovacao de Governanca/Admin — so
    # vira `sql_text` (e so ai passa a valer pros indicadores/paineis) quando
    # aprovado. Ver POST .../submit, .../approve, .../reject em query_catalog.py.
    pending_sql_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    pending_submitted_by: Mapped[str | None] = mapped_column(String(20), nullable=True)
    pending_submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    pending_justification: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Banco do rascunho (0 = Oracle MV padrão). Sem FK de propósito: o 0 não existe em
    # data_connections. Só vira `connection_id` quando o rascunho é aprovado.
    pending_connection_id: Mapped[int | None] = mapped_column(nullable=True)
    # Cache (segundos) da fonte: linhas de uma fonte de outra conexão e resultado dos
    # visuais (cache_consultas). Vazio = 60 s em outra conexão / sem cache no Oracle MV;
    # 0 = sem cache.
    cache_seconds: Mapped[int | None] = mapped_column(nullable=True)
    # Intervalo mínimo (s) da recarga periódica dos visuais desta fonte; vazio = 30 s.
    min_refresh_seconds: Mapped[int | None] = mapped_column(nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    fields: Mapped[list["DatasetField"]] = relationship(
        back_populates="dataset",
        cascade="all, delete-orphan",
        lazy="selectin",
        order_by="DatasetField.sort_order",
    )
    domain: Mapped["AccessDomain | None"] = relationship(lazy="joined")
    connection: Mapped[DataConnection | None] = relationship()

    @property
    def connection_name(self) -> str | None:
        return self.connection.name if self.connection else None

    @property
    def connection_type(self) -> str | None:
        return self.connection.db_type if self.connection else None

    @property
    def domain_slug(self) -> str | None:
        return self.domain.slug if self.domain else None


class SemanticDatasetChangeLog(Base):
    """Trilha de versões do SQL de um dataset — espelha `IndicatorChangeLog`,
    mas para o conteúdo do SQL Lab em vez do status do indicador."""

    __tablename__ = "semantic_dataset_change_log"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    dataset_id: Mapped[int] = mapped_column(
        ForeignKey("semantic_datasets.id", ondelete="CASCADE"), index=True
    )
    changed_by: Mapped[str] = mapped_column(String(20))
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    change_type: Mapped[str] = mapped_column(String(20))
    previous_sql_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    new_sql_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    justification: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Banco antes/depois (0 = Oracle MV padrão; NULL = entrada antiga, sem registro).
    previous_connection_id: Mapped[int | None] = mapped_column(nullable=True)
    new_connection_id: Mapped[int | None] = mapped_column(nullable=True)


class DatasetField(Base):
    __tablename__ = "semantic_dataset_fields"
    __table_args__ = (
        UniqueConstraint("dataset_id", "key", name="uq_semantic_dataset_field"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    dataset_id: Mapped[int] = mapped_column(
        ForeignKey("semantic_datasets.id", ondelete="CASCADE"), index=True
    )
    key: Mapped[str] = mapped_column(String(80))
    label: Mapped[str] = mapped_column(String(160))
    data_type: Mapped[str] = mapped_column(String(30))
    semantic_type: Mapped[str] = mapped_column(
        String(20), default="dimension", server_default="dimension"
    )
    default_aggregation: Mapped[str | None] = mapped_column(String(30), nullable=True)
    format: Mapped[str | None] = mapped_column(String(60), nullable=True)
    is_filterable: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )
    is_visible: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true"
    )
    sort_order: Mapped[int] = mapped_column(default=0, server_default="0")
    # Campo calculado: fórmula no formato do weKnow, traduzida para SQL na consulta
    # (app.services.weknow_formula). Não existe como coluna no SQL do dataset.
    formula: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Parte de data (ano, mês, mês/ano…) de outra coluna; `date_part` usa os códigos do
    # weKnow (ver weknow_formula.PARTES_DE_DATA).
    derived_from: Mapped[str | None] = mapped_column(String(80), nullable=True)
    date_part: Mapped[int | None] = mapped_column(nullable=True)
    # Tipo do campo (texto, texto_longo, inteiro, decimal, moeda, data, data_hora,
    # booleano, identificador) — ver app.services.tipos_campo. `data_type` continua sendo o
    # tipo antigo (string/integer/number/date/datetime/boolean) que o Studio e as
    # consultas usam, derivado deste.
    tipo: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # Definidos pelo usuário: a redetecção de tipos nunca sobrescreve.
    tipo_manual: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    rotulo_manual: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )

    dataset: Mapped[SemanticDataset] = relationship(back_populates="fields")


class Indicator(Base):
    __tablename__ = "indicators"
    __table_args__ = (UniqueConstraint("slug"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(100), index=True)
    name: Mapped[str] = mapped_column(String(180))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    dataset_id: Mapped[int] = mapped_column(
        ForeignKey("semantic_datasets.id", ondelete="RESTRICT"), index=True
    )
    domain_id: Mapped[int | None] = mapped_column(
        ForeignKey("access_domains.id", ondelete="SET NULL"), nullable=True, index=True
    )
    definition: Mapped[dict] = mapped_column(JSON, default=dict)
    visualization: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(
        String(20), default="draft", server_default="draft", index=True
    )
    # Documentação de governança — capturada no momento da criação/edição pra
    # qualquer pessoa (não só quem construiu) entender o que o indicador calcula
    # e por quê, sem precisar abrir a definição técnica (dimensões/medidas/JSON).
    objective: Mapped[str | None] = mapped_column(Text, nullable=True)
    formula_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    business_owner: Mapped[str | None] = mapped_column(String(120), nullable=True)
    technical_owner: Mapped[str | None] = mapped_column(String(20), nullable=True)
    update_frequency: Mapped[str | None] = mapped_column(String(30), nullable=True)
    data_classification: Mapped[str] = mapped_column(
        String(30), default="interno", server_default="interno"
    )
    known_limitations: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str] = mapped_column(String(20))
    updated_by: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    dataset: Mapped[SemanticDataset] = relationship(lazy="joined")
    # Pasta do catálogo "Meus indicadores" (domínio do indicador; cai no da fonte se vazio).
    domain: Mapped["AccessDomain | None"] = relationship(lazy="selectin")

    def _pasta(self) -> "AccessDomain | None":
        if self.domain is not None:
            return self.domain
        return self.dataset.domain if self.dataset is not None else None

    @property
    def domain_slug(self) -> str | None:
        pasta = self._pasta()
        return pasta.slug if pasta else None

    @property
    def domain_name(self) -> str | None:
        pasta = self._pasta()
        return pasta.name if pasta else None


class IndicatorChangeLog(Base):
    """Trilha de governança: quem mudou o quê, quando e por quê. Complementa
    `AccessAuditEvent` (que audita acesso/permissão) com o histórico de
    conteúdo do indicador — status, justificativa de publicação, etc."""

    __tablename__ = "indicator_change_log"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    indicator_id: Mapped[int] = mapped_column(
        ForeignKey("indicators.id", ondelete="CASCADE"), index=True
    )
    changed_by: Mapped[str] = mapped_column(String(20))
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    change_type: Mapped[str] = mapped_column(String(20))
    previous_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    new_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    justification: Mapped[str | None] = mapped_column(Text, nullable=True)


class Dashboard(Base):
    __tablename__ = "dashboards"
    __table_args__ = (UniqueConstraint("slug"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(100), index=True)
    name: Mapped[str] = mapped_column(String(180))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    domain_id: Mapped[int | None] = mapped_column(
        ForeignKey("access_domains.id", ondelete="SET NULL"), nullable=True, index=True
    )
    status: Mapped[str] = mapped_column(
        String(20), default="draft", server_default="draft", index=True
    )
    layout: Mapped[dict] = mapped_column(JSON, default=dict)
    items: Mapped[list] = mapped_column(JSON, default=list)
    filters: Mapped[list] = mapped_column(JSON, default=list)
    # Token de compartilhamento público (só-leitura, sem login) — None enquanto o
    # painel nunca foi compartilhado ou depois de revogado. Só serve o painel
    # publicamente se ele também estiver `published` (ver rota /public/dashboards).
    share_token: Mapped[str | None] = mapped_column(
        String(64), unique=True, nullable=True, index=True
    )
    created_by: Mapped[str] = mapped_column(String(20))
    updated_by: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class PastaPainel(Base):
    """Pasta de paineis em "Paineis por setor" (setor > pasta > paineis). So
    organizacao: o painel aponta pra pasta em layout.pasta_id."""

    __tablename__ = "painel_pastas"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    nome: Mapped[str] = mapped_column(String(120))
    domain_id: Mapped[int | None] = mapped_column(
        ForeignKey("access_domains.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_by: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class IndicatorRequest(Base):
    """Demanda de negocio antes de virar uma definicao tecnica de indicador."""

    __tablename__ = "indicator_requests"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(180))
    business_question: Mapped[str] = mapped_column(Text)
    domain_slug: Mapped[str] = mapped_column(
        ForeignKey("access_domains.slug", ondelete="RESTRICT"), index=True
    )
    priority: Mapped[str] = mapped_column(
        String(20), default="normal", server_default="normal", index=True
    )
    requested_by: Mapped[str] = mapped_column(String(20), index=True)
    owner: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    status: Mapped[str] = mapped_column(
        String(20), default="requested", server_default="requested", index=True
    )
    desired_date: Mapped[date | None] = mapped_column(nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
