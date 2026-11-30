SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,
       fs.ds_fat_sia,
       COUNT(*) AS qtd_criticas,
       COUNT(DISTINCT cs.cd_eventos) AS qtd_eventos_criticados,
       SUM(CASE WHEN UPPER(cs.ds_critica) LIKE '%CNS DO PRESTADO%' THEN 1 ELSE 0 END) AS cns_prestador,
       SUM(CASE WHEN UPPER(cs.ds_critica) LIKE '%CID INVALIDO%' THEN 1 ELSE 0 END) AS cid_invalido,
       SUM(CASE WHEN UPPER(cs.ds_critica) LIKE '%CBO%' THEN 1 ELSE 0 END) AS cbo_prestador,
       SUM(CASE WHEN UPPER(cs.ds_critica) NOT LIKE '%CNS%' AND UPPER(cs.ds_critica) NOT LIKE '%CID INVALIDO%'
                 AND UPPER(cs.ds_critica) NOT LIKE '%CBO%' THEN 1 ELSE 0 END) AS outras
  FROM DBAMV.CRITICA_SIA_BPA cs
  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = cs.cd_fat_sia
 WHERE fs.cd_multi_empresa = :cd_multi_empresa
   AND fs.dt_periodo_inicial >= :dt_inicio
   AND fs.dt_periodo_inicial < :dt_fim_exclusivo
 GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.ds_fat_sia
 ORDER BY competencia DESC
