# Governança de dados — maturidade e próximos passos

Este documento existe pra responder uma pergunta concreta: "se alguém de fora
(auditoria, diretoria, um novo analista) abrir um indicador desta plataforma,
consegue entender o que ele calcula, por que existe e quem responde por ele —
sem precisar perguntar pra quem construiu?" Hoje a resposta é "só se essa
pessoa souber ler o JSON de definição". Este documento traça o caminho até
"sim, sempre".

## Modelo de maturidade usado aqui

Adaptação simplificada de modelos de maturidade de governança de dados (DAMA-DMBOK,
DCAM) pra 5 níveis, aplicados especificamente ao ciclo de vida do indicador:

| Nível | Nome | Característica central |
|---|---|---|
| 1 | Inicial | Conhecimento só na cabeça de quem construiu. Sem padrão. |
| 2 | Gerenciado | Existe um processo, mas é opcional/não verificado. |
| 3 | Definido | O processo é padronizado e o sistema impede pular etapas. |
| 4 | Quantificado | Existem métricas sobre a própria governança (cobertura, tempo de aprovação). |
| 5 | Otimizado | Melhoria contínua orientada por essas métricas; auditoria externa trivial. |

## Onde a plataforma está, dimensão por dimensão

### 1. Documentação do indicador (objetivo, memória de cálculo, responsáveis)

**Nível atual: 3 (Definido).** Implementado em 2026-09-19:
`Indicator.objective`, `Indicator.formula_description`, `business_owner`,
`technical_owner`, `update_frequency`, `data_classification`,
`known_limitations` (ver `backend/app/models/indicator.py` e a migração
`b9d4e7f2a815`). O Studio captura isso no momento da criação
(`DocumentationPanel` em `StudioPage.tsx`) e o backend **recusa** aprovar ou
publicar um indicador sem `objective` e `formula_description` preenchidos
(`_validate_publish_documentation` em `routes/indicators.py`) — não é um
lembrete, é um portão. Rascunho continua livre, pra não travar exploração.

Falta pra nível 4: métrica de "% dos indicadores publicados com
`known_limitations` preenchido" e "tempo médio entre criação e publicação",
expostas num painel de governança (ver seção de próximos passos).

### 2. Trilha de mudanças (quem mudou o quê, quando, por quê)

**Nível atual: 3 (Definido).** `IndicatorChangeLog` grava toda criação e
atualização relevante, com `previous_status`/`new_status` e uma
`justification`. O backend recusa mover um indicador pra `approved`/
`published` sem `change_justification` preenchido (mesma lógica de portão da
documentação, ver `update_indicator` em `routes/indicators.py`) — não é só um
prompt de UI, é exigido na rota. Exposto via
`GET /studio/indicators/{id}/history` e visível no painel "Ver documentação"
de cada indicador no Studio.

Falta pra nível 4: métricas agregadas sobre essa trilha (tempo médio entre
criação e publicação, quantas mudanças por indicador) — ver Próximos passos.

Isso é uma trilha de **conteúdo**, complementar à `AccessAuditEvent` que já
existe pra auditoria de **acesso/permissão** (quem entrou, quem teve papel
concedido). As duas juntas cobrem "quem pode fazer o quê" + "o que foi feito".

**Edição de SQL de fonte (Consultas SQL), revisto em 2026-11-11:** a edição
de fonte **não tem mais fluxo de aprovação** — funciona como o editor de
metadados do weKnow: escreve o SQL, testa, salva e pronto. A tela
`/admin/consultas` tem só **Testar** (F5 com o foco no editor) e **Salvar**:

- **Salvar** só habilita quando o SQL atual passou no teste (editou depois do
  teste, precisa testar de novo) e quando há diferença de SQL ou banco em
  relação à versão salva — sem mudança, nada é gravado (sem versão repetida).
- `POST /admin/queries/dataset/{id}/save` grava na hora em
  `SemanticDataset.sql_text`/`connection_id` (indicadores e painéis passam a
  usar a versão nova imediatamente) e cria uma entrada em
  `SemanticDatasetChangeLog` (`change_type` `sql_saved`): data/hora, usuário, SQL e
  banco anteriores e novos (`previous_connection_id`/`new_connection_id`, migração
  `c5d2a8f1e730`). A **Observação** é opcional, nunca obrigatória.
