SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,
       fs.tipo_fatura,
       fs.cd_fat_sia,
       fs.ds_fat_sia,
       fs.lg_situacao,
       COUNT(*) AS qtd_eventos,
       NVL(SUM(e.qt_lancada), 0) AS qtd_procedimentos,
       NVL(SUM(e.vl_servico_ambulatorial), 0) AS valor_sa,
       NVL(SUM(e.vl_servico_profissional), 0) AS valor_sp,
       NVL(SUM(e.vl_servico_anestesia), 0) AS valor_anestesia,
       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total,
       COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,
       SUM(CASE WHEN e.cd_motivo_glosa IS NOT NULL THEN 1 ELSE 0 END) AS qtd_eventos_glosados
  FROM DBAMV.EVE_SIASUS e
  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia
 WHERE e.cd_multi_empresa = :cd_multi_empresa
   AND fs.dt_periodo_inicial >= :dt_inicio
   AND fs.dt_periodo_inicial < :dt_fim_exclusivo
 GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.tipo_fatura, fs.cd_fat_sia, fs.ds_fat_sia, fs.lg_situacao
 ORDER BY competencia DESC, fs.tipo_fatura
