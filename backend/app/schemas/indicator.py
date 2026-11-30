from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.services.weknow_formula import PARTES_DE_DATA

# SQLs herdados do weKnow chegam a ~30 mil caracteres (48 de 494 passam de 8 mil).
SQL_MAX_CHARS = 50_000

IndicatorStatus = Literal["draft", "review", "approved", "published", "archived"]
DatasetStatus = Literal["active", "inactive"]
UpdateFrequency = Literal[
    "tempo_real", "diaria", "semanal", "mensal", "trimestral", "anual", "sob_demanda"
]
DataClassification = Literal["publico", "interno", "restrito", "sensivel_lgpd"]


class DatasetFieldInput(BaseModel):
    key: str = Field(min_length=1, max_length=80, pattern=r"^[a-z][a-z0-9_]*$")
    label: str = Field(min_length=1, max_length=160)
    data_type: Literal["string", "integer", "number", "date", "datetime", "boolean"]
    semantic_type: Literal["dimension", "measure"] = "dimension"
    default_aggregation: (
        Literal[
            "count",
            "count_distinct",
            "sum",
            "sum_distinct",
            "avg",
            "avg_distinct",
            "min",
            "max",
            "list",
            "list_distinct",
            "median",
        ]
        | None
    ) = None
    format: str | None = None
    is_filterable: bool = True
    is_visible: bool = True
    sort_order: int = 0
    # Campo calculado (fórmula do weKnow: aggSum("X"), GetVar, div, If…) — não existe no SQL.
    formula: str | None = Field(default=None, max_length=8000)
    # Parte de data de outra coluna do dataset; `date_part` usa os códigos do weKnow.
    derived_from: str | None = Field(default=None, max_length=80, pattern=r"^[a-z][a-z0-9_]*$")
    date_part: int | None = None
    # Tipo novo (ver app.services.tipos_campo). Opcional: o front antigo só manda
    # data_type, e aí o backend preserva o que já estava salvo. Com tipo_manual o tipo foi
    # escolhido pelo usuário e a redetecção não mexe; idem rotulo_manual pro rótulo.
    tipo: (
        Literal[
            "texto",
            "texto_longo",
            "inteiro",
            "decimal",
            "moeda",
            "data",
            "data_hora",
            "booleano",
            "identificador",
        ]
        | None
    ) = None
    tipo_manual: bool = False
    rotulo_manual: bool = False

    @model_validator(mode="after")
    def _campo_derivado_consistente(self) -> "DatasetFieldInput":
        if (self.derived_from is None) != (self.date_part is None):
            raise ValueError("derived_from e date_part andam juntos.")
        if self.date_part is not None and self.date_part not in PARTES_DE_DATA:
            raise ValueError(f"date_part inválido: {self.date_part}.")
        if self.formula is not None and self.derived_from is not None:
            raise ValueError("Um campo é fórmula ou parte de data, não os dois.")
        return self


class FieldValidationRequest(BaseModel):
    """Campos de um dataset ainda não salvo, para conferir fórmulas e partes de data antes
    de criar a fonte (o importador do weKnow manda só os que passam)."""

    fields: list[DatasetFieldInput] = Field(min_length=1)


class FieldValidationResult(BaseModel):
    key: str
    ok: bool
    motivo: str | None = None
    # SQL gerado, guardado ao lado da fórmula original para conferência.
    sql: str | None = None
    agregada: bool | None = None
    # Coluna solta agregada por inferência (SUM/COUNT): conferir contra o weKnow.
    agregacao_implicita: bool = False


class CampoTipoUpdate(BaseModel):
    """Tipo e/ou nome amigável de um campo, escolhidos pelo usuário (Studio ou Metadados).
    Ficam marcados como manuais: a redetecção de tipos nunca sobrescreve."""

    tipo: (
        Literal[
            "texto",
            "texto_longo",
            "inteiro",
            "decimal",
            "moeda",
            "data",
            "data_hora",
            "booleano",
            "identificador",
        ]
        | None
    ) = None
    label: str | None = Field(default=None, min_length=1, max_length=160)


class RedeteccaoTiposRequest(BaseModel):
    """Sem `aplicar` só mostra o que mudaria (campo -> tipo antigo -> tipo novo)."""

    aplicar: bool = False


