SELECT NVL(u.ds_unid_int, 'SEM UNIDADE') AS unidade,
       c.cd_convenio,
       c.nm_convenio,
       CASE WHEN c.tp_convenio IN ('H', 'A') THEN 'S' ELSE 'N' END AS eh_sus,
       COUNT(*) AS qtd_internados,
       ROUND(AVG(TRUNC(SYSDATE) - TRUNC(a.dt_atendimento)), 1) AS dias_medio,
       MAX(TRUNC(SYSDATE) - TRUNC(a.dt_atendimento)) AS dias_maximo,
       SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM DBAMV.REG_FAT r WHERE r.cd_atendimento = a.cd_atendimento)
                THEN 1 ELSE 0 END) AS qtd_sem_conta,
       NVL(SUM((SELECT SUM(r.vl_total_conta) FROM DBAMV.REG_FAT r WHERE r.cd_atendimento = a.cd_atendimento)), 0) AS valor_parcial_contas
  FROM DBAMV.ATENDIME a
  JOIN DBAMV.CONVENIO c ON c.cd_convenio = a.cd_convenio
  LEFT JOIN DBAMV.LEITO l ON l.cd_leito = a.cd_leito
  LEFT JOIN DBAMV.UNID_INT u ON u.cd_unid_int = l.cd_unid_int
 WHERE a.cd_multi_empresa = :cd_multi_empresa
   AND a.tp_atendimento = 'I'
   AND a.sn_internado = 'S'
 GROUP BY NVL(u.ds_unid_int, 'SEM UNIDADE'), c.cd_convenio, c.nm_convenio,
          CASE WHEN c.tp_convenio IN ('H', 'A') THEN 'S' ELSE 'N' END
 ORDER BY qtd_internados DESC
