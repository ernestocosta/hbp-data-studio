SELECT a.CD_ATENDIMENTO AS cd_atendimento,
       a.DT_ATENDIMENTO AS dt_atendimento,
       a.DT_ALTA        AS dt_alta,
       a.SN_INTERNADO   AS sn_internado,
       CASE
         WHEN a.SN_INTERNADO = 'S' THEN 'leito_atual'
         WHEN ultimo_movdoc.DT_ENVIO IS NOT NULL THEN 'movdoc'
         ELSE 'ala_de_alta_sem_protocolo'
       END AS origem_localizacao,
       CASE
         WHEN a.SN_INTERNADO = 'S' THEN ala.DS_UNID_INT
         WHEN ultimo_movdoc.DT_ENVIO IS NOT NULL THEN sd.NM_SETOR
         ELSE ala.DS_UNID_INT
       END AS ala_ou_setor,
       CASE
         WHEN a.SN_INTERNADO = 'S' OR ultimo_movdoc.DT_ENVIO IS NULL THEN l.DS_LEITO
       END AS leito,
       ultimo_movdoc.DT_ENVIO AS dt_ultima_movimentacao,
       TRUNC(SYSDATE - NVL(a.DT_ALTA, a.DT_ATENDIMENTO)) AS dias_sem_fatura
  FROM DBAMV.ATENDIME a
  LEFT JOIN DBAMV.LEITO l ON l.CD_LEITO = a.CD_LEITO
  LEFT JOIN DBAMV.UNID_INT ala ON ala.CD_UNID_INT = l.CD_UNID_INT
  LEFT JOIN (
    SELECT ip.CD_ATENDIMENTO, pd.CD_SETOR_DESTINO, pd.DT_ENVIO,
           ROW_NUMBER() OVER (PARTITION BY ip.CD_ATENDIMENTO ORDER BY pd.DT_ENVIO DESC) AS rn
      FROM DBAMV.IT_PROTOCOLO_DOC ip
      JOIN DBAMV.PROTOCOLO_DOC pd ON pd.CD_PROTOCOLO_DOC = ip.CD_PROTOCOLO_DOC
     WHERE ip.CD_DOCUMENTO_PROT IN (3, 128)
  ) ultimo_movdoc ON ultimo_movdoc.CD_ATENDIMENTO = a.CD_ATENDIMENTO AND ultimo_movdoc.rn = 1
  LEFT JOIN DBAMV.SETOR sd ON sd.CD_SETOR = ultimo_movdoc.CD_SETOR_DESTINO
 WHERE a.CD_MULTI_EMPRESA = :cd_multi_empresa
   AND a.TP_ATENDIMENTO = 'I'
   AND (a.SN_INTERNADO = 'S' OR a.DT_ALTA IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM DBAMV.REG_FAT r WHERE r.CD_ATENDIMENTO = a.CD_ATENDIMENTO)
   AND NVL(a.DT_ALTA, a.DT_ATENDIMENTO) >= :dt_inicio
 ORDER BY dias_sem_fatura DESC
