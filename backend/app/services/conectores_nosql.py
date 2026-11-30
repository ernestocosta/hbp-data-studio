"""Conectores NoSQL, de busca, séries temporais e nuvem: MongoDB, Redis, Cassandra,
Neo4j, Elasticsearch, Apache Solr, InfluxDB e BigQuery.

Mapeamento para o navegador (schema › objeto › colunas):
- MongoDB: banco › coleção › campos (inferidos de até 200 documentos)
- Redis: db0… › chave › campos (hash) ou valor
- Cassandra: keyspace › tabela › colunas
- Neo4j: banco › rótulo de nó / tipo de relacionamento › propriedades
- Elasticsearch: "indices" › índice › campos do mapping
- Solr: "colecoes" › core/coleção › campos do schema
- InfluxDB: banco › measurement › tags/fields
- BigQuery: dataset › tabela › colunas
"""

from __future__ import annotations

import contextlib
import json
from collections import Counter
from typing import Any

from app.services.conexoes_dados import (
    TIMEOUT_CONEXAO_S,
    ConectorBase,
    ConexaoErro,
    coluna,
    limitar,
    mensagem_de_erro,
    objeto,
    serializar,
    timeout_consulta_s,
)

MAX_CHAVES_REDIS = 1000
AMOSTRA_INFERENCIA = 200


def _achatar(documento: Any, prefixo: str = "", saida: dict[str, Any] | None = None, nivel: int = 0) -> dict[str, Any]:
    """{"a": {"b": 1}} -> {"a.b": 1} (até 3 níveis; listas ficam como valor)."""
    saida = {} if saida is None else saida
    if not isinstance(documento, dict):
        saida[prefixo.rstrip(".") or "valor"] = documento
        return saida
    for chave, valor in documento.items():
        nome = f"{prefixo}{chave}"
        if isinstance(valor, dict) and valor and nivel < 2:
            _achatar(valor, nome + ".", saida, nivel + 1)
        else:
            saida[nome] = valor
    return saida


def _tipo_valor(valor: Any) -> str:
    if valor is None:
        return "null"
    if isinstance(valor, bool):
        return "boolean"
    if isinstance(valor, int):
        return "int"
    if isinstance(valor, float):
        return "double"
    if isinstance(valor, str):
        return "string"
    if isinstance(valor, list):
        return "array"
    if isinstance(valor, dict):
        return "object"
    return type(valor).__name__


def _inferir_colunas(documentos: list[dict[str, Any]], chave_primaria: str | None = None) -> list[dict[str, Any]]:
    """Campos na ordem em que aparecem; tipo mais frequente; anulável se faltar em algum."""
    ordem: list[str] = []
    tipos: dict[str, Counter] = {}
    presenca: Counter = Counter()
    for doc in documentos:
        plano = _achatar(doc)
        for chave, valor in plano.items():
            if chave not in tipos:
                ordem.append(chave)
                tipos[chave] = Counter()
            if valor is not None:
                tipos[chave][_tipo_valor(valor)] += 1
                presenca[chave] += 1
    total = len(documentos)
    if chave_primaria in ordem:
        ordem.remove(chave_primaria)
        ordem.insert(0, chave_primaria)
    return [
        coluna(
            chave,
            "/".join(t for t, _ in tipos[chave].most_common(2)) or "null",
            tipo_base=(tipos[chave].most_common(1)[0][0] if tipos[chave] else "null"),
            anulavel=presenca[chave] < total,
            chave_primaria=chave == chave_primaria,
            comentario=f"presente em {presenca[chave]}/{total} documentos" if total else None,
            posicao=i,
        )
        for i, chave in enumerate(ordem, start=1)
    ]


def _tabela_de_documentos(documentos: list[dict[str, Any]], colunas: list[str] | None = None) -> dict[str, Any]:
    planos = [_achatar(doc) for doc in documentos]
    if colunas is None:
        colunas = []
        for plano in planos:
            for chave in plano:
                if chave not in colunas:
                    colunas.append(chave)
        if "_id" in colunas:
            colunas.remove("_id")
            colunas.insert(0, "_id")
    return {"colunas": colunas, "linhas": [[serializar(p.get(c)) for c in colunas] for p in planos]}


