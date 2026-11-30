"""Fonte REST agregada NFS-e. SQL Lab aceita apenas SELECT * FROM nfse.<tabela>.

Sem SQL remoto: o SELECT fechado escolhe um GET; filtros/agregacoes sao aplicados
pelo mecanismo existente de fontes externas do Studio. Senha = token BI exclusivo.
"""
from decimal import Decimal
import json
import re

import httpx

from app.services.conexoes_dados import ConectorBase, ConexaoErro, coluna, objeto

TABLES = ('resumo', 'indicadores', 'pendencias', 'categorias', 'series', 'fontes')
SELECT = re.compile(r'\s*SELECT\s+\*\s+FROM\s+(?:"?nfse"?\.)?"?(' + '|'.join(TABLES) + r')"?\s*;?\s*', re.I)
MAX_BYTES = 1024 * 1024


class ConectorNFSe(ConectorBase):
    transporte = None  # httpx.MockTransport em testes

    def _get(self, resource):
        cfg = self.cfg
        host = cfg.host.strip()
        if not re.fullmatch(r'[A-Za-z0-9.-]+', host) or not 1 <= cfg.port <= 65535:
            raise ConexaoErro('Host/porta da API NFS-e invalidos.')
        secure = cfg.opcao_bool('https')
        if not secure and host not in {'localhost', '127.0.0.1'}:
            raise ConexaoErro('Use HTTPS para a API NFS-e fora deste computador.')
        if not cfg.password or len(cfg.password) < 32:
            raise ConexaoErro('Configure o token BI exclusivo no campo Token BI.')
        month = cfg.database.strip()
        if month and not re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])', month):
            raise ConexaoErro('Competencia deve ser AAAA-MM ou vazia para a ultima captura.')
        url = f"{'https' if secure else 'http'}://{host}:{cfg.port}/api/bi/v1/{resource}"
        try:
            with httpx.Client(timeout=httpx.Timeout(15, connect=5), follow_redirects=False,
                              trust_env=False, transport=self.transporte) as client:
                with client.stream('GET', url, params={'competencia': month} if month and resource.startswith('tabelas/') else {},
                                   headers={'Authorization': 'Bearer ' + cfg.password, 'Accept': 'application/json'}) as response:
                    if response.status_code != 200:
                        raise ConexaoErro(f'API NFS-e HTTP {response.status_code}. Verifique acesso, competencia e disponibilidade da captura.')
                    body = bytearray()
                    for chunk in response.iter_bytes():
                        body.extend(chunk)
                        if len(body) > MAX_BYTES:
                            raise ConexaoErro('Resposta da API NFS-e excedeu o limite de leitura.')
            value = json.loads(body)
            if not isinstance(value, dict) or value.get('versao') != '1.0':
                raise ValueError('Contrato incompativel')
            return value
        except (httpx.HTTPError, ValueError, UnicodeError):
            # Nunca inclui URL com credenciais, corpo de erro ou token.
            raise ConexaoErro('Nao foi possivel ler o contrato da API NFS-e.') from None

    def _table(self, table):
        if table not in TABLES:
            raise ConexaoErro('Tabela NFS-e desconhecida.')
        data = self._get('tabelas/' + table)
        if data.get('empresa') != 1 or data.get('cnpj') != '04928479000181' or data.get('ambiente') != 'prod' or data.get('tabela') != table:
            raise ConexaoErro('A API NFS-e retornou um contexto diferente da BP em producao.')
        if not isinstance(data.get('colunas'), list) or not isinstance(data.get('dados'), list) or len(data['dados']) > 1000:
            raise ConexaoErro('Resposta tabular NFS-e invalida.')
        return data

    def testar(self):
        data = self._get('competencias')
        return f"API NFS-e somente leitura; {len(data.get('competencias', []))} competencia(s) capturada(s)."

    def schemas(self):
        return [{'nome': 'nfse', 'sistema': False}]

    def objetos(self, schema):
        if schema != 'nfse':
            raise ConexaoErro('Schema NFS-e desconhecido.')
        return [objeto(t, 'VIEW', comentario='API NFS-e agregada; conferir capturado_em e desatualizada.') for t in TABLES]

    def colunas(self, schema, tabela):
        if schema != 'nfse':
            raise ConexaoErro('Schema NFS-e desconhecido.')
        data = self._table(tabela)
        return [coluna(c['nome'], c['tipo'], posicao=i+1) for i, c in enumerate(data['colunas'])]

    def executar_sql(self, sql, limite):
        query = SELECT.fullmatch(sql)
        if not query:
            raise ConexaoErro('NFS-e aceita apenas SELECT * FROM nfse.<tabela>; configure filtros e medidas no indicador.')
        data = self._table(query.group(1).lower())
        columns = data['colunas']
        names = [c['nome'] for c in columns]
        def convert(value, kind):
            if value is None:
                return None
            if kind == 'decimal':
                v = Decimal(str(value))
                if not v.is_finite():
                    raise ValueError('Decimal invalido')
                return v
            return value
        try:
            rows = [tuple(convert(row[c['nome']], c['tipo']) for c in columns)
                    for row in data['dados'][:max(1, min(int(limite), 1000))]]
        except (ValueError, KeyError, TypeError, ArithmeticError):
            raise ConexaoErro('Tipos ou colunas incompatíveis com o contrato NFS-e.') from None
        return names, rows

    def amostra(self, schema, tabela, limite):
        if schema != 'nfse' or tabela not in TABLES:
            raise ConexaoErro('Objeto NFS-e desconhecido.')
        names, rows = self.executar_sql('SELECT * FROM nfse.' + tabela, min(limite, 200))
        return {'colunas': names, 'linhas': rows}
