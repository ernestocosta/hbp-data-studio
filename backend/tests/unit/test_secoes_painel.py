from collections.abc import Generator
from contextlib import contextmanager

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser, get_current_user
from app.api.routes import indicators
from app.database.postgres.session import Base, get_db
from app.models.access import AccessDomain
from app.models.platform import PlatformUser
from app.services import secoes_painel
from app.services.secoes_painel import SecaoInvalida, normalizar_layout, secoes_do_layout


def _filtro(ident: str, nivel: str, **extra: object) -> dict:
    return {"id": ident, "nivel": nivel, "dataset": None, "campo": "CD_CONVENIO", "tipo": "lista",
            "visivel": True, "travado": False, "padrao": {"valores": []}, **extra}


def _layout(**extra: object) -> dict:
    return {
        "items": [
            {"id": "a", "indicatorId": 1, "title": "A", "section": "Geral"},
            {"id": "b", "indicatorId": 2, "title": "B", "section": "Visão detalhada"},
        ],
        **extra,
    }


# --- serviço -------------------------------------------------------------------------


def test_painel_antigo_sem_lista_continua_sem_lista() -> None:
    layout = normalizar_layout(_layout())
    assert "secoes" not in layout
    assert secoes_do_layout(layout) == ["Geral", "Visão detalhada"]


def test_painel_antigo_sem_cards_tem_geral() -> None:
    assert secoes_do_layout({"items": []}) == ["Geral"]


def test_lista_presente_geral_e_secao_comum() -> None:
    layout = normalizar_layout(
        {"secoes": ["Visão detalhada"], "items": [{"id": "b", "indicatorId": 2, "section": "Visão detalhada"}]}
    )
    assert layout["secoes"] == ["Visão detalhada"]
    assert secoes_do_layout(layout) == ["Visão detalhada"]


def test_secao_de_card_fora_da_lista_entra_no_fim() -> None:
    layout = normalizar_layout(_layout(secoes=["Visão detalhada"]))
    assert layout["secoes"] == ["Visão detalhada", "Geral"]


def test_secao_vazia_fica_na_lista() -> None:
    layout = normalizar_layout(_layout(secoes=["Geral", "Vazia", "Visão detalhada"]))
    assert layout["secoes"] == ["Geral", "Vazia", "Visão detalhada"]


@pytest.mark.parametrize(
    "secoes, mensagem",
    [
        ([], secoes_painel.MSG_MINIMO),
        (["Geral", "geral"], "Já existe"),
        (["  "], "sem nome"),
        (["x" * 121], "120"),
        ("Geral", "lista"),
    ],
)
def test_lista_invalida(secoes: object, mensagem: str) -> None:
    with pytest.raises(SecaoInvalida, match=mensagem):
        normalizar_layout({"secoes": secoes, "items": []})


def test_card_em_secao_que_so_difere_na_caixa_e_recusado() -> None:
    with pytest.raises(SecaoInvalida, match="repete"):
        normalizar_layout({"secoes": ["Visão geral"], "items": [{"id": "a", "section": "VISÃO GERAL"}]})


def test_limpa_filtros_de_secao_e_card_que_nao_existem_mais() -> None:
    filtros = {
        "versao": 1,
        "permitir_extras": False,
        "barra": ["p_geral", "p_excluida", "v_b", "v_x", "painel"],
        "itens": [
            _filtro("p_geral", "pagina", secao="Geral"),
            _filtro("p_excluida", "pagina", secao="Excluída"),
            _filtro("v_b", "visual", tile_id="b"),
            _filtro("v_x", "visual", tile_id="x"),
            _filtro("painel", "painel", ignorar=["a", "x"]),
            _filtro("sel", "painel", alvo="selecionados", visuais=["x"]),
        ],
        "interacoes": {"a": ["b", "x"], "x": ["a"], "b": ["x"]},
    }
    layout = normalizar_layout(_layout(secoes=["Geral", "Visão detalhada"], filtros=filtros))
    config = layout["filtros"]
    assert [item["id"] for item in config["itens"]] == ["p_geral", "v_b", "painel", "sel"]
    assert config["barra"] == ["p_geral", "v_b", "painel"]
    assert config["itens"][2]["ignorar"] == ["a"]
    assert config["itens"][3]["visuais"] == []
    assert config["interacoes"] == {"a": ["b"]}


# --- rota ----------------------------------------------------------------------------


@contextmanager
def _cliente() -> Generator[TestClient, None, None]:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    sessao = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)
    with sessao() as db:
        db.add_all([AccessDomain(slug="faturamento", name="Faturamento"),
                    PlatformUser(cd_usuario="ADMIN", nm_usuario="Admin", role="admin")])
        db.commit()
    app = FastAPI()
    app.include_router(indicators.router, prefix="/api/v1")
    user = CurrentUser("ADMIN", "admin")

    def override_db() -> Generator[Session, None, None]:
        with sessao() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[indicators.editor_required] = lambda: user
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        yield TestClient(app)
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_patch_valida_e_arruma_as_secoes() -> None:
    with _cliente() as cliente:
        criado = cliente.post("/api/v1/studio/dashboards", json={"slug": "painel-secoes", "name": "Painel seções"})
        assert criado.status_code == 201
        url = f"/api/v1/studio/dashboards/{criado.json()['id']}"

        filtros = {"versao": 1, "permitir_extras": False, "barra": [],
                   "itens": [_filtro("pv", "pagina", secao="Visão detalhada")]}
        ok = cliente.patch(url, json={"layout": _layout(secoes=["Visão detalhada", "Geral"], filtros=filtros)})
        assert ok.status_code == 200
        assert ok.json()["layout"]["secoes"] == ["Visão detalhada", "Geral"]

        # Excluir "Visão detalhada" no Studio: some a seção, o card e o filtro da página.
        excluida = cliente.patch(url, json={"layout": {
            "secoes": ["Geral"], "items": [{"id": "a", "indicatorId": 1, "section": "Geral"}], "filtros": filtros}})
        assert excluida.status_code == 200
        assert excluida.json()["layout"]["secoes"] == ["Geral"]
        assert excluida.json()["layout"]["filtros"]["itens"] == []

        ultima = cliente.patch(url, json={"layout": {"secoes": [], "items": []}})
        assert ultima.status_code == 422
        assert ultima.json()["detail"] == "O painel precisa ter pelo menos uma seção."

        repetida = cliente.patch(url, json={"layout": {"secoes": ["Geral", "GERAL"], "items": []}})
        assert repetida.status_code == 422
        # Nada foi gravado pelas tentativas recusadas.
        assert cliente.get(url).json()["layout"]["secoes"] == ["Geral"]
