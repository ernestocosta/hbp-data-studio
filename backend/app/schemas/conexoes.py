from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class ConexaoBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    db_type: str = Field(min_length=1, max_length=30)
    # Obrigatoriedade de host/porta/usuário depende do driver (validada na rota):
    # bancos de arquivo não usam, BigQuery usa só o projeto etc.
    host: str = Field(default="", max_length=255)
    port: int = Field(default=0, ge=0, le=65535)
    database: str = Field(default="", max_length=255)
    username: str = Field(default="", max_length=255)
    options: dict[str, Any] = Field(default_factory=dict)
    description: str | None = Field(default=None, max_length=500)


class ConexaoCriar(ConexaoBase):
    password: str = Field(default="", max_length=20000)


class ConexaoAtualizar(ConexaoBase):
    # Vazio/ausente = mantém a senha salva.
    password: str | None = Field(default=None, max_length=20000)


class ConexaoTestar(ConexaoBase):
    """Teste antes de salvar (assistente). Com `id` e senha vazia, usa a senha salva."""

    name: str = Field(default="teste", max_length=120)
    id: int | None = None
    password: str | None = Field(default=None, max_length=20000)


class ConexaoOut(BaseModel):
    id: int
    name: str
    db_type: str
    host: str
    port: int
    database: str
    username: str
    options: dict[str, Any]
    description: str | None
    is_active: bool
    embutida: bool = False
    tem_senha: bool = False
    last_test_ok: bool | None = None
    last_test_at: datetime | None = None
    last_test_message: str | None = None
    created_by: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class TesteResultado(BaseModel):
    ok: bool
    mensagem: str
    duracao_ms: int


class SchemaOut(BaseModel):
    nome: str
    sistema: bool


class ObjetoOut(BaseModel):
    nome: str
    tipo: str
    linhas_estimadas: int | float | str | None = None
    comentario: str | None = None


class ColunaOut(BaseModel):
    nome: str
    tipo: str
    tipo_base: str
    anulavel: bool
    chave_primaria: bool
    comentario: str | None = None
    posicao: int | float | str | None = None


class AmostraOut(BaseModel):
    colunas: list[str]
    linhas: list[list[Any]]


class ArquivoEnviado(BaseModel):
    arquivo_id: str
    nome_original: str
    tamanho: int