# ----- MongoDB --------------------------------------------------------------

class ConectorMongo(ConectorBase):
    SISTEMA = frozenset({"admin", "local", "config"})

    @contextlib.contextmanager
    def _cliente(self):
        import pymongo

        cfg = self.cfg
        assert cfg is not None
        uri = str(cfg.opcao("uri") or "").strip()
        comuns = {
            "serverSelectionTimeoutMS": TIMEOUT_CONEXAO_S * 1000,
            "connectTimeoutMS": TIMEOUT_CONEXAO_S * 1000,
            "socketTimeoutMS": timeout_consulta_s() * 1000,
            "appname": "hbp-data-studio",
        }
        try:
            if uri:
                cliente = pymongo.MongoClient(uri, **comuns)
            else:
                extra: dict[str, Any] = {"tls": cfg.opcao_bool("tls")}
                if cfg.username:
                    extra.update(username=cfg.username, password=cfg.password, authSource=cfg.database or "admin")
                cliente = pymongo.MongoClient(host=cfg.host, port=int(cfg.port), **comuns, **extra)
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield cliente
        except ConexaoErro:
            raise
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        finally:
            cliente.close()

    def testar(self):
        with self._cliente() as cliente:
            info = cliente.server_info()
            return f"MongoDB {info.get('version', '')}"

    def schemas(self):
        with self._cliente() as cliente:
            return [{"nome": n, "sistema": n in self.SISTEMA} for n in sorted(cliente.list_database_names())]

    def objetos(self, schema):
        with self._cliente() as cliente:
            banco = cliente[schema]
            resultado = []
            for info in sorted(banco.list_collections(), key=lambda c: c["name"]):
                nome = info["name"]
                if info.get("type") == "view":
                    resultado.append(objeto(nome, "VIEW"))
                    continue
                total = None
                with contextlib.suppress(Exception):
                    total = banco[nome].estimated_document_count(maxTimeMS=2000)
                resultado.append(objeto(nome, "COLLECTION", total))
            return resultado

    def _documentos(self, schema: str, tabela: str, limite: int) -> list[dict[str, Any]]:
        with self._cliente() as cliente:
            cursor = cliente[schema][tabela].find({}, limit=limite, max_time_ms=timeout_consulta_s() * 1000)
            return list(cursor)

    def colunas(self, schema, tabela):
        return _inferir_colunas(self._documentos(schema, tabela, AMOSTRA_INFERENCIA), "_id")

    def amostra(self, schema, tabela, limite):
        return _tabela_de_documentos(self._documentos(schema, tabela, limitar(limite)))


# ----- Redis ----------------------------------------------------------------

