# BP Data Studio

Plataforma própria de dados e indicadores do hospital: catálogo de fontes, criação visual de indicadores e painéis no estilo Power BI, governança, automações de alerta por e-mail, Telegram e WhatsApp e um assistente de IA restrito a dados governados.

> Plataforma em produção no Hospital Beneficente Portuguesa do Pará (HBP), desenvolvida pela equipe de TI do hospital. Código publicado como portfólio, com autorização da instituição. Dados, valores financeiros, credenciais e endereços internos foram removidos; os valores de configuração são exemplos.

## O problema

Os relatórios gerenciais do hospital estavam numa ferramenta de BI legada, cara e difícil de evoluir, e outros indicadores viviam em planilhas e consultas avulsas. Cada pedido novo de indicador virava um ciclo de e-mails, sem catálogo do que já existia, sem histórico de mudança das consultas e sem controle fino de quem vê o quê.

## O que a plataforma faz

- **Conexões e metadados:** conexões com várias fontes (Oracle do Soul MV, SQL Server do TOTVS RM, PostgreSQL e outras), separadas por banco, com descoberta de metadados no estilo DBeaver.
- **Studio de indicadores:** editor SQL com histórico de versões, criação visual de gráficos (campos, poços de visualização e aba Formatar, no estilo Power BI), filtros por visual, página ou relatório, filtro cruzado e controle de quais visuais cada filtro afeta.
- **Painéis por setor:** organização em Categoria › Pasta › Painéis, com permissão por pasta e por painel e modo apresentação.
- **Migração do BI legado:** importação dos metadados e das fórmulas do weKnow para recriar os painéis com fidelidade.
- **Automações:** regras de alerta sobre indicadores com envio por e-mail, Telegram, Web Push e WhatsApp, e relatório agendado de painéis.
- **Bot de WhatsApp:** menu de consultas para usuários cadastrados (silencioso para números desconhecidos) e mensagem de bom-dia programada.
- **Assistente de IA:** desacoplado por provedor, com acesso só a metadados e datasets governados, respeitando o perfil do usuário.
- **Governança:** catálogo de indicadores, trilha de mudanças, regras LGPD (listas e notificações nunca levam nome, CPF ou CNS de paciente) e fila pessoal de pedidos de indicador.
- **Usuários:** contas criadas pelos administradores na própria plataforma, com MFA por TOTP.

## Arquitetura

```mermaid
flowchart LR
    U[Navegador] --> N[Nginx]
    N -- /api --> B[Backend FastAPI]
    N --> F[Frontend React]
    B --> P[(PostgreSQL<br/>catálogo, painéis, regras, usuários)]
    B -- somente SELECT --> O[(Oracle Soul MV)]
    B -- somente SELECT --> S[(SQL Server TOTVS RM)]
    B --> Q[Agendador de automações]
    Q --> C[E-mail / Telegram / Web Push]
    Q --> W[n8n + WAHA<br/>WhatsApp]
```

O PostgreSQL guarda tudo o que é da plataforma. As fontes institucionais são **somente leitura**.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Backend | Python, FastAPI, SQLAlchemy 2, Alembic, Pydantic, APScheduler |
| Fontes | `oracledb` (Soul MV), `pymssql` (TOTVS RM) e conectores para outros bancos |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, Recharts |
| Banco | PostgreSQL |
| Mensageria | SMTP, Telegram Bot API, Web Push (VAPID), n8n + WAHA |
| IA | Provedor plugável (Groq na primeira versão) |
| Testes | Pytest (mais de 50 arquivos de teste unitário) |
| Infra | Docker Compose, Nginx, CI/CD no GitLab com runner próprio, ambiente de teste pré-merge |

## Decisões técnicas

- **Conector de leitura fail-closed.** O cliente Oracle só executa `SELECT`, bloqueia por regex qualquer DML/DDL, roda `SET TRANSACTION READ ONLY`, usa binds para os filtros e tem circuit breaker após falhas seguidas.
- **Agregação empurrada para o banco.** Filtros e agregações viram SQL no próprio Oracle (e T-SQL no SQL Server), em vez de trazer linhas brutas para o Python.
- **Cache com isolamento de permissão.** As linhas brutas podem ser compartilhadas entre usuários no backend, mas os filtros e permissões são aplicados depois, nunca misturando o que cada um pode ver. Há limite de consultas simultâneas por banco e timeout por fonte.
- **Canal de notificação abstrato.** Uma interface única de `Notifier` permitiu adicionar Telegram, Web Push e WhatsApp sem refatorar o motor de regras.
- **Ambiente de teste antes do merge.** Cada mudança sobe num ambiente separado, só na rede interna, com cópia do banco feita por pipe (sem arquivo intermediário), chave secreta própria e todas as saídas externas desligadas.

## Como rodar

Pré-requisitos: Docker e Docker Compose.

```bash
cp .env.example .env      # credenciais do PostgreSQL, das fontes e dos canais
make up                   # postgres, backend, frontend e nginx
curl http://localhost:8080/api/v1/health
```

Para rodar backend e frontend separadamente, sem Docker, veja [`backend/README.md`](backend/README.md) e [`frontend/README.md`](frontend/README.md).

Testes do backend:

```bash
cd backend && pytest
```

## Documentação

- [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md) — serviços e decisões de design
- [`docs/PLATAFORMA-INDICADORES.md`](docs/PLATAFORMA-INDICADORES.md) — papéis, ciclo de criação de indicador e governança
- [`docs/GOVERNANCA-DE-DADOS.md`](docs/GOVERNANCA-DE-DADOS.md) — maturidade de governança, LGPD e linhagem
- [`docs/SETUP.md`](docs/SETUP.md) — pré-requisitos e variáveis de ambiente
- [`docs/ASSISTENTE-IA.md`](docs/ASSISTENTE-IA.md) — o que o assistente pode e não pode ver
- [`docs/NOTIFICACOES.md`](docs/NOTIFICACOES.md) — Web Push e canais de alerta
- [`docs/SQLSERVER-AGREGACAO.md`](docs/SQLSERVER-AGREGACAO.md) — agregação no SQL Server

## Autoria

Desenvolvido pela equipe de TI do HBP. Principal contribuidor:

**Ernesto Brito Costa** — Desenvolvedor Full Stack no HBP
[LinkedIn](https://www.linkedin.com/in/ernestobritocosta) · [Portfólio](https://ernestocosta.com)
