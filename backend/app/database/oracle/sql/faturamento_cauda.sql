SELECT origem, tipo_cauda, cd_convenio, nm_convenio, competencia_origem,
       COUNT(*) AS qtd_contas, SUM(vl_total_conta) AS valor_total
  FROM (
    -- Confirmada: conta ja remessada, mas a remessa (FATURA.DT_COMPETENCIA)
    -- caiu exatamente no mes seguinte ao fechamento da conta -- perdeu o
    -- corte da propria competencia por um ciclo.
    SELECT 'internacao' AS origem, 'confirmada' AS tipo_cauda,
           r.CD_CONVENIO AS cd_convenio, c.NM_CONVENIO AS nm_convenio,
           TRUNC(r.DT_FECHAMENTO, 'MM') AS competencia_origem,
           r.VL_TOTAL_CONTA AS vl_total_conta
      FROM DBAMV.REG_FAT r
      JOIN DBAMV.CONVENIO c ON c.CD_CONVENIO = r.CD_CONVENIO
      JOIN DBAMV.REMESSA_FATURA rem ON rem.CD_REMESSA = r.CD_REMESSA
      JOIN DBAMV.FATURA f ON f.CD_FATURA = rem.CD_FATURA
     WHERE r.CD_MULTI_EMPRESA = :cd_multi_empresa
       AND f.DT_COMPETENCIA = ADD_MONTHS(TRUNC(r.DT_FECHAMENTO, 'MM'), 1)
    UNION ALL
    SELECT 'ambulatorial', 'confirmada',
           a.CD_CONVENIO, c.NM_CONVENIO,
           TRUNC(a.DT_LANCAMENTO_FINAL, 'MM'),
           a.VL_TOTAL_CONTA
      FROM DBAMV.REG_AMB a
      JOIN DBAMV.CONVENIO c ON c.CD_CONVENIO = a.CD_CONVENIO
      JOIN DBAMV.REMESSA_FATURA rem ON rem.CD_REMESSA = a.CD_REMESSA
      JOIN DBAMV.FATURA f ON f.CD_FATURA = rem.CD_FATURA
     WHERE a.CD_MULTI_EMPRESA = :cd_multi_empresa
       AND f.DT_COMPETENCIA = ADD_MONTHS(TRUNC(a.DT_LANCAMENTO_FINAL, 'MM'), 1)
    UNION ALL
    -- Em risco: fechada na competencia corrente, ainda sem nenhuma remessa --
    -- ainda da tempo de entrar no ciclo atual, mas e candidata a virar cauda
    -- confirmada se a remessa da competencia corrente fechar antes dela entrar.
    SELECT 'internacao', 'em_risco',
           r.CD_CONVENIO, c.NM_CONVENIO,
           TRUNC(r.DT_FECHAMENTO, 'MM'),
           r.VL_TOTAL_CONTA
      FROM DBAMV.REG_FAT r
      JOIN DBAMV.CONVENIO c ON c.CD_CONVENIO = r.CD_CONVENIO
     WHERE r.CD_MULTI_EMPRESA = :cd_multi_empresa
       AND r.SN_FECHADA = 'S'
       AND r.CD_REMESSA IS NULL
       AND TRUNC(r.DT_FECHAMENTO, 'MM') = TRUNC(SYSDATE, 'MM')
    UNION ALL
    SELECT 'ambulatorial', 'em_risco',
           a.CD_CONVENIO, c.NM_CONVENIO,
           TRUNC(a.DT_LANCAMENTO_FINAL, 'MM'),
           a.VL_TOTAL_CONTA
      FROM DBAMV.REG_AMB a
      JOIN DBAMV.CONVENIO c ON c.CD_CONVENIO = a.CD_CONVENIO
     WHERE a.CD_MULTI_EMPRESA = :cd_multi_empresa
       AND a.SN_FECHADA = 'S'
       AND a.CD_REMESSA IS NULL
       AND TRUNC(a.DT_LANCAMENTO_FINAL, 'MM') = TRUNC(SYSDATE, 'MM')
  )
 WHERE competencia_origem >= :dt_inicio
   AND competencia_origem < :dt_fim_exclusivo
   AND (:cd_convenio IS NULL OR cd_convenio = :cd_convenio)
   AND (:tipo_cauda IS NULL OR tipo_cauda = :tipo_cauda)
 GROUP BY origem, tipo_cauda, cd_convenio, nm_convenio, competencia_origem
 ORDER BY competencia_origem DESC, origem, tipo_cauda
