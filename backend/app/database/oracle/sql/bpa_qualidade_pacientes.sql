SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,
       fs.tipo_fatura,
       COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,
       COUNT(DISTINCT CASE WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN e.cd_paciente END) AS sem_cns,
       COUNT(DISTINCT CASE WHEN p.nr_cpf IS NULL THEN e.cd_paciente END) AS sem_cpf,
       COUNT(DISTINCT CASE WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL AND p.nr_cpf IS NULL THEN e.cd_paciente END) AS sem_cns_e_cpf
  FROM DBAMV.EVE_SIASUS e
  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia
  JOIN DBAMV.PACIENTE p ON p.cd_paciente = e.cd_paciente
 WHERE e.cd_multi_empresa = :cd_multi_empresa
   AND fs.dt_periodo_inicial >= :dt_inicio
   AND fs.dt_periodo_inicial < :dt_fim_exclusivo
 GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.tipo_fatura
 ORDER BY competencia DESC, fs.tipo_fatura