class ConectorRedis(ConectorBase):
    @contextlib.contextmanager
    def _cliente(self, db: int = 0):
        import redis

        cfg = self.cfg
        assert cfg is not None
        cliente = redis.Redis(
            host=cfg.host, port=int(cfg.port), db=db, username=cfg.username or None, password=cfg.password or None,
            ssl=cfg.opcao_bool("tls"), socket_connect_timeout=TIMEOUT_CONEXAO_S,
            socket_timeout=timeout_consulta_s(), decode_responses=False,
        )
        try:
            yield cliente
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        finally:
            cliente.close()

    @staticmethod
    def _db(schema: str) -> int:
        try:
            return int(str(schema).removeprefix("db"))
        except ValueError as exc:
            raise ConexaoErro(f"Banco Redis inválido: {schema}") from exc

    @staticmethod
    def _texto(valor: Any) -> Any:
        if isinstance(valor, bytes):
            try:
                return valor.decode("utf-8")
            except UnicodeDecodeError:
                return f"<{len(valor)} bytes>"
        return valor

    def testar(self):
        with self._cliente() as cliente:
            info = cliente.info("server")
            return f"Redis {info.get('redis_version', '')}"

    def schemas(self):
        with self._cliente() as cliente:
            espaco = cliente.info("keyspace")
        nomes = sorted(espaco.keys(), key=lambda n: self._db(n)) or ["db0"]
        return [{"nome": n, "sistema": False} for n in nomes]

    def objetos(self, schema):
        with self._cliente(self._db(schema)) as cliente:
            chaves = []
            for chave in cliente.scan_iter(count=500):
                chaves.append(chave)
                if len(chaves) >= MAX_CHAVES_REDIS:
                    break
            pipe = cliente.pipeline()
            for chave in chaves:
                pipe.type(chave)
            tipos = pipe.execute()
        itens = sorted(zip((self._texto(c) for c in chaves), tipos), key=lambda x: str(x[0]))
        return [objeto(str(nome), self._texto(tipo).upper()) for nome, tipo in itens]

    def _ler(self, schema: str, tabela: str, limite: int) -> tuple[str, list[str], list[list[Any]]]:
        with self._cliente(self._db(schema)) as cliente:
            chave = tabela.encode("utf-8")
            tipo = self._texto(cliente.type(chave))
            if tipo == "none":
                raise ConexaoErro(f"Chave {tabela} não existe (pode ter expirado).")
            if tipo == "string":
                return tipo, ["valor"], [[self._texto(cliente.get(chave))]]
            if tipo == "hash":
                campos = []
                for campo, valor in cliente.hscan_iter(chave, count=200):
                    campos.append((self._texto(campo), self._texto(valor)))
                    if len(campos) >= 500:
                        break
                return tipo, [str(c) for c, _ in campos], [[v for _, v in campos]]
            if tipo == "list":
                valores = cliente.lrange(chave, 0, limite - 1)
                return tipo, ["indice", "valor"], [[i, self._texto(v)] for i, v in enumerate(valores)]
            if tipo == "set":
                valores = [m for _, m in zip(range(limite), cliente.sscan_iter(chave, count=200), strict=False)]
                return tipo, ["membro"], [[self._texto(v)] for v in valores]
            if tipo == "zset":
                valores = cliente.zrange(chave, 0, limite - 1, withscores=True)
                return tipo, ["membro", "score"], [[self._texto(m), s] for m, s in valores]
            if tipo == "stream":
                entradas = cliente.xrange(chave, count=limite)
                return tipo, ["id", "campos"], [
                    [self._texto(i), {self._texto(k): self._texto(v) for k, v in campos.items()}] for i, campos in entradas
                ]
            return tipo, ["valor"], [[f"({tipo})"]]

    def colunas(self, schema, tabela):
        tipo, nomes, _ = self._ler(schema, tabela, 1)
        return [coluna(n, "string", comentario=f"chave {tipo}", posicao=i) for i, n in enumerate(nomes, start=1)]

    def amostra(self, schema, tabela, limite):
        _, nomes, linhas = self._ler(schema, tabela, limitar(limite))
        return {"colunas": nomes, "linhas": [[serializar(v) for v in linha] for linha in linhas]}


# ----- Cassandra ------------------------------------------------------------

