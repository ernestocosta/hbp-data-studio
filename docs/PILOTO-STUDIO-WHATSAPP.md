# Piloto de amanhã — Studio e WhatsApp

## Roteiro demonstrável

1. Entrar com a conta administrativa local.
2. Abrir **Studio de indicadores** e selecionar um dataset governado do MV.
3. Escolher dimensão, medida e visualização; gerar a prévia.
4. Salvar o indicador e adicioná-lo ao canvas do dashboard.
5. Reordenar/redimensionar os cards e salvar o dashboard.
6. Abrir **Automações e WhatsApp**.
7. Criar uma regra para `Prontuário · fila crítica (90+ dias)`, com limite `> 0`.
8. Informar um telefone de teste com DDI e clicar em **Executar agora**.
9. Sem credenciais Meta, conferir a entrega como **Simulado** no histórico.
10. Com credenciais Meta e template aprovado, conferir a entrega como **Enviado**.

## Variáveis para envio real

- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_API_VERSION`

O backend deve ser reiniciado depois da configuração. Para uma notificação iniciada pelo hospital,
usar template aprovado e telefone de teste autorizado na conta Meta. Texto livre depende da janela
de atendimento permitida pelo WhatsApp.

## Segurança do piloto

- Oracle/MV permanece somente leitura.
- O navegador não envia SQL.
- WhatsApp recebe apenas totais agregados e link autenticado.
- Cada tentativa fica registrada no PostgreSQL.
- Sem credenciais externas, nenhum dado é transmitido.
