SELECT origem, cd_conta, cd_convenio, nm_convenio, vl_total_conta, dt_referencia, dias_retida
  FROM (
    SELECT 'internacao'      AS origem,
           r.CD_REG_FAT      AS cd_conta,
           r.CD_CONVENIO     AS cd_convenio,
           c.NM_CONVENIO     AS nm_convenio,
           r.VL_TOTAL_CONTA  AS vl_total_conta,
           r.DT_FECHAMENTO   AS dt_referencia,
           TRUNC(SYSDATE - r.DT_FECHAMENTO) AS dias_retida
      FROM DBAMV.REG_FAT r
      JOIN DBAMV.CONVENIO c ON c.CD_CONVENIO = r.CD_CONVENIO
      LEFT JOIN DBAMV.REMESSA_FATURA rem ON rem.CD_REMESSA = r.CD_REMESSA
     WHERE r.SN_FECHADA = 'S'
       AND r.CD_MULTI_EMPRESA = :cd_multi_empresa
       AND (r.CD_REMESSA IS NULL OR rem.DT_ENTREGA_DA_FATURA IS NULL)
    UNION ALL
    SELECT 'ambulatorial',
           a.CD_REG_AMB,
           a.CD_CONVENIO,
           c.NM_CONVENIO,
           a.VL_TOTAL_CONTA,
           a.DT_LANCAMENTO_FINAL,
           TRUNC(SYSDATE - a.DT_LANCAMENTO_FINAL)
      FROM DBAMV.REG_AMB a
      JOIN DBAMV.CONVENIO c ON c.CD_CONVENIO = a.CD_CONVENIO
      LEFT JOIN DBAMV.REMESSA_FATURA rem ON rem.CD_REMESSA = a.CD_REMESSA
     WHERE a.SN_FECHADA = 'S'
       AND a.CD_MULTI_EMPRESA = :cd_multi_empresa
       AND (a.CD_REMESSA IS NULL OR rem.DT_ENTREGA_DA_FATURA IS NULL)
  )
 WHERE (:dt_inicio IS NULL OR dt_referencia >= :dt_inicio)
   AND (:dt_fim_exclusivo IS NULL OR dt_referencia < :dt_fim_exclusivo)
   AND (:cd_convenio IS NULL OR cd_convenio = :cd_convenio)
 ORDER BY dias_retida DESC
