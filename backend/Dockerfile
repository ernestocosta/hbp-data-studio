FROM python:3.12-slim

WORKDIR /app

# python-oracledb roda em modo "thin" (puro Python) por padrão — sem Instant
# Client, sem libaio. Não inicializamos modo thick em lugar nenhum do código.

# Bibliotecas nativas de drivers da tela Conexões de dados: fbclient (Firebird) e
# libxml2 (driver CLI do Db2). Se faltar no repositório, só aquele banco fica sem driver.
RUN apt-get update \
    && (apt-get install -y --no-install-recommends libfbclient2 || echo "aviso: libfbclient2 indisponivel") \
    && (apt-get install -y --no-install-recommends libxml2 || apt-get install -y --no-install-recommends libxml2-16 || echo "aviso: libxml2 indisponivel") \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
RUN pip install --no-cache-dir ".[conectores]"

COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app

EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
