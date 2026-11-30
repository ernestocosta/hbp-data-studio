# Agregação de visuais no SQL Server

O caminho novo é opt-in: `SQLSERVER_AGREGACAO=1` no `.env` do backend, após
paridade aprovada. Sem a variável, a produção continua no caminho atual.
Não usa DATETRUNC: DATEFROMPARTS e as funções de janela exigem SQL Server
2012+ e compatibilidade 110+. A versão real e o login vêm do diagnóstico.

## Validação antes de ativar

O MR oferece o job manual `paridade_totvs_78`. Ele usa a imagem do commit do MR,
a rede do backend e o `.env` já existente no servidor; não sobe a API, não roda
migrações, não altera dados nem limpa os caches da API em produção.
Executa apenas SELECTs contra as fontes e compara cada visual com o caminho Python.
O artefato `paridade-totvs-78.txt` contém a tabela de comparação e o diagnóstico
do login, versão, compatibilidade e permissões. Não imprime as linhas das fontes.

O teste usa os filtros padrão resolvidos do painel, inclusive os ocultos/travados.
Para outro cenário, execute a ferramenta com `--consulta /arquivo/consulta.json`,
com o mesmo contrato de escolhas/extras/cruzado usado pelo painel publicado.
Relatórios só provam paridade para os filtros e o instante efetivamente testados;
alterações concorrentes na fonte podem exigir repetir a medição.

`igual_exatamente` exige valores, totais, duplicatas, número de categorias e sequência
idênticos, sem tolerância numérica, nos 14 visuais. SQL e Python usam o mesmo plano:
medida na direção escolhida, rótulo alfabético sem caixa/acentos latinos, chave original
como desempate final e nulos por último. A chave completa do resultado também resolve
empates em tabelas. O job falha se algum visual falha ou diverge. Um recurso não
suportado também falha no teste SQL, em vez de mascarar uma execução Python.

## Segurança e recursos

Uma AST analisa o SELECT original. Escritas, INTO, comandos múltiplos e EXEC são
recusados; ORDER BY externo sem TOP/OFFSET é removido. O driver recebe todos os
valores em um dicionário pyformat. Campos devem existir no catálogo e ter nomes
validados; aliases originais vêm da descrição do próprio SELECT, com escape de `]`.

O diagnóstico informa db_datareader, sysadmin e privilégios adicionais no banco,
servidor e objetos. Pertencer a db_datareader sozinho não prova somente leitura.
Na primeira auditoria do painel 78, o login `sysdba` não pertencia a db_datareader
e tinha privilégios adicionais. O responsável pediu para cancelar a troca do login
e continuar com a conexão existente. Por isso, o diagnóstico registra aviso e
o compilador continua restrito a SELECT parametrizado. As permissões do login não
foram reduzidas, e somente leitura no banco não foi atestada. Nenhum grant ou
revoke é executado.

COUNT segue o Python legado e conta linhas mesmo quando o campo é nulo.
COUNT DISTINCT exclui nulos. AVG inteiro usa float para evitar truncamento.
Mediana usa PERCENTILE_CONT por partição antes do agrupamento, também no total.
Granularidades: ano, trimestre, mês, semana ISO, dia e hora; segunda=1 independe
de DATEFIRST. Os limites/categorias e o total usado pelo "Outros" são calculados
no banco, como no contrato do Oracle; o frontend continua montando o rótulo.

Fórmulas com SUM/COUNT/COUNT DISTINCT/AVG/MIN/MAX, aritmética e NULLIF são traduzidas
por AST com literais parametrizados e colunas validadas. Isso cobre as fórmulas do
painel 78. Fórmulas encadeadas ou outras funções, listas agregadas, CTE na fonte e
MIN/MAX textual ainda usam fallback explícito, com o recurso no log. Ordenação por
múltiplas colunas é suportada.
Erros de banco e de permissão não disparam automaticamente uma leitura bruta.
Paridade real é obrigatória: collation, empates no corte, conversões numéricas,
valores nulos e fórmulas da fonte podem revelar diferenças que testes de geração
de SQL não demonstram. A ativação permanece bloqueada operacionalmente até revisão.

## Cache, concorrência e medições

O caminho SQL não chama `linhas_do_dataset`; só o resultado agregado entra no
cache de visuais existente, com filtros/perfil na chave e single-flight.
Reutiliza o mesmo limitador por conexão e o timeout configurado (60 s no TOTVS).
O fallback mantém o cache de linhas atual.

O relatório mede execuções frias/quentes dos visuais no processo isolado de
auditoria e a memória dos caches desse processo. Isso não é tempo de abertura
do navegador nem memória do processo da API em produção. Depois do merge/deploy
e ativação, medir separadamente a abertura real do painel 78 e `/system/cache`
com cache frio/quente, e listar os eventos `sqlserver_fallback`.

O deploy existente é exclusivo da main. Não fazer merge/ativação antes da revisão
e do relatório de paridade aprovado. Rollback funcional: remover
SQLSERVER_AGREGACAO ou definir 0 e recriar o backend pelo fluxo de deploy.

Após o deploy confirmado, executar o job manual `ativar_sqlserver` na pipeline da main.
Ele grava somente SQLSERVER_AGREGACAO=1 no .env da aplicação, recria o backend e espera
health saudável. Para voltar rápido ao Python: executar `voltar_python` na mesma
pipeline (grava 0 e recria o backend). Esses jobs dependem do deploy concluído.
Não alteram login/permissões do TOTVS nem fazem escrita no banco de origem.

Admin pode abrir `/paineis/78?medir=1` para medir a API real pelo navegador, com os
filtros do painel e fila de quatro: botões frio/quente, duração por visual, espera
na fila, status de cache, memória real da API e estado do flag. As respostas alimentam
os mesmos visuais. A duração total inclui a estrutura, todas as respostas e dois
frames de renderização; inclui todos os visuais, mesmo de outras seções. Não mede
o fim de animações dos gráficos nem download do shell inicial da aplicação.
O painel 78 é rascunho: a medição usa a prévia `/system/medicao/paineis`, exclusiva
de admin, com a mesma autorização do Studio. Não exige publicar o painel. As rotas
rejeitam usuário sem autenticação (401) ou sem role admin (403).

Se o frio exceder cerca de seis segundos, o job `plano_totvs_select` consulta somente
DMVs via SELECT para planos já em cache das consultas marcadas desta fonte e do SQL
original validado (comparado por bind). Não usa
SET/SHOWPLAN, não limpa planos, não cria índices e não concede permissões. A falta de
VIEW SERVER STATE pode impedir a consulta. O relatório omite SQL e valores compilados,
mostrando só contadores, operadores, avisos e sugestões de índice do otimizador.

A auditoria isolada usa `--init`, nome por job e limpeza em EXIT, com prazo global
de 240 segundos, além do timeout de 60 segundos das consultas. A limpeza manual
`limpar_ensaio_65ec3346` só encerra contêineres temporários do antigo ensaio: exige
imagem exata, comando da paridade exato e rede `container:`; não seleciona o backend.
