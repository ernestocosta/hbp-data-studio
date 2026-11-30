from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.postgres.session import Base


class FilaPedido(Base):
    """Pedido de indicador na Fila de indicadores (Administração › Fila de indicadores).

    Uso pessoal: cada linha pertence a um `dono` (cd_usuario de quem criou) e todas
    as consultas filtram por ele. A tabela é criada pela migration f3a1c9e7b204.
    """

    __tablename__ = "fila_ind_pedidos"
    __table_args__ = (Index("ix_fila_ind_pedidos_dono", "dono"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    codigo: Mapped[str | None] = mapped_column(String(20), unique=True, nullable=True)
    dono: Mapped[str] = mapped_column(String(20))
    titulo: Mapped[str] = mapped_column(String(200))
    solicitante: Mapped[str | None] = mapped_column(String(120), nullable=True)
    setor: Mapped[str | None] = mapped_column(String(120), nullable=True)
    prioridade: Mapped[str] = mapped_column(String(10), default="media", server_default="media")
    prazo: Mapped[date | None] = mapped_column(Date, nullable=True)
    fonte: Mapped[str] = mapped_column(String(20), default="SOUL MV", server_default="SOUL MV")
    destino: Mapped[str | None] = mapped_column(String(200), nullable=True)
    descricao: Mapped[str | None] = mapped_column(Text, nullable=True)
    notas: Mapped[str | None] = mapped_column(Text, nullable=True)
    fase: Mapped[str] = mapped_column(String(20), default="recebido", server_default="recebido")
    travado: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    motivo: Mapped[str | None] = mapped_column(String(500), nullable=True)
    numero_chamado: Mapped[str | None] = mapped_column(String(60), nullable=True)
    criado: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    entregue_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    historico: Mapped[list["FilaHistorico"]] = relationship(
        back_populates="pedido",
        cascade="all, delete-orphan",
        order_by="(FilaHistorico.em, FilaHistorico.id)",
    )


class FilaHistorico(Base):
    """Uma linha por mudança de fase (inclusive a fase inicial, na criação)."""

    __tablename__ = "fila_ind_historico"
    __table_args__ = (Index("ix_fila_ind_historico_pedido", "pedido_id", "em"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pedido_id: Mapped[int] = mapped_column(ForeignKey("fila_ind_pedidos.id", ondelete="CASCADE"))
    fase: Mapped[str] = mapped_column(String(20))
    em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    pedido: Mapped[FilaPedido] = relationship(back_populates="historico")
