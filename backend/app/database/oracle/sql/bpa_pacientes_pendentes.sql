SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,
       fs.tipo_fatura,
       e.cd_paciente,
       CASE
         WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL AND p.nr_cpf IS NULL THEN 'SEM_CNS_E_CPF'
         WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN 'SEM_CNS'
         ELSE 'SEM_CPF'
       END AS pendencia,
       COUNT(*) AS qtd_eventos,
       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total
  FROM DBAMV.EVE_SIASUS e
  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia
  JOIN DBAMV.PACIENTE p ON p.cd_paciente = e.cd_paciente
 WHERE e.cd_multi_empresa = :cd_multi_empresa
   AND fs.dt_periodo_inicial >= :dt_inicio
   AND fs.dt_periodo_inicial < :dt_fim_exclusivo
   AND ((p.nr_cns IS NULL AND p.cd_cns IS NULL) OR p.nr_cpf IS NULL)
 GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.tipo_fatura, e.cd_paciente,
          CASE
            WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL AND p.nr_cpf IS NULL THEN 'SEM_CNS_E_CPF'
            WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN 'SEM_CNS'
            ELSE 'SEM_CPF'
          END
 ORDER BY valor_total DESC
