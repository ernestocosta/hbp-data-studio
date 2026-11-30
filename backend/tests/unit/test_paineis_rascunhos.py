"""Painéis por setor: rascunho só para quem edita (admin, creator, governance); arquivado nunca; consumidor só vê publicado."""
from types import SimpleNamespace

from app.api.routes.paineis import PainelSetorItem, _pode_ver


def painel(status: str = "published", domain_id: int = 1, layout: dict | None = None) -> SimpleNamespace:
    return SimpleNamespace(id=10, status=status, domain_id=domain_id, layout=layout or {})


USUARIO = SimpleNamespace(cd_usuario="maria", role="user")


def test_publicado_continua_visivel_para_todos_do_dominio():
    assert _pode_ver(painel(), USUARIO, {1}) is True
    assert _pode_ver(painel(), USUARIO, {2}) is False
    assert _pode_ver(painel(), USUARIO, None) is True


def test_rascunho_escondido_de_quem_so_consome():
    assert _pode_ver(painel("draft"), USUARIO, {1}) is False
    assert _pode_ver(painel("draft"), USUARIO, None) is False


def test_rascunho_visivel_para_editor_dentro_do_dominio():
    assert _pode_ver(painel("draft"), USUARIO, {1}, ver_rascunhos=True) is True
    assert _pode_ver(painel("draft"), USUARIO, None, ver_rascunhos=True) is True


def test_editor_nao_ve_rascunho_de_dominio_sem_acesso():
    assert _pode_ver(painel("draft", domain_id=2), USUARIO, {1}, ver_rascunhos=True) is False


def test_arquivado_nunca_aparece():
    assert _pode_ver(painel("archived"), USUARIO, None, ver_rascunhos=True) is False


def test_item_da_vitrine_traz_o_status():
    item = PainelSetorItem(id=1, name="x", description=None, setor_slug="g", setor_nome="G", total_indicadores=0, updated_at="2026-11-16T10:00:00", status="draft")
    assert item.status == "draft"
    assert PainelSetorItem(id=1, name="x", description=None, setor_slug="g", setor_nome="G", total_indicadores=0, updated_at="2026-11-16T10:00:00").status == "published"
