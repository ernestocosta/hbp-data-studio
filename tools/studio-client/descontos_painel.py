"""Painel de monitoramento de DESCONTOS em contas particulares (BP Data Studio).

Cria, no domínio Faturamento e em RASCUNHO:
  * fonte SQL somente leitura no Oracle (contas particulares 40/60 dos últimos 24 meses,
    uma linha por conta, sem nome/CPF de paciente);
  * indicadores documentados;
  * painel "Descontos em contas particulares".

Uso:  python descontos_painel.py            -> prévia (não grava nada)
      python descontos_painel.py --apply    -> cria rascunhos (reutiliza o que já existe)
Não publica, não aprova, não escreve no MV.
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio_client import Studio  # noqa: E402

APPLY = "--apply" in sys.argv
DOMINIO = "faturamento"
FONTE_SLUG = "fat-descontos-contas-particulares"
PAINEL_SLUG = "faturamento-descontos-particulares"

SQL = r"""
WITH amb AS (
  SELECT 'Ambulatorial' AS tipo_conta, ra.cd_reg_amb AS cd_conta, MAX(i.cd_atendimento) AS cd_atendimento,
         ra.cd_convenio, TRUNC(NVL(MAX(i.dt_fechamento), ra.dt_lancamento), 'MM') AS mes,
         MAX(i.nm_usuario_fechou) AS usuario, MAX(i.cd_setor) AS cd_setor,
         SUM(NVL(i.vl_total_conta, 0)) AS vl_liquido, SUM(NVL(i.vl_desconto_conta, 0)) AS vl_desconto
    FROM dbamv.reg_amb ra
    JOIN dbamv.itreg_amb i ON i.cd_reg_amb = ra.cd_reg_amb
   WHERE ra.cd_convenio IN (40, 60)
     AND ra.cd_multi_empresa = :cd_multi_empresa
     AND ra.dt_lancamento >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)
   GROUP BY ra.cd_reg_amb, ra.cd_convenio, ra.dt_lancamento
), fat AS (
  SELECT 'Internação' AS tipo_conta, rf.cd_reg_fat AS cd_conta, rf.cd_atendimento, rf.cd_convenio,
         TRUNC(NVL(rf.dt_fechamento, rf.dt_inicio), 'MM') AS mes, rf.nm_usuario_fechou AS usuario,
         CAST(NULL AS NUMBER) AS cd_setor, NVL(rf.vl_total_conta, 0) AS vl_liquido,
         NVL(rf.vl_desconto_conta, 0) AS vl_desconto
    FROM dbamv.reg_fat rf
   WHERE rf.cd_convenio IN (40, 60)
     AND rf.cd_multi_empresa = :cd_multi_empresa
     AND rf.dt_inicio >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -24)
), contas AS (SELECT * FROM amb UNION ALL SELECT * FROM fat)
SELECT c.mes,
       TO_CHAR(c.mes, 'YYYY-MM') AS ano_mes,
       c.tipo_conta,
       cv.nm_convenio AS convenio,
       NVL(c.usuario, '(sem usuário)') AS usuario,
       NVL(u.nm_usuario, NVL(c.usuario, '(sem usuário)')) AS nome_usuario,
       NVL(s.nm_setor, CASE WHEN c.tipo_conta = 'Internação' THEN 'Internação' ELSE '(sem setor)' END) AS setor,
       c.cd_atendimento,
       c.cd_conta,
       1 AS qtd_contas,
       CASE WHEN c.vl_desconto > 0 THEN 1 ELSE 0 END AS contas_com_desconto,
       ROUND(c.vl_liquido + c.vl_desconto, 2) AS vl_bruto,
       ROUND(c.vl_desconto, 2) AS vl_desconto,
       ROUND(c.vl_liquido, 2) AS vl_liquido,
       CASE
         WHEN c.vl_desconto <= 0 THEN '0. Sem desconto'
         WHEN c.vl_desconto / NULLIF(c.vl_liquido + c.vl_desconto, 0) <= 0.02 THEN '1. Até 2% (arredondamento)'
         WHEN c.vl_desconto / NULLIF(c.vl_liquido + c.vl_desconto, 0) <= 0.10 THEN '2. 2% a 10%'
         WHEN c.vl_desconto / NULLIF(c.vl_liquido + c.vl_desconto, 0) <= 0.20 THEN '3. 10% a 20%'
         WHEN c.vl_desconto / NULLIF(c.vl_liquido + c.vl_desconto, 0) <= 0.50 THEN '4. 20% a 50%'
         ELSE '5. Acima de 50%'
       END AS faixa_desconto
  FROM contas c
  LEFT JOIN dbamv.convenio cv ON cv.cd_convenio = c.cd_convenio
  LEFT JOIN dbasgu.usuarios u ON u.cd_usuario = c.usuario
  LEFT JOIN dbamv.setor s ON s.cd_setor = c.cd_setor
