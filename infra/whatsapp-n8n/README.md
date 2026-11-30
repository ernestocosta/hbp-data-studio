# WhatsApp via n8n + WAHA (engine GOWS)

Canal WhatsApp das automações do BP Data Studio.


- O backend manda **1 POST por destinatário**: `{ "number", "text", "images": [{ filename, mimetype, data(base64), caption }] }`, com o header `X-HBP-Token`.
- O workflow valida o token, confere se o número tem WhatsApp (`check-exists`, que resolve sozinho o 9 dos números antigos), manda o texto e depois 1 imagem por gráfico (legenda = título do gráfico).
- Se vier `link` (`{ url, title, description, text, fallback_text, image }`), depois dos gráficos o workflow manda o **botão do painel**: prévia de link customizada (`/api/send/link-custom-preview`) com a imagem de botão gerada no backend — tocar nela abre o painel. Se o WAHA recusar, cai no `fallback_text` via `sendText`. (WhatsApp Web não oficial não exibe botão de URL real; isso só existe na Cloud API da Meta.)
- A resposta sai no formato que o backend espera: sucesso `{ key: { id }, status: "SENT", enviados }`; número sem WhatsApp `400 { response: { message: [{ exists: false }] } }`; token errado `401`.

> **Por que WAHA/GOWS e não Evolution/WEBJS:** desde jul/2026 o WhatsApp exige a etapa
> `companion_reg_refresh` no pareamento. Baileys (Evolution 2.3.x) e whatsapp-web.js (WAHA WEBJS)
> falham com "não foi possível conectar o dispositivo". O GOWS (whatsmeow) pareia normalmente.

> **Risco:** é WhatsApp Web não oficial. Use **chip dedicado** (nunca número pessoal ou o oficial
> do hospital) e só para alertas. A Meta Cloud API continua suportada no backend como alternativa.

## Serviços

| Serviço | Porta | Acesso |
|---|---|---|
| n8n | `5678` | `http://localhost:5678` (editor) / `http://host.docker.internal:5678/webhook/hbp-whatsapp` (backend) |
| WAHA | `127.0.0.1:3010` | `http://localhost:3010/dashboard` (só na máquina local) |

## Subir do zero

1. Criar o `.env`:
```powershell
   Copy-Item .env.example .env
   notepad .env
```
   `N8N_WHATSAPP_TOKEN` tem que ser igual ao do `.env` do backend.

2. Subir:
```powershell
   docker compose up -d
   docker compose logs --tail 20 waha
```
   O log deve mostrar `Starting GOWS subprocess`.

3. Conectar o chip: abrir `http://localhost:3010/dashboard` (usuário `admin`, senha `WAHA_DASHBOARD_PASSWORD`).
   Em *Workers*, editar o `WAHA` e colar a `WAHA_API_KEY`. Na sessão `default`, abrir o QR e ler
   com o chip (WhatsApp → Aparelhos conectados → Conectar um aparelho). Status tem que virar `WORKING`.

4. Importar o workflow: `http://localhost:5678` → Import from File → `n8n-workflow-whatsapp.json` → **Publish**.
   Não precisa criar credencial: o token é lido de `$env.N8N_WHATSAPP_TOKEN`.

5. No `.env` do backend:
```env
   N8N_WHATSAPP_WEBHOOK_URL=http://host.docker.internal:5678/webhook/hbp-whatsapp
   N8N_WHATSAPP_TOKEN=<mesmo valor>
```
   e recriar: `docker compose up -d --build --force-recreate backend` (na raiz do projeto).

## Testar

```powershell
$envMap = @{}; Get-Content .\.env | Where-Object { $_ -match '=' -and $_ -notmatch '^#' } | ForEach-Object { $k,$v = $_ -split '=',2; $envMap[$k.Trim()] = $v.Trim() }
Invoke-RestMethod -Method Post -Uri "http://localhost:5678/webhook/hbp-whatsapp" -Headers @{ "X-HBP-Token" = $envMap.N8N_WHATSAPP_TOKEN } -ContentType "application/json" -Body '{"number":"5591999999999","text":"Teste via n8n + WAHA"}'
```
Deve voltar `key.id`. Pela tela: Automações → regra WhatsApp → **Enviar teste**.

## Atualizar o workflow no repo depois de editar no n8n

```powershell
docker compose exec n8n n8n export:workflow --id=<ID_DO_WORKFLOW> --pretty --output=/tmp/wf.json
docker compose cp n8n:/tmp/wf.json .\n8n-workflow-whatsapp.json
```

## Bot de consultas (pessoa pergunta, o Studio responde)

Além dos alertas, o chip responde a consultas. O fluxo **não passa pelo n8n**: o WAHA manda cada mensagem recebida
(`WHATSAPP_HOOK_URL` / `WHATSAPP_HOOK_EVENTS=message` no `docker-compose.prod.yml`) para
`POST /api/v1/whatsapp/inbound?token=<N8N_WHATSAPP_TOKEN>` no backend, que confere o número, monta a resposta e
responde pelo próprio WAHA (`/api/sendText`). Assim tudo sobe pelo CI/CD, sem importar workflow na mão.

- Só responde a números cadastrados em **Automações e WhatsApp → Bot de consultas** (com escopo Faturamento,
  Prontuário ou Tudo). Número desconhecido recebe 1 aviso por dia e depois é ignorado. Grupos são ignorados.
- Comandos: `menu`, `status`, `faturamento`, `prontuario`, `painel` e o número do indicador (1–7).
- Limite: 15 respostas por número a cada 5 min. Toda conversa fica em `whatsapp_bot_messages` (histórico na tela).
- A tela tem um **simulador** que mostra a resposta sem mandar nada pelo WhatsApp.
- Variáveis do backend: `WAHA_BASE_URL` (compose já define `http://waha:3000`), `WAHA_API_KEY` (do `.env`),
  `WAHA_SESSION` e, opcional, `WHATSAPP_BOT_TOKEN` (senão usa o `N8N_WHATSAPP_TOKEN`).

## Problemas comuns

| Sintoma | Causa / solução |
|---|---|
| Status `dry_run` na tela | `N8N_WHATSAPP_WEBHOOK_URL` vazia no `.env` do backend, ou backend não recriado |
| `n8n recusou o token` | `N8N_WHATSAPP_TOKEN` diferente entre backend e esta pasta; `docker compose up -d n8n` após trocar |
| `Webhook não encontrado` | Workflow não publicado |
| `número ... não tem WhatsApp` | Número errado ou sem WhatsApp (formato `55` + DDD + número) |
| Sessão sai de `WORKING` | Chip desconectado no celular; reler o QR no dashboard |
| Bot não responde | Número não cadastrado/pausado no Bot de consultas; ver histórico na tela e `docker compose logs waha` (webhook) |
| Tela do BI fora após rebuild do backend | `docker compose up -d` na raiz (nginx/frontend pararam) |