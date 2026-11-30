SELECT origem, situacao, cd_convenio, nm_convenio, competencia,
       COUNT(*) AS qtd_contas, SUM(vl_total_conta) AS valor_total
  FROM (
    SELECT 'internacao'      AS origem,
           r.CD_CONVENIO     AS cd_convenio,
           c.NM_CONVENIO     AS nm_convenio,
           CASE
             WHEN r.SN_FECHADA = 'N' THEN 'aberta'
             WHEN r.CD_REMESSA IS NULL THEN 'fechada_sem_remessa'
             WHEN rem.DT_FECHAMENTO IS NULL THEN 'em_remessa_aberta'
             WHEN rem.DT_ENTREGA_DA_FATURA IS NULL THEN 'remessa_fechada_aguardando_entrega'
             WHEN rem.SN_PAGA = 'N' THEN 'entregue_aguardando_pagamento'
             ELSE 'paga'
           END AS situacao,
           TRUNC(NVL(r.DT_FECHAMENTO, r.DT_INICIO), 'MM') AS competencia,
           r.VL_TOTAL_CONTA  AS vl_total_conta
      FROM DBAMV.REG_FAT r
      JOIN DBAMV.CONVENIO c ON c.CD_CONVENIO = r.CD_CONVENIO
      LEFT JOIN DBAMV.REMESSA_FATURA rem ON rem.CD_REMESSA = r.CD_REMESSA
     WHERE r.CD_MULTI_EMPRESA = :cd_multi_empresa
    UNION ALL
    SELECT 'ambulatorial',
           a.CD_CONVENIO,
           c.NM_CONVENIO,
           CASE
             WHEN a.SN_FECHADA = 'N' THEN 'aberta'
             WHEN a.CD_REMESSA IS NULL THEN 'fechada_sem_remessa'
             WHEN rem.DT_FECHAMENTO IS NULL THEN 'em_remessa_aberta'
             WHEN rem.DT_ENTREGA_DA_FATURA IS NULL THEN 'remessa_fechada_aguardando_entrega'
             WHEN rem.SN_PAGA = 'N' THEN 'entregue_aguardando_pagamento'
             ELSE 'paga'
           END,
           TRUNC(a.DT_LANCAMENTO_FINAL, 'MM'),
           a.VL_TOTAL_CONTA
      FROM DBAMV.REG_AMB a
      JOIN DBAMV.CONVENIO c ON c.CD_CONVENIO = a.CD_CONVENIO
      LEFT JOIN DBAMV.REMESSA_FATURA rem ON rem.CD_REMESSA = a.CD_REMESSA
     WHERE a.CD_MULTI_EMPRESA = :cd_multi_empresa
  )
 WHERE competencia >= :dt_inicio
   AND competencia < :dt_fim_exclusivo
   AND (:cd_convenio IS NULL OR cd_convenio = :cd_convenio)
   AND (:situacao IS NULL OR situacao = :situacao)
 GROUP BY origem, situacao, cd_convenio, nm_convenio, competencia
 ORDER BY competencia DESC, origem, situacao
