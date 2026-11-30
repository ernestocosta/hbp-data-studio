"""Cadastro de usuários do Studio (estilo weKnow): conta local com senha própria,
papéis, grupos e liberação de pastas/painéis em "Painéis por setor"."""

from collections.abc import Generator
from contextlib import contextmanager

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies.auth import CurrentUser
from app.api.routes import usuarios
from app.database.postgres.session import Base, get_db
from app.main import app
from app.models.access import AccessDomain, AccessRole, UserAccessAssignment
from app.models.indicator import Dashboard, PastaPainel
from app.models.platform import PlatformUser
from app.services.usuarios_studio import conferir_senha, hash_senha


@contextmanager
def _client() -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    test_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(engine)

    with test_session() as db:
        db.add_all(
            [
                PlatformUser(
                    cd_usuario="ADMIN",
                    nm_usuario="Administrador",
                    ds_email=None,
                    tp_privilegio_mv=None,
                    role="admin",
                ),
                PlatformUser(
                    cd_usuario="F000001",
                    nm_usuario="Usuario do MV",
                    ds_email=None,
                    tp_privilegio_mv=None,
                    role="usuario",
                ),
                AccessRole(slug="creator", name="Criador", description=None),
                AccessRole(slug="developer", name="Desenvolvedor", description=None),
                AccessDomain(slug="faturamento", name="Faturamento", description=None),
            ]
        )
        db.commit()

    def override_db():
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[usuarios.admin_required] = lambda: CurrentUser("ADMIN", "admin")
    try:
        yield TestClient(app), test_session
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(engine)
        engine.dispose()


def _painel(slug: str, nome: str, domain_id: int, layout: dict) -> Dashboard:
    return Dashboard(
        slug=slug,
        name=nome,
        domain_id=domain_id,
        status="published",
        layout=layout,
        items=[],
        filters=[],
        created_by="ADMIN",
        updated_by="ADMIN",
    )


def _login(client: TestClient, usuario: str, senha: str):
    return client.post("/api/v1/auth/login", json={"usuario": usuario, "senha": senha})


def test_hash_de_senha():
    guardado = hash_senha("segredo1")
    assert guardado.startswith("pbkdf2_sha256$")
    assert "segredo1" not in guardado
    assert conferir_senha("segredo1", guardado)
    assert not conferir_senha("outra", guardado)
    assert not conferir_senha("segredo1", None)
    assert not conferir_senha("segredo1", "lixo")


