# Backend — Interface BI BP

FastAPI + SQLAlchemy/Alembic (Postgres, dado dono da plataforma) + oracledb
(Oracle MV, somente leitura). Ver `docs/ARQUITETURA.md` na raiz do repo para o
desenho completo.

## Rodar localmente sem Docker

```bash
cd backend
pip install -e ".[dev]"
cp .env.example .env   # preencher credenciais Oracle/Postgres
alembic upgrade head
uvicorn app.main:app --reload
```

## Testes e lint

```bash
pytest
ruff check .
```

## Estrutura

- `app/core/config.py` — configuração via variáveis de ambiente (`pydantic-settings`).
- `app/database/oracle/` — conector Oracle **somente leitura**: só executa arquivos
  `.sql` nomeados em `oracle/sql/`, nunca SQL vindo de string livre do request.
- `app/database/postgres/` — sessão SQLAlchemy para dado próprio da plataforma
  (catálogo de relatórios, regras de alerta, log de notificação — nunca dado do MV).
- `app/api/routes/` — um arquivo por área (`system`, `auth`, `catalog`, `faturamento`,
  ...).
