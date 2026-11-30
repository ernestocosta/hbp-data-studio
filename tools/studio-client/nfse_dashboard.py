"""Painel nativo do Studio: agregado da API NFS-e -> SQLite somente leitura -> cards.

Nenhum acesso Oracle ou emissao. Sem confirmar=True apenas prepara a definicao.
O arquivo permite integrar o BI atual sem publicar o portal local na rede. A data
da captura e a idade calculada no proprio BI acompanham todos os indicadores.
"""
from datetime import datetime
from contextlib import closing
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
import tempfile
from urllib.parse import urlsplit

TABLES = ('resumo', 'pendencias', 'categorias', 'series', 'fontes')
LABELS = {
    'notas_emitidas': 'Notas emitidas', 'valor_notas': 'Valor das notas',
    'mv_vinculadas': 'Notas vinculadas ao MV', 'mv_pendentes': 'Vinculos MV pendentes',
    'mv_outros': 'Outras situacoes MV', 'valor_mv_pendente': 'Valor com vinculo MV pendente',
    'nacional_encontradas': 'XML disponivel no nacional',
    'nacional_nao_localizadas': 'Chaves nao localizadas no nacional',
    'nacional_outros': 'Outros retornos nacionais', 'nacional_nao_consultadas': 'Notas nao consultadas no nacional',
    'atendimentos_total': 'Atendimentos no recorte', 'atendimentos_com_nf': 'Atendimentos com NF',
    'atendimentos_sem_nf': 'Atendimentos sem NF identificada', 'imagem_total': 'Atendimentos de imagem',
    'imagem_sem_nf': 'Imagem sem NF identificada', 'imagem_grupos_sem_nf': 'Grupos de imagem por data sem NF',
    'competencia': 'Competencia', 'capturado_em': 'Capturado em', 'desatualizada': 'Captura desatualizada',
    'grupo': 'Grupo', 'situacao': 'Situacao', 'quantidade': 'Quantidade', 'categoria': 'Categoria',
    'data_competencia': 'Data da prestacao', 'notas': 'Notas', 'valor': 'Valor', 'fonte': 'Fonte',
    'idade_segundos': 'Idade da fonte (segundos)', 'atualizacao': 'Atualizacao',
    'cd_multi_empresa': 'Empresa', 'captura_id': 'Identificador da captura',
}
COMMON = {'competencia', 'capturado_em', 'desatualizada'}
ALLOWED = {
    'resumo': COMMON | set(list(LABELS)[:16]),
    'pendencias': COMMON | {'grupo', 'situacao', 'quantidade'},
    'categorias': COMMON | {'categoria', 'quantidade'},
    'series': COMMON | {'data_competencia', 'notas', 'valor'},
    'fontes': COMMON | {'fonte', 'idade_segundos'},
}
LIMITS = ('Captura conciliada; nao e consulta instantanea ao MV. Atendimentos sem NF nao sao todos elegiveis para emitir. '
    '404/E2401 nao comprova rejeicao ou invalidade municipal. Consulta nacional nao comprova entrega DMED. '
    'Categorias podem se sobrepor; serie por data da prestacao. Atualizar a fonte pelo MCP; conferir datas e idade.')
MANAGED = 'BP NFSe MCP v1'


def get_tables(month, fetch):
    if not re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])', month):
        raise ValueError('Competencia deve ser AAAA-MM')
    data = {table: fetch(table, month) for table in TABLES}
    capture = data['resumo']['captura_id']
    for name, payload in data.items():
        if (payload.get('versao') != '1.0' or payload.get('empresa') != 1
            or payload.get('cnpj') != '04928479000181' or payload.get('ambiente') != 'prod'
            or payload.get('competencia') != month or payload.get('captura_id') != capture):
            raise ValueError('Contexto ou captura divergente; nenhuma publicacao realizada')
        keys = [c['nome'] for c in payload['colunas']]
        if set(keys) != ALLOWED[name] or len(keys) != len(set(keys)):
            raise ValueError('Colunas fora do contrato agregado de NFSe')
        if len(payload['dados']) > 1000:
            raise ValueError('Limite de linhas agregado excedido')
        for row in payload['dados']:
            if set(row) != set(keys) or row['competencia'] != month:
                raise ValueError('Linha inconsistente')
            if datetime.fromisoformat(row['capturado_em']).tzinfo is None:
                raise ValueError('Captura sem fuso horario')
    if len(data['resumo']['dados']) != 1:
        raise ValueError('Resumo deve possuir exatamente uma linha')
    return data


