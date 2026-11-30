# Plataforma de indicadores — visão de produto e arquitetura

## Objetivo

Evoluir a Interface BI BP de um conjunto de dashboards para uma plataforma interna de
criação, governança e distribuição de indicadores. O produto terá experiência semelhante
a Power BI/Looker Studio, com identidade e regras próprias da Beneficente Portuguesa do Pará.

O Oracle do Soul MV é fonte operacional **somente leitura**. Metadados, permissões,
definições de indicadores, versões, aprovações, layouts e auditoria pertencem ao portal e
ficam no PostgreSQL.

## Modelo de autorização

A autorização combina três dimensões independentes:

1. **Papel** — o que a pessoa pode fazer (`admin`, `creator`, `governance`, `manager`,
   `viewer`, `auditor`).
2. **Domínio** — sobre qual assunto pode agir (`assistencial`, `administrativo`,
   `financeiro`, `faturamento`, `farmacia`, `enfermagem`, `diretoria`, `qualidade`).
3. **Unidade organizacional** — em qual empresa, unidade, departamento ou setor o acesso
   é válido.

Uma concessão sem domínio ou setor é global e deve ser excepcional. Uma mesma pessoa pode
ter vários papéis e escopos, por exemplo: criador em Faturamento, visualizador no
Administrativo e nenhum acesso ao Assistencial.

### Permissões iniciais

- `platform.admin`
- `access.manage`
- `indicator.create`
- `indicator.review`
- `indicator.approve`
- `indicator.publish`
- `indicator.view`
- `dashboard.create`
- `dashboard.view`
- `data.export`
- `audit.view`
- `connection.manage`

## Segurança da fonte MV

- O navegador nunca envia SQL livre para execução.
- A aplicação executa apenas consultas nomeadas, versionadas e autorizadas.
- O client Oracle bloqueia DML/DDL e inicia cada transação como `READ ONLY`.
- O ambiente definitivo deve usar uma credencial Oracle limitada a `SELECT` por grants do
  próprio banco; a proteção apenas na aplicação não é suficiente.
- Datasets de autosserviço expõem nomes de negócio, não tabelas e colunas cruas do DBAMV.
- Consultas avançadas passam por revisão técnica e de governança antes da publicação.

## Ciclo de vida do indicador

`rascunho → revisão técnica → revisão de governança → homologado → publicado → descontinuado`

Toda alteração relevante cria uma nova versão. Uma versão registra, no mínimo:

- objetivo e descrição gerencial;
- área responsável e responsáveis técnico/de negócio;
- fórmula, numerador, denominador e unidade;
- periodicidade, dimensões, filtros e metas;
- dataset e consulta de origem;
- classificação de sensibilidade/LGPD;
- visualização e opções de drill-down;
- autor, revisores, aprovador e datas;
- justificativa da mudança.

## Camadas e estado atual

1. **Acesso e governança — MVP implementado:** RBAC com papéis, domínios, setores e auditoria.
2. **Camada semântica — MVP implementado:** datasets governados e campos de negócio sobre
   consultas nomeadas de Faturamento e Prontuário.
3. **Construtor de indicadores — MVP implementado:** dimensões, medidas, filtros, agregações,
   pré-visualização e persistência.
3.1. **Documentação e governança do indicador — implementado (2026-09-19):** objetivo, memória
   de cálculo, responsável de negócio/técnico, periodicidade e classificação de dado (LGPD) são
   capturados no Studio; o backend recusa aprovar/publicar sem objetivo e memória de cálculo
   preenchidos. Toda criação/edição relevante gera um registro em `IndicatorChangeLog`, visível no
   próprio indicador. Ver `docs/GOVERNANCA-DE-DADOS.md` para o mapa de maturidade completo e o que
   ainda falta (classificação LGPD ainda não restringe visualização, por exemplo).
4. **Biblioteca visual — piloto implementado:** KPI, barras, série temporal e tabela. Ranking,
   composição, funil, distribuição e mapa de calor permanecem no roadmap.
5. **Compositor de dashboards — piloto implementado:** canvas, reordenação, tamanhos e salvamento.
   Filtros compartilhados e drill-down permanecem no roadmap.