class MudancaDeTipoRead(BaseModel):
    key: str
    label: str
    tipo_antigo: str | None
    data_type_antigo: str
    semantic_type_antigo: str
    tipo_novo: str | None
    data_type_novo: str
    semantic_type_novo: str
    # ok | manual (tipo do usuário, fica) | sem_coluna | calculado
    situacao: str
    tipo_oracle: str | None = None
    muda: bool


class RedeteccaoTiposResponse(BaseModel):
    dataset_id: int
    aplicado: bool
    alterados: int
    campos: list[MudancaDeTipoRead]


class DatasetFieldRead(DatasetFieldInput):
    model_config = ConfigDict(from_attributes=True)
    id: int


class DatasetCreate(BaseModel):
    slug: str = Field(min_length=2, max_length=80, pattern=r"^[a-z][a-z0-9_-]*$")
    name: str = Field(min_length=2, max_length=160)
    description: str | None = None
    domain_id: int | None = None
    # Exatamente um dos dois: query_identifier aponta pra um executor fechado
    # já registrado no backend (deploy); sql_text é SQL governado escrito pela
    # equipe de BI direto no Studio (SQL Lab) — validado como SELECT-only na
    # hora de salvar e a cada execução, nunca concatenado com outro SQL.
    query_identifier: str | None = Field(default=None, min_length=3, max_length=120)
    sql_text: str | None = Field(default=None, min_length=10, max_length=SQL_MAX_CHARS)
    source: str = "mv_oracle"
    # Conexão (tela Conexões de dados) onde o sql_text roda; vazio/0 = Oracle MV padrão.
    connection_id: int | None = None
    # Cache padrão da fonte (linhas das fontes de outra conexão e resultado dos visuais):
    # vazio = 60 s em outra conexão / sem cache no Oracle MV; 0 = sem cache.
    cache_seconds: int | None = Field(default=None, ge=0, le=86_400)
    # Intervalo mínimo da recarga periódica dos visuais desta fonte (s); vazio = 30 s.
    min_refresh_seconds: int | None = Field(default=None, ge=30, le=86_400)
    status: DatasetStatus = "active"
    default_parameters: dict[str, Any] = Field(default_factory=dict)
    fields: list[DatasetFieldInput] = Field(min_length=1)


class DatasetUpdate(BaseModel):
    # `sql_text` propositalmente fora daqui: mudar o SQL de uma fonte que já
    # existe passa pelo fluxo de aprovação (POST .../submit + .../approve em
    # query_catalog.py), nunca por PATCH direto — ver docs/GOVERNANCA-DE-DADOS.md.
    name: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = None
    domain_id: int | None = None
    status: DatasetStatus | None = None
    default_parameters: dict[str, Any] | None = None
    cache_seconds: int | None = Field(default=None, ge=0, le=86_400)
    min_refresh_seconds: int | None = Field(default=None, ge=30, le=86_400)
    fields: list[DatasetFieldInput] | None = None


class DatasetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    slug: str
    name: str
    description: str | None
    domain_id: int | None
    domain_slug: str | None
    connection_id: int | None = None
    connection_name: str | None = None
    connection_type: str | None = None
    cache_seconds: int | None = None
    min_refresh_seconds: int | None = None
    query_identifier: str
    sql_text: str | None
    source: str
    status: str
    default_parameters: dict[str, Any]
    fields: list[DatasetFieldRead]
    created_by: str | None
    created_at: datetime
    updated_at: datetime


class CatalogResponse(BaseModel):
    datasets: list[DatasetRead]


class IndicatorCreate(BaseModel):
    slug: str = Field(min_length=2, max_length=100, pattern=r"^[a-z][a-z0-9_-]*$")
    name: str = Field(min_length=2, max_length=180)
    description: str | None = None
    dataset_id: int
    domain_id: int | None = None
    definition: dict[str, Any]
    visualization: dict[str, Any] = Field(default_factory=lambda: {"type": "kpi"})
    status: IndicatorStatus = "draft"
    # Documentação de governança — ver docs/GOVERNANCA-DE-DADOS.md. Opcional na
    # criação (rascunho), mas exigida pelo backend antes de aprovar/publicar
    # (ver `_validate_publish_documentation` em routes/indicators.py).
    objective: str | None = Field(default=None, max_length=2000)
    formula_description: str | None = Field(default=None, max_length=4000)
    business_owner: str | None = Field(default=None, max_length=120)
    technical_owner: str | None = Field(default=None, max_length=20)
    update_frequency: UpdateFrequency | None = None
    data_classification: DataClassification = "interno"
    known_limitations: str | None = Field(default=None, max_length=2000)


class IndicatorUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=180)
    description: str | None = None
    dataset_id: int | None = None
    domain_id: int | None = None
    definition: dict[str, Any] | None = None
    visualization: dict[str, Any] | None = None
    status: IndicatorStatus | None = None
    objective: str | None = Field(default=None, max_length=2000)
    formula_description: str | None = Field(default=None, max_length=4000)
    business_owner: str | None = Field(default=None, max_length=120)
    technical_owner: str | None = Field(default=None, max_length=20)
    update_frequency: UpdateFrequency | None = None
    data_classification: DataClassification | None = None
    known_limitations: str | None = Field(default=None, max_length=2000)
    # Não persistido no indicador — só alimenta o IndicatorChangeLog desta edição.
    change_justification: str | None = Field(default=None, max_length=2000)


class IndicatorRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    slug: str
    name: str
    description: str | None
    dataset_id: int
    domain_id: int | None
    domain_slug: str | None = None
    domain_name: str | None = None
    definition: dict[str, Any]
    visualization: dict[str, Any]
    status: str
    objective: str | None
    formula_description: str | None
    business_owner: str | None
    technical_owner: str | None
    update_frequency: str | None
    data_classification: str
    known_limitations: str | None
    created_by: str
    updated_by: str
    created_at: datetime
    updated_at: datetime


class IndicatorChangeLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    changed_by: str
    changed_at: datetime
    change_type: str
    previous_status: str | None
    new_status: str | None
    justification: str | None


class RuntimeFilter(BaseModel):
    field: str
    # "relative": período relativo {"n", "unidade", "incluir_atual"} (só campo de data).
    # "top": Top N por um valor {"n", "direcao", "por", "agregacao"} (só fonte do SQL Lab).
    # Lista fechada: cada operador vira um WHERE com bind em sql_agregado._filtro.
    operator: Literal[
        "eq", "ne", "in", "not_in", "gte", "lte", "gt", "lt", "contains", "starts_with",
        "is_empty", "not_empty", "relative", "top",
    ] = "eq"
    value: Any


# Hierarquia de data do Eixo — mesma lista fechada de sql_agregado.GRANULARIDADES.
Granularidade = Literal["year", "quarter", "month", "week", "day", "hour"]


class PreviewRequest(BaseModel):
    parameters: dict[str, Any] = Field(default_factory=dict)
    filters: list[RuntimeFilter] = Field(default_factory=list)
    # Até 5.000: planilha/tabela e gráfico com rolagem mostram tudo (ver LIMITE_SEM_CORTE).
    limit: int = Field(default=100, ge=1, le=5000)
    # Só confere a consulta (o Oracle valida SQL, colunas e tipos sem ler linhas). Usado
    # pelo importador do weKnow: prévia real de centenas de indicadores esgotava o pool.
    validate_only: bool = False
    # Cartão com Eixo: devolve também o total geral na mesma consulta (GROUPING SETS).
    incluir_total: bool = False
    # Drill no visual: nível de data por dimensão, por cima do "date_grain" da definição.
    granularidades: dict[str, Granularidade] = Field(default_factory=dict)
    # Traz as categorias de maior ("desc") ou menor ("asc") medida — base do "Outros".
    # "auto": maior→menor no Eixo de texto; mais recentes no Eixo de data.
    ordem_medida: Literal["desc", "asc", "auto"] | None = None
    # Limite de itens do visual (como o -1 do weKnow): -1/vazio = sem limite, 1..500.
    limite_itens: int | None = Field(default=None, ge=-1, le=500)


class DefinitionPreviewRequest(BaseModel):
    """Prévia de uma definição de indicador ainda não salva — builder do Studio,
    pra testar antes de persistir (ver rota `/studio/indicators/preview`)."""

    dataset_id: int
    definition: dict[str, Any]
    parameters: dict[str, Any] = Field(default_factory=dict)
    filters: list[RuntimeFilter] = Field(default_factory=list)
    # Até 5.000: planilha/tabela e gráfico com rolagem mostram tudo (ver LIMITE_SEM_CORTE).
    limit: int = Field(default=100, ge=1, le=5000)
    incluir_total: bool = False
    granularidades: dict[str, Granularidade] = Field(default_factory=dict)
    # "auto": maior→menor no Eixo de texto; mais recentes no Eixo de data.
    ordem_medida: Literal["desc", "asc", "auto"] | None = None
    # Limite de itens do visual (como o -1 do weKnow): -1/vazio = sem limite, 1..500.
    limite_itens: int | None = Field(default=None, ge=-1, le=500)