def identifier(value):
    if not re.fullmatch('[a-z_][a-z0-9_]*', value):
        raise ValueError('Identificador invalido')
    return '"' + value + '"'


def write_sqlite(path, tables):
    sources = []
    with closing(sqlite3.connect(path)) as db, db:
        for name, payload in tables.items():
            columns = payload['colunas']
            stored = [(c['nome']+'_centavos' if c['tipo']=='decimal' else c['nome'],
                'INTEGER' if c['tipo'] in {'integer','boolean','decimal'} else 'TEXT') for c in columns]
            stored += [('cd_multi_empresa','INTEGER'),('captura_id','TEXT')]
            table = identifier('nfse_'+name)
            db.execute('CREATE TABLE '+table+' ('+', '.join(identifier(k)+' '+t for k,t in stored)+')')
            for row in payload['dados']:
                values = []
                for c in columns:
                    value = row[c['nome']]
                    if c['tipo']=='decimal':
                        number = Decimal(str(value))*100
                        if not number.is_finite() or number != number.to_integral_value() or abs(number)>2**53:
                            raise ValueError('Valor fora do contrato monetario')
                        value = int(number)
                    elif c['tipo']=='boolean':
                        value = int(bool(value))
                    values.append(value)
                values += [1, payload['captura_id']]
                db.execute('INSERT INTO '+table+' VALUES('+','.join('?' for _ in values)+')', values)
            age = '(CAST(strftime(\'%s\',\'now\') AS INTEGER)-CAST(strftime(\'%s\',"capturado_em") AS INTEGER))'
            stale = '("desatualizada"<>0 OR '+age+' IS NULL OR '+age+'<0 OR '+age+'>86400)'
            select = []
            fields = []
            for c in columns:
                key, kind = c['nome'], c['tipo']
                if kind=='decimal':
                    expr='('+identifier(key+'_centavos')+'/100.0) AS '+identifier(key)
                elif key=='desatualizada':
                    expr='CASE WHEN '+stale+' THEN 1 ELSE 0 END AS '+identifier(key)
                elif key=='idade_segundos':
                    expr=age+' AS '+identifier(key)
                else:
                    expr=identifier(key)
                select.append(expr)
                measure = kind in {'integer','decimal'} and key not in {'idade_segundos','desatualizada'}
                data_type = {'decimal':'number','integer':'integer','boolean':'integer','date':'date','datetime':'datetime'}.get(kind,'string')
                tipo = {'number':'decimal','integer':'inteiro','date':'data','datetime':'data_hora','string':'texto'}[data_type]
                fields.append(dict(key=key,label=LABELS[key],data_type=data_type,tipo=tipo,
                    semantic_type='measure' if measure else 'dimension',
                    default_aggregation='max' if measure and name=='resumo' else 'sum' if measure else None,
                    format='currency' if kind=='decimal' else None))
            select += ['CASE WHEN '+stale+" THEN 'Desatualizada' ELSE 'Atualizada' END AS atualizacao",
                       '"cd_multi_empresa"', '"captura_id"']
            for key,kind in [('atualizacao','string'),('cd_multi_empresa','integer'),('captura_id','string')]:
                fields.append(dict(key=key,label=LABELS[key],data_type=kind,semantic_type='dimension',tipo='inteiro' if kind=='integer' else 'texto'))
            sql='SELECT '+', '.join(select)+' FROM '+table+' WHERE "cd_multi_empresa"=1'
            # Executa o proprio SELECT para conferir as colunas e sintaxe antes do upload.
            check=db.execute(sql)
            if [c[0] for c in check.description] != [f['key'] for f in fields]:
                raise ValueError('Colunas do SELECT divergem da fonte')
            sources.append(dict(table=name,sql=sql,fields=fields))
    return sources


