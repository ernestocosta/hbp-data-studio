"""Cliente do BP Data Studio (API /api/v1) para uso assistido por IA.

Princípios (base do futuro MCP):
- Usa o token do próprio analista (STUDIO_TOKEN); nunca guarda senha nem token em arquivo.
- Tudo que cria nasce como rascunho (status "draft"); aprovar/publicar é humano.
- Escritas só acontecem com apply=True; sem isso devolve o que SERIA enviado (dry-run).
- SQL de fonte já existente não é alterado aqui: isso passa por submit/approve no Studio.

Variáveis de ambiente: STUDIO_URL (ex.: https://studio.exemplo.com.br), STUDIO_TOKEN.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any

API = "/api/v1"


class StudioErro(Exception):
    pass


class Studio:
    def __init__(self, url: str | None = None, token: str | None = None, timeout: int = 60):
        self.url = (url or os.environ.get("STUDIO_URL", "")).rstrip("/")
        self.token = token or os.environ.get("STUDIO_TOKEN", "")
        self.timeout = timeout
        if not self.url or not self.token:
            raise StudioErro("Defina STUDIO_URL e STUDIO_TOKEN no ambiente.")

    @classmethod
    def entrar(cls, arquivo: str | None = None) -> "Studio":
        """Login com STUDIO_USER/STUDIO_PASSWORD (+ STUDIO_MFA se houver 2º fator), vindos do
        ambiente ou de .studio.env ao lado deste arquivo. O token fica só em memória."""
        cfg = dict(os.environ)
        caminho = arquivo or os.path.join(os.path.dirname(os.path.abspath(__file__)), ".studio.env")
        if os.path.exists(caminho):
            for linha in open(caminho, encoding="utf-8"):
                if "=" in linha and not linha.lstrip().startswith("#"):
                    k, v = linha.strip().split("=", 1)
                    cfg.setdefault(k.strip(), v.strip().strip('"'))
        url = cfg.get("STUDIO_URL", "")
        if cfg.get("STUDIO_TOKEN"):
            return cls(url, cfg["STUDIO_TOKEN"])
        if not url or not cfg.get("STUDIO_USER") or not cfg.get("STUDIO_PASSWORD"):
            raise StudioErro("Configure o perfil local .studio.env do MCP com uma conta do BI; nao envie credenciais pelo chat.")
        tmp = cls.__new__(cls)
        tmp.url, tmp.token, tmp.timeout = url.rstrip("/"), "x", 60
        r = tmp._req("POST", "/auth/login", {"usuario": cfg.get("STUDIO_USER", ""), "senha": cfg.get("STUDIO_PASSWORD", "")})
        if r.get("mfa_token"):
            codigo = cfg.get("STUDIO_MFA")
            if not codigo:
                raise StudioErro("A conta tem MFA: informe STUDIO_MFA (código atual do app).")
            r = tmp._req("POST", "/auth/mfa/verify", {"mfa_token": r["mfa_token"], "code": codigo})
        return cls(url, r["access_token"])

    # -- transporte ---------------------------------------------------------
    def _req(self, method: str, path: str, body: Any = None, query: dict | None = None) -> Any:
        url = f"{self.url}{API}{path}"
        if query:
            from urllib.parse import urlencode
            url += "?" + urlencode({k: v for k, v in query.items() if v is not None})
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Authorization", f"Bearer {self.token}")
        req.add_header("Accept", "application/json")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            detalhe = e.read().decode("utf-8", "replace")[:1500]
            raise StudioErro(f"{method} {path} -> HTTP {e.code}: {detalhe}") from None
        except urllib.error.URLError as e:
            raise StudioErro(f"{method} {path}: {e.reason}") from None
        return json.loads(raw) if raw else None

    def _escrita(self, apply: bool, method: str, path: str, body: Any) -> Any:
        if not apply:
            return {"dry_run": True, "method": method, "path": f"{API}{path}", "body": body}
        return self._req(method, path, body)

    # -- leitura ------------------------------------------------------------
    def eu(self):
        return self._req("GET", "/auth/me")

    def dominios(self):
        return self._req("GET", "/studio/domains")

    def fontes(self):
        return self._req("GET", "/studio/catalog")["datasets"]

    def fonte(self, slug: str):
        return self._req("GET", f"/studio/catalog/{slug}")

    def indicadores(self):
        return self._req("GET", "/studio/indicators")

    def paineis(self):
        return self._req("GET", "/studio/dashboards")

    def pastas(self):
        return self._req("GET", "/paineis/pastas")

    def painel(self, dashboard_id: int):
        return self._req("GET", f"/studio/dashboards/{dashboard_id}")

    def previa_sql(self, sql_text: str, parameters: dict | None = None, limit: int = 20, connection_id: int | None = None):
        return self._req("POST", "/studio/catalog/sql-preview", {
            "sql_text": sql_text, "parameters": parameters or {}, "limit": limit,
            "connection_id": connection_id,
        })

    def previa_indicador(self, dataset_id: int, definition: dict, limit: int = 50, parameters: dict | None = None):
        return self._req("POST", "/studio/indicators/preview", {
            "dataset_id": dataset_id, "definition": definition, "limit": limit,
            "parameters": parameters or {},
        })

    # -- escrita (rascunho; apply=False => dry-run) -------------------------
    def criar_fonte_sql(self, slug, nome, descricao, domain_id, sql_text, campos, parametros=None, apply=False, connection_id=None):
        """campos: lista de dict {key,label,data_type,semantic_type,default_aggregation,format,tipo}."""
        corpo = {
            "slug": slug, "name": nome, "description": descricao, "domain_id": domain_id,
            "sql_text": sql_text, "source": "mv_oracle", "status": "active",
            "default_parameters": parametros if parametros is not None else {"cd_multi_empresa": 1}, "fields": campos,
        }
        if connection_id is not None:
            corpo["connection_id"] = connection_id
            if parametros is None:
                corpo["default_parameters"] = {}
        return self._escrita(apply, "POST", "/studio/catalog", corpo)

    def criar_indicador(self, slug, nome, dataset_id, definition, visualization, domain_id=None,
                        descricao=None, objetivo=None, formula=None, dono_negocio=None,
                        frequencia=None, classificacao="interno", limitacoes=None, apply=False):
        corpo = {
            "slug": slug, "name": nome, "description": descricao, "dataset_id": dataset_id,
            "domain_id": domain_id, "definition": definition, "visualization": visualization,
            "status": "draft", "objective": objetivo, "formula_description": formula,
            "business_owner": dono_negocio, "update_frequency": frequencia,
            "data_classification": classificacao, "known_limitations": limitacoes,
        }
        return self._escrita(apply, "POST", "/studio/indicators", corpo)

    def criar_painel(self, slug, nome, descricao, domain_id, tiles, filtros=None, pasta_id=None, apply=False):
        """tiles: lista de dict {indicatorId,title,visualization,section,x,y,w,h}.

        Os cards ficam em layout["items"] (é de lá que o painel publicado lê)."""
        itens = []
        for i, t in enumerate(tiles):
            itens.append({"id": t.get("id") or f"t{i + 1}", "order": i, **t})
        corpo = {
            "slug": slug, "name": nome, "description": descricao, "domain_id": domain_id,
            "status": "draft",
            "layout": {"columns": 12, "rowHeight": 80, "items": itens,
                       **({"pasta_id": pasta_id} if pasta_id else {})},
            "items": [], "filters": filtros or [],
        }
        return self._escrita(apply, "POST", "/studio/dashboards", corpo)

    def atualizar_layout_painel(self, dashboard_id, layout, apply=False):
        """Substitui o layout (items, metadados, pasta_id...) de um painel; o status não muda."""
        return self._escrita(apply, "PATCH", f"/studio/dashboards/{dashboard_id}", {"layout": layout})

    def criar_pasta(self, nome, domain_id=None, apply=False):
        return self._escrita(apply, "POST", "/paineis/pastas", {"nome": nome, "domain_id": domain_id})


def _cli(argv: list[str]) -> int:
    ajuda = "uso: studio_client.py eu|dominios|fontes|indicadores|paineis|pastas"
    if len(argv) < 2:
        print(ajuda)
        return 2
    s = Studio.entrar()
    cmd = argv[1]
    if cmd == "fontes":
        r = [{"id": d["id"], "slug": d["slug"], "dominio": d["domain_slug"], "status": d["status"],
              "sql": bool(d["sql_text"]), "campos": len(d["fields"])} for d in s.fontes()]
    elif cmd in ("eu", "dominios", "indicadores", "paineis", "pastas"):
        r = getattr(s, cmd)()
        if cmd == "indicadores":
            r = [{"id": i["id"], "slug": i["slug"], "status": i["status"], "dataset_id": i["dataset_id"]} for i in r]
        if cmd == "paineis":
            r = [{"id": p["id"], "slug": p["slug"], "status": p["status"]} for p in r]
    else:
        print(ajuda)
        return 2
    print(json.dumps(r, ensure_ascii=False, indent=2, default=str))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(_cli(sys.argv))
    except StudioErro as e:
        print(f"ERRO: {e}", file=sys.stderr)
        sys.exit(1)
