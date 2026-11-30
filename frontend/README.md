# Frontend — Interface BI BP

React + Vite + TypeScript + Tailwind v4 + TanStack Query + recharts.

## Rodar localmente

```bash
npm install
npm run dev
```

O dev server proxia `/api` para `http://localhost:8000` (backend rodando sem
Docker) — ver `vite.config.ts`.

## Build

```bash
npm run build   # gera frontend/dist, servido pelo Dockerfile via nginx
```

## Estrutura

- `src/app/` — layout, providers (`QueryClientProvider`, futuramente rotas e auth).
- `src/components/ui/` — componentes reaproveitáveis (shadcn/ui, a partir da Fase 1).
- `src/features/` — um diretório por módulo (`faturamento`, `notifications`, ...),
  cada um só ganha conteúdo real na fase correspondente do plano.
- `src/lib/api.ts` — wrapper de fetch para `/api/v1/*`.
