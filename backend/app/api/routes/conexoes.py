"""Administração › Conexões de dados (estilo DBeaver): cadastrar conexões com
outros bancos, testar e navegar nos metadados (schemas › tabelas/views ›
colunas) com amostra de linhas. Tudo somente leitura no banco de destino.

Quem vê/navega: admin, developer, governance e creator (o creator escolhe a
conexão no SQL Lab). Quem cadastra/edita/exclui: admin e developer.
"""

import logging
import time
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies.access import require_assigned_role
from app.api.dependencies.auth import CurrentUser
from app.database.postgres.session import get_db
from app.models.conexao import DataConnection
from app.models.indicator import SemanticDataset
from app.schemas.conexoes import (
    AmostraOut,
    ArquivoEnviado,
    ColunaOut,
    ConexaoAtualizar,
    ConexaoCriar,
    ConexaoOut,
    ConexaoTestar,
    ObjetoOut,
    SchemaOut,
    TesteResultado,
)
from app.services import cache_consultas
from app.services import conexoes_dados as cd

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin/conexoes", tags=["admin-conexoes"])
LeitorUser = Annotated[CurrentUser, Depends(require_assigned_role("developer", "governance", "creator"))]
EditorUser = Annotated[CurrentUser, Depends(require_assigned_role("developer"))]
DbSession = Annotated[Session, Depends(get_db)]


def _out(conexao: DataConnection) -> ConexaoOut:
    return ConexaoOut(
        id=conexao.id,
        name=conexao.name,
        db_type=conexao.db_type,
        host=conexao.host,
        port=conexao.port,
        database=conexao.database,
        username=conexao.username,
        options=conexao.options or {},
        description=conexao.description,
        is_active=conexao.is_active,
        tem_senha=bool(conexao.password_encrypted),
        last_test_ok=conexao.last_test_ok,
        last_test_at=conexao.last_test_at,
        last_test_message=conexao.last_test_message,
        created_by=conexao.created_by,
        created_at=conexao.created_at,
        updated_at=conexao.updated_at,
    )


def _out_padrao() -> ConexaoOut | None:
    resumo = cd.dsn_padrao_resumido()
    if resumo is None:
        return None
    return ConexaoOut(
        id=cd.ID_PADRAO,
        name="Oracle MV (Soul MV) — padrão",
        db_type="oracle",
        host=resumo["host"],
        port=resumo["port"],
        database=resumo["database"],
        username="(definido no .env do servidor)",
        options={},
        description="Conexão institucional usada pelos indicadores e pelo SQL Lab. Configurada em ORACLE_* no .env.",
        is_active=True,
        embutida=True,
        tem_senha=True,
    )


def _validar_driver(db_type: str) -> cd.Driver:
    driver = cd.DRIVERS_POR_ID.get(db_type)
    if driver is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Tipo de banco desconhecido: {db_type}.")
    if not driver.habilitado:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{driver.nome} ainda não é suportado — em breve.")
    return driver


def _validar_campos(driver: cd.Driver, payload, tem_senha: bool) -> None:
    erro = cd.validar_campos(
        driver,
        host=payload.host,
        port=payload.port,
        database=payload.database,
        username=payload.username,
        options=payload.options or {},
        tem_senha=tem_senha,
    )
    if erro:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, erro)


def _nome_em_uso(db: Session, nome: str, ignorar_id: int | None = None) -> bool:
    query = select(DataConnection.id).where(func.lower(DataConnection.name) == nome.strip().lower())
    if ignorar_id is not None:
        query = query.where(DataConnection.id != ignorar_id)
    return db.scalar(query) is not None


def _obter(db: Session, conexao_id: int) -> DataConnection:
    conexao = db.get(DataConnection, conexao_id)
    if conexao is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conexão não encontrada.")
    return conexao


def _config(conexao: DataConnection, senha: str | None = None) -> cd.ConfigConexao:
    return cd.ConfigConexao(
        db_type=conexao.db_type,
        host=conexao.host,
        port=conexao.port,
        database=conexao.database,
        username=conexao.username,
        password=senha if senha else cd.descriptografar_senha(conexao.password_encrypted),
        options=conexao.options or {},
    )


def _conector_por_id(db: Session, conexao_id: int) -> cd.ConectorBase:
    if conexao_id == cd.ID_PADRAO:
        return cd.conector_padrao()
    conexao = _obter(db, conexao_id)
    if not conexao.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, "Conexão desativada.")
    try:
        return cd.conector(_config(conexao))
    except cd.ConexaoErro as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


def _executar(funcao, *args):
    """Roda uma leitura de metadados devolvendo erro do banco como 502 legível."""
    try:
        return funcao(*args)
    except HTTPException:
        raise
    except cd.ConexaoErro as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, str(exc)) from exc
    except Exception as exc:
        logger.warning("conexao_metadados_falhou", exc_info=True)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, cd.mensagem_de_erro(exc)) from exc


