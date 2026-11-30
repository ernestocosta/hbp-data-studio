# Setup

## Pré-requisitos

- Docker + Docker Compose
- Para rodar sem Docker: Python 3.12+, Node 22+
- Uma credencial Oracle de **leitura** (não de escrita) nos schemas `DBAMV` e
  `DBASGU` do Soul MV — solicitar ao DBA do hospital. Nunca usar um usuário de
  aplicação com permissão de escrita.
- Um bot do Telegram (via [@BotFather](https://t.me/BotFather)) para a Fase 2 em
  diante — gera o `TELEGRAM_BOT_TOKEN`.

## Variáveis de ambiente

Copiar `.env.example` (raiz) para `.env` e preencher:

| Variável | Descrição |
|---|---|
| `APP_PORT` | Porta local exposta pelo nginx (padrão 8080) |
| `SECRET_KEY` | Segredo usado para assinar o JWT — gerar um valor aleatório longo |
| `POSTGRES_DB/USER/PASSWORD` | Banco Postgres próprio da plataforma |
| `ORACLE_USER/PASSWORD/DSN` | Credencial Oracle de leitura (`host:porta/service_name`) |
| `ORACLE_DBAMV_SCHEMA` / `ORACLE_DBASGU_SCHEMA` | Schemas do MV (padrão `DBAMV`/`DBASGU`) |
| `TELEGRAM_BOT_TOKEN` | Token opcional do bot Telegram |
| `SMTP_HOST` / `SMTP_PORT` | Servidor e porta para envio de e-mail |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | Credenciais SMTP; nunca commitar |
| `SMTP_FROM_EMAIL` / `SMTP_FROM_NAME` | Remetente exibido nos alertas |
| `SMTP_STARTTLS` / `SMTP_USE_SSL` | Segurança da conexão SMTP; normalmente STARTTLS na porta 587 ou SSL na 465 |
| `WHATSAPP_ACCESS_TOKEN` | Token da Meta WhatsApp Cloud API; vazio ativa dry-run |
| `WHATSAPP_PHONE_NUMBER_ID` | Identificador do número remetente na Meta |
| `WHATSAPP_API_VERSION` | Versão configurável da Graph API |
| `AUTOMATION_SCHEDULER_ENABLED` | Liga o processamento periódico das regras |
| `AUTOMATION_SCHEDULER_INTERVAL_SECONDS` | Frequência de busca por regras vencidas |
| `AI_ENABLED` | Liga o assistente de dados |
| `GROQ_API_KEY` | Chave do projeto Groq; nunca commitar |
| `GROQ_MODEL` | Modelo usado pelo copiloto |
| `GROQ_BASE_URL` | Endpoint OpenAI-compatible do provedor |

O canal de e-mail entra em simulação segura quando `SMTP_HOST` ou
`SMTP_FROM_EMAIL` estiver vazio. Para um relay institucional sem autenticação,
`SMTP_USERNAME` e `SMTP_PASSWORD` podem permanecer vazios, desde que a rede e o
servidor autorizem o host da aplicação.

## Subindo o ambiente

```bash
cp .env.example .env
make up
curl http://localhost:8080/api/v1/health
```

Esperado na Fase 0 (antes de configurar credencial Oracle real): Postgres `healthy`,
Oracle `degraded` (sem credenciais ainda é esperado).

## Rodando sem Docker

Ver `backend/README.md` para o backend. Para o frontend:

```bash
cd frontend
npm install
npm run dev
```

O dev server do Vite já está configurado para proxiar `/api` para
`http://localhost:8000` (ver `frontend/vite.config.ts`).
