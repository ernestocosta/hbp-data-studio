from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Interface BI BP"
    app_env: str = "development"
    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:8080"]
    # Base usada pra montar o link do painel público no e-mail de agendamento
    # (ver dashboard_schedule_service.py) — trocar pelo domínio real em produção.
    public_base_url: str = "http://localhost:8080"

    secret_key: str = "changeme-dev-only"
    jwt_algorithm: str = "HS256"
    jwt_access_expire_minutes: int = 480  # 8h, mesmo padrão do login MV em opme-projeto

    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_db: str = "interface_bi_bp"
    postgres_user: str = "interface_bi_bp"
    postgres_password: str = ""

    oracle_user: str = ""
    oracle_password: str = ""
    oracle_dsn: str = ""  # host:port/service_name
    oracle_dbamv_schema: str = "DBAMV"
    oracle_dbasgu_schema: str = "DBASGU"
    oracle_query_timeout_seconds: int = 20
    # Fontes de outras conexões (SQL Server, PostgreSQL…) trazem as linhas para agregar em
    # Python: acima disto a consulta é recusada com erro explícito (nunca corta calada).
    external_max_rows: int = 250_000
    # Carregamento dos visuais (cache, fila por conexão e timeout) — ver
    # app/services/cache_consultas.py. Cada conexão pode ter o seu limite e timeout nas
    # opções (max_consultas, timeout_s); estes são os padrões.
    external_query_timeout_seconds: int = 60
    external_max_consultas: int = 4
    mv_max_consultas: int = 4
    # Tempo máximo esperando a vez na fila de uma conexão antes de dar erro no visual.
    fila_espera_max_seconds: int = 120
    cache_linhas_max_mb: int = 768
    cache_visuais_max_mb: int = 128
    # Tempo que o circuit breaker fica aberto após 3 falhas seguidas antes de
    # liberar uma nova tentativa (half-open) — sem isso ele trava "degraded"
    # pra sempre depois de uma falha transitória, só voltando com restart.
    oracle_circuit_breaker_reset_seconds: int = 30

    # Administração › Conexões de dados: arquivos enviados (SQLite, DuckDB, CSV, Excel).
    # Em produção fica no volume conexoes_arquivos do backend (docker-compose.prod.yml).
    conexoes_arquivos_dir: str = "/app/dados/conexoes"

    telegram_bot_token: str = ""
    telegram_default_chat_id: str = ""

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""
    smtp_from_name: str = "BP Data Studio"
    smtp_starttls: bool = True
    smtp_use_ssl: bool = False
    smtp_timeout_seconds: int = 15

    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_api_version: str = "v23.0"
    # WhatsApp via n8n + Evolution API (stack separada, ver infra/whatsapp-n8n/README.md).
    # Com URL e token preenchidos, tem prioridade sobre a Meta Cloud API.
    n8n_whatsapp_webhook_url: str = ""
    n8n_whatsapp_token: str = ""
    n8n_whatsapp_timeout_seconds: int = 20
    # Bot de consultas: WAHA -> POST /api/v1/whatsapp/inbound -> resposta direto
    # pelo WAHA (/api/sendText). Sem URL/chave do WAHA o bot fica desligado.
    # O token do webhook é WHATSAPP_BOT_TOKEN ou, se vazio, o N8N_WHATSAPP_TOKEN.
    waha_base_url: str = ""
    waha_api_key: str = ""
    waha_session: str = "default"
    whatsapp_bot_token: str = ""
    # Conversa aberta: depois da mensagem da manhã ou de um comando, o contato
    # pode responder com letra ou pergunta livre (IA) por esse tempo.
    whatsapp_bot_session_minutes: int = 30
    # Mensagem da manhã com perguntas prontas (precisa do agendador ligado:
    # AUTOMATION_SCHEDULER_ENABLED=true). Dias: 1=segunda ... 7=domingo.
    whatsapp_bot_morning_enabled: bool = True
    whatsapp_bot_morning_time: str = "07:30"
    whatsapp_bot_morning_weekdays: str = "1,2,3,4,5"

    automation_scheduler_enabled: bool = False
    automation_scheduler_interval_seconds: int = 60

    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:ti@exemplo.org.br"

    ai_enabled: bool = False
    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"
    groq_base_url: str = "https://api.groq.com/openai/v1"

    # Acesso de contingência exclusivo para desenvolvimento local. Em produção,
    # a autenticação continua obrigatoriamente delegada ao Soul MV.
    local_admin_user: str = ""
    local_admin_password: str = ""
    local_admin_name: str = "Administrador local"
    local_faturamento_user: str = ""
    local_faturamento_password: str = ""
    local_faturamento_name: str = "Equipe de Faturamento"
    local_bi_user: str = ""
    local_bi_password: str = ""
    local_bi_name: str = "Equipe de BI"
    # Conta local da Presidencia — ao contrario das de cima, vale em QUALQUER
    # ambiente (inclusive producao): o presidente nao tem usuario no Soul MV.
    # So ve paineis/indicadores. A senha NAO fica no codigo: defina
    # PRESIDENTE_PASSWORD no .env do servidor. Sem ela, a conta fica desligada.
    presidente_user: str = "presidente"
    presidente_password: str = ""
    presidente_name: str = "Presidente"

    @property
    def database_url(self) -> str:
        return (
            f"postgresql+psycopg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()