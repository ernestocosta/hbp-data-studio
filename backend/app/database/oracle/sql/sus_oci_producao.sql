SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,
       fs.tipo_fatura,
       e.cd_procedimento,
       COUNT(*) AS qtd_eventos,
       NVL(SUM(e.qt_lancada), 0) AS qtd_procedimentos,
       COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,
       COUNT(DISTINCT e.cd_apac) AS qtd_apacs,
       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total
  FROM DBAMV.EVE_SIASUS e
  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia
 WHERE e.cd_multi_empresa = :cd_multi_empresa
   AND e.cd_procedimento LIKE '09%'
   AND fs.dt_periodo_inicial >= :dt_inicio
   AND fs.dt_periodo_inicial < :dt_fim_exclusivo
 GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.tipo_fatura, e.cd_procedimento
 ORDER BY competencia DESC, valor_total DESC
