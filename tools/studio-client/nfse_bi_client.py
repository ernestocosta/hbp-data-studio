"""Leitura da API NFS-e pelo MCP do Studio, sem login/senha do MV.

Config local ignorada pelo git: .env.nfse-bi, NFSE_BI_URL e NFSE_BI_TOKEN_FILE.
O token nao e argumento de ferramenta MCP e nunca e retornado.
"""
import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request

TABLES = {'resumo', 'indicadores', 'pendencias', 'categorias', 'series', 'fontes'}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def consultar(tabela='resumo', competencia=None):
    if tabela not in TABLES | {'saude', 'competencias'}:
        raise ValueError('Tabela NFS-e desconhecida.')
    if competencia and not re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])', competencia):
        raise ValueError('Competencia deve ser AAAA-MM.')
    cfg = {}
    path = Path(__file__).with_name('.env.nfse-bi')
    if path.exists():
        for line in path.read_text(encoding='utf8').splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                k, v = line.split('=', 1)
                if k.strip() in {'NFSE_BI_URL', 'NFSE_BI_TOKEN_FILE'}:
                    cfg[k.strip()] = v.strip()
    cfg.update({k: os.environ[k] for k in ['NFSE_BI_URL', 'NFSE_BI_TOKEN_FILE'] if k in os.environ})
    url = cfg.get('NFSE_BI_URL', 'http://127.0.0.1:8081').rstrip('/')
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path:
        raise ValueError('Configure a origem HTTP(S) da API NFS-e sem caminho ou credenciais.')
    if parsed.scheme == 'http' and parsed.hostname not in {'localhost', '127.0.0.1', '::1'}:
        raise ValueError('Use HTTPS para acessar a API NFS-e fora deste computador.')
    try:
        secret = Path(cfg['NFSE_BI_TOKEN_FILE'])
        if secret.stat().st_size > 512:
            raise ValueError('Token invalido')
        token = secret.read_text(encoding='ascii').strip()
        if not 32 <= len(token) <= 512:
            raise ValueError('Token invalido')
    except (OSError, KeyError, ValueError, UnicodeError):
        raise ValueError('Configure NFSE_BI_TOKEN_FILE localmente; nao informe credenciais pelo MCP.') from None
    resource = tabela if tabela in {'saude', 'competencias'} else 'tabelas/' + tabela
    query = '?' + urllib.parse.urlencode({'competencia': competencia}) if competencia and tabela in TABLES else ''
    request = urllib.request.Request(url + '/api/bi/v1/' + resource + query,
        headers={'Authorization': 'Bearer ' + token, 'Accept': 'application/json'})
    # Desabilita proxy de ambiente e redirecionamentos para nao encaminhar token a outro host.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        with opener.open(request, timeout=15) as response:
            raw = response.read(1024 * 1024 + 1)
        if len(raw) > 1024 * 1024:
            raise ValueError('Resposta muito grande')
        data = json.loads(raw)
        if data.get('versao') != '1.0':
            raise ValueError('Contrato incompativel')
        return data
    except urllib.error.HTTPError as exc:
        raise ValueError(f'API NFS-e retornou HTTP {exc.code}; confira configuracao e captura.') from None
    except (urllib.error.URLError, ValueError, OSError):
        raise ValueError('API NFS-e indisponivel ou contrato invalido.') from None