6. **Operação — piloto implementado:** regras por limite, agendamento leve, WhatsApp, dry-run e
   auditoria. Cache distribuído e observabilidade avançada permanecem no roadmap.
7. **Solicitações — MVP implementado:** entrada, prioridade, responsável e Kanban até publicação.
8. **IA — fundação implementada:** provider Groq, status e chat com contexto semântico sanitizado.
9. **Ciência de dados — planejada:** datasets de treino, experimentos, registro de modelos,
   previsão versus realizado e monitoramento de desvio. Plano faseado (baseline estatístico antes
   de qualquer modelo, fundação de governança de modelo, depois o primeiro modelo real) em
   (documentação interna).

## Solicitações e fábrica de indicadores

O portal também será a porta de entrada para novas demandas. Cada solicitação deverá registrar
pergunta de negócio, domínio, área solicitante, responsável, prioridade, periodicidade, fonte
esperada, público e critério de aceite. O fluxo será:

`solicitado → triagem → descoberta dos dados → desenvolvimento → validação → publicado`

Quando a demanda for concluída, a solicitação ficará ligada ao dataset, indicador e dashboard
entregues. Isso cria histórico, fila priorizável e evita pedidos dispersos por mensagens.

## Copiloto de dados e Groq

A IA será integrada por uma interface de provedores, começando pelo Groq, sem acoplar o produto
a um único modelo. O copiloto poderá explicar indicadores, sugerir visualizações, montar filtros
e responder perguntas usando apenas o catálogo semântico autorizado ao usuário.

- O modelo não recebe credenciais nem acesso direto ao Oracle.
- Consultas são convertidas em operações permitidas sobre datasets governados.
- Dados pessoais e clínicos identificáveis não devem sair do ambiente sem base legal e contrato.
- Prompts, ferramentas usadas, resposta e usuário ficam auditáveis.
- Toda resposta analítica exibe fonte, período e filtros utilizados.

## Ciência de dados e modelos preditivos

A mesma plataforma deverá suportar projetos analíticos além do BI descritivo: previsão de demanda,
tempo de permanência, glosas, ocupação, consumo e risco operacional. Essa camada terá datasets
versionados, atributos aprovados, experimentos, métricas de validação, versões de modelo,
previsão versus realizado, monitoramento de desvio e aprovação humana antes de uso operacional.

Modelos preditivos não executarão ações clínicas ou administrativas automaticamente. Primeiro
produzem recomendação explicável; a automação só ocorre após regra governada e autorização.

## Automações — multi-canal (2026-09-09)

Regras podem observar métricas autorizadas, comparar limites e disparar notificações. Cada
regra escolhe um `channel` (`whatsapp`, `telegram`, `webpush` ou `email`) e é despachada pelo mesmo
`Notifier`/`registry.py` que os outros canais da plataforma já usavam — WhatsApp deixou de
ser hardcoded no motor de automação. Cada execução registra valor observado, condição,
destinatário (mascarado/normalizado só no canal WhatsApp — chat_id do Telegram e
cd_usuario do Web Push ficam como informados), situação e identificador do provedor quando
existir. Mensagens devem transportar dados agregados e um link autenticado para o portal,
nunca nome, prontuário ou informação clínica sensível — vale para todos os canais.

No piloto há execução manual, processamento periódico (agendador single-worker — ver
`app/jobs/automation_scheduler.py`) e modo de simulação quando a Meta Cloud API não está
configurada. E-mail e WhatsApp entram em dry-run quando faltam suas credenciais; Telegram e
Web Push registram falha explicada. Para mensagens proativas reais no WhatsApp, priorizar template
previamente aprovado no WhatsApp Business — os campos de template (`delivery_mode`,
`template_name`, ...) só existem/valem pra esse canal.

## Estratégia de migração

O campo legado `platform_users.role` permanece temporariamente para autenticação e para não
interromper os dashboards existentes. A estrutura granular é configurada em paralelo. A
autorização por domínio só será ligada nos endpoints de indicadores após os acessos iniciais
serem revisados no painel administrativo.

Essa ativação em duas etapas evita bloquear usuários atuais ou expor um domínio por erro de
cadastro durante a transição.
