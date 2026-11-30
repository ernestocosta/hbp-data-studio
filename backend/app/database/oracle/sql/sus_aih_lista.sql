SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,
       r.nr_guia AS nr_aih,
       r.cd_reg_fat,
       r.cd_atendimento,
       c.nm_convenio,
       r.cd_procedimento_realizado AS cd_procedimento,
       r.cd_cid_principal,
       TRUNC(r.dt_inicio) AS dt_internacao,
       TRUNC(r.dt_fechamento) AS dt_fechamento,
       r.vl_total_conta,
       rem.cd_remessa,
       CASE WHEN r.cd_reg_fat_glosa IS NOT NULL THEN 'S' ELSE 'N' END AS sn_glosa,
       (SELECT COUNT(*) FROM DBAMV.CRITICA_AIH ca WHERE ca.cd_reg_fat = r.cd_reg_fat) AS qtd_criticas
  FROM DBAMV.FATURA f
  JOIN DBAMV.REMESSA_FATURA rem ON rem.cd_fatura = f.cd_fatura
  JOIN DBAMV.REG_FAT r ON r.cd_remessa = rem.cd_remessa
  JOIN DBAMV.CONVENIO c ON c.cd_convenio = r.cd_convenio
 WHERE f.cd_multi_empresa = :cd_multi_empresa
   AND f.dt_competencia >= :dt_inicio
   AND f.dt_competencia < :dt_fim_exclusivo
   AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')
   AND c.tp_convenio = 'H'
 ORDER BY competencia DESC, r.vl_total_conta DESC