class ConectorCassandra(ConectorBase):
    SISTEMA_PREFIXOS = ("system",)

    @contextlib.contextmanager
    def _sessao(self):
        from cassandra.auth import PlainTextAuthProvider
        from cassandra.cluster import Cluster

        cfg = self.cfg
        assert cfg is not None
        nos = [h.strip() for h in cfg.host.split(",") if h.strip()]
        auth = PlainTextAuthProvider(cfg.username, cfg.password) if cfg.username else None
        cluster = Cluster(nos, port=int(cfg.port), auth_provider=auth, connect_timeout=TIMEOUT_CONEXAO_S,
                          protocol_version=4)
        try:
            sessao = cluster.connect()
            sessao.default_timeout = timeout_consulta_s()
            yield sessao
        except ConexaoErro:
            raise
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        finally:
            with contextlib.suppress(Exception):
                cluster.shutdown()

    def testar(self):
        with self._sessao() as sessao:
            linha = sessao.execute("SELECT release_version FROM system.local").one()
            return f"Cassandra {linha[0] if linha else ''}"

    def schemas(self):
        with self._sessao() as sessao:
            nomes = sorted(r[0] for r in sessao.execute("SELECT keyspace_name FROM system_schema.keyspaces"))
        return [{"nome": n, "sistema": self._eh_sistema(n)} for n in nomes]

    def objetos(self, schema):
        with self._sessao() as sessao:
            tabelas = [r[0] for r in sessao.execute(
                "SELECT table_name FROM system_schema.tables WHERE keyspace_name = %s", (schema,))]
            views = [r[0] for r in sessao.execute(
                "SELECT view_name FROM system_schema.views WHERE keyspace_name = %s", (schema,))]
        return [objeto(t, "TABLE") for t in sorted(tabelas)] + [objeto(v, "VIEW") for v in sorted(views)]

    def colunas(self, schema, tabela):
        with self._sessao() as sessao:
            linhas = list(sessao.execute(
                "SELECT column_name, type, kind, position FROM system_schema.columns "
                "WHERE keyspace_name = %s AND table_name = %s", (schema, tabela)))
        ordem = {"partition_key": 0, "clustering": 1, "static": 2, "regular": 3}
        linhas.sort(key=lambda r: (ordem.get(r[2], 9), r[3] if r[3] is not None and r[3] >= 0 else 0, r[0]))
        return [
            coluna(nome, tipo, anulavel=kind not in ("partition_key", "clustering"),
                   chave_primaria=kind in ("partition_key", "clustering"), comentario=kind, posicao=i)
            for i, (nome, tipo, kind, _pos) in enumerate(linhas, start=1)
        ]

    def amostra(self, schema, tabela, limite):
        if not self.colunas(schema, tabela):
            raise ConexaoErro(f"Tabela {schema}.{tabela} não encontrada.")
        ks = '"' + schema.replace('"', '""') + '"'
        tb = '"' + tabela.replace('"', '""') + '"'
        with self._sessao() as sessao:
            resultado = sessao.execute(f"SELECT * FROM {ks}.{tb} LIMIT {limitar(limite)}")
            nomes = list(resultado.column_names or [])
            linhas = [[serializar(v) for v in linha] for linha in resultado]
        return {"colunas": nomes, "linhas": linhas}


# ----- Neo4j ----------------------------------------------------------------

