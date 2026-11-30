SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,
       ca.tp_critica,
       SUBSTR(ca.ds_critica, 1, 120) AS ds_critica,
       COUNT(*) AS qtd_criticas,
       COUNT(DISTINCT ca.cd_reg_fat) AS qtd_contas
  FROM DBAMV.CRITICA_AIH ca
  JOIN DBAMV.REG_FAT r ON r.cd_reg_fat = ca.cd_reg_fat
  JOIN DBAMV.REMESSA_FATURA rem ON rem.cd_remessa = r.cd_remessa
  JOIN DBAMV.FATURA f ON f.cd_fatura = rem.cd_fatura
 WHERE f.cd_multi_empresa = :cd_multi_empresa
   AND f.dt_competencia >= :dt_inicio
   AND f.dt_competencia < :dt_fim_exclusivo
   AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')
 GROUP BY TRUNC(f.dt_competencia, 'MM'), ca.tp_critica, SUBSTR(ca.ds_critica, 1, 120)
 ORDER BY competencia DESC, qtd_criticas DESC
