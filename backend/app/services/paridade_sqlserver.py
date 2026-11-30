"""Auditoria somente leitura: python -m app.services.paridade_sqlserver --painel 78.

Executar no runner com a imagem do MR e o .env do servidor. Não imprime linhas,
filtros nem dados pessoais: somente IDs, igualdade exata e métricas do processo.
"""

import argparse
import json
import time
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

from app.api.routes import public
from app.database.postgres.session import SessionLocal
from app.models import access, platform  # noqa: F401
from app.models.indicator import Dashboard
from app.schemas.indicator import ConsultaPainelRequest
from app.services import cache_consultas as cache
from app.services import fontes_externas as fe
from app.services.sqlserver_agregado import modo


def _tile_seguro(db, ctx, item, **opcoes):
    try:
        return public._montar_tile(db, ctx, item, **opcoes)
    except PermissionError as exc:
        return SimpleNamespace(
            id=str(item.get("id") or item.get("indicatorId")),
            preview=None,
            preview_error=str(exc),
        )


def _congelar(valor):
    if isinstance(valor, dict):
        return tuple((k, _congelar(v)) for k, v in sorted(valor.items()))
    if isinstance(valor, list):
        return tuple(_congelar(v) for v in valor)
    return valor


def _linhas_iguais(a, b):
    # Multiconjunto: igualdade exata de números/valores e duplicatas, sem tolerância.
    return Counter(_congelar(r) for r in a) == Counter(_congelar(r) for r in b)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--painel", type=int, default=78)
    parser.add_argument(
        "--consulta",
        help="JSON local com escolhas/extras/cruzado iguais para ambos os caminhos",
    )
    args = parser.parse_args()
    consulta = (
        ConsultaPainelRequest.model_validate_json(
            Path(args.consulta).read_text(encoding="utf-8")
        )
        if args.consulta
        else ConsultaPainelRequest()
    )
    relatorio = {
        "painel": args.painel,
        "diagnosticos": [],
        "visuais": [],
        "medicoes": {},
    }
    with SessionLocal() as db:
        painel = db.get(Dashboard, args.painel)
        if painel is None:
            raise SystemExit("Painel não encontrado.")
        ctx = public._contexto_do_painel(db, painel, None, consulta)
        relatorio["formulas_catalogo"] = {
            c.key: c.formula
            for fonte in ctx.fontes.values()
            for c in fonte.fields
            if c.formula
        }
        for connection_id in sorted(
            {s.connection_id for s in ctx.fontes.values() if s.connection_id}
        ):
            conector, _, opcoes = fe._conector_e_opcoes(connection_id)
            if conector.cfg.db_type == "sqlserver":
                maximo, timeout = fe.limites_da_conexao(opcoes)
                from app.services import conexoes_dados as cd

                with (
                    cache.limitador(f"conexao:{connection_id}", maximo).vaga(timeout),
                    cd.timeout_da_consulta(timeout),
                ):
                    relatorio["diagnosticos"].append(
                        {"conexao_id": connection_id, **conector.diagnostico_leitura()}
                    )
        saidas = {}
        for caminho in ("python", "sqlserver"):
            cache.limpar()  # só os caches DESTE processo de auditoria, nunca os da API.
            saidas[caminho] = {}
            for rodada in ("frio", "quente"):
                inicio = time.perf_counter()
                with modo(caminho):
                    for item in ctx.items:
                        tile = _tile_seguro(
                            db,
                            ctx,
                            item,
                            permitir_sensivel=True,
                            permitir_rascunho=True,
                            mensagem_indisponivel="indisponivel",
                            com_dados=True,
                            perfil=f"auditoria:{caminho}",
                        )
                        if rodada == "frio":
                            p = tile.preview
                            saidas[caminho][tile.id] = {
                                "erro": tile.preview_error,
                                "rows": p.rows if p else None,
                                "total": p.total if p else None,
                                "total_rows": p.total_rows if p else None,
                            }
                relatorio["medicoes"][f"{caminho}_{rodada}"] = {
                    "tempo_execucao_visuais_s": round(time.perf_counter() - inicio, 3),
                    "cache_processo_auditoria": cache.estatisticas(eventos=0),
                }
        for tile_id, atual in saidas["python"].items():
            novo = saidas["sqlserver"].get(tile_id)
            igual = (
                novo is not None
                and not atual["erro"]
                and not novo["erro"]
                and atual["total"] == novo["total"]
                and atual["total_rows"] == novo["total_rows"]
                and _linhas_iguais(atual["rows"], novo["rows"])
                and atual['rows'] == novo['rows']
            )
            relatorio["visuais"].append(
                {
                    "visual_id": tile_id,
                    "igual_exatamente": bool(igual),
                    "linhas_python": atual["total_rows"],
                    "linhas_sqlserver": novo["total_rows"] if novo else None,
                    "erro_python": atual["erro"],
                    "erro_sqlserver": novo["erro"] if novo else "ausente",
                    "ordem_igual": novo is not None
                    and not novo["erro"]
                    and atual["rows"] == novo["rows"],
                    "mesmas_linhas_sem_ordem": (
                        not atual["erro"]
                        and novo is not None
                        and not novo["erro"]
                        and _linhas_iguais(atual["rows"], novo["rows"])
                    ),
                    "mesmo_total": novo is not None
                    and not novo["erro"]
                    and atual["total"] == novo["total"],
                }
            )
    print(json.dumps(relatorio, ensure_ascii=False, indent=2, default=str))
    print("\n| Visual | Linhas Python | Linhas SQL Server | Paridade exata |")
    print("|---|---:|---:|---|")
    for r in relatorio["visuais"]:
        print(
            f"| {r['visual_id']} | {r['linhas_python']} | {r['linhas_sqlserver']} | {'OK' if r['igual_exatamente'] else 'FALHOU'} |"
        )
    if not relatorio["visuais"] or not all(
        r["igual_exatamente"] for r in relatorio["visuais"]
    ):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
