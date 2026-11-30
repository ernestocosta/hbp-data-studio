# Assistente de IA (Groq) — experimental, menor prioridade

Camada de perguntas em linguagem natural sobre os indicadores já cadastrados no
Studio (opcional e desligado por padrão).

## O que ele faz — e o que ele NUNCA faz

- Responde perguntas usando só um **catálogo governado** de indicadores já
  publicados/autorizados: nome, descrição, dimensões, medidas, domínio. Isso é
  metadado, nunca dado de linha (nenhum valor real de conta, paciente, ou
  qualquer PII passa pro modelo).
- **Nunca gera nem executa SQL.** O provedor (`app/ai/providers.py::GroqProvider`)
  só manda um prompt de sistema fixo pra Groq junto com esse catálogo — não
  existe tool-calling, não existe acesso a banco a partir da resposta da IA.
- O prompt de sistema instrui explicitamente: responder em português, usar só
  o contexto governado, nunca inventar valor, nunca produzir SQL/credenciais/
  dado de paciente, e dizer quando o contexto não é suficiente.
- Respeita o mesmo RBAC do Studio: `_authorized_indicator_query` em
  `app/api/routes/ai.py` filtra os indicadores pelo domínio/papel do usuário
  antes de montar o contexto — ver (documentação interna)
  não, ver a seção de RBAC abaixo.

## Como habilitar

```bash
AI_ENABLED=true
GROQ_API_KEY=<sua chave da Groq>
GROQ_MODEL=llama-3.3-70b-versatile   # padrão
GROQ_BASE_URL=https://api.groq.com/openai/v1
```

Sem `AI_ENABLED=true` **e** `GROQ_API_KEY` preenchida, `GET /api/v1/ai/status`
retorna `enabled=false`/`configured=false` e `POST /api/v1/ai/chat` responde
`503` — a tela de Assistente no frontend já trata esse estado (mostra que está
desligado, não quebra).

## RBAC — o que muda quem vê no contexto

- `role == "admin"` no token: vê todos os indicadores, inclusive rascunho.
- Qualquer outro usuário: só indicadores dentro dos domínios em que ele tem
  `UserAccessAssignment` ativo (ver `/admin/accessos`); sem nenhum assignment,
  contexto vazio.
- Só quem tem assignment com papel `creator` ou `governance` vê indicadores em
  rascunho/não publicados no contexto da IA — todo o resto só vê `published`.
  Essa checagem usa os assignments reais (`app/api/dependencies/access.py`),
  não o campo legado `platform_users.role` — ver nota abaixo.

## Nota — correção aplicada em 2026-09-09

Achamos e corrigimos uma inconsistência real: as rotas de edição do Studio
(`editor_required` em `app/api/routes/indicators.py`) e o filtro de rascunho
da IA checavam `platform_users.role in {"creator", "governance"}` — mas nada
no código jamais escrevia esses valores nesse campo (só `"admin"` via login
local de desenvolvimento, ou promoção manual documentada em
(documentação interna)). Ou seja, promover alguém a "creator" pelo painel
`/admin/accessos` (que grava em `user_access_assignments`) não tinha efeito
nenhum na prática. Corrigido com `app/api/dependencies/access.py::
require_assigned_role`, que consulta os assignments de verdade. Coberto por
`tests/unit/test_indicators.py::test_creator_assignment_unlocks_editor_routes_without_admin_role`.

## Limitações conhecidas

- Um provedor só (Groq). Trocar de provedor exige implementar outra classe
  seguindo o `Protocol AIProvider` em `app/ai/providers.py` — a estrutura já
  está pronta pra isso, só falta a segunda implementação.
- Sem memória de conversa — cada pergunta é isolada, sem histórico de chat.
- Sem cache de resposta — cada pergunta chama a API da Groq de novo.