- **Edição simultânea:** a tela envia `versao_base_id` (última entrada do histórico
  quando o editor abriu); se a fonte mudou nesse meio-tempo a rota responde
  **409** sem gravar ("Esta fonte foi alterada por fulano às hh:mm. Recarregue
  antes de salvar.").
- **Impacto:** com indicadores/painéis dependentes, Salvar pede confirmação
  ("Esta alteração afeta X indicadores e Y painéis", com links). A tela também
  compara as colunas do teste com as da versão salva e lista as colunas
  removidas ou renomeadas, destacando as usadas por indicador dependente; sem
  dependentes, o aviso aparece mas não bloqueia.
- **Histórico:** cada versão pode ser vista (SQL completo ou diff) e
  **restaurada** — a restauração passa pelo mesmo teste/confirmação e vira uma
  nova entrada (`sql_restored`), nunca reescreve o histórico.

Quem salva: papel `developer` (ou admin); `governance` só visualiza a tela e o
histórico (e as mudanças aparecem em "Mudanças recentes" de `/admin/governanca`).
As rotas antigas de rascunho (`.../submit`, `.../approve`, `.../reject`) e as
colunas `pending_*` continuam no código, sem uso na tela, até um MR próprio de
remoção. Entradas antigas `sql_submitted`/`sql_rejected`/`sql_updated` seguem no
histórico como registro.

Histórico da decisão: em 2026-09-24 a mudança de SQL tinha passado a exigir
rascunho + aprovação de Governança/Admin; em 2026-11-11 isso foi retirado — o
controle passou a ser teste obrigatório, confirmação de impacto, histórico com
restauração e detecção de edição simultânea.

### 3. Controle de acesso e papéis

**Nível atual: 3 (Definido)**, já cobrto em `docs/PLATAFORMA-INDICADORES.md` —
papel × domínio × unidade organizacional, com o bug de bridge já corrigido
(ver `docs/ASSISTENTE-IA.md`, nota de 2026-09-09). MFA/TOTP chegou em
2026-09-18. Não repetido aqui pra não duplicar.

### 4. Ciclo de aprovação (draft → review → approved → published)

**Nível atual: 2 (Gerenciado).** O enum de status existe e o backend restringe
quem pode mover pra `approved`/`published` (só admin/governança). O que falta
pra nível 3: hoje não existe um estado real de "em revisão" com um revisor
designado — qualquer pessoa com papel de governança aprova sem que o sistema
saiba *quem* deveria revisar aquele indicador especificamente. Também não há
um SLA/alerta pra solicitação parada muito tempo em um status.

### 5. Classificação de sensibilidade / LGPD

**Nível atual: 3 (Definido).** Implementado em 2026-09-19:
`data_classification == "sensivel_lgpd"` agora restringe **visualização**, não
só edição — `GET /studio/indicators/{id}`, a listagem e a prévia devolvem 404
(nunca 403, pra não confirmar a existência do indicador) pra quem não tem
papel `governance`/admin, mesmo que a pessoa tenha `creator` no domínio e
mesmo que o indicador esteja `published` (`_can_view_sensitive_data`/
`_visible_or_404` em `routes/indicators.py`). O contexto da IA vai além:
exclui `sensivel_lgpd` **sempre**, até pra admin, porque esse texto sai da
plataforma pro provedor Groq — risco diferente de "ver dentro do Studio"
(`_authorized_indicator_query` em `routes/ai.py`). Testado ao vivo contra o
Postgres real: usuário com papel `creator` sem `governance` recebe 404 num
indicador `sensivel_lgpd` publicado; admin continua vendo normalmente.

O link público de dashboard (`share_token`, sem login) também recusa — a
mesma checagem foi replicada em `routes/public.py` porque esse endpoint não
passa por `_visible_or_404` (é anônimo, não tem `CurrentUser`); um tile que
aponte pra um indicador `sensivel_lgpd` aparece como "não disponível
publicamente", igual a um indicador em rascunho.

Falta pra nível 4: aplicar a mesma restrição em exportação de dado, quando
essa funcionalidade existir.

### 6. Linhagem de dados (de onde vem cada número)

**Nível atual: 2 (Gerenciado).** Cada indicador aponta pra um
`SemanticDataset`, que por sua vez aponta pra um executor fechado
(`SOURCE_EXECUTORS`) ou SQL versionado no dataset (SQL Lab). Isso já é
linhagem de fato — dá pra saber de onde todo número vem, olhando o dataset.
O que falta pra nível 3: expor essa cadeia na própria tela do indicador (hoje
é preciso ir no dataset separadamente) e documentar, pro SQL Lab
especificamente, **por que** aquele SQL foi escrito daquele jeito — hoje só o
código SQL fica salvo, não o raciocínio (isso é diferente de
`formula_description`, que é a explicação em linguagem de negócio; aqui
falaria da decisão técnica, tipo "por que esse JOIN e não aquele").

### 7. Qualidade de dado (validação automática de resultado)

**Nível atual: 1 (Inicial).** Não existe hoje nenhuma checagem automática de
"este número está dentro do esperado" — a validação que existe
((documentação interna)) foi manual, feita uma vez, por
mim, comparando com o MV. Não roda de novo sozinha. Ver Próximos passos.

## Resumo visual

```
Documentação do indicador     ███████████████░░░░  Nível 3
Trilha de mudanças            ███████████████░░░░  Nível 3
Controle de acesso e papéis   ███████████████░░░░  Nível 3
Classificação/LGPD            ███████████████░░░░  Nível 3
Ciclo de aprovação            ██████████░░░░░░░░░  Nível 2
Linhagem de dados             ██████████░░░░░░░░░  Nível 2
Qualidade de dado             █████░░░░░░░░░░░░░░  Nível 1
```

## Próximos passos concretos (em ordem de esforço crescente)

~~1. Backend + Studio: `data_classification == "sensivel_lgpd"` restringe
visualização.~~ **Feito em 2026-09-19** — ver seção 5 acima.

~~2. Painel de governança.~~ **Feito em 2026-09-19**: `GET
/governance/overview` (`backend/app/api/routes/governance.py`) + tela
`/admin/governanca` no frontend, restrita a `governance`/admin. Rodado contra
o Postgres real assim que subiu: os 8 indicadores publicados do piloto
(criados antes desta funcionalidade) apareceram todos em "sem documentação"
— achado esperado, não um bug; ainda não foram revisados manualmente.

1. **Qualidade de dado — primeira checagem automática**: um job periódico
   (reaproveitando o `AutomationRule`/scheduler que já existe) que roda a
   consulta de um indicador publicado e compara o total com o mês anterior;
   se a variação passar de um limiar (ex.: ±40%), gera um alerta de
   "possível anomalia" pro `business_owner`/`technical_owner` do indicador —
   não é um modelo preditivo, é uma checagem de sanidade, mas já é o
   primeiro item real de qualidade de dado.
2. **Estado de revisão com revisor designado**: adicionar `reviewer` (como
   `technical_owner`) ao indicador e um status `review` que só o `reviewer`
   designado (ou qualquer `governance`) pode mover pra `approved`.

Item 1 é o gancho natural pra ciência de dados — ver
(documentação interna).