class ConectorNeo4j(ConectorBase):
    SISTEMA = frozenset({"system"})

    @contextlib.contextmanager
    def _driver(self):
        import neo4j

        cfg = self.cfg
        assert cfg is not None
        uri = f"{cfg.opcao('esquema', 'neo4j')}://{cfg.host}:{cfg.port}"
        try:
            driver = neo4j.GraphDatabase.driver(
                uri, auth=(cfg.username, cfg.password) if cfg.username else None,
                connection_timeout=TIMEOUT_CONEXAO_S, max_transaction_retry_time=0,
                user_agent="hbp-data-studio",
            )
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        try:
            yield driver
        except ConexaoErro:
            raise
        except Exception as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        finally:
            driver.close()

    def _ler(self, banco: str | None, cypher: str, **params: Any) -> list[Any]:
        import neo4j

        with self._driver() as driver, driver.session(database=banco or None,
                                                      default_access_mode=neo4j.READ_ACCESS) as sessao:
            def trabalho(tx):
                return list(tx.run(neo4j.Query(cypher, timeout=timeout_consulta_s()), **params))

            return sessao.execute_read(trabalho)

    def testar(self):
        with self._driver() as driver:
            info = driver.get_server_info()
            return f"Neo4j {info.agent}"

    def schemas(self):
        assert self.cfg is not None
        try:
            linhas = self._ler("system", "SHOW DATABASES YIELD name RETURN DISTINCT name")
            nomes = sorted({r["name"] for r in linhas})
        except ConexaoErro:
            nomes = [self.cfg.database or "neo4j"]
        if self.cfg.database and self.cfg.database not in nomes:
            nomes.append(self.cfg.database)
        return [{"nome": n, "sistema": n in self.SISTEMA} for n in nomes]

    def objetos(self, schema):
        rotulos = [r[0] for r in self._ler(schema, "CALL db.labels() YIELD label RETURN label ORDER BY label")]
        tipos = [r[0] for r in self._ler(schema, "CALL db.relationshipTypes() YIELD relationshipType "
                                                 "RETURN relationshipType ORDER BY relationshipType")]
        return [objeto(r, "NODE") for r in rotulos] + [objeto(t, "RELATIONSHIP") for t in tipos]

    def _eh_relacionamento(self, schema: str, tabela: str) -> bool:
        rotulos = {r[0] for r in self._ler(schema, "CALL db.labels() YIELD label RETURN label")}
        return tabela not in rotulos

    def colunas(self, schema, tabela):
        if self._eh_relacionamento(schema, tabela):
            linhas = self._ler(schema, "CALL db.schema.relTypeProperties() YIELD relType, propertyName, propertyTypes, "
                                       "mandatory WHERE relType = $tipo RETURN propertyName, propertyTypes, mandatory",
                               tipo=f":`{tabela}`")
        else:
            linhas = self._ler(schema, "CALL db.schema.nodeTypeProperties() YIELD nodeLabels, propertyName, "
                                       "propertyTypes, mandatory WHERE $rotulo IN nodeLabels "
                                       "RETURN propertyName, propertyTypes, mandatory", rotulo=tabela)
        vistos: dict[str, dict[str, Any]] = {}
        for nome, tipos, obrigatorio in linhas:
            if nome is None or nome in vistos:
                continue
            vistos[nome] = coluna(nome, "/".join(tipos or []) or "ANY", anulavel=not obrigatorio,
                                  posicao=len(vistos) + 1)
        return list(vistos.values())

    def amostra(self, schema, tabela, limite):
        nome = "`" + tabela.replace("`", "``") + "`"
        if self._eh_relacionamento(schema, tabela):
            cypher = f"MATCH ()-[r:{nome}]->() RETURN properties(r) AS p LIMIT $limite"
        else:
            cypher = f"MATCH (n:{nome}) RETURN properties(n) AS p LIMIT $limite"
        linhas = self._ler(schema, cypher, limite=limitar(limite))
        return _tabela_de_documentos([dict(r["p"]) for r in linhas])


# ----- HTTP (Elasticsearch, Solr, InfluxDB) ---------------------------------

class _ConectorHttp(ConectorBase):
    transporte: Any = None  # testes injetam httpx.MockTransport

    def _base(self) -> str:
        assert self.cfg is not None
        esquema = "https" if self.cfg.opcao_bool("https") else "http"
        return f"{esquema}://{self.cfg.host}:{self.cfg.port}"

    def _auth(self) -> dict[str, Any]:
        assert self.cfg is not None
        return {"auth": (self.cfg.username, self.cfg.password)} if self.cfg.username else {}

    def _get(self, caminho: str, *, params: dict[str, Any] | None = None, metodo: str = "GET",
             corpo: Any = None, headers: dict[str, str] | None = None) -> Any:
        import httpx

        assert self.cfg is not None
        try:
            with httpx.Client(timeout=httpx.Timeout(timeout_consulta_s(), connect=TIMEOUT_CONEXAO_S),
                              verify=self.cfg.opcao_bool("verificar_ssl", True), transport=self.transporte,
                              headers=headers or {}, **self._auth()) as cliente:
                resposta = cliente.request(metodo, self._base() + caminho, params=params, json=corpo)
        except httpx.HTTPError as exc:
            raise ConexaoErro(mensagem_de_erro(exc)) from exc
        if resposta.status_code >= 400:
            raise ConexaoErro(f"HTTP {resposta.status_code}: {resposta.text.strip()[:400]}")
        return resposta