class PreviewColumn(BaseModel):
    key: str
    label: str
    data_type: str
    # Tipo novo detectado pelo Oracle (só na prévia do SQL Lab) — ver tipos_campo.
    tipo: str | None = None
    # "dimensao" (Eixo) ou "medida" (Valores) — o Cartão com Eixo vira um cartão por categoria.
    papel: Literal["dimensao", "medida"] | None = None
    # Dimensão de data agrupada por período (o valor é o início do período).
    granularidade: str | None = None
    # Agregação da medida (count, sum…; "formula" em campo calculado) — o front só
    # calcula "Outros" por subtração quando ela é aditiva.
    agregacao: str | None = None


class PreviewResponse(BaseModel):
    columns: list[PreviewColumn]
    rows: list[dict[str, Any]]
    total_rows: int
    # Total geral (só com incluir_total): medidas sem as dimensões.
    total: dict[str, Any] | None = None
    executed_at: datetime
    query_identifier: str
    # Quando os dados saíram do banco (no cache, é a hora da consulta original): o
    # "Atualizado há X min" do visual. HIT/MISS/JUNTOU/FORCADO/SEM_CACHE e validade (s).
    dados_de: datetime | None = None
    cache_status: str | None = None
    cache_ttl_s: int | None = None
    # Intervalo mínimo da recarga periódica permitido pela fonte (s).
    recarga_minima_s: int | None = None


class SqlPreviewRequest(BaseModel):
    """Testar um SQL antes de salvá-lo como dataset — SQL Lab do Studio."""

    sql_text: str = Field(min_length=10, max_length=SQL_MAX_CHARS)
    parameters: dict[str, Any] = Field(default_factory=dict)
    limit: int = Field(default=50, ge=1, le=200)
    # Conexão onde testar; vazio/0 = Oracle MV padrão.
    connection_id: int | None = None


class SqlPreviewResponse(BaseModel):
    columns: list[PreviewColumn]
    rows: list[dict[str, Any]]
    total_rows: int
    executed_at: datetime


class SchemaColumn(BaseModel):
    name: str
    data_type: str
    nullable: bool


class SchemaTable(BaseModel):
    name: str
    columns: list[SchemaColumn]


class OracleSchemaResponse(BaseModel):
    """Catálogo de tabelas/colunas liberado pro SQL Lab — ver
    catalogo_colunas.sql pra whitelist de tabelas e a razão de não incluir DBASGU."""

    owner: str
    tables: list[SchemaTable]


class DomainOption(BaseModel):
    """Domínio de acesso que o usuário do SQL Lab pode atribuir a uma fonte nova
    (mesma tag/categoria — FATURAMENTO, ASSISTENCIAL etc. — que as fontes prontas já
    têm). Restrito aos domínios que esse usuário pode escrever, não todo o catálogo."""

    id: int
    slug: str
    name: str


class DashboardCreate(BaseModel):
    slug: str = Field(min_length=2, max_length=100, pattern=r"^[a-z][a-z0-9_-]*$")
    name: str = Field(min_length=2, max_length=180)
    description: str | None = None
    domain_id: int | None = None
    status: IndicatorStatus = "draft"
    layout: dict[str, Any] = Field(
        default_factory=lambda: {"columns": 12, "rowHeight": 80}
    )
    items: list[dict[str, Any]] = Field(default_factory=list)
    filters: list[dict[str, Any]] = Field(default_factory=list)


class DashboardUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=180)
    description: str | None = None
    domain_id: int | None = None
    status: IndicatorStatus | None = None
    layout: dict[str, Any] | None = None
    items: list[dict[str, Any]] | None = None
    filters: list[dict[str, Any]] | None = None


