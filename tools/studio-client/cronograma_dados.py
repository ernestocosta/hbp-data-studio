# Cronograma de entrega de produção (foto do documento do Faturamento). Conferir com o Faturamento.
# (periodo, nome, [cd_convenio MV], aud_ini, aud_fim, fat_ini, fat_fim, observação)
P = {
 1: dict(aud=(10, 20), fat=(20, 30)),
 2: dict(aud=(None, 5), fat=(5, 10)),
 3: dict(aud=(None, 10), fat=(10, 20)),
 4: dict(aud=(None, 25), fat=(None, 25)),
}
LINHAS = [
 (1, "BRADESCO", [10, 59], None), (1, "MEDSERVICE", [16], None), (1, "EMBRATEL", [18, 55], None),
 (1, "SAÚDE CAIXA", [15], None), (1, "IASEP", [9], None),
 (1, "ASSEFAZ", [27], "Faturar até o dia 25"), (1, "CASF", [36], "Faturar até o dia 30"),
 (1, "CAPSESP", [20], "Faturar até o dia 30"), (1, "SULAMÉRICA", [3], None),
 (1, "FUNSAU", [17], "Faturar até o dia 30"), (1, "FUSEX", [41], "Faturar até o dia 30"),
 (1, "ASPARA", [4], None), (1, "E-VIDA", [82], None), (1, "CASEMBRAPA", [23], None),
 (1, "POSTAL SAÚDE", [52], None), (1, "CONAB", [22], None), (1, "GRUPO LIDER", [13], None),
 (1, "TRT", [48], None), (1, "JUSTIÇA FEDERAL", [45], None), (1, "PAS CAMILIANA DO SUL", [67], None),
 (1, "HOSPITAL NAVAL", [42], None),
 (2, "IASB", [11], None), (2, "AMAZÔNIA SAÚDE", [53], None), (2, "AMIL", [21, 66], None),
 (2, "GAMA SAÚDE", [44], None), (2, "HOSPITAL DA AERONÁUTICA", [51], None),
 (2, "BANCO CENTRAL", [43], None), (2, "VITALLIS", [None], "Sem convênio equivalente ativo no MV: conferir"),
 (3, "PETROBRAS", [35, 30], None), (3, "CASSI", [26], None), (3, "NOTREDAME", [14, 81], None),
 (3, "GOLDEN CROSS", [38], None), (3, "VALE", [25], None), (3, "TRE", [47], None),
 (3, "SUL DO PARÁ", [57], None), (3, "UNIMED", [8, 80, 65], "Volume alto: priorizar a entrega diária na auditoria"),
 (4, "SUS", [1, 2], "Entrega Ala → Faturamento até o dia 25"),
]
def sql():
    sel = []
    for per, nome, cds, obs in LINHAS:
        a, f = P[per]["aud"], P[per]["fat"]
        if nome == "ASSEFAZ":
            f = (f[0], 25)
        for cd in cds:
            n = lambda v: "NULL" if v is None else str(v)
            o = "NULL" if obs is None else "'" + obs.replace("'", "''") + "'"
            sel.append(f"SELECT {per} AS periodo_mes, '{nome}' AS nome_cronograma, {n(cd)} AS cd_convenio, "
                       f"{n(a[0])} AS aud_ini, {n(a[1])} AS aud_fim, {n(f[0])} AS fat_ini, {n(f[1])} AS fat_fim, "
                       f"CAST({o} AS VARCHAR2(200)) AS observacao FROM DUAL")
    crono = "\n  UNION ALL\n  ".join(sel)
    return f"""WITH crono AS (
  {crono}
), cal AS (
  SELECT EXTRACT(DAY FROM SYSDATE) AS hoje, EXTRACT(DAY FROM LAST_DAY(SYSDATE)) AS ultimo_dia,
         EXTRACT(DAY FROM LAST_DAY(ADD_MONTHS(SYSDATE, 1))) AS ultimo_dia_prox FROM DUAL
), base AS (
  SELECT c.periodo_mes, c.nome_cronograma, c.cd_convenio,
         NVL(v.nm_convenio, c.nome_cronograma) AS nm_convenio,
         CASE WHEN c.aud_ini IS NULL THEN 'Até dia ' || c.aud_fim ELSE 'Dia ' || c.aud_ini || ' a ' || c.aud_fim END AS prazo_auditoria,
         CASE WHEN c.fat_ini IS NULL THEN 'Até dia ' || c.fat_fim ELSE 'Dia ' || c.fat_ini || ' a ' || c.fat_fim END AS prazo_faturamento,
         c.observacao,
         LEAST(c.fat_fim, cal.ultimo_dia) AS dia_limite,
         TRUNC(SYSDATE, 'MM') + LEAST(c.fat_fim, cal.ultimo_dia) - 1 AS dt_limite_faturamento,
         LEAST(c.fat_fim, cal.ultimo_dia) - cal.hoje AS dias_para_limite,
         CASE WHEN cal.hoje > LEAST(c.fat_fim, cal.ultimo_dia) THEN 'Prazo encerrado'
              WHEN c.fat_ini IS NULL OR cal.hoje >= c.fat_ini THEN 'Em janela de faturamento'
              ELSE 'Aguardando janela' END AS situacao,
         TO_CHAR(ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -1), 'MM/YYYY') AS comp_em_fechamento,
         TO_CHAR(TRUNC(SYSDATE, 'MM'), 'MM/YYYY') AS comp_atual,
         TO_CHAR(ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1) + LEAST(c.fat_fim, cal.ultimo_dia_prox) - 1, 'DD/MM/YYYY') AS limite_competencia_atual,
         (ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1) + LEAST(c.fat_fim, cal.ultimo_dia_prox) - 1) - TRUNC(SYSDATE) AS dias_para_limite_atual,
         ROW_NUMBER() OVER (PARTITION BY c.nome_cronograma ORDER BY c.cd_convenio) AS rn
  FROM crono c CROSS JOIN cal LEFT JOIN dbamv.convenio v ON v.cd_convenio = c.cd_convenio
)
SELECT periodo_mes, nome_cronograma, cd_convenio, nm_convenio, prazo_auditoria, prazo_faturamento, observacao,
       dt_limite_faturamento, situacao, dias_para_limite,
       comp_em_fechamento, comp_atual, limite_competencia_atual, dias_para_limite_atual,
       CASE WHEN rn = 1 THEN 1 ELSE 0 END AS qtd_grupos,
       CASE WHEN rn = 1 AND situacao = 'Prazo encerrado' THEN 1 ELSE 0 END AS qtd_encerrados,
       CASE WHEN rn = 1 AND situacao = 'Em janela de faturamento' THEN 1 ELSE 0 END AS qtd_em_janela,
       CASE WHEN rn = 1 AND situacao = 'Aguardando janela' THEN 1 ELSE 0 END AS qtd_aguardando
FROM base"""
CAMPOS = [
 ("periodo_mes", "Período do mês", "inteiro", "integer", "dimension", None, "integer"),
 ("nome_cronograma", "Convênio (cronograma)", "texto", "string", "dimension", None, None),
 ("cd_convenio", "Código do convênio", "identificador", "string", "dimension", None, None),
 ("nm_convenio", "Convênio no MV", "texto", "string", "dimension", None, None),
 ("prazo_auditoria", "Entrega na auditoria", "texto", "string", "dimension", None, None),
 ("prazo_faturamento", "Janela de faturamento", "texto", "string", "dimension", None, None),
 ("observacao", "Observação", "texto", "string", "dimension", None, None),
 ("dt_limite_faturamento", "Data limite do faturamento", "data", "date", "dimension", None, "day"),
 ("situacao", "Situação (competência em fechamento)", "texto", "string", "dimension", None, None),
 ("dias_para_limite", "Dias para o limite (competência em fechamento)", "inteiro", "integer", "measure", "min", "integer"),
 ("comp_em_fechamento", "Competência em fechamento (mês anterior)", "texto", "string", "dimension", None, None),
 ("comp_atual", "Competência atual", "texto", "string", "dimension", None, None),
 ("limite_competencia_atual", "Limite da competência atual (mês seguinte)", "texto", "string", "dimension", None, None),
 ("dias_para_limite_atual", "Dias para o limite da competência atual", "inteiro", "integer", "measure", "min", "integer"),
 ("qtd_grupos", "Convênios no cronograma", "inteiro", "integer", "measure", "sum", "integer"),
 ("qtd_encerrados", "Prazo encerrado", "inteiro", "integer", "measure", "sum", "integer"),
 ("qtd_em_janela", "Em janela de faturamento", "inteiro", "integer", "measure", "sum", "integer"),
 ("qtd_aguardando", "Aguardando janela", "inteiro", "integer", "measure", "sum", "integer"),
]