def indicators():
    result=[]
    groups = {
        'Geral': ['notas_emitidas','valor_notas','mv_vinculadas','mv_pendentes','valor_mv_pendente'],
        'Disponibilidade nacional': ['nacional_encontradas','nacional_nao_localizadas'],
        'Cobertura de atendimentos': ['atendimentos_total','atendimentos_com_nf','atendimentos_sem_nf','imagem_total','imagem_sem_nf'],
    }
    for section, keys in groups.items():
        for index,key in enumerate(keys):
            result.append(dict(key=key,source='resumo',name=LABELS[key],section=section,
                definition={'dimensions':[],'metric':dict(field=key,aggregation='max',alias=key,label=LABELS[key])},
                visualization={'type':'kpi','title':LABELS[key],
                    'numberFormat':'currency' if key.startswith('valor_') else 'number',
                    'casasDecimais':2 if key.startswith('valor_') else 0},
                x=(index%3)*4,y=(index//3)*3,w=4,h=3))
    for key,source,dims,field,viz,section,label in [
        ('pendencias-grupo','pendencias',['grupo','situacao'],'quantidade','table','Pendencias','Atendimentos sem NF por grupo e situacao'),
        ('pendencias-categoria','categorias',['categoria'],'quantidade','bar','Pendencias','Motivos das pendencias (podem se sobrepor)'),
        ('notas-data','series',['data_competencia'],'notas','line','Evolucao','Notas por data da prestacao'),
        ('valor-data','series',['data_competencia'],'valor','bar','Evolucao','Valor por data da prestacao'),
        ('atualizacao-fontes','fontes',['fonte','capturado_em','atualizacao'],'idade_segundos','table','Geral','Fontes e captura - atualizacao sob demanda'),
    ]:
        offset=sum(r['section']==section and r['source']!='resumo' for r in result)
        result.append(dict(key=key,source=source,name=label,section=section,
            definition={'dimensions':dims,'metric':dict(field=field,aggregation='max' if source=='fontes' else 'sum',alias=field,label=LABELS[field])},
            visualization={'type':viz,'title':label,'numberFormat':'currency' if field=='valor' else 'number',
                'casasDecimais':2 if field=='valor' else 0},
            x=0,y=6 if source=='fontes' else offset*5,w=12,h=5))
        if source=='series':
            result[-1]['definition']['date_grain']={'data_competencia':'day'}
        elif source=='fontes':
            result[-1]['definition']={'columns':['fonte','capturado_em','atualizacao','idade_segundos']}
    return result


def correct_date_definitions(studio, dashboard, catalog, apply=False):
    """Correcao de granularidade apenas nos tres rascunhos desta integracao."""
    specs={dashboard['slug']+'-'+s['key']:s for s in indicators() if s['source'] in {'series','fontes'}}
    selected=[i for i in catalog if i.get('slug') in specs]
    if len(selected)!=3 or any(i.get('status')!='draft' for i in selected):
        raise ValueError('Preservar indicadores publicados ou conjunto divergente')
    # Valida todas as definicoes antes da primeira gravacao.
    for item in selected:
        studio.previa_indicador(item['dataset_id'],specs[item['slug']]['definition'],limit=5)
    for item in selected:
        definition=specs[item['slug']]['definition']
        if item['definition']!=definition:
            studio._escrita(apply,'PATCH','/studio/indicators/'+str(item['id']),{'definition':definition})


def presentation_layout(dashboard, catalog):
    """Ajusta apenas a apresentacao do rascunho gerenciado, sem alterar indicadores."""
    if dashboard.get('status') != 'draft' or not (dashboard.get('description') or '').startswith(MANAGED):
        raise ValueError('Preservar painel publicado ou nao gerenciado pela integracao')
    prefix=dashboard['slug']
    specs={prefix+'-'+s['key']:s for s in indicators()}
    selected={str(i['id']):specs[i['slug']] for i in catalog if i.get('slug') in specs}
    layout=dict(dashboard['layout'])
    items=[]
    for original in layout.get('items',[]):
        item=dict(original)
        spec=selected.get(str(item.get('indicatorId',item.get('indicator_id'))))
        if spec is None:
            raise ValueError('Layout contem indicador fora do painel gerenciado; preservar edicao manual')
        item['visualizationSettings']={**item.get('visualizationSettings',{}),
            'numberFormat':spec['visualization']['numberFormat'],
            'casasDecimais':spec['visualization']['casasDecimais']}
        if spec['source']=='fontes':
            item.update(section='Geral',x=0,y=6,w=12,h=5,title=spec['name'])
        items.append(item)
    if len(items)!=len(specs) or len(selected)!=len(specs):
        raise ValueError('Painel incompleto ou alterado; revisar antes de ajustar')
    layout['items']=items
    return layout


def upload(studio, path):
    import httpx
    with path.open('rb') as data, httpx.Client(timeout=30,follow_redirects=False,trust_env=False) as client:
        response=client.post(studio.url+'/api/v1/admin/conexoes/arquivos',
            headers={'Authorization':'Bearer '+studio.token},files={'arquivo':('nfse-agregados.sqlite3',data,'application/vnd.sqlite3')})
    if response.status_code!=201:
        raise ValueError('Upload BI recusado: HTTP '+str(response.status_code))
    return response.json()['arquivo_id']


def prepare_panel(competencia='2026-11',dominio='faturamento',confirmar=False,fetch=None,studio_factory=None):
    if fetch is None:
        from nfse_bi_client import consultar
        fetch=consultar
    tables=get_tables(competencia,fetch)
    with tempfile.TemporaryDirectory(prefix='bp-nfse-bi-') as tmp:
        path=Path(tmp)/'nfse.sqlite3'
        sources=write_sqlite(path,tables)
        specs=indicators()
        prefix='nfse-'+competencia
        plan=dict(destino='http://SEU_SERVIDOR:8088/studio',competencia=competencia,
            captura=tables['resumo']['captura_id'],resumo=tables['resumo']['dados'][0],
            fontes=[dict(tabela=s['table'],sql=s['sql'],campos=s['fields']) for s in sources],
            indicadores=specs,limites=LIMITS,arquivo_sha256=sha256(path.read_bytes()).hexdigest(),
            arquivo_bytes=path.stat().st_size,dry_run=not confirmar)
        if not confirmar:
            return plan
        if studio_factory is None:
            from studio_client import Studio
            studio_factory=Studio.entrar
        studio=studio_factory()
        target=urlsplit(studio.url)
        if target.hostname!='SEU_SERVIDOR' or target.port!=8088 or target.path not in {'','/'} or target.username or target.password:
            raise ValueError('Destino difere do BI informado pelo usuario')
        domains={d['slug']:d['id'] for d in studio.dominios()}
        if dominio not in domains:
            raise ValueError('Dominio indisponivel para este usuario: '+dominio)
        conns=studio._req('GET','/admin/conexoes')
        drivers=studio._req('GET','/admin/conexoes/drivers')
        if not any(d.get('id')=='sqlite' and d.get('habilitado') and d.get('suporta_sql') for d in drivers.get('drivers',[])):
            raise ValueError('O BI atual nao oferece fonte SQLite governada')
        datasets={d['slug']:d for d in studio.fontes()}
        old_indicators={i['slug']:i for i in studio.indicadores()}
        old_dashboards={d['slug']:d for d in studio.paineis()}
        if prefix in old_dashboards and not (old_dashboards[prefix].get('description') or '').startswith(MANAGED):
            raise ValueError('Painel existente nao pertence a esta integracao')
        conn_name='BP NFSe '+competencia+' - API agregada'
        matches=[c for c in conns if c['name']==conn_name]
        if len(matches)>1 or (matches and (matches[0]['db_type']!='sqlite' or not (matches[0].get('description') or '').startswith(MANAGED))):
            raise ValueError('Conexao existente nao pertence a esta integracao')
        conn_id=matches[0]['id'] if matches else None
        if matches and not matches[0].get('is_active',True):
            raise ValueError('Conexao foi desativada no BI; preservar decisao do administrador')
        for source in sources:
            existing=datasets.get(prefix+'-'+source['table'])
            if existing and (existing.get('connection_id')!=conn_id or existing.get('sql_text','').strip()!=source['sql'].strip()):
                raise ValueError('Fonte existente diverge do painel planejado; preservar a governanca')
        file_id=upload(studio,path)
        conn=dict(name=conn_name,db_type='sqlite',host='',port=0,database='',username='',
            options={'arquivo_id':file_id},description=MANAGED+'; '+LIMITS[:400])
        check=studio._req('POST','/admin/conexoes/testar',conn)
        if check.get('ok') is not True:
            raise ValueError('Arquivo agregado nao passou no teste do conector BI')
        conn=studio._req('PUT' if conn_id else 'POST','/admin/conexoes'+('/'+str(conn_id) if conn_id else ''),conn)
        conn_id=conn['id']
        source_ids={}
        for source in sources:
            slug=prefix+'-'+source['table']
            item=datasets.get(slug) or studio.criar_fonte_sql(slug,'NFSe '+competencia+' - '+source['table'],
                MANAGED+'; '+LIMITS,domains[dominio],source['sql'],source['fields'],parametros={},apply=True,connection_id=conn_id)
            source_ids[source['table']]=item['id']
        tiles=[];indicator_ids=[]
        for spec in specs:
            slug=prefix+'-'+spec['key']
            existing=old_indicators.get(slug)
            if existing and existing['dataset_id']!=source_ids[spec['source']]:
                raise ValueError('Indicador existente aponta para outra fonte')
            if existing:
                item=existing
            else:
                studio.previa_indicador(source_ids[spec['source']],spec['definition'],limit=5)
                item=studio.criar_indicador(slug,spec['name'],source_ids[spec['source']],spec['definition'],spec['visualization'],
                    domain_id=domains[dominio],objetivo=spec['name'],formula='MAX por captura' if spec['source']=='resumo' else 'Agregacao por dimensoes da captura',
                    dono_negocio='Faturamento / TI',frequencia='sob_demanda',limitacoes=LIMITS,apply=True)
            indicator_ids.append(item['id'])
            tiles.append(dict(indicatorId=item['id'],title=spec['name'],visualization=spec['visualization']['type'],
                visualizationSettings={k:spec['visualization'][k] for k in ['numberFormat','casasDecimais']},
                **{k:spec[k] for k in ['section','x','y','w','h']}))
        dashboard=old_dashboards.get(prefix)
        if dashboard is None:
            dashboard=studio.criar_painel(prefix,'NFS-e - '+competencia,
                MANAGED+'; '+LIMITS,domains[dominio],tiles,apply=True)
            layout=dict(dashboard['layout'])
            layout['metadados']=[str(i) for i in source_ids.values()]
            dashboard=studio.atualizar_layout_painel(dashboard['id'],layout,apply=True)
        return dict(dry_run=False,painel_id=dashboard['id'],slug=dashboard['slug'],status=dashboard['status'],
            publicado=dashboard['status']=='published',publicacao_executada=False,fontes=source_ids,indicadores=indicator_ids,conexao_id=conn_id,
            captura=tables['resumo']['captura_id'],arquivo_sha256=plan['arquivo_sha256'],
            atualizacao='Executar esta ferramenta novamente atualiza a captura; nao agenda emissao nem altera o MV.')
