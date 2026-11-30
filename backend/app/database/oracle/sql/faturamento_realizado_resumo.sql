SELECT competencia,
       origem,
       cd_convenio,
       nm_convenio,
       eh_sus,
       SUM(valor_faturado) AS valor_faturado,
       SUM(qtd_contas) AS qtd_contas
  FROM (
        SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,
               'Internacao' AS origem,
               r.cd_convenio,
               c.nm_convenio,
               CASE WHEN c.tp_convenio IN ('H', 'A') THEN 'S' ELSE 'N' END AS eh_sus,
               SUM(NVL(r.vl_total_conta, 0)) AS valor_faturado,
               COUNT(*) AS qtd_contas
          FROM DBAMV.FATURA f
          JOIN DBAMV.REMESSA_FATURA rem
            ON rem.cd_fatura = f.cd_fatura
          JOIN DBAMV.REG_FAT r
            ON r.cd_remessa = rem.cd_remessa
          JOIN DBAMV.CONVENIO c
            ON c.cd_convenio = r.cd_convenio
         WHERE f.cd_multi_empresa = :cd_multi_empresa
           AND f.dt_competencia >= :dt_inicio
           AND f.dt_competencia < :dt_fim_exclusivo
           AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')
           AND NVL(r.sn_diagno, 'N') = 'N'
         GROUP BY TRUNC(f.dt_competencia, 'MM'), r.cd_convenio, c.nm_convenio, c.tp_convenio
        UNION ALL
        SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,
               'Ambulatorial' AS origem,
               r.cd_convenio,
               c.nm_convenio,
               CASE WHEN c.tp_convenio IN ('H', 'A') THEN 'S' ELSE 'N' END AS eh_sus,
               SUM(NVL(r.vl_total_conta, 0)) AS valor_faturado,
               COUNT(*) AS qtd_contas
          FROM DBAMV.FATURA f
          JOIN DBAMV.REMESSA_FATURA rem
            ON rem.cd_fatura = f.cd_fatura
          JOIN DBAMV.REG_AMB r
            ON r.cd_remessa = rem.cd_remessa
          JOIN DBAMV.CONVENIO c
            ON c.cd_convenio = r.cd_convenio
         WHERE f.cd_multi_empresa = :cd_multi_empresa
           AND f.dt_competencia >= :dt_inicio
           AND f.dt_competencia < :dt_fim_exclusivo
           AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')
           AND NVL(r.sn_diagno, 'N') = 'N'
         GROUP BY TRUNC(f.dt_competencia, 'MM'), r.cd_convenio, c.nm_convenio, c.tp_convenio
       )
 GROUP BY competencia, origem, cd_convenio, nm_convenio, eh_sus
 ORDER BY competencia, valor_faturado DESC
