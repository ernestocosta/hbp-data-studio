from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database.postgres.session import Base


class DataConnection(Base):
    """Conexão com um banco de dados externo (estilo DBeaver) — usada pela tela
    Administração › Conexões de dados para testar a conexão e navegar nos
    metadados (schemas, tabelas, colunas). Só leitura: nenhuma rota escreve
    no banco de destino.

    A senha nunca fica em texto puro: `password_encrypted` é Fernet com chave
    derivada do SECRET_KEY (ver app/services/conexoes_dados.py). Trocar o
    SECRET_KEY do servidor invalida as senhas salvas (precisa redigitar).
    O Oracle MV "padrão" (ORACLE_* do .env) não fica nesta tabela — aparece
    na lista como conexão embutida, id 0.
    """

    __tablename__ = "data_connections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    db_type: Mapped[str] = mapped_column(String(30))
    host: Mapped[str] = mapped_column(String(255))
    port: Mapped[int] = mapped_column(Integer)
    # Oracle: service name (ou SID, ver options.oracle_modo); PostgreSQL: nome do banco.
    database: Mapped[str] = mapped_column(String(255))
    username: Mapped[str] = mapped_column(String(255))
    password_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    options: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    last_test_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    last_test_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_test_message: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
