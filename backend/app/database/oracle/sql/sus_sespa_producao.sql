SELECT competencia, fonte, cd_ori_ate, ds_ori_ate,
       SUM(qtd_registros) AS qtd_registros,
       SUM(qtd_pacientes) AS qtd_pacientes,
       SUM(valor_total) AS valor_total
  FROM (
        SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,
               'BPA/APAC' AS fonte,
               o.cd_ori_ate,
               o.ds_ori_ate,
               COUNT(*) AS qtd_registros,
               COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,
               NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total
          FROM DBAMV.EVE_SIASUS e
          JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia
          JOIN DBAMV.ORI_ATE o ON o.cd_ori_ate = e.cd_ori_ate
         WHERE e.cd_multi_empresa = :cd_multi_empresa
           AND UPPER(o.ds_ori_ate) LIKE '%SESPA%'
           AND fs.dt_periodo_inicial >= :dt_inicio
           AND fs.dt_periodo_inicial < :dt_fim_exclusivo
         GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), o.cd_ori_ate, o.ds_ori_ate
        UNION ALL
        SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,
               'Conta de internação' AS fonte,
               o.cd_ori_ate,
               o.ds_ori_ate,
               COUNT(*) AS qtd_registros,
               COUNT(DISTINCT a.cd_paciente) AS qtd_pacientes,
               NVL(SUM(r.vl_total_conta), 0) AS valor_total
          FROM DBAMV.FATURA f
          JOIN DBAMV.REMESSA_FATURA rem ON rem.cd_fatura = f.cd_fatura
          JOIN DBAMV.REG_FAT r ON r.cd_remessa = rem.cd_remessa
          JOIN DBAMV.ATENDIME a ON a.cd_atendimento = r.cd_atendimento
          JOIN DBAMV.ORI_ATE o ON o.cd_ori_ate = a.cd_ori_ate
         WHERE f.cd_multi_empresa = :cd_multi_empresa
           AND UPPER(o.ds_ori_ate) LIKE '%SESPA%'
           AND f.dt_competencia >= :dt_inicio
           AND f.dt_competencia < :dt_fim_exclusivo
           AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')
         GROUP BY TRUNC(f.dt_competencia, 'MM'), o.cd_ori_ate, o.ds_ori_ate
       )
 GROUP BY competencia, fonte, cd_ori_ate, ds_ori_ate
 ORDER BY competencia DESC, valor_total DESC
