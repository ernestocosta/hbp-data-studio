from decimal import Decimal
import json

import httpx
import pytest

from app.services import conexoes_dados as cd
from app.services.conector_nfse import ConectorNFSe

TOKEN = 'fake-only-' + 'x'*40


def connector(handler, **overrides):
    args = dict(db_type='nfse_api',host='127.0.0.1',port=8081,database='2026-11',username='',password=TOKEN)
    args.update(overrides)
    c = ConectorNFSe(cd.ConfigConexao(**args))
    c.transporte = httpx.MockTransport(handler)
    return c


def payload():
    return dict(versao='1.0',empresa=1,cnpj='04928479000181',ambiente='prod',tabela='resumo',
        colunas=[{'nome':'competencia','tipo':'string'},{'nome':'valor_notas','tipo':'decimal'}, {'nome':'notas_emitidas','tipo':'integer'}],
        dados=[dict(competencia='2026-11',valor_notas='100.30',notas_emitidas=2)])


def test_get_auth_month_and_decimal_exact():
    requests=[]
    def handler(request):
        requests.append(request)
        assert request.method == 'GET'
        assert request.headers['Authorization'] == 'Bearer ' + TOKEN
        assert request.url.params['competencia'] == '2026-11'
        return httpx.Response(200,json=payload())
    c=connector(handler)
    cols,rows=c.executar_sql('SELECT * FROM "nfse"."resumo"',100)
    assert cols == ['competencia','valor_notas','notas_emitidas']
    assert rows == [('2026-11',Decimal('100.30'),2)]
    assert len(requests)==1


@pytest.mark.parametrize('sql', ['DELETE FROM nfse.resumo','SELECT * FROM nfse.resumo; SELECT 1',
    'SELECT * FROM nfse.resumo WHERE x=1','SELECT * FROM http://evil', 'SELECT * FROM nfse.secret'])
def test_unknown_sql_never_makes_request(sql):
    def handler(request): raise AssertionError('Nao deve consultar')
    with pytest.raises(cd.ConexaoErro): connector(handler).executar_sql(sql,10)


@pytest.mark.parametrize('status',[301,302,401,404,500,503])
def test_sanitized_errors_and_no_redirect(status):
    calls=[]
    def handler(request):
        calls.append(request)
        return httpx.Response(status,headers={'Location':'https://evil.invalid'},text=TOKEN)
    with pytest.raises(cd.ConexaoErro) as e: connector(handler).executar_sql('SELECT * FROM nfse.resumo',10)
    assert TOKEN not in str(e.value)
    assert len(calls)==1


def test_wrong_company_and_malformed_payload_rejected():
    for override in [{'empresa':2}, {'ambiente':'hml'}, {'tabela':'secret'}, {'dados':{}}]:
        data={**payload(),**override}
        with pytest.raises(cd.ConexaoErro):
            connector(lambda r:httpx.Response(200,json=data)).executar_sql('SELECT * FROM nfse.resumo',10)


def test_remote_plaintext_and_bad_host_rejected_before_request():
    for host in ['10.1.2.3', 'example.com/path', 'user:password@example.com']:
        def handler(r): raise AssertionError('Nao deve consultar')
        with pytest.raises(cd.ConexaoErro): connector(handler,host=host).testar()


def test_registered_driver_and_select_source():
    assert 'nfse_api' in cd.DRIVERS_SQL
    assert cd._classe_conector('nfse_api') is ConectorNFSe
    driver=cd.DRIVERS_POR_ID['nfse_api']
    assert not driver.usa_usuario
    assert driver.rotulo_senha == 'Token BI'
