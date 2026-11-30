# Arquitetura

## Visão geral de serviços

```
                        ┌───────────────┐
usuário ──HTTP:8080──▶  │     nginx     │  (reverse proxy)
                        └───┬───────┬───┘
                    /api/*  │       │  /*
                            ▼       ▼
                     ┌───────────┐ ┌───────────┐
                     │  backend  │ │ frontend  │
                     │ (FastAPI) │ │ (nginx +  │
                     │           │ │ build Vite)│
                     └─────┬─────┘ └───────────┘
                           │
              ┌────────────┴─────────────┐
              ▼                          ▼
     ┌─────────────────┐       ┌──────────────────┐
     │ Postgres         │       │ Oracle Soul MV    │
     │ (dado dono da    │       │ (somente leitura, │
     │ plataforma:      │       │ DBAMV/DBASGU)     │
     │ catálogo, regras,│       └──────────────────┘
     │ log de alerta)   │
     └──────────────────┘
```

A partir da Fase 2, entra um 5º serviço `worker` (mesma imagem do backend, rodando
APScheduler) para jobs agendados (avaliação de regras de alerta, disparo de
notificações).

## Decisões de design

- **Duas fontes de dado, dois bancos diferentes.** O Oracle do Soul MV é sempre
  **somente leitura** e nunca guarda nada que a plataforma "possui" — catálogo de
  relatórios, favoritos, regras de alerta, histórico de notificação, tudo isso vive no
  Postgres, que é dado da própria plataforma.
- **Conector Oracle fail-closed.** `backend/app/database/oracle/client.py`
  (`OracleReadOnlyClient`) só executa arquivos `.sql` nomeados de um diretório
  whitelisted (`database/oracle/sql/`), nunca SQL vindo de string livre de request;
  valida que o SQL começa com `SELECT` e bloqueia por regex qualquer palavra de
  DML/DDL; roda `SET TRANSACTION READ ONLY` antes da query; tem circuit breaker após
  3 falhas seguidas. Portado de `Sentinela-mv/backend/app/database/oracle/client.py`.
- **MCP como conector alternativo.** O servidor MCP `soul-mv-erp` (projeto irmão
  `erp-mcp-server`) é um caminho alternativo de acesso ao mesmo Oracle, útil para
  exploração ad-hoc (descoberta de schema na Fase 1) e para a futura camada de IA
  (Fase 4). Não é dependência do backend em produção.
- **Login vinculado ao MV, sem senha local.** A autenticação chama a função nativa
  `DBASGU.FNC_MV2000_HMVPEP(:usuario, :senha)` do Oracle — a senha nunca é armazenada
  na plataforma. Ver (documentação interna) (Fase 1).
- **Catálogo multi-relatório.** Diferente dos projetos irmãos (cada um é um produto
  único), esta plataforma tem uma camada de catálogo (`Module`/`Report`/`Widget`/
  `Favorite`) porque o objetivo é hospedar vários relatórios/dashboards ao longo do
  tempo, com controle de acesso por papel.
- **Canal de notificação abstraído desde o início.** `backend/app/notify/base.py`
  define uma interface `Notifier` já na Fase 2 (quando só o Telegram existe), para o
  WhatsApp da Fase 3 entrar como só mais uma implementação, sem refatorar nada.
- **Design system consistente.** Frontend em React + Vite + TypeScript + Tailwind +
  shadcn/ui, com os componentes reaproveitáveis vivendo em `frontend/src/components/ui`.
  A paleta/identidade visual definitiva da BP é trabalho à parte, aplicado por cima
  desse esqueleto — não é decidida neste documento.

## Fases

Ver o plano completo para o detalhamento fase a fase (Fase 0 — bootstrap; Fase 1 —
núcleo + módulo Faturamento; Fase 2 — automações/alertas/Telegram; Fase 3 — WhatsApp;
Fase 4 — IA experimental).
