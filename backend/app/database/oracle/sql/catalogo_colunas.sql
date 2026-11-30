-- Catálogo de tabelas/colunas do schema DBAMV liberado pro SQL Lab do Studio (aba
-- "Nova fonte via SQL") — mesma whitelist de tabelas já usada pelos executores fixos
-- de faturamento e prontuário (ver *_service.py), pra quem for escrever um SELECT
-- novo já saber os nomes de cor sem precisar perguntar pro DBA. Não inclui DBASGU
-- (schema de autenticação do MV, sem uso analítico — ver docs/SEGURANCA.md).
SELECT table_name,
       column_id,
       column_name,
       data_type,
       data_length,
       nullable
  FROM ALL_TAB_COLUMNS
 WHERE owner = :owner
   AND table_name IN (
       -- faturamento
       'FATURA',
       'REMESSA_FATURA',
       'REG_FAT',
       'ITREG_FAT',
       'REG_AMB',
       'ITREG_AMB',
       'CONVENIO',
       'PRO_FAT',
       'GRU_PRO',
       -- prontuário
       'PROTOCOLO_DOC',
       'IT_PROTOCOLO_DOC',
       'PACIENTE',
       -- compartilhadas entre os dois domínios
       'ATENDIME',
       'SETOR'
   )
 ORDER BY table_name, column_id
