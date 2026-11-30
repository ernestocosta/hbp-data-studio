SELECT f.cd_fatura,
       f.ds_fatura,
       f.cd_convenio,
       c.nm_convenio,
       TRUNC(f.dt_competencia) AS competencia,
       f.sn_fechada,
       CASE WHEN f.dt_competencia > TRUNC(SYSDATE, 'MM') THEN 'FUTURA' ELSE 'ANTERIOR_2008' END AS problema,
       COUNT(r.cd_reg_fat) AS qtd_contas,
       NVL(SUM(r.vl_total_conta), 0) AS valor_total
  FROM DBAMV.FATURA f
  JOIN DBAMV.CONVENIO c ON c.cd_convenio = f.cd_convenio
  LEFT JOIN DBAMV.REMESSA_FATURA rem ON rem.cd_fatura = f.cd_fatura
  LEFT JOIN DBAMV.REG_FAT r ON r.cd_remessa = rem.cd_remessa
 WHERE f.cd_multi_empresa = :cd_multi_empresa
   AND (f.dt_competencia > TRUNC(SYSDATE, 'MM') OR f.dt_competencia < DATE '2008-01-01')
 GROUP BY f.cd_fatura, f.ds_fatura, f.cd_convenio, c.nm_convenio, TRUNC(f.dt_competencia), f.sn_fechada,
          CASE WHEN f.dt_competencia > TRUNC(SYSDATE, 'MM') THEN 'FUTURA' ELSE 'ANTERIOR_2008' END
 ORDER BY valor_total DESC, competencia
