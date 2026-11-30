"""Cadastro de usuários do Studio (no estilo do weKnow).

Contas criadas pelo admin em /admin/usuarios — com senha própria, sem nada a ver
com o Soul MV (``platform_users.auth_source = "studio"``). O que cada conta vê em
"Painéis por setor" é decidido pelas liberações de pasta e de painel, dadas
direto ao usuário ou a um grupo de usuários do qual ele faz parte.
"""

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Table, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database.postgres.session import Base

user_group_members = Table(
    "user_group_members",
    Base.metadata,
    Column(
        "group_id", ForeignKey("user_groups.id", ondelete="CASCADE"), primary_key=True
    ),
    Column(
        "cd_usuario",
        ForeignKey("platform_users.cd_usuario", ondelete="CASCADE"),
        primary_key=True,
    ),
)


class UserGroup(Base):
    """Grupo de usuários (ex.: Controladoria, Diretoria). As liberações do grupo
    valem para todos os membros."""

    __tablename__ = "user_groups"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    nome: Mapped[str] = mapped_column(String(100), unique=True)
    descricao: Mapped[str | None] = mapped_column(String(400), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class PainelLiberacao(Base):
    """Liberação de uma pasta (todos os painéis dela, inclusive os que forem
    criados depois) ou de um painel avulso, para um usuário OU um grupo."""

    __tablename__ = "painel_liberacoes"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    # "pasta" -> alvo_id = painel_pastas.id ; "painel" -> alvo_id = dashboards.id
    tipo: Mapped[str] = mapped_column(String(10))
    alvo_id: Mapped[int] = mapped_column(Integer, index=True)
    cd_usuario: Mapped[str | None] = mapped_column(
        String(20),
        ForeignKey("platform_users.cd_usuario", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    group_id: Mapped[int | None] = mapped_column(
        ForeignKey("user_groups.id", ondelete="CASCADE"), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