class ConectorElasticsearch(_ConectorHttp):
    ESQUEMA = "indices"

    def testar(self):
        dados = self._get("/").json()
        return f"Elasticsearch {dados.get('version', {}).get('number', '')} — {dados.get('cluster_name', '')}"

    def schemas(self):
        return [{"nome": self.ESQUEMA, "sistema": False}, {"nome": "indices-ocultos", "sistema": True}]

    def objetos(self, schema):
        indices = self._get("/_cat/indices", params={"format": "json", "expand_wildcards": "all"}).json()
        ocultos = schema != self.ESQUEMA
        return [
            objeto(i["index"], "INDEX", i.get("docs.count"), f"status {i.get('health', '')}")
            for i in sorted(indices, key=lambda x: x["index"])
            if i["index"].startswith(".") == ocultos
        ]

    def colunas(self, schema, tabela):
        dados = self._get(f"/{tabela}/_mapping").json()
        campos: list[dict[str, Any]] = []

        def percorrer(propriedades: dict[str, Any], prefixo: str = "") -> None:
            for nome, definicao in propriedades.items():
                if "properties" in definicao:
                    percorrer(definicao["properties"], f"{prefixo}{nome}.")
                else:
                    campos.append(coluna(f"{prefixo}{nome}", definicao.get("type", "object"),
                                         posicao=len(campos) + 1))

        for indice in dados.values():
            percorrer(indice.get("mappings", {}).get("properties", {}))
            break
        return campos

    def amostra(self, schema, tabela, limite):
        dados = self._get(f"/{tabela}/_search", metodo="POST",
                          corpo={"size": limitar(limite), "query": {"match_all": {}}}).json()
        documentos = [{"_id": h.get("_id"), **(h.get("_source") or {})} for h in dados.get("hits", {}).get("hits", [])]
        return _tabela_de_documentos(documentos)


class ConectorSolr(_ConectorHttp):
    ESQUEMA = "colecoes"

    def _raiz(self) -> str:
        assert self.cfg is not None
        return "/" + str(self.cfg.opcao("caminho", "/solr")).strip("/")

    def testar(self):
        dados = self._get(f"{self._raiz()}/admin/info/system", params={"wt": "json"}).json()
        return f"Solr {dados.get('lucene', {}).get('solr-spec-version', '')} ({dados.get('mode', '')})"

    def schemas(self):
        return [{"nome": self.ESQUEMA, "sistema": False}]

    def objetos(self, schema):
        with contextlib.suppress(ConexaoErro):
            dados = self._get(f"{self._raiz()}/admin/collections", params={"action": "LIST", "wt": "json"}).json()
            if dados.get("collections"):
                return [objeto(c, "COLLECTION") for c in sorted(dados["collections"])]
        dados = self._get(f"{self._raiz()}/admin/cores", params={"action": "STATUS", "wt": "json"}).json()
        return [
            objeto(nome, "CORE", (info.get("index") or {}).get("numDocs"))
            for nome, info in sorted((dados.get("status") or {}).items())
        ]

    def colunas(self, schema, tabela):
        base = f"{self._raiz()}/{tabela}/schema"
        campos = self._get(f"{base}/fields", params={"wt": "json"}).json().get("fields", [])
        chave = None
        with contextlib.suppress(ConexaoErro):
            chave = self._get(f"{base}/uniquekey", params={"wt": "json"}).json().get("uniqueKey")
        return [
            coluna(c["name"], c.get("type", ""), anulavel=not c.get("required", False),
                   chave_primaria=c["name"] == chave, posicao=i)
            for i, c in enumerate(campos, start=1)
        ]

    def amostra(self, schema, tabela, limite):
        dados = self._get(f"{self._raiz()}/{tabela}/select",
                          params={"q": "*:*", "rows": limitar(limite), "wt": "json"}).json()
        return _tabela_de_documentos(dados.get("response", {}).get("docs", []))