class DashboardCollaboratorAdd(BaseModel):
    """Convite de leitura pra um painel específico, fora do RBAC por domínio —
    guardado em `layout.collaborators` (mesma coluna JSON de sempre, sem migração
    nova). Só papel `viewer` por enquanto: dar papel de edição a alguém sem
    creator/governance no domínio exigiria abrir uma exceção nas rotas de escrita
    (`EditorUser`), que hoje bloqueiam antes até de chegar no handler — decisão
    de segurança que não vale a pena tomar de raspão dentro dessa feature."""

    cd_usuario: str = Field(min_length=1, max_length=20)


class DashboardScheduleUpdate(BaseModel):
    """Envio periódico do link do painel por e-mail — guardado em
    `layout.schedule` (mesma coluna JSON de sempre). Ver
    `app/services/dashboard_schedule_service.py` pro que efetivamente dispara o
    envio: não existe anexo em PDF, o e-mail leva o link do painel público."""

    enabled: bool
    frequency: Literal["weekly", "monthly"]
    recipients: list[str] = Field(default_factory=list, max_length=20)


class DashboardRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    slug: str
    name: str
    description: str | None
    domain_id: int | None
    status: str
    layout: dict[str, Any]
    items: list[dict[str, Any]]
    filters: list[dict[str, Any]]
    share_token: str | None
    created_by: str
    updated_by: str
    created_at: datetime
    updated_at: datetime


class PublicDashboardTile(BaseModel):
    """Tile já resolvido (prévia calculada no servidor) — o link público nunca deixa
    o navegador do visitante escolher qual indicador consultar."""

    id: str
    title: str
    visualization: dict[str, Any]
    size: str
    # Coordenadas livres do grid (unidades, não pixels) do builder — opcionais pra
    # manter compatibilidade com painéis publicados antes do grid livre, que só
    # tinham `size`. Quando presentes, o front público reproduz o layout exato.
    x: int | None = None
    y: int | None = None
    w: int | None = None
    h: int | None = None
    # Formatacao do card (aba Formatar -> Geral do Studio) — so aparencia.
    estilo: dict[str, Any] | None = None
    # Página fixa: posição livre em px da página (x, y, w, h) e camada (z) do card.
    pagina: dict[str, int] | None = None
    z: int | None = None
    preview: PreviewResponse | None
    preview_error: str | None = None
    # Filtro de período do painel aplicado neste card (texto para o aviso no visual).
    periodo_aplicado: str | None = None
    # Filtros visíveis do painel que este card ignora ("Aplicar a") — aviso "Ignora: …".
    ignora: list[str] = Field(default_factory=list)
    # Em texto, para o relatório (PDF): filtros da barra que valem neste card (sem o período,
    # que já está em periodo_aplicado) e filtros fixos do próprio indicador (regra de negócio).
    filtros_aplicados: list[str] = Field(default_factory=list)
    regras_indicador: list[str] = Field(default_factory=list)
    # Seção/aba do card e fonte (metadado) do indicador — filtro cruzado no visualizador.
    section: str = "Geral"
    dataset: str | None = None
    # Sem dados ainda (consulta com sem_dados): o front pede em .../visual/{tile_id}.
    pendente: bool = False
    # Aba "Dados" do visual: carregamento (imediato/visivel/clique), recarga e cache.
    dados: dict[str, Any] | None = None
    # Intervalo mínimo de recarga permitido pela fonte (s).
    recarga_minima_s: int = 30


class PublicDashboardResponse(BaseModel):
    name: str
    description: str | None
    filters: list[dict[str, Any]]
    tiles: list[PublicDashboardTile]
    # Período em vigor (o salvo no painel ou o escolhido por quem está vendo).
    periodo: dict[str, Any] | None = None
    # Barra de filtros: só os visíveis (os ocultos nunca saem do servidor), na ordem.
    filtros: list[dict[str, Any]] = Field(default_factory=list)
    secoes: list[str] = Field(default_factory=list)
    # Barra de abas das seções: "topo" (padrão) ou "embaixo" (como no weKnow) —
    # layout.disposicao.abas do painel.
    abas_posicao: str = "topo"
    # Página fixa (layout.disposicao.modo == "fixo"): largura/altura da página e o que
    # fazer em tela pequena. None = painel livre (grid responsivo).
    disposicao: dict[str, Any] | None = None
    permitir_extras: bool = False
    # Campos que o visualizador pode usar no "+" (só com permitir_extras).
    campos_extras: list[dict[str, Any]] = Field(default_factory=list)