"""

# key, label, tipo, data_type, semantic_type, default_aggregation, format
CAMPOS = [
    ("mes", "Mês (fechamento)", "data", "date", "dimension", None, "month"),
    ("ano_mes", "Competência", "texto", "string", "dimension", None, None),
    ("tipo_conta", "Tipo de conta", "texto", "string", "dimension", None, None),
    ("convenio", "Convênio", "texto", "string", "dimension", None, None),
    ("usuario", "Usuário (login)", "texto", "string", "dimension", None, None),
    ("nome_usuario", "Usuário que fechou a conta", "texto", "string", "dimension", None, None),
    ("setor", "Setor", "texto", "string", "dimension", None, None),
    ("cd_atendimento", "Atendimento", "inteiro", "integer", "dimension", None, "integer"),
    ("cd_conta", "Conta", "inteiro", "integer", "dimension", None, "integer"),
    ("qtd_contas", "Contas particulares", "inteiro", "integer", "measure", "sum", "integer"),
    ("contas_com_desconto", "Contas com desconto", "inteiro", "integer", "measure", "sum", "integer"),
    ("vl_bruto", "Valor bruto", "moeda", "number", "measure", "sum", "currency"),
    ("vl_desconto", "Desconto concedido", "moeda", "number", "measure", "sum", "currency"),
    ("vl_liquido", "Valor líquido", "moeda", "number", "measure", "sum", "currency"),
    ("faixa_desconto", "Faixa de desconto", "texto", "string", "dimension", None, None),
]

DONO = "Faturamento / Presidência"
LIM = ("O MV não grava quem digitou o desconto; 'usuário' é quem FECHOU a conta (aproximação). "
       "Base: contas particulares (convênios 40 e 60), últimos 24 meses, mês do fechamento. "
       "Valor bruto = líquido + desconto. Faixa 'até 2%' costuma ser arredondamento.")


def kpi(campo, label, agg="sum"):
    return {"dimensions": [], "metric": {"field": campo, "aggregation": agg, "alias": campo, "label": label}}


def por(dims, campo, label, sort=None, direction="asc", limit=None):
    d = {"dimensions": dims, "metric": {"field": campo, "aggregation": "sum", "alias": campo, "label": label}}
    if sort:
        d["sort"] = {"field": sort, "direction": direction}
    if limit:
        d["limit"] = limit
    return d


def com_filtro(defn, campo, valor):
    defn = dict(defn)
    defn["filters"] = [{"field": campo, "operator": "ne", "value": valor}]
    return defn


# slug, nome, definition, visualization, objetivo, formula
INDICADORES = [
    ("fat-desc-valor-total", "Descontos — valor concedido", kpi("vl_desconto", "Desconto concedido"),
     {"type": "kpi", "title": "Desconto concedido", "format": "currency"},
     "Medir quanto foi concedido de desconto em contas particulares.", "Soma de vl_desconto."),
    ("fat-desc-contas-com-desconto", "Descontos — contas com desconto", kpi("contas_com_desconto", "Contas com desconto"),
     {"type": "kpi", "title": "Contas com desconto", "format": "integer"},
     "Quantidade de contas particulares que receberam desconto.", "Soma de contas_com_desconto."),
    ("fat-desc-contas-particulares", "Descontos — contas particulares (base)", kpi("qtd_contas", "Contas particulares"),
     {"type": "kpi", "title": "Contas particulares", "format": "integer"},
     "Base de contas particulares para comparar com as que tiveram desconto.", "Soma de qtd_contas."),
    ("fat-desc-valor-bruto", "Descontos — faturamento particular bruto", kpi("vl_bruto", "Valor bruto"),
     {"type": "kpi", "title": "Faturamento particular (bruto)", "format": "currency"},
     "Dimensionar o desconto frente ao faturamento particular.", "Soma de vl_bruto (líquido + desconto)."),
    ("fat-desc-mensal", "Descontos — valor por mês e tipo de conta",
     por(["ano_mes", "tipo_conta"], "vl_desconto", "Desconto concedido", sort="ano_mes"),
     {"type": "bar", "title": "Desconto por mês (internação × ambulatorial)", "format": "currency"},
     "Acompanhar a evolução mensal dos descontos.", "Soma de vl_desconto por mês de fechamento e tipo de conta."),
    ("fat-desc-contas-mensal", "Descontos — contas com desconto por mês",
     por(["ano_mes", "tipo_conta"], "contas_com_desconto", "Contas com desconto", sort="ano_mes"),
     {"type": "line", "title": "Contas com desconto por mês", "format": "integer"},
     "Acompanhar a frequência de descontos.", "Soma de contas_com_desconto por mês."),
    ("fat-desc-por-usuario", "Descontos — valor por usuário que fechou a conta",
     por(["nome_usuario"], "vl_desconto", "Desconto concedido", sort="vl_desconto", direction="desc", limit=20),
     {"type": "hbar", "title": "Desconto por usuário (top 20)", "format": "currency"},
     "Identificar quem concentra os descontos.", "Soma de vl_desconto por usuário de fechamento."),
    ("fat-desc-por-setor", "Descontos — valor por setor",
     por(["setor"], "vl_desconto", "Desconto concedido", sort="vl_desconto", direction="desc", limit=15),
     {"type": "hbar", "title": "Desconto por setor", "format": "currency"},
     "Identificar setores com mais desconto.", "Soma de vl_desconto por setor do item (internação agrupada)."),
    ("fat-desc-por-faixa", "Descontos — distribuição por faixa percentual",
     com_filtro(por(["faixa_desconto"], "vl_desconto", "Desconto concedido", sort="faixa_desconto"), "faixa_desconto", "0. Sem desconto"),
     {"type": "bar", "title": "Desconto por faixa percentual", "format": "currency"},
     "Mostrar o tamanho dos descontos (arredondamento × descontos relevantes).", "Soma de vl_desconto por faixa (desconto/bruto)."),
    ("fat-desc-detalhe", "Descontos — contas com desconto (detalhe)",
     com_filtro({"dimensions": ["ano_mes", "tipo_conta", "setor", "nome_usuario", "cd_atendimento", "cd_conta", "faixa_desconto"],
                 "metric": {"field": "vl_desconto", "aggregation": "sum", "alias": "vl_desconto", "label": "Desconto"},
                 "sort": {"field": "vl_desconto", "direction": "desc"}, "limit": 500}, "faixa_desconto", "0. Sem desconto"),
     {"type": "table", "title": "Contas com desconto", "format": "currency"},
     "Permitir auditoria conta a conta (sem dados do paciente).", "Lista de contas com desconto, maior primeiro."),
]

TILES = [
    ("fat-desc-valor-total", "Desconto concedido", "kpi", "Resumo", 0, 0, 3, 3),
    ("fat-desc-contas-com-desconto", "Contas com desconto", "kpi", "Resumo", 3, 0, 3, 3),
    ("fat-desc-contas-particulares", "Contas particulares", "kpi", "Resumo", 6, 0, 3, 3),
    ("fat-desc-valor-bruto", "Faturamento particular (bruto)", "kpi", "Resumo", 9, 0, 3, 3),
    ("fat-desc-mensal", "Desconto por mês", "bar", "Resumo", 0, 3, 8, 5),
    ("fat-desc-por-faixa", "Desconto por faixa percentual", "bar", "Resumo", 8, 3, 4, 5),
    ("fat-desc-contas-mensal", "Contas com desconto por mês", "line", "Resumo", 0, 8, 12, 4),
    ("fat-desc-por-usuario", "Desconto por usuário (top 20)", "hbar", "Quem concede", 0, 0, 6, 7),
    ("fat-desc-por-setor", "Desconto por setor", "hbar", "Quem concede", 6, 0, 6, 7),
    ("fat-desc-detalhe", "Contas com desconto", "table", "Auditoria", 0, 0, 12, 9),
]


def main() -> None:
    s = Studio.entrar()
    dom = {d["slug"]: d["id"] for d in s.dominios()}
    if DOMINIO not in dom:
        raise SystemExit(f"Domínio {DOMINIO} indisponível para este login: {sorted(dom)}")

    # 1) fonte
    prev = s.previa_sql(SQL, {"cd_multi_empresa": 1}, limit=5)
    print(f"[fonte] prévia SQL ok: {prev.get('total_rows')} linhas, {len(prev.get('columns', []))} colunas")
    fontes = {d["slug"]: d for d in s.fontes()}
    if FONTE_SLUG in fontes:
        ds_id = fontes[FONTE_SLUG]["id"]
        print(f"[fonte] já existe id={ds_id}")
    else:
        campos = [dict(key=k, label=l, tipo=t, data_type=dt, semantic_type=st, default_aggregation=ag,
                       format=fm, sort_order=i) for i, (k, l, t, dt, st, ag, fm) in enumerate(CAMPOS)]
        r = s.criar_fonte_sql(FONTE_SLUG, "Descontos em contas particulares",
                              "Contas particulares (convênios 40 e 60) dos últimos 24 meses, uma linha por conta, "
                              "com valor bruto, desconto, líquido, faixa percentual, setor e usuário que fechou. "
                              "Sem dados identificadores do paciente.",
                              dom[DOMINIO], SQL.strip(), campos, apply=APPLY)
        ds_id = r.get("id")
        print(f"[fonte] {'CRIADA id=%s' % ds_id if APPLY else 'dry-run'}")
        if not APPLY:
            print("Prévia concluída. Rode com --apply para criar a fonte, os indicadores e o painel.")
            return

    # 2) indicadores
    ja = {i["slug"]: i["id"] for i in s.indicadores()}
    ids = {}
    for slug, nome, definition, viz, obj, formula in INDICADORES:
        if slug in ja:
            ids[slug] = ja[slug]
            print(f"[ind] {slug} já existe id={ja[slug]}")
            continue
        try:
            p = s.previa_indicador(ds_id, definition, limit=5)
            pv = f"prévia ok ({p.get('total_rows')} linhas)"
        except Exception as e:  # noqa: BLE001
            print(f"[ind] {slug} PRÉVIA FALHOU: {str(e)[:300]}")
            continue
        r = s.criar_indicador(slug, nome, ds_id, definition, viz, dom[DOMINIO], None, obj, formula,
                              DONO, "diaria", "interno", LIM, apply=APPLY)
        ids[slug] = r.get("id")
        print(f"[ind] {slug} {pv} -> id={r.get('id')} {r.get('status')}")

    # 3) painel
    paineis = {p["slug"]: p for p in s.paineis()}
    if PAINEL_SLUG in paineis:
        print(f"[painel] já existe id={paineis[PAINEL_SLUG]['id']}")
        return
    tiles = [dict(indicatorId=ids[sl], title=t, visualization=v, section=sec, x=x, y=y, w=w, h=h)
             for sl, t, v, sec, x, y, w, h in TILES if ids.get(sl)]
    r = s.criar_painel(PAINEL_SLUG, "Descontos em contas particulares",
                       "Monitoramento dos descontos concedidos em contas particulares: valor, frequência, faixa "
                       "percentual, setor, usuário e auditoria conta a conta. Rascunho para validação.",
                       dom[DOMINIO], tiles, apply=APPLY)
    print(f"[painel] id={r.get('id')} status={r.get('status')} cards={len(tiles)}")
    json.dump({"fonte": ds_id, "indicadores": ids, "painel": r.get("id")},
              open("_ids_descontos.json", "w"), indent=1)


if __name__ == "__main__":
    main()
