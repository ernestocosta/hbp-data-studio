SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,
       e.cd_procedimento,
       e.cd_cbo_prestador,
       o.ds_ori_ate AS origem_atendimento,
       COUNT(*) AS qtd_eventos,
       NVL(SUM(e.qt_lancada), 0) AS qtd_procedimentos,
       COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,
       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total
  FROM DBAMV.EVE_SIASUS e
  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia
  LEFT JOIN DBAMV.ORI_ATE o ON o.cd_ori_ate = e.cd_ori_ate
 WHERE e.cd_multi_empresa = :cd_multi_empresa
   AND fs.tipo_fatura = 'BPA'
   AND fs.dt_periodo_inicial >= :dt_inicio
   AND fs.dt_periodo_inicial < :dt_fim_exclusivo
 GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), e.cd_procedimento, e.cd_cbo_prestador, o.ds_ori_ate
 ORDER BY competencia DESC, valor_total DESC
