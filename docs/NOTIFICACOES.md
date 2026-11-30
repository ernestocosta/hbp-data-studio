# Notificações — Web Push

Primeiro canal de notificação implementado (Fase 2, adiantado): **Web Push**, a
API nativa do navegador. Gratuito, sem depender de número de telefone nem de
aprovação de terceiro — só funciona enquanto o navegador/dispositivo tem a
inscrição ativa (aba aberta ou instalada como PWA, dependendo do navegador).

## Como funciona

- O par de chaves **VAPID** (`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`) identifica o
  servidor perante os serviços de push dos navegadores (FCM no Chrome, autopush
  na Firefox, etc.) — não é uma credencial de conta, é gerado uma vez e fica fixo.
- O frontend registra `frontend/public/sw.js` (service worker) e chama
  `pushManager.subscribe()` com a chave pública; o resultado (endpoint + chaves
  de criptografia do navegador) é enviado pro backend via `POST /push/subscribe`
  e fica salvo em `push_subscriptions` (Postgres — um usuário pode ter várias
  inscrições, uma por navegador/dispositivo).
- Pra enviar, o backend usa `pywebpush` com a chave privada — o pacote entrega
  a notificação real conversando com o serviço de push do navegador do usuário
  final (Google/Mozilla/etc.), sem o backend precisar saber qual navegador é.
- Inscrições que voltam `404`/`410` (expiradas/revogadas) são removidas
  automaticamente na hora de enviar.
- Implementado como mais um canal atrás da interface `Notifier`
  (`app/notify/webpush.py`, registrado em `app/notify/registry.py` como
  `"webpush"`) — o motor de alertas da Fase 2 pode usar Telegram ou Web Push
  (ou os dois) sem mudar nada além de qual canal a regra aponta.

## Gerar um par VAPID de produção

**Nunca reusar o par gerado para desenvolvimento.** Gerar um novo:

```bash
cd backend
python -c "
from py_vapid import Vapid
from cryptography.hazmat.primitives import serialization
import base64

v = Vapid()
v.generate_keys()

pub = base64.urlsafe_b64encode(v.public_key.public_bytes(
    encoding=serialization.Encoding.X962,
    format=serialization.PublicFormat.UncompressedPoint,
)).decode().rstrip('=')

priv = base64.urlsafe_b64encode(v.private_key.private_bytes(
    encoding=serialization.Encoding.DER,
    format=serialization.PrivateFormat.PKCS8,
    encryption_algorithm=serialization.NoEncryption(),
)).decode().rstrip('=')

print('VAPID_PUBLIC_KEY=' + pub)
print('VAPID_PRIVATE_KEY=' + priv)
"
```

Colar a saída no `.env` (nunca commitar a chave privada).

## Testar

1. Preencher `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` no `.env`.
2. Fazer login na interface, clicar no sino no topo da tela → aceitar a
   permissão de notificação do navegador.
3. Clicar no sino de novo (agora aceso) → dispara `POST /push/test`, que manda
   uma notificação de teste pra todas as inscrições daquele usuário.

## Limitações conhecidas

- Só funciona em contexto seguro (`https://` ou `localhost`) — não funciona
  acessando por IP puro em `http://`.
- Depende do navegador manter o service worker ativo; alguns navegadores
  suspendem notificações após muito tempo sem interação com o site.
- Uma pessoa que troca de navegador/computador precisa ativar de novo em cada
  um — é por dispositivo/navegador, não por conta.
