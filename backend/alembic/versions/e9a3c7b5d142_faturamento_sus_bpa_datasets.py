"""fontes SQL de BPA, SUS (AIH, APAC, OCI, SESPA), internados e auditoria de competências

Revision ID: e9a3c7b5d142
Revises: e4a7c2b9d1f6
Create Date: 2026-10-24 12:00:00.000000

Cria, no domínio Faturamento, as fontes SQL (SQL Lab) validadas no Oracle de produção em
19-24/10/2026 e registra a criação no log de mudanças. O texto do SQL é uma fotografia
imutável (gerada de backend/app/database/oracle/sql). Só SELECT; bind único cd_multi_empresa;
janela móvel de 24 meses no lugar dos binds de período (o Studio filtra por período no painel).
Também acrescenta o campo eh_sus à fonte faturamento-realizado-resumo.
"""
import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e9a3c7b5d142"
down_revision: str | None = "e4a7c2b9d1f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (slug, nome, descrição, sql, campos[(key, label, tipo, data_type, semantic_type, agregação, formato)])
DATASETS = [
    (
        "faturamento-qualidade-competencias",
        "Auditoria de competências de faturas",
        "Faturas com competência futura ou anterior a 2008, com contas e valor. Alimenta o alerta de qualidade de dados.",
        "SELECT f.cd_fatura,\n       f.ds_fatura,\n       f.cd_convenio,\n       c.nm_convenio,\n       TRUNC(f.dt_competencia) AS competencia,\n       f.sn_fechada,\n       CASE WHEN f.dt_competencia > TRUNC(SYSDATE, 'MM') THEN 'FUTURA' ELSE 'ANTERIOR_2008' END AS problema,\n       COUNT(r.cd_reg_fat) AS qtd_contas,\n       NVL(SUM(r.vl_total_conta), 0) AS valor_total\n  FROM DBAMV.FATURA f\n  JOIN DBAMV.CONVENIO c ON c.cd_convenio = f.cd_convenio\n  LEFT JOIN DBAMV.REMESSA_FATURA rem ON rem.cd_fatura = f.cd_fatura\n  LEFT JOIN DBAMV.REG_FAT r ON r.cd_remessa = rem.cd_remessa\n WHERE f.cd_multi_empresa = :cd_multi_empresa\n   AND (f.dt_competencia > TRUNC(SYSDATE, 'MM') OR f.dt_competencia < DATE '2008-01-01')\n GROUP BY f.cd_fatura, f.ds_fatura, f.cd_convenio, c.nm_convenio, TRUNC(f.dt_competencia), f.sn_fechada,\n          CASE WHEN f.dt_competencia > TRUNC(SYSDATE, 'MM') THEN 'FUTURA' ELSE 'ANTERIOR_2008' END",
        [
            ('cd_fatura', 'Código da fatura', 'identificador', 'string', 'dimension', None, None),
            ('ds_fatura', 'Fatura', 'texto', 'string', 'dimension', None, None),
            ('cd_convenio', 'Código do convênio', 'identificador', 'string', 'dimension', None, None),
            ('nm_convenio', 'Convênio', 'texto', 'string', 'dimension', None, None),
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('sn_fechada', 'Fatura fechada', 'texto', 'string', 'dimension', None, None),
            ('problema', 'Problema', 'texto', 'string', 'dimension', None, None),
            ('qtd_contas', 'Quantidade de contas', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('valor_total', 'Valor total', 'moeda', 'number', 'measure', 'sum', 'currency'),
        ],
    ),
    (
        "bpa-resumo",
        "BPA/APAC/SISMAMA — resumo ambulatorial",
        "Eventos, procedimentos, pacientes e valores SA/SP/anestesia por competência e tipo de fatura SIA.",
        "SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,\n       fs.tipo_fatura,\n       fs.cd_fat_sia,\n       fs.ds_fat_sia,\n       fs.lg_situacao,\n       COUNT(*) AS qtd_eventos,\n       NVL(SUM(e.qt_lancada), 0) AS qtd_procedimentos,\n       NVL(SUM(e.vl_servico_ambulatorial), 0) AS valor_sa,\n       NVL(SUM(e.vl_servico_profissional), 0) AS valor_sp,\n       NVL(SUM(e.vl_servico_anestesia), 0) AS valor_anestesia,\n       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total,\n       COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,\n       SUM(CASE WHEN e.cd_motivo_glosa IS NOT NULL THEN 1 ELSE 0 END) AS qtd_eventos_glosados\n  FROM DBAMV.EVE_SIASUS e\n  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia\n WHERE e.cd_multi_empresa = :cd_multi_empresa\n   AND fs.dt_periodo_inicial >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND fs.dt_periodo_inicial < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.tipo_fatura, fs.cd_fat_sia, fs.ds_fat_sia, fs.lg_situacao",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('tipo_fatura', 'Tipo de fatura', 'texto', 'string', 'dimension', None, None),
            ('cd_fat_sia', 'Código da fatura SIA', 'identificador', 'string', 'dimension', None, None),
            ('ds_fat_sia', 'Fatura SIA', 'texto', 'string', 'dimension', None, None),
            ('lg_situacao', 'Situação', 'texto', 'string', 'dimension', None, None),
            ('qtd_eventos', 'Quantidade de eventos', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_procedimentos', 'Quantidade de procedimentos', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('valor_sa', 'Valor serviço ambulatorial', 'moeda', 'number', 'measure', 'sum', 'currency'),
            ('valor_sp', 'Valor serviço profissional', 'moeda', 'number', 'measure', 'sum', 'currency'),
            ('valor_anestesia', 'Valor anestesia', 'moeda', 'number', 'measure', 'sum', 'currency'),
            ('valor_total', 'Valor total', 'moeda', 'number', 'measure', 'sum', 'currency'),
            ('qtd_pacientes', 'Quantidade de pacientes', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_eventos_glosados', 'Eventos glosados', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
        ],
    ),
    (
        "bpa-qualidade-pacientes",
        "BPA — qualidade do cadastro (CNS/CPF)",
        "Pacientes atendidos sem CNS, sem CPF e sem ambos, por competência e tipo.",
        "SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,\n       fs.tipo_fatura,\n       COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,\n       COUNT(DISTINCT CASE WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN e.cd_paciente END) AS sem_cns,\n       COUNT(DISTINCT CASE WHEN p.nr_cpf IS NULL THEN e.cd_paciente END) AS sem_cpf,\n       COUNT(DISTINCT CASE WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL AND p.nr_cpf IS NULL THEN e.cd_paciente END) AS sem_cns_e_cpf\n  FROM DBAMV.EVE_SIASUS e\n  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia\n  JOIN DBAMV.PACIENTE p ON p.cd_paciente = e.cd_paciente\n WHERE e.cd_multi_empresa = :cd_multi_empresa\n   AND fs.dt_periodo_inicial >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND fs.dt_periodo_inicial < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.tipo_fatura",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('tipo_fatura', 'Tipo de fatura', 'texto', 'string', 'dimension', None, None),
            ('qtd_pacientes', 'Quantidade de pacientes', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('sem_cns', 'Sem CNS', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('sem_cpf', 'Sem CPF', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('sem_cns_e_cpf', 'Sem CNS e CPF', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
        ],
    ),
    (
        "bpa-pacientes-pendentes",
        "BPA — pacientes com pendência de cadastro",
        "Lista de correção: código do paciente (sem nome ou documento), pendência, eventos e valor. Dado restrito (LGPD): usar somente com indicador classificado como sensível.",
        "SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,\n       fs.tipo_fatura,\n       e.cd_paciente,\n       CASE\n         WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL AND p.nr_cpf IS NULL THEN 'SEM_CNS_E_CPF'\n         WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN 'SEM_CNS'\n         ELSE 'SEM_CPF'\n       END AS pendencia,\n       COUNT(*) AS qtd_eventos,\n       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total\n  FROM DBAMV.EVE_SIASUS e\n  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia\n  JOIN DBAMV.PACIENTE p ON p.cd_paciente = e.cd_paciente\n WHERE e.cd_multi_empresa = :cd_multi_empresa\n   AND fs.dt_periodo_inicial >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND fs.dt_periodo_inicial < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n   AND ((p.nr_cns IS NULL AND p.cd_cns IS NULL) OR p.nr_cpf IS NULL)\n GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.tipo_fatura, e.cd_paciente,\n          CASE\n            WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL AND p.nr_cpf IS NULL THEN 'SEM_CNS_E_CPF'\n            WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN 'SEM_CNS'\n            ELSE 'SEM_CPF'\n          END",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('tipo_fatura', 'Tipo de fatura', 'texto', 'string', 'dimension', None, None),
            ('cd_paciente', 'Código do paciente', 'identificador', 'string', 'dimension', None, None),
            ('pendencia', 'Pendência', 'texto', 'string', 'dimension', None, None),
            ('qtd_eventos', 'Quantidade de eventos', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('valor_total', 'Valor total', 'moeda', 'number', 'measure', 'sum', 'currency'),
        ],
    ),
    (
        "bpa-criticas",
        "BPA — críticas do SIA",
        "Críticas de validação do BPA por competência: CNS do prestador, CID inválido, CBO e outras.",
        "SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,\n       fs.ds_fat_sia,\n       COUNT(*) AS qtd_criticas,\n       COUNT(DISTINCT cs.cd_eventos) AS qtd_eventos_criticados,\n       SUM(CASE WHEN UPPER(cs.ds_critica) LIKE '%CNS DO PRESTADO%' THEN 1 ELSE 0 END) AS cns_prestador,\n       SUM(CASE WHEN UPPER(cs.ds_critica) LIKE '%CID INVALIDO%' THEN 1 ELSE 0 END) AS cid_invalido,\n       SUM(CASE WHEN UPPER(cs.ds_critica) LIKE '%CBO%' THEN 1 ELSE 0 END) AS cbo_prestador,\n       SUM(CASE WHEN UPPER(cs.ds_critica) NOT LIKE '%CNS%' AND UPPER(cs.ds_critica) NOT LIKE '%CID INVALIDO%'\n                 AND UPPER(cs.ds_critica) NOT LIKE '%CBO%' THEN 1 ELSE 0 END) AS outras\n  FROM DBAMV.CRITICA_SIA_BPA cs\n  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = cs.cd_fat_sia\n WHERE fs.cd_multi_empresa = :cd_multi_empresa\n   AND fs.dt_periodo_inicial >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND fs.dt_periodo_inicial < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.ds_fat_sia",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('ds_fat_sia', 'Fatura SIA', 'texto', 'string', 'dimension', None, None),
            ('qtd_criticas', 'Quantidade de críticas', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_eventos_criticados', 'Eventos criticados', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('cns_prestador', 'CNS do prestador', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('cid_invalido', 'CID inválido', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('cbo_prestador', 'CBO do prestador', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('outras', 'Outras críticas', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
        ],
    ),
    (
        "internacao-internados-resumo",
        "Internados atuais",
        "Pacientes internados agora por unidade e convênio: SUS, dias de internação, internações sem conta e valor parcial.",
        "SELECT NVL(u.ds_unid_int, 'SEM UNIDADE') AS unidade,\n       c.cd_convenio,\n       c.nm_convenio,\n       CASE WHEN c.tp_convenio IN ('H', 'A') THEN 'S' ELSE 'N' END AS eh_sus,\n       COUNT(*) AS qtd_internados,\n       ROUND(AVG(TRUNC(SYSDATE) - TRUNC(a.dt_atendimento)), 1) AS dias_medio,\n       MAX(TRUNC(SYSDATE) - TRUNC(a.dt_atendimento)) AS dias_maximo,\n       SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM DBAMV.REG_FAT r WHERE r.cd_atendimento = a.cd_atendimento)\n                THEN 1 ELSE 0 END) AS qtd_sem_conta,\n       NVL(SUM((SELECT SUM(r.vl_total_conta) FROM DBAMV.REG_FAT r WHERE r.cd_atendimento = a.cd_atendimento)), 0) AS valor_parcial_contas\n  FROM DBAMV.ATENDIME a\n  JOIN DBAMV.CONVENIO c ON c.cd_convenio = a.cd_convenio\n  LEFT JOIN DBAMV.LEITO l ON l.cd_leito = a.cd_leito\n  LEFT JOIN DBAMV.UNID_INT u ON u.cd_unid_int = l.cd_unid_int\n WHERE a.cd_multi_empresa = :cd_multi_empresa\n   AND a.tp_atendimento = 'I'\n   AND a.sn_internado = 'S'\n GROUP BY NVL(u.ds_unid_int, 'SEM UNIDADE'), c.cd_convenio, c.nm_convenio,\n          CASE WHEN c.tp_convenio IN ('H', 'A') THEN 'S' ELSE 'N' END",
        [
            ('unidade', 'Unidade', 'texto', 'string', 'dimension', None, None),
            ('cd_convenio', 'Código do convênio', 'identificador', 'string', 'dimension', None, None),
            ('nm_convenio', 'Convênio', 'texto', 'string', 'dimension', None, None),
            ('eh_sus', 'É SUS', 'texto', 'string', 'dimension', None, None),
            ('qtd_internados', 'Internados', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('dias_medio', 'Dias de internação (média)', 'decimal', 'number', 'measure', 'avg', None),
            ('dias_maximo', 'Dias de internação (máximo)', 'inteiro', 'integer', 'measure', 'max', 'integer'),
            ('qtd_sem_conta', 'Internações sem conta', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('valor_parcial_contas', 'Valor parcial das contas', 'moeda', 'number', 'measure', 'sum', 'currency'),
        ],
    ),
    (
        "sus-aih-lista",
        "SUS — AIH (listagem de contas)",
        "Contas de internação SUS faturadas: número da AIH (guia), procedimento, CID, valor, remessa, glosa e críticas.",
        "SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,\n       r.nr_guia AS nr_aih,\n       r.cd_reg_fat,\n       r.cd_atendimento,\n       c.nm_convenio,\n       r.cd_procedimento_realizado AS cd_procedimento,\n       r.cd_cid_principal,\n       TRUNC(r.dt_inicio) AS dt_internacao,\n       TRUNC(r.dt_fechamento) AS dt_fechamento,\n       r.vl_total_conta,\n       rem.cd_remessa,\n       CASE WHEN r.cd_reg_fat_glosa IS NOT NULL THEN 'S' ELSE 'N' END AS sn_glosa,\n       (SELECT COUNT(*) FROM DBAMV.CRITICA_AIH ca WHERE ca.cd_reg_fat = r.cd_reg_fat) AS qtd_criticas\n  FROM DBAMV.FATURA f\n  JOIN DBAMV.REMESSA_FATURA rem ON rem.cd_fatura = f.cd_fatura\n  JOIN DBAMV.REG_FAT r ON r.cd_remessa = rem.cd_remessa\n  JOIN DBAMV.CONVENIO c ON c.cd_convenio = r.cd_convenio\n WHERE f.cd_multi_empresa = :cd_multi_empresa\n   AND f.dt_competencia >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND f.dt_competencia < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n   AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')\n   AND c.tp_convenio = 'H'",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('nr_aih', 'Número da AIH', 'identificador', 'string', 'dimension', None, None),
            ('cd_reg_fat', 'Código da conta', 'identificador', 'string', 'dimension', None, None),
            ('cd_atendimento', 'Código do atendimento', 'identificador', 'string', 'dimension', None, None),
            ('nm_convenio', 'Convênio', 'texto', 'string', 'dimension', None, None),
            ('cd_procedimento', 'Procedimento', 'identificador', 'string', 'dimension', None, None),
            ('cd_cid_principal', 'CID principal', 'identificador', 'string', 'dimension', None, None),
            ('dt_internacao', 'Data da internação', 'data', 'date', 'dimension', None, None),
            ('dt_fechamento', 'Data do fechamento', 'data', 'date', 'dimension', None, None),
            ('vl_total_conta', 'Valor da conta', 'moeda', 'number', 'measure', 'sum', 'currency'),
            ('cd_remessa', 'Remessa', 'identificador', 'string', 'dimension', None, None),
            ('sn_glosa', 'Com glosa', 'texto', 'string', 'dimension', None, None),
            ('qtd_criticas', 'Quantidade de críticas', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
        ],
    ),
    (
        "sus-aih-criticas",
        "SUS — AIH críticas",
        "Críticas de AIH nas contas SUS por competência, tipo e texto.",
        "SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,\n       ca.tp_critica,\n       SUBSTR(ca.ds_critica, 1, 120) AS ds_critica,\n       COUNT(*) AS qtd_criticas,\n       COUNT(DISTINCT ca.cd_reg_fat) AS qtd_contas\n  FROM DBAMV.CRITICA_AIH ca\n  JOIN DBAMV.REG_FAT r ON r.cd_reg_fat = ca.cd_reg_fat\n  JOIN DBAMV.REMESSA_FATURA rem ON rem.cd_remessa = r.cd_remessa\n  JOIN DBAMV.FATURA f ON f.cd_fatura = rem.cd_fatura\n WHERE f.cd_multi_empresa = :cd_multi_empresa\n   AND f.dt_competencia >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND f.dt_competencia < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n   AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')\n GROUP BY TRUNC(f.dt_competencia, 'MM'), ca.tp_critica, SUBSTR(ca.ds_critica, 1, 120)",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('tp_critica', 'Tipo de crítica', 'texto', 'string', 'dimension', None, None),
            ('ds_critica', 'Crítica', 'texto', 'string', 'dimension', None, None),
            ('qtd_criticas', 'Quantidade de críticas', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_contas', 'Quantidade de contas', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
        ],
    ),
    (
        "sus-apac-lista",
        "SUS — APACs (listagem)",
        "APACs por competência SIA: tipo, CID, vigência, remessa, eventos, valor e pendência de CNS/CPF.",
        "SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,\n       a.cd_apac,\n       a.nr_apac,\n       a.tp_apac,\n       a.cd_tip_ate,\n       a.cd_cid_principal,\n       TRUNC(a.dt_inicial) AS dt_inicial,\n       TRUNC(a.dt_final) AS dt_final,\n       a.cd_remessa,\n       CASE WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN 'S' ELSE 'N' END AS sem_cns,\n       CASE WHEN p.nr_cpf IS NULL THEN 'S' ELSE 'N' END AS sem_cpf,\n       COUNT(e.cd_eventos) AS qtd_eventos,\n       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total\n  FROM DBAMV.APAC a\n  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = a.cd_fat_sia\n  LEFT JOIN DBAMV.PACIENTE p ON p.cd_paciente = a.cd_paciente\n  LEFT JOIN DBAMV.EVE_SIASUS e ON e.cd_apac = a.cd_apac AND e.cd_fat_sia = a.cd_fat_sia\n WHERE a.cd_multi_empresa = :cd_multi_empresa\n   AND fs.dt_periodo_inicial >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND fs.dt_periodo_inicial < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), a.cd_apac, a.nr_apac, a.tp_apac, a.cd_tip_ate, a.cd_cid_principal,\n          TRUNC(a.dt_inicial), TRUNC(a.dt_final), a.cd_remessa,\n          CASE WHEN p.nr_cns IS NULL AND p.cd_cns IS NULL THEN 'S' ELSE 'N' END,\n          CASE WHEN p.nr_cpf IS NULL THEN 'S' ELSE 'N' END",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('cd_apac', 'Código da APAC', 'identificador', 'string', 'dimension', None, None),
            ('nr_apac', 'Número da APAC', 'identificador', 'string', 'dimension', None, None),
            ('tp_apac', 'Tipo da APAC', 'texto', 'string', 'dimension', None, None),
            ('cd_tip_ate', 'Tipo de atendimento', 'identificador', 'string', 'dimension', None, None),
            ('cd_cid_principal', 'CID principal', 'identificador', 'string', 'dimension', None, None),
            ('dt_inicial', 'Início', 'data', 'date', 'dimension', None, None),
            ('dt_final', 'Fim', 'data', 'date', 'dimension', None, None),
            ('cd_remessa', 'Remessa', 'identificador', 'string', 'dimension', None, None),
            ('sem_cns', 'Sem CNS', 'texto', 'string', 'dimension', None, None),
            ('sem_cpf', 'Sem CPF', 'texto', 'string', 'dimension', None, None),
            ('qtd_eventos', 'Quantidade de eventos', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('valor_total', 'Valor total', 'moeda', 'number', 'measure', 'sum', 'currency'),
        ],
    ),
    (
        "sus-bpa-procedimentos",
        "SUS — BPA por procedimento",
        "BPA por competência, procedimento, CBO e origem de atendimento, com quantidades e valor.",
        "SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,\n       e.cd_procedimento,\n       e.cd_cbo_prestador,\n       o.ds_ori_ate AS origem_atendimento,\n       COUNT(*) AS qtd_eventos,\n       NVL(SUM(e.qt_lancada), 0) AS qtd_procedimentos,\n       COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,\n       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total\n  FROM DBAMV.EVE_SIASUS e\n  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia\n  LEFT JOIN DBAMV.ORI_ATE o ON o.cd_ori_ate = e.cd_ori_ate\n WHERE e.cd_multi_empresa = :cd_multi_empresa\n   AND fs.tipo_fatura = 'BPA'\n   AND fs.dt_periodo_inicial >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND fs.dt_periodo_inicial < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), e.cd_procedimento, e.cd_cbo_prestador, o.ds_ori_ate",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('cd_procedimento', 'Procedimento', 'identificador', 'string', 'dimension', None, None),
            ('cd_cbo_prestador', 'CBO do prestador', 'identificador', 'string', 'dimension', None, None),
            ('origem_atendimento', 'Origem de atendimento', 'texto', 'string', 'dimension', None, None),
            ('qtd_eventos', 'Quantidade de eventos', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_procedimentos', 'Quantidade de procedimentos', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_pacientes', 'Quantidade de pacientes', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('valor_total', 'Valor total', 'moeda', 'number', 'measure', 'sum', 'currency'),
        ],
    ),
    (
        "sus-oci-producao",
        "SUS — OCI (produção)",
        "Procedimentos do grupo 09 (Ofertas de Cuidados Integrados) por competência, tipo de fatura e procedimento.",
        "SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,\n       fs.tipo_fatura,\n       e.cd_procedimento,\n       COUNT(*) AS qtd_eventos,\n       NVL(SUM(e.qt_lancada), 0) AS qtd_procedimentos,\n       COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,\n       COUNT(DISTINCT e.cd_apac) AS qtd_apacs,\n       NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total\n  FROM DBAMV.EVE_SIASUS e\n  JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia\n WHERE e.cd_multi_empresa = :cd_multi_empresa\n   AND e.cd_procedimento LIKE '09%'\n   AND fs.dt_periodo_inicial >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n   AND fs.dt_periodo_inicial < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), fs.tipo_fatura, e.cd_procedimento",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('tipo_fatura', 'Tipo de fatura', 'texto', 'string', 'dimension', None, None),
            ('cd_procedimento', 'Procedimento', 'identificador', 'string', 'dimension', None, None),
            ('qtd_eventos', 'Quantidade de eventos', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_procedimentos', 'Quantidade de procedimentos', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_pacientes', 'Quantidade de pacientes', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_apacs', 'Quantidade de APACs', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('valor_total', 'Valor total', 'moeda', 'number', 'measure', 'sum', 'currency'),
        ],
    ),
    (
        "sus-sespa-producao",
        "SUS — SESPA (produção por origem)",
        "Produção SESPA identificada pela origem de atendimento (ORI_ATE) em BPA/APAC e contas de internação.",
        "SELECT competencia, fonte, cd_ori_ate, ds_ori_ate,\n       SUM(qtd_registros) AS qtd_registros,\n       SUM(qtd_pacientes) AS qtd_pacientes,\n       SUM(valor_total) AS valor_total\n  FROM (\n        SELECT TRUNC(fs.dt_periodo_inicial, 'MM') AS competencia,\n               'BPA/APAC' AS fonte,\n               o.cd_ori_ate,\n               o.ds_ori_ate,\n               COUNT(*) AS qtd_registros,\n               COUNT(DISTINCT e.cd_paciente) AS qtd_pacientes,\n               NVL(SUM(e.vl_total_ambulatorial), 0) AS valor_total\n          FROM DBAMV.EVE_SIASUS e\n          JOIN DBAMV.FAT_SIA fs ON fs.cd_fat_sia = e.cd_fat_sia\n          JOIN DBAMV.ORI_ATE o ON o.cd_ori_ate = e.cd_ori_ate\n         WHERE e.cd_multi_empresa = :cd_multi_empresa\n           AND UPPER(o.ds_ori_ate) LIKE '%SESPA%'\n           AND fs.dt_periodo_inicial >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n           AND fs.dt_periodo_inicial < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n         GROUP BY TRUNC(fs.dt_periodo_inicial, 'MM'), o.cd_ori_ate, o.ds_ori_ate\n        UNION ALL\n        SELECT TRUNC(f.dt_competencia, 'MM') AS competencia,\n               'Conta de internação' AS fonte,\n               o.cd_ori_ate,\n               o.ds_ori_ate,\n               COUNT(*) AS qtd_registros,\n               COUNT(DISTINCT a.cd_paciente) AS qtd_pacientes,\n               NVL(SUM(r.vl_total_conta), 0) AS valor_total\n          FROM DBAMV.FATURA f\n          JOIN DBAMV.REMESSA_FATURA rem ON rem.cd_fatura = f.cd_fatura\n          JOIN DBAMV.REG_FAT r ON r.cd_remessa = rem.cd_remessa\n          JOIN DBAMV.ATENDIME a ON a.cd_atendimento = r.cd_atendimento\n          JOIN DBAMV.ORI_ATE o ON o.cd_ori_ate = a.cd_ori_ate\n         WHERE f.cd_multi_empresa = :cd_multi_empresa\n           AND UPPER(o.ds_ori_ate) LIKE '%SESPA%'\n           AND f.dt_competencia >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)\n           AND f.dt_competencia < ADD_MONTHS(TRUNC(SYSDATE, 'MM'), 1)\n           AND f.dt_competencia <= TRUNC(SYSDATE, 'MM')\n         GROUP BY TRUNC(f.dt_competencia, 'MM'), o.cd_ori_ate, o.ds_ori_ate\n       )\n GROUP BY competencia, fonte, cd_ori_ate, ds_ori_ate",
        [
            ('competencia', 'Competência', 'data', 'date', 'dimension', None, 'month'),
            ('fonte', 'Fonte', 'texto', 'string', 'dimension', None, None),
            ('cd_ori_ate', 'Código da origem', 'identificador', 'string', 'dimension', None, None),
            ('ds_ori_ate', 'Origem', 'texto', 'string', 'dimension', None, None),
            ('qtd_registros', 'Registros', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('qtd_pacientes', 'Quantidade de pacientes', 'inteiro', 'integer', 'measure', 'sum', 'integer'),
            ('valor_total', 'Valor total', 'moeda', 'number', 'measure', 'sum', 'currency'),
        ],
    ),
]

INSERT_DATASET = (
    "INSERT INTO semantic_datasets "
    "(slug,name,description,domain_id,query_identifier,source,status,default_parameters,sql_text,created_by) "
    "SELECT :slug,:name,:description,id,:query_identifier,'mv_oracle','active',"
    "CAST(:parameters AS JSONB),:sql_text,'SYSTEM' FROM access_domains WHERE slug='faturamento' "
    "AND NOT EXISTS (SELECT 1 FROM semantic_datasets WHERE slug=:slug)"
)
INSERT_LOG = (
    "INSERT INTO semantic_dataset_change_log "
    "(dataset_id,changed_by,change_type,new_sql_text,justification) "
    "SELECT d.id,'SYSTEM','created',d.sql_text,:justification FROM semantic_datasets d "
    "WHERE d.slug=:slug AND NOT EXISTS "
    "(SELECT 1 FROM semantic_dataset_change_log l WHERE l.dataset_id=d.id)"
)
INSERT_FIELD = (
    "INSERT INTO semantic_dataset_fields "
    "(dataset_id,key,label,data_type,semantic_type,default_aggregation,format,tipo,"
    "is_filterable,is_visible,sort_order) "
    "SELECT id,:key,:label,:data_type,:semantic_type,:aggregation,:format,:tipo,true,true,:sort_order "
    "FROM semantic_datasets WHERE slug=:slug AND NOT EXISTS "
    "(SELECT 1 FROM semantic_dataset_fields f WHERE f.dataset_id=semantic_datasets.id AND f.key=:key)"
)
JUSTIFICATION = (
    "Criação inicial da fonte pela migration e9a3c7b5d142 (revisão de faturamento, 24/10/2026); "
    "SQL validado no Oracle de produção em modo somente leitura."
)


def upgrade() -> None:
    for slug, name, description, sql_text, fields in DATASETS:
        op.execute(
            sa.text(INSERT_DATASET).bindparams(
                slug=slug,
                name=name,
                description=description,
                query_identifier=f"sql:{slug}",
                parameters=json.dumps({"cd_multi_empresa": 1}),
                sql_text=sql_text,
            )
        )
        op.execute(sa.text(INSERT_LOG).bindparams(slug=slug, justification=JUSTIFICATION))
        for sort_order, (key, label, tipo, data_type, semantic_type, aggregation, format_) in enumerate(fields):
            op.execute(
                sa.text(INSERT_FIELD).bindparams(
                    slug=slug,
                    key=key,
                    label=label,
                    tipo=tipo,
                    data_type=data_type,
                    semantic_type=semantic_type,
                    aggregation=aggregation,
                    format=format_,
                    sort_order=sort_order,
                )
            )
    # Realizado agora inclui SUS: a consulta devolve eh_sus (S/N) para separar.
    op.execute(
        sa.text(INSERT_FIELD).bindparams(
            slug="faturamento-realizado-resumo",
            key="eh_sus",
            label="É SUS",
            tipo="texto",
            data_type="string",
            semantic_type="dimension",
            aggregation=None,
            format=None,
            sort_order=10,
        )
    )


def downgrade() -> None:
    op.execute(
        sa.text(
            "DELETE FROM semantic_dataset_fields WHERE key='eh_sus' AND dataset_id IN "
            "(SELECT id FROM semantic_datasets WHERE slug='faturamento-realizado-resumo')"
        )
    )
    for slug, *_ in DATASETS:
        op.execute(sa.text("DELETE FROM semantic_datasets WHERE slug=:slug").bindparams(slug=slug))
