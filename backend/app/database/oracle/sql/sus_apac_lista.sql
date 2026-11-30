SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,
       a.cd_apac,
       a.nr_apac,
       a.tp_apac,
       a.cd_tip_ate,
       a.cd_cid_principal,
       TRUNC(a.dt_inicial) AS dt_inicial,
       TRUNC(a.dt_final) AS dt_final,
       a.cd_remessa,
       CASE WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN 'S' ELSE 'N' END AS sem_cns,
       CASE WHEN p.nr_cpf IS NULL THEN 'S' ELSE 'N' END AS sem_cpf,
       COUNT(e.cd_eventos) AS qtd_eventos,
       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total
  FROM DBAMV.APAC a
  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = a.cd_fat_sia
  LEFT JOIN DBAMV.PACIENTE p ON p.cd_paciente = a.cd_paciente
  LEFT JOIN DBAMV.EVE_SIASUS e ON e.cd_apac = a.cd_apac AND e.cd_fat_sia = a.cd_fat_sia
 WHERE a.cd_multi_empresa = :cd_multi_empresa
   AND fs.dt_periodo_inicial >= :dt_inicio
   AND fs.dt_periodo_inicial < :dt_fim_exclusivo
 GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), a.cd_apac, a.nr_apac, a.tp_apac, a.cd_tip_ate, a.cd_cid_principal,
          TRUNC(a.dt_inicial), TRUNC(a.dt_final), a.cd_remessa,
          CASE WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN 'S' ELSE 'N' END,
          CASE WHEN p.nr_cpf IS NULL THEN 'S' ELSE 'N' END
 ORDER BY competencia DESC, valor_total DESC