RequestStatus = Literal[
    "requested", "triage", "discovery", "development", "validation", "published"
]
RequestPriority = Literal["low", "normal", "high", "urgent"]


class IndicatorRequestCreate(BaseModel):
    title: str = Field(min_length=3, max_length=180)
    business_question: str = Field(min_length=10, max_length=4000)
    domain_slug: str = Field(min_length=2, max_length=50)
    priority: RequestPriority = "normal"
    desired_date: date | None = None
    notes: str | None = Field(default=None, max_length=4000)


class IndicatorRequestUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=180)
    business_question: str | None = Field(default=None, min_length=10, max_length=4000)
    domain_slug: str | None = Field(default=None, min_length=2, max_length=50)
    priority: RequestPriority | None = None
    owner: str | None = Field(default=None, max_length=20)
    status: RequestStatus | None = None
    desired_date: date | None = None
    notes: str | None = Field(default=None, max_length=4000)


class IndicatorRequestRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    business_question: str
    domain_slug: str
    priority: str
    requested_by: str
    owner: str | None
    status: str
    desired_date: date | None
    notes: str | None
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Filtros do painel em níveis (layout.filtros) — ver app/services/filtros_painel.py.


class ContextoFiltros(BaseModel):
    """Filtros do painel aberto no Studio (ainda não salvo): o backend resolve o que vale
    para este card — níveis, filtro cruzado e escolhas da Apresentação."""

    config: dict[str, Any] = Field(default_factory=dict)
    tile_id: str = Field(default="", max_length=80)
    secao: str = Field(default="Geral", max_length=120)
    modelo: dict[str, Any] | None = None
    escolhas: dict[str, Any] = Field(default_factory=dict)
    extras: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    cruzado: dict[str, Any] | None = None


class CacheVisual(BaseModel):
    """Aba "Dados" do visual: cache ligado/desligado e validade (0 = padrão da fonte)."""

    ligado: bool = True
    minutos: int = Field(default=0, ge=0, le=1440)


class TilePreviewRequest(PreviewRequest):
    contexto_filtros: ContextoFiltros | None = None
    # Botão atualizar do visual: ignora o cache (do visual e das linhas da fonte).
    forcar: bool = False
    cache_visual: CacheVisual | None = None


class ValoresRequest(BaseModel):
    """Lista de valores de um campo (filtro de lista no Studio)."""

    campo: str = Field(min_length=1, max_length=128)
    busca: str | None = Field(default=None, max_length=100)
    limite: int = Field(default=500, ge=1, le=500)
    parameters: dict[str, Any] = Field(default_factory=dict)
    filters: list[RuntimeFilter] = Field(default_factory=list)


class ValoresResponse(BaseModel):
    campo: str
    valores: list[Any]
    # Havia mais valores do que o limite: refine pela busca.
    mais: bool = False


class ConsultaPainelRequest(BaseModel):
    """O que quem visualiza escolheu na barra de filtros. Vale só para esta consulta:
    nada é gravado no painel."""

    escolhas: dict[str, Any] = Field(default_factory=dict)
    extras: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    cruzado: dict[str, Any] | None = None
    # Só a estrutura do painel (barra de filtros, abas, posição dos visuais), sem
    # consultar: cada visual busca os dados dele em .../visual/{tile_id}.
    sem_dados: bool = False


class ConsultaVisualRequest(ConsultaPainelRequest):
    """Dados de um visual do painel, com as mesmas escolhas da barra de filtros."""

    forcar: bool = False


class ExportarVisualRequest(ConsultaVisualRequest):
    """Exportar um visual (tabela/planilha) para Excel: mesmas escolhas da barra, mais o
    texto dos filtros aplicados como a tela mostra (vai no cabeçalho da planilha)."""

    filtros_texto: list[str] = Field(default_factory=list, max_length=40)


class ValoresPainelRequest(BaseModel):
    """Lista de valores de um chip da barra (filtro_id) ou de um filtro extra (+)."""

    filtro_id: str | None = Field(default=None, max_length=64)
    dataset: str | None = Field(default=None, max_length=20)
    campo: str | None = Field(default=None, max_length=128)
    secao: str | None = Field(default=None, max_length=120)
    busca: str | None = Field(default=None, max_length=100)
