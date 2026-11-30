"""Administração › Fila de indicadores: controle pessoal dos pedidos de indicadores
recebidos e da fase de cada um (Recebido → Levantamento → Desenvolvimento →
Validação → Entregue).

Uso pessoal: só admin acessa e cada um vê/edita apenas os próprios pedidos — toda
consulta filtra por dono = usuário logado; id de outro dono responde 404.
Só lê/escreve nas tabelas próprias do módulo (fila_ind_*) no PostgreSQL da ferramenta.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.dependencies.auth import CurrentUser, require_role
from app.database.postgres.session import get_db
from app.models.fila_indicadores import FilaPedido
from app.schemas.fila_indicadores import (
    FilaOut,
    MudarFase,
    PedidoDetalheOut,
    PedidoEntrada,
    PedidoOut,
    ResumoOut,
)
from app.services import fila_indicadores as fila

router = APIRouter(prefix="/fila-indicadores", tags=["fila-indicadores"])
admin_required = require_role("admin")
DonoUser = Annotated[CurrentUser, Depends(admin_required)]
DbSession = Annotated[Session, Depends(get_db)]


def _out(pedido: FilaPedido, hoje) -> PedidoOut:
    return PedidoOut(**_campos(pedido), **fila.situacao(pedido, hoje))


def _detalhe(pedido: FilaPedido) -> PedidoDetalheOut:
    hoje = fila.hoje_belem()
    return PedidoDetalheOut(
        **_campos(pedido),
        **fila.situacao(pedido, hoje),
        historico=fila.tempos_por_fase(pedido),
    )


def _campos(pedido: FilaPedido) -> dict:
    return {
        "id": pedido.id,
        "codigo": pedido.codigo or fila.codigo_do_id(pedido.id),
        "titulo": pedido.titulo,
        "solicitante": pedido.solicitante,
        "setor": pedido.setor,
        "prioridade": pedido.prioridade,
        "prazo": pedido.prazo,
        "fonte": pedido.fonte,
        "destino": pedido.destino,
        "descricao": pedido.descricao,
        "notas": pedido.notas,
        "fase": pedido.fase,
        "travado": pedido.travado,
        "motivo": pedido.motivo,
        "numero_chamado": pedido.numero_chamado,
        "criado": fila.com_fuso(pedido.criado),
        "atualizado": fila.com_fuso(pedido.atualizado),
        "entregue_em": fila.com_fuso(pedido.entregue_em) if pedido.entregue_em else None,
    }


def _obter(db: Session, pedido_id: int, user: CurrentUser) -> FilaPedido:
    pedido = db.scalar(
        select(FilaPedido)
        .options(selectinload(FilaPedido.historico))
        .where(FilaPedido.id == pedido_id, FilaPedido.dono == user.cd_usuario)
    )
    if pedido is None:
        # 404 também para pedido de outro dono: não revela que o id existe.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pedido não encontrado.")
    return pedido


def _preencher(pedido: FilaPedido, payload: PedidoEntrada) -> None:
    pedido.titulo = payload.titulo
    pedido.solicitante = payload.solicitante
    pedido.setor = payload.setor
    pedido.prioridade = payload.prioridade
    pedido.prazo = payload.prazo
    pedido.fonte = payload.fonte
    pedido.destino = payload.destino
    pedido.descricao = payload.descricao
    pedido.notas = payload.notas
    pedido.numero_chamado = payload.numero_chamado
    pedido.travado = payload.travado
    pedido.motivo = payload.motivo if payload.travado else None


@router.get("", response_model=FilaOut)
def listar_pedidos(user: DonoUser, db: DbSession) -> FilaOut:
    pedidos = list(
        db.scalars(
            select(FilaPedido)
            .where(FilaPedido.dono == user.cd_usuario)
            .order_by(FilaPedido.atualizado.desc(), FilaPedido.id.desc())
        ).all()
    )
    hoje = fila.hoje_belem()
    return FilaOut(
        hoje=hoje,
        resumo=ResumoOut(**fila.resumo(pedidos, hoje)),
        itens=[_out(p, hoje) for p in pedidos],
    )


@router.post("", response_model=PedidoDetalheOut, status_code=status.HTTP_201_CREATED)
def criar_pedido(payload: PedidoEntrada, user: DonoUser, db: DbSession) -> PedidoDetalheOut:
    quando = fila.agora()
    pedido = FilaPedido(dono=user.cd_usuario, criado=quando, atualizado=quando, historico=[])
    _preencher(pedido, payload)
    fila.aplicar_fase(pedido, payload.fase, quando, inicial=True)
    db.add(pedido)
    db.flush()
    pedido.codigo = fila.codigo_do_id(pedido.id)
    db.commit()
    return _detalhe(_obter(db, pedido.id, user))


@router.get("/{pedido_id}", response_model=PedidoDetalheOut)
def obter_pedido(pedido_id: int, user: DonoUser, db: DbSession) -> PedidoDetalheOut:
    return _detalhe(_obter(db, pedido_id, user))


@router.put("/{pedido_id}", response_model=PedidoDetalheOut)
def atualizar_pedido(pedido_id: int, payload: PedidoEntrada, user: DonoUser, db: DbSession) -> PedidoDetalheOut:
    pedido = _obter(db, pedido_id, user)
    quando = fila.agora()
    _preencher(pedido, payload)
    # Depois do preenchimento: entrar em "entregue" limpa o travado mesmo se veio marcado.
    fila.aplicar_fase(pedido, payload.fase, quando)
    if pedido.fase == fila.ENTREGUE:
        pedido.travado = False
        pedido.motivo = None
    pedido.atualizado = quando
    db.commit()
    return _detalhe(_obter(db, pedido_id, user))


@router.post("/{pedido_id}/fase", response_model=PedidoDetalheOut)
def mudar_fase(pedido_id: int, payload: MudarFase, user: DonoUser, db: DbSession) -> PedidoDetalheOut:
    """Botões ‹ › do card no Quadro."""
    pedido = _obter(db, pedido_id, user)
    quando = fila.agora()
    if fila.aplicar_fase(pedido, payload.fase, quando):
        pedido.atualizado = quando
        db.commit()
    return _detalhe(_obter(db, pedido_id, user))


@router.delete("/{pedido_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_pedido(pedido_id: int, user: DonoUser, db: DbSession) -> Response:
    pedido = _obter(db, pedido_id, user)
    db.delete(pedido)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
