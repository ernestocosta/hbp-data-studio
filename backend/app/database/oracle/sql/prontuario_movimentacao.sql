SELECT DISTINCT
       pd.CD_PROTOCOLO_DOC   AS cd_protocolo_doc,
       so.NM_SETOR           AS setor_origem,
       sd.NM_SETOR           AS setor_destino,
       pd.DT_ENVIO           AS dt_envio,
       pd.NM_USUARIO_ENVIO   AS nm_usuario_envio,
       ip.DT_RECEBIMENTO     AS dt_recebimento,
       ip.NM_USUARIO_RECEBIMENTO AS nm_usuario_recebimento,
       ip.DT_DEVOLUCAO       AS dt_devolucao,
       ip.NM_USUARIO_DEVOLUCAO   AS nm_usuario_devolucao
  FROM DBAMV.IT_PROTOCOLO_DOC ip
  JOIN DBAMV.PROTOCOLO_DOC pd ON pd.CD_PROTOCOLO_DOC = ip.CD_PROTOCOLO_DOC
  LEFT JOIN DBAMV.SETOR so ON so.CD_SETOR = pd.CD_SETOR
  LEFT JOIN DBAMV.SETOR sd ON sd.CD_SETOR = pd.CD_SETOR_DESTINO
 WHERE ip.CD_DOCUMENTO_PROT IN (3, 128)
   AND ip.CD_ATENDIMENTO = :cd_atendimento
 ORDER BY pd.DT_ENVIO