class ConectorInflux(_ConectorHttp):
    SISTEMA = frozenset({"_internal"})

    def _auth(self) -> dict[str, Any]:
        return {}

    def _cabecalhos(self) -> dict[str, str]:
        assert self.cfg is not None
        if self.cfg.username:
            import base64

            par = f"{self.cfg.username}:{self.cfg.password}".encode()
            return {"Authorization": "Basic " + base64.b64encode(par).decode()}
        if self.cfg.password:
            return {"Authorization": f"Token {self.cfg.password}"}
        return {}

    def _query(self, q: str, db: str | None = None) -> list[dict[str, Any]]:
        params = {"q": q, "epoch": "ms"}
        if db:
            params["db"] = db
        dados = self._get("/query", params=params, headers=self._cabecalhos()).json()
        resultado = (dados.get("results") or [{}])[0]
        if resultado.get("error"):
            raise ConexaoErro(resultado["error"])
        return resultado.get("series") or []

    @staticmethod
    def _ident(nome: str) -> str:
        return '"' + nome.replace("\\", "\\\\").replace('"', '\\"') + '"'

    def testar(self):
        resposta = self._get("/ping", headers=self._cabecalhos())
        versao = resposta.headers.get("X-Influxdb-Version", "")
        self._query("SHOW DATABASES")
        return f"InfluxDB {versao}".strip()

    def schemas(self):
        series = self._query("SHOW DATABASES")
        nomes = [v[0] for s in series for v in s.get("values") or []]
        return [{"nome": n, "sistema": n in self.SISTEMA} for n in sorted(nomes)]

    def objetos(self, schema):
        series = self._query(f"SHOW MEASUREMENTS ON {self._ident(schema)}", schema)
        return [objeto(v[0], "MEASUREMENT") for s in series for v in s.get("values") or []]

    def colunas(self, schema, tabela):
        tags = self._query(f"SHOW TAG KEYS ON {self._ident(schema)} FROM {self._ident(tabela)}", schema)
        campos = self._query(f"SHOW FIELD KEYS ON {self._ident(schema)} FROM {self._ident(tabela)}", schema)
        resultado = [coluna("time", "timestamp", anulavel=False, chave_primaria=True, posicao=1)]
        for s in tags:
            for (nome,) in s.get("values") or []:
                resultado.append(coluna(nome, "tag (string)", comentario="tag", posicao=len(resultado) + 1))
        for s in campos:
            for nome, tipo in s.get("values") or []:
                resultado.append(coluna(nome, tipo, comentario="field", posicao=len(resultado) + 1))
        return resultado

    def amostra(self, schema, tabela, limite):
        series = self._query(f"SELECT * FROM {self._ident(tabela)} ORDER BY time DESC LIMIT {limitar(limite)}", schema)
        if not series:
            return {"colunas": [], "linhas": []}
        s = series[0]
        return {"colunas": s.get("columns", []), "linhas": [[serializar(v) for v in linha] for linha in s.get("values", [])]}


# ----- BigQuery (REST + conta de serviço) -----------------------------------