def _testar(conector: cd.ConectorBase) -> TesteResultado:
    inicio = time.perf_counter()
    try:
        mensagem = conector.testar()
        ok = True
    except Exception as exc:
        ok = False
        mensagem = str(exc) if isinstance(exc, cd.ConexaoErro) else cd.mensagem_de_erro(exc)
    return TesteResultado(ok=ok, mensagem=mensagem, duracao_ms=int((time.perf_counter() - inicio) * 1000))


# ---------------------------------------------------------------------------
# Catálogo e CRUD
# ---------------------------------------------------------------------------

@router.get("/drivers")
def listar_drivers(_: LeitorUser) -> dict:
    return cd.catalogo_drivers()


@router.get("", response_model=list[ConexaoOut])
def listar_conexoes(_: LeitorUser, db: DbSession) -> list[ConexaoOut]:
    conexoes = [_out(c) for c in db.scalars(select(DataConnection).order_by(DataConnection.name)).all()]
    padrao = _out_padrao()
    return ([padrao] if padrao else []) + conexoes


@router.post("", response_model=ConexaoOut, status_code=status.HTTP_201_CREATED)
def criar_conexao(payload: ConexaoCriar, user: EditorUser, db: DbSession) -> ConexaoOut:
    _validar_campos(_validar_driver(payload.db_type), payload, bool(payload.password))
    if _nome_em_uso(db, payload.name):
        raise HTTPException(status.HTTP_409_CONFLICT, "Já existe uma conexão com esse nome.")
    conexao = DataConnection(
        name=payload.name.strip(),
        db_type=payload.db_type,
        host=payload.host.strip(),
        port=payload.port,
        database=payload.database.strip(),
        username=payload.username.strip(),
        password_encrypted=cd.criptografar_senha(payload.password) if payload.password else None,
        options=payload.options or {},
        description=payload.description,
        created_by=user.cd_usuario,
    )
    db.add(conexao)
    db.commit()
    db.refresh(conexao)
    return _out(conexao)


