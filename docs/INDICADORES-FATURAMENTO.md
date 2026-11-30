# Domínio governado de Faturamento

Referência funcional recebida em 09/09/2026 a partir dos painéis Qlik/MV da BP.
As imagens orientam conceitos e visuais; seus valores não devem ser copiados. Todo
resultado no BP Data Studio deve ser recalculado no Oracle MV por consultas nomeadas,
parametrizadas e somente leitura.

## Visão executiva prioritária

- faturamento por mês/competência;
- faturamento por convênio e participação percentual;
- faturamento por tipo de atendimento;
- faturamento por setor e centro de custo;
- filtros de empresa, competência, convênio, atendimento e setor;
- total faturado, quantidade de contas e ticket médio como KPIs.

## Definição de conta faturada a validar com a Governança

O material de referência documenta estes critérios:

1. competência baseada em `FATURA.DT_COMPETENCIA`, relacionando remessas e contas;
2. contas e itens de internação (`REG_FAT`) e ambulatório (`REG_AMB`);
3. desconsiderar pagamento direto ao convênio (`TP_PAGAMENTO <> 'C'` na referência);
4. desconsiderar itens pertencentes a pacote (`SN_PERTENCE_PACOTE = 'N'` na referência);
5. desconsiderar contas de diagnóstico (`SN_DIAGNO = 'N'` na referência);
6. excluir convênios SUS nessa visão (`CONVENIO.TP_CONVENIO NOT IN ('H', 'A')`);
7. validar o resultado com o relatório MV Receita por Convênio (`R_FAT_CONV`).

Os nomes e a localização exata desses campos devem ser confirmados no dicionário da
instalação antes de escrever SQL. Nenhum filtro será inferido apenas pelo nome.

## Demais produtos do domínio

1. Contas faturadas e não faturadas.
2. Saldo de contas pendentes e contas em processo.
3. Fechamento de contas, contas fechadas por dia e lead time.
4. Faturado na mesma competência.
5. Ticket médio por convênio.
6. Produção versus faturamento, altas versus contas faturadas e prospecção.
7. Auditoria de itens da conta e Mat/Med.
8. Guias pendentes e central de guias.
9. Produção SUS/AIH por competência, grupo e procedimento, com componentes SH/SP.

## Ordem de implementação

1. Descoberta das tabelas/colunas no Oracle e reconciliação com `R_FAT_CONV`.
2. Dataset semântico versionado de faturamento realizado.
3. Indicadores executivos por competência, convênio, atendimento e setor.
4. Dataset de ciclo da conta e indicadores de pendência/lead time.
5. Dataset SUS/AIH, mantendo seus conceitos separados do faturamento de convênios.
6. Auditoria, projeção e modelos preditivos após aprovação da Governança.

## Regras de segurança

- Oracle permanece `SET TRANSACTION READ ONLY`.
- O navegador nunca recebe SQL nem nomes livres de consultas.
- Apenas consultas registradas no backend podem ser executadas.
- Notificações levam valores agregados e link autenticado; nunca dados de paciente.
- Definições, filtros, aprovações e alterações ficam auditáveis.