class ConectorBigQuery(_ConectorHttp):
    API = "https://bigquery.googleapis.com/bigquery/v2"
    ESCOPO = "https://www.googleapis.com/auth/bigquery.readonly"
    token_teste: str | None = None  # testes evitam o OAuth

    def _base(self) -> str:
        assert self.cfg is not None
        return f"{self.API}/projects/{self.cfg.host.strip()}"

    def _auth(self) -> dict[str, Any]:
        return {}

    def _token(self) -> str:
        if self.token_teste:
            return self.token_teste
        assert self.cfg is not None
        try:
            from google.auth.transport.requests import Request
            from google.oauth2 import service_account

            info = json.loads(self.cfg.password or "{}")
            credenciais = service_account.Credentials.from_service_account_info(info, scopes=[self.ESCOPO])
            credenciais.refresh(Request())
            return credenciais.token
        except json.JSONDecodeError as exc:
            raise ConexaoErro("O JSON da conta de serviço é inválido.") from exc
        except Exception as exc:
            raise ConexaoErro(f"Falha ao autenticar no Google: {mensagem_de_erro(exc)}") from exc

    def _api(self, caminho: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        return self._get(caminho, params=params, headers={"Authorization": f"Bearer {self._token()}"}).json()

    def _paginar(self, caminho: str, chave: str, limite: int = 10000) -> list[dict[str, Any]]:
        itens: list[dict[str, Any]] = []
        token: str | None = None
        while len(itens) < limite:
            params: dict[str, Any] = {"maxResults": 1000}
            if token:
                params["pageToken"] = token
            dados = self._api(caminho, params)
            itens.extend(dados.get(chave) or [])
            token = dados.get("nextPageToken")
            if not token:
                break
        return itens

    def testar(self):
        self._api("/datasets", {"maxResults": 1})
        assert self.cfg is not None
        return f"BigQuery — projeto {self.cfg.host.strip()}"

    def schemas(self):
        datasets = self._paginar("/datasets", "datasets")
        return [{"nome": d["datasetReference"]["datasetId"], "sistema": False}
                for d in sorted(datasets, key=lambda d: d["datasetReference"]["datasetId"])]

    def objetos(self, schema):
        tabelas = self._paginar(f"/datasets/{schema}/tables", "tables")
        tipos = {"VIEW": "VIEW", "MATERIALIZED_VIEW": "MATERIALIZED VIEW"}
        return [objeto(t["tableReference"]["tableId"], tipos.get(t.get("type", ""), "TABLE"))
                for t in sorted(tabelas, key=lambda t: t["tableReference"]["tableId"])]

    def _tabela(self, schema: str, tabela: str) -> dict[str, Any]:
        return self._api(f"/datasets/{schema}/tables/{tabela}")

    def colunas(self, schema, tabela):
        campos = self._tabela(schema, tabela).get("schema", {}).get("fields", [])
        return [
            coluna(c["name"], c.get("type", "") + (" (REPEATED)" if c.get("mode") == "REPEATED" else ""),
                   tipo_base=c.get("type"), anulavel=c.get("mode") != "REQUIRED",
                   comentario=c.get("description"), posicao=i)
            for i, c in enumerate(campos, start=1)
        ]

    def amostra(self, schema, tabela, limite):
        info = self._tabela(schema, tabela)
        if info.get("type") not in (None, "TABLE"):
            raise ConexaoErro("Amostra disponível só para tabelas (view no BigQuery exige rodar consulta paga).")
        campos = [c["name"] for c in info.get("schema", {}).get("fields", [])]
        dados = self._api(f"/datasets/{schema}/tables/{tabela}/data", {"maxResults": limitar(limite)})
        linhas = [[serializar(_bq_valor(celula.get("v"))) for celula in linha.get("f", [])] for linha in dados.get("rows") or []]
        return {"colunas": campos, "linhas": linhas}


def _bq_valor(valor: Any) -> Any:
    """tabledata.list: REPEATED vem como [{"v": x}], RECORD como {"f": [{"v": x}]}."""
    if isinstance(valor, list):
        return [_bq_valor(item.get("v") if isinstance(item, dict) else item) for item in valor]
    if isinstance(valor, dict) and "f" in valor:
        return [_bq_valor(item.get("v")) for item in valor["f"]]
    return valor


CONECTORES = {
    "mongodb": ConectorMongo,
    "redis": ConectorRedis,
    "cassandra": ConectorCassandra,
    "neo4j": ConectorNeo4j,
    "elasticsearch": ConectorElasticsearch,
    "solr": ConectorSolr,
    "influxdb": ConectorInflux,
    "bigquery": ConectorBigQuery,
}