def test_cadastro_login_e_liberacoes():
    with _client() as (client, test_session):
        with test_session() as db:
            dominio = db.scalar(select(AccessDomain))
            pasta = PastaPainel(nome="Financeiro", domain_id=dominio.id, created_by="ADMIN")
            db.add(pasta)
            db.flush()
            na_pasta = _painel("p1", "Painel na pasta", dominio.id, {"pasta_id": pasta.id, "items": []})
            avulso = _painel("p2", "Painel avulso", dominio.id, {"items": []})
            bloqueado = _painel("p3", "Painel bloqueado", dominio.id, {"items": []})
            db.add_all([na_pasta, avulso, bloqueado])
            db.commit()
            pasta_id, p1, p2, p3 = pasta.id, na_pasta.id, avulso.id, bloqueado.id

        arvore = client.get("/api/v1/admin/usuarios/arvore")
        assert arvore.status_code == 200
        categoria = arvore.json()[0]
        assert categoria["nome"] == "Faturamento"
        assert [p["id"] for p in categoria["pastas"][0]["paineis"]] == [p1]
        assert {p["id"] for p in categoria["paineis"]} == {p2, p3}

        grupo = client.post(
            "/api/v1/admin/usuarios/grupos", json={"nome": "Controladoria", "paineis": [p2]}
        )
        assert grupo.status_code == 201
        group_id = grupo.json()["id"]

        criado = client.post(
            "/api/v1/admin/usuarios",
            json={
                "cd_usuario": "controladoria",
                "nome": "Controladoria",
                "papeis": ["visualizador"],
                "senha": "segredo1",
                "trocar_senha": True,
                "grupos": [group_id],
                "pastas": [pasta_id, 9999],
            },
        )
        assert criado.status_code == 201, criado.text
        corpo = criado.json()
        assert corpo["papeis"] == ["visualizador", "contato"]
        assert corpo["pastas"] == [pasta_id]
        assert corpo["grupos"] == [{"id": group_id, "nome": "Controladoria"}]

        repetido = client.post(
            "/api/v1/admin/usuarios",
            json={"cd_usuario": "CONTROLADORIA", "nome": "Outro", "senha": "segredo1"},
        )
        assert repetido.status_code == 409
        do_mv = client.post(
            "/api/v1/admin/usuarios",
            json={"cd_usuario": "f000001", "nome": "Outro", "senha": "segredo1"},
        )
        assert do_mv.status_code == 409
        sem_senha = client.post(
            "/api/v1/admin/usuarios", json={"cd_usuario": "semsenha", "nome": "Sem senha"}
        )
        assert sem_senha.status_code == 422

        assert _login(client, "controladoria", "errada").status_code == 401
        login = _login(client, "CONTROLADORIA", "segredo1")
        assert login.status_code == 200, login.text
        usuario = login.json()["usuario"]
        assert usuario["role"] == "usuario"
        assert usuario["paineis_liberados"] is True
        assert usuario["trocar_senha"] is True
        assert usuario["origem"] == "studio"
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        paineis = client.get("/api/v1/paineis", headers=headers)
        assert paineis.status_code == 200
        assert {item["id"] for item in paineis.json()} == {p1, p2}
        pastas = client.get("/api/v1/paineis/pastas", headers=headers)
        assert [item["id"] for item in pastas.json()] == [pasta_id]
        assert client.get(f"/api/v1/paineis/{p3}", headers=headers).status_code == 404

        troca = client.post(
            "/api/v1/conta/senha",
            json={"senha_atual": "segredo1", "nova_senha": "novaSenha9"},
            headers=headers,
        )
        assert troca.status_code == 204
        me = client.get("/api/v1/auth/me", headers=headers)
        assert me.json()["trocar_senha"] is False
        assert _login(client, "controladoria", "novaSenha9").status_code == 200

        desativado = client.put(
            "/api/v1/admin/usuarios/controladoria",
            json={"cd_usuario": "controladoria", "nome": "Controladoria", "ativo": False},
        )
        assert desativado.status_code == 200, desativado.text
        assert _login(client, "controladoria", "novaSenha9").status_code == 401
        assert client.get("/api/v1/paineis", headers=headers).json() == []

        contato = client.post(
            "/api/v1/admin/usuarios",
            json={"cd_usuario": "ctt01", "nome": "So contato", "papeis": ["contato"]},
        )
        assert contato.status_code == 201
        assert _login(client, "ctt01", "qualquer").status_code == 401

        dev = client.post(
            "/api/v1/admin/usuarios",
            json={
                "cd_usuario": "dev01",
                "nome": "Desenvolvedor",
                "papeis": ["desenvolvedor", "visualizador"],
                "senha": "segredo1",
            },
        )
        assert dev.status_code == 201
        with test_session() as db:
            ativos = db.scalars(
                select(UserAccessAssignment).where(
                    UserAccessAssignment.cd_usuario == "dev01",
                    UserAccessAssignment.is_active.is_(True),
                )
            ).all()
            assert len(ativos) == 2

        excluido = client.delete("/api/v1/admin/usuarios/dev01")
        assert excluido.status_code == 204
        with test_session() as db:
            assert not db.scalars(
                select(UserAccessAssignment).where(
                    UserAccessAssignment.cd_usuario == "dev01",
                    UserAccessAssignment.is_active.is_(True),
                )
            ).all()
        nomes = [item["cd_usuario"] for item in client.get("/api/v1/admin/usuarios").json()]
        assert nomes == ["controladoria", "ctt01"]
