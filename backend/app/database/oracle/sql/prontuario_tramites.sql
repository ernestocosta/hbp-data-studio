SELECT cd_atendimento, setor_atual, dt_envio, dt_recebimento, dias_parado
  FROM (
    SELECT ip.CD_ATENDIMENTO AS cd_atendimento,
           sd.NM_SETOR       AS setor_atual,
           pd.DT_ENVIO       AS dt_envio,
           ip.DT_RECEBIMENTO AS dt_recebimento,
           TRUNC(SYSDATE - pd.DT_ENVIO) AS dias_parado,
           ROW_NUMBER() OVER (PARTITION BY ip.CD_ATENDIMENTO ORDER BY pd.DT_ENVIO DESC) AS rn
      FROM DBAMV.IT_PROTOCOLO_DOC ip
      JOIN DBAMV.PROTOCOLO_DOC pd ON pd.CD_PROTOCOLO_DOC = ip.CD_PROTOCOLO_DOC
      JOIN DBAMV.SETOR sd ON sd.CD_SETOR = pd.CD_SETOR_DESTINO
     WHERE ip.CD_DOCUMENTO_PROT IN (3, 128)
       AND sd.CD_MULTI_EMPRESA = :cd_multi_empresa
       -- Sem CD_ATENDIMENTO não dá pra abrir o histórico do prontuário (a tela
       -- de trâmites usa esse campo como chave pra isso) — e sem ele o registro
       -- quebrava a consulta inteira (500) pra todo mundo, não só a linha ruim.
       AND ip.CD_ATENDIMENTO IS NOT NULL
  )
 WHERE rn = 1
   -- Setores tratados como destino final esperado (arquivo/faturamento) — não
   -- entram no indicador de "parado". Ver docs/MAPEAMENTO-PRONTUARIO.md: a
   -- imensa maioria das ~440 mil movimentações históricas termina aqui sem
   -- gerar novo protocolo, o que não significa fila de trabalho real.
   AND setor_atual NOT IN ('ARQUIVOTECA', 'SECRETARIA DO FATURAMENTO', 'DEPARTAMENTO DE FATURAMENTO')
 ORDER BY dias_parado DESC
