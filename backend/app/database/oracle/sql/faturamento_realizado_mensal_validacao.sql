SELECT competencia,
       SUM(valor_faturado) AS valor_faturado,
       SUM(qtd_itens) AS qtd_itens
  FROM (
        SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,
               SUM(NVL(i.vl_total_conta, 0)) AS valor_faturado,
               COUNT(*) AS qtd_itens
          FROM DBAMV.FATURA f
          JOIN DBAMV.REMESSA_FATURA rem
            ON rem.cd_fatura = f.cd_fatura
          JOIN DBAMV.REG_FAT r
            ON r.cd_remessa = rem.cd_remessa
          JOIN DBAMV.ITREG_FAT i
            ON i.cd_reg_fat = r.cd_reg_fat
          JOIN DBAMV.CONVENIO c
            ON c.cd_convenio = r.cd_convenio
         WHERE f.cd_multi_empresa = :cd_multi_empresa
           AND f.dt_competencia >= :dt_inicio
           AND f.dt_competencia < :dt_fim_exclusivo
           AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')
           AND NVL(r.sn_diagno, 'N') = 'N'
           AND NVL(i.sn_pertence_pacote, 'N') = 'N'
           AND NVL(i.tp_pagamento, 'X') <> 'C'
         GROUP BY TRUNC(f.dt_competencia, 'MM')
        UNION ALL
        SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,
               SUM(NVL(i.vl_total_conta, 0)) AS valor_faturado,
               COUNT(*) AS qtd_itens
          FROM DBAMV.FATURA f
          JOIN DBAMV.REMESSA_FATURA rem
            ON rem.cd_fatura = f.cd_fatura
          JOIN DBAMV.REG_AMB r
            ON r.cd_remessa = rem.cd_remessa
          JOIN DBAMV.ITREG_AMB i
            ON i.cd_reg_amb = r.cd_reg_amb
          JOIN DBAMV.CONVENIO c
            ON c.cd_convenio = r.cd_convenio
         WHERE f.cd_multi_empresa = :cd_multi_empresa
           AND f.dt_competencia >= :dt_inicio
           AND f.dt_competencia < :dt_fim_exclusivo
           AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')
           AND NVL(r.sn_diagno, 'N') = 'N'
           AND NVL(i.sn_pertence_pacote, 'N') = 'N'
           AND NVL(i.tp_pagamento, 'X') <> 'C'
         GROUP BY TRUNC(f.dt_competencia, 'MM')
       )
 GROUP BY competencia
 ORDER BY competencia