@router.put("/{conexao_id}", response_model=ConexaoOut)
def atualizar_conexao(conexao_id: int, payload: ConexaoAtualizar, _: EditorUser, db: DbSession) -> ConexaoOut:
    if conexao_id == cd.ID_PADRAO:
        raise HTTPException(status.HTTP_409_CONFLICT, "A conexão padrão do Oracle MV é configurada no .env do servidor.")
    driver = _validar_driver(payload.db_type)
    conexao = _obter(db, conexao_id)
    _validar_campos(driver, payload, bool(payload.password) or bool(conexao.password_encrypted))
    if _nome_em_uso(db, payload.name, ignorar_id=conexao_id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Já existe uma conexão com esse nome.")
    conexao.name = payload.name.strip()
    conexao.db_type = payload.db_type
    conexao.host = payload.host.strip()
    conexao.port = payload.port
    conexao.database = payload.database.strip()
    conexao.username = payload.username.strip()
    arquivo_antigo = (conexao.options or {}).get("arquivo_id")
    conexao.options = payload.options or {}
    conexao.description = payload.description
    if arquivo_antigo and arquivo_antigo != conexao.options.get("arquivo_id"):
        cd.remover_arquivo(arquivo_antigo)
    if payload.password:
        conexao.password_encrypted = cd.criptografar_senha(payload.password)
    db.commit()
    # Banco, usuário ou opções mudaram: o cache das fontes desta conexão não vale mais.
    cache_consultas.invalidar(f"conexao:{conexao_id}")
    db.refresh(conexao)
    return _out(conexao)


@router.delete("/{conexao_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_conexao(conexao_id: int, _: EditorUser, db: DbSession) -> Response:
    if conexao_id == cd.ID_PADRAO:
        raise HTTPException(status.HTTP_409_CONFLICT, "A conexão padrão do Oracle MV não pode ser excluída.")
    conexao = _obter(db, conexao_id)
    fontes = db.scalars(
        select(SemanticDataset.name).where(SemanticDataset.connection_id == conexao_id).order_by(SemanticDataset.name)
    ).all()
    if fontes:
        lista = ", ".join(fontes[:5]) + (f" e mais {len(fontes) - 5}" if len(fontes) > 5 else "")
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Conexão usada por {len(fontes)} metadado(s): {lista}. Exclua ou desative esses metadados antes.",
        )
    arquivo_id = (conexao.options or {}).get("arquivo_id")
    db.delete(conexao)
    db.commit()
    cache_consultas.invalidar(f"conexao:{conexao_id}")
    cd.remover_arquivo(arquivo_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/arquivos", response_model=ArquivoEnviado, status_code=status.HTTP_201_CREATED)
def enviar_arquivo(_: EditorUser, arquivo: Annotated[UploadFile, File()]) -> ArquivoEnviado:
    """Arquivo de SQLite/DuckDB/CSV/Excel. Fica no volume do backend; a conexão guarda
    o id em options.arquivo_id (trocar ou excluir a conexão apaga o arquivo antigo)."""
    nome = (arquivo.filename or "arquivo").rsplit("/", 1)[-1].rsplit("\\", 1)[-1][:200]
    arquivo_id = cd.novo_id_arquivo(nome)
    destino = cd.diretorio_arquivos() / arquivo_id
    tamanho = 0
    try:
        with destino.open("wb") as saida:
            while bloco := arquivo.file.read(1024 * 1024):
                tamanho += len(bloco)
                if tamanho > cd.MAX_ARQUIVO_BYTES:
                    raise HTTPException(
                        413,
                        f"Arquivo maior que {cd.MAX_ARQUIVO_BYTES // (1024 * 1024)} MB.",
                    )
                saida.write(bloco)
    except BaseException:
        destino.unlink(missing_ok=True)
        raise
    if tamanho == 0:
        destino.unlink(missing_ok=True)
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Arquivo vazio.")
    return ArquivoEnviado(arquivo_id=arquivo_id, nome_original=nome, tamanho=tamanho)


# ---------------------------------------------------------------------------
# Teste de conexão
# ---------------------------------------------------------------------------

@router.post("/testar", response_model=TesteResultado)
def testar_parametros(payload: ConexaoTestar, _: EditorUser, db: DbSession) -> TesteResultado:
    """Botão "Testar conexão" do assistente, antes de salvar."""
    driver = _validar_driver(payload.db_type)
    senha = payload.password or ""
    if not senha and payload.id:
        try:
            senha = cd.descriptografar_senha(_obter(db, payload.id).password_encrypted)
        except cd.ConexaoErro as exc:
            return TesteResultado(ok=False, mensagem=str(exc), duracao_ms=0)
    erro = cd.validar_campos(driver, host=payload.host, port=payload.port, database=payload.database,
                             username=payload.username, options=payload.options or {}, tem_senha=bool(senha))
    if erro:
        return TesteResultado(ok=False, mensagem=erro, duracao_ms=0)
    cfg = cd.ConfigConexao(
        db_type=payload.db_type,
        host=payload.host.strip(),
        port=payload.port,
        database=payload.database.strip(),
        username=payload.username.strip(),
        password=senha,
        options=payload.options or {},
    )
    return _testar(cd.conector(cfg))


@router.post("/{conexao_id}/testar", response_model=TesteResultado)
def testar_conexao(conexao_id: int, _: LeitorUser, db: DbSession) -> TesteResultado:
    if conexao_id == cd.ID_PADRAO:
        return _testar(cd.conector_padrao())
    conexao = _obter(db, conexao_id)
    try:
        resultado = _testar(cd.conector(_config(conexao)))
    except cd.ConexaoErro as exc:
        resultado = TesteResultado(ok=False, mensagem=str(exc), duracao_ms=0)
    conexao.last_test_ok = resultado.ok
    conexao.last_test_at = datetime.now(UTC)
    conexao.last_test_message = resultado.mensagem[:500]
    db.commit()
    return resultado


# ---------------------------------------------------------------------------
# Metadados (navegador)
# ---------------------------------------------------------------------------

@router.get("/{conexao_id}/schemas", response_model=list[SchemaOut])
def listar_schemas(conexao_id: int, _: LeitorUser, db: DbSession) -> list[dict]:
    return _executar(_conector_por_id(db, conexao_id).schemas)


@router.get("/{conexao_id}/objetos", response_model=list[ObjetoOut])
def listar_objetos(
    conexao_id: int, _: LeitorUser, db: DbSession, schema: Annotated[str, Query(min_length=1, max_length=128)]
) -> list[dict]:
    return _executar(_conector_por_id(db, conexao_id).objetos, schema)


@router.get("/{conexao_id}/colunas", response_model=list[ColunaOut])
def listar_colunas(
    conexao_id: int,
    _: LeitorUser,
    db: DbSession,
    schema: Annotated[str, Query(min_length=1, max_length=128)],
    tabela: Annotated[str, Query(min_length=1, max_length=128)],
) -> list[dict]:
    return _executar(_conector_por_id(db, conexao_id).colunas, schema, tabela)


@router.get("/{conexao_id}/amostra", response_model=AmostraOut)
def amostra_dados(
    conexao_id: int,
    _: LeitorUser,
    db: DbSession,
    schema: Annotated[str, Query(min_length=1, max_length=128)],
    tabela: Annotated[str, Query(min_length=1, max_length=128)],
    limite: Annotated[int, Query(ge=1, le=cd.MAX_AMOSTRA)] = 50,
) -> dict:
    return _executar(_conector_por_id(db, conexao_id).amostra, schema, tabela, limite)
