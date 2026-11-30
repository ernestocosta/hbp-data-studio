import type { FormatoColuna } from "@/lib/formatoNumero";
import type { Disposicao } from "./Disposicao";
import type { ConfigFiltros } from "@/features/filtros/tipos";
import type { OpcoesDados } from "@/features/paineis/carregamento";
import type { Granularidade, PeriodoRelativo } from "./periodos";

export type VisualizationType = "kpi" | "bar" | "line" | "table" | "planilha" | "donut" | "gauge" | "progress";

/** Tipo do campo no metadado (detectado pelo Oracle ou escolhido pelo usuário) — ver campos.ts. */
export type TipoCampo =
  | "texto"
  | "texto_longo"
  | "inteiro"
  | "decimal"
  | "moeda"
  | "data"
  | "data_hora"
  | "booleano"
  | "identificador";

export type CatalogField = {
  key: string;
  label: string;
  /** Tipo novo (texto, inteiro, decimal, moeda, data, data_hora, booleano, identificador…). */
  tipo?: TipoCampo | null;
  /** Tipo/rótulo escolhidos pelo usuário: a redetecção de tipos não mexe. */
  tipo_manual?: boolean;
  rotulo_manual?: boolean;
  data_type?: string;
  description?: string | null;
  kind?: "dimension" | "metric";
  default_aggregation?: string | null;
  is_filterable?: boolean;
};

export type StudioFilter = {
  field: string;
  operator: "eq" | "ne" | "in" | "gte" | "lte" | "contains";
  value: string;
};

export type VisualizationSettings = {
  showDataLabels: boolean;
  numberFormat: "number" | "currency" | "percent";
  /** Casas decimais fixas (1,40 e não 1,4); ausente = automático (até 2, compacto nos eixos). */
  casasDecimais?: number;
  /** Texto depois do número (ex.: "%" numa taxa já multiplicada por 100). */
  sufixo?: string;
  /** Casas decimais/sufixo por coluna — só Tabela e Planilha (chave = coluna da prévia).
   * Coluna sem entrada formata como antes. */
  formatoColunas?: Record<string, FormatoColuna>;
  orientation: "vertical" | "horizontal";
  /** Meta opcional — alimenta o widget de gauge (% da meta atingido) e o
   * subtítulo "de X" no KPI. Sem valor definido, o gauge mostra só o valor bruto. */
  goal?: number;
  // Ajustes de exibição escolhidos na prévia / no card (ver grafico.ts). Opcionais:
  // indicador salvo antes deles existirem usa os padrões de AJUSTES_PADRAO.
  /** Quantas categorias mostrar (0 = todas). Na linha, os últimos N pontos. */
  limite?: number;
  /** Com `limite`, soma o que sobrou numa barra/fatia "Outros". */
  agruparOutros?: boolean;
  ordem?: "auto" | "maior" | "menor" | "nome" | "original" | "manual";
  /** Ordem "manual" (cartões por categoria): rótulos originais na ordem escolhida. */
  ordemManual?: string[];
  legenda?: "auto" | "topo" | "base" | "direita" | "oculta";
  /** "auto" mostra o número em cada barra só quando cabe sem colidir. */
  rotulos?: "auto" | "sempre" | "nunca";
  posicaoRotulo?: "fora" | "dentro" | "centro";
  /** Barras: coluna (2ª dimensão) cujos valores viram séries, uma por valor, em vez de se sobrescreverem. */
  dividirPor?: string;
  /** Com `dividirPor` (ou várias medidas): barras empilhadas em vez de lado a lado. */
  empilhar?: boolean;
  conteudoRotulo?: "valor" | "percentual" | "ambos";
  /** Todas as categorias com espaço fixo e barra de rolagem, em vez de espremer. */
  rolagem?: boolean;
  efeito3d?: boolean;
  linhaMedia?: boolean;
  /** Tira o prefixo repetido ("INTERNACAO …") e passa CAIXA ALTA para Iniciais. */
  simplificarNomes?: boolean;
  /** Campo de data no Eixo: períodos sem registro aparecem com 0 (padrão: sim). */
  mostrarItensSemDados?: boolean;
  /** Cor principal das barras/linha quando o card não tem cor própria (editor do indicador). */
  corPrincipal?: string;
  /** Cor de cada categoria (chave = rótulo original), quando a pessoa pinta barra a barra. */
  coresCategorias?: Record<string, string>;
  /** Aparência do card de número (KPI) — aba Formatar → "Número (KPI)". */
  kpi?: EstiloKpi;
  /** Aparência da planilha (grade estilo weKnow) — aba Formatar → "Planilha". */
  planilha?: EstiloPlanilha;
  /** Barras/colunas: eixo das categorias (Y nas horizontais, X nas colunas) — ver eixos.tsx. */
  eixoCategorias?: EstiloEixoCategorias;
  /** Barras/colunas: eixo dos valores (X nas horizontais, Y nas colunas). */
  eixoValores?: EstiloEixoValores;
  /** Barras/colunas: aparência dos números em cada barra. */
  rotulosDados?: EstiloRotulosDados;
};

export type TituloEixo = { mostrar?: boolean; texto?: string; fonte?: string; tamanho?: number; cor?: string };

/** Eixo das categorias (aba Formatar → "Eixo Y/X (categorias)"). Tudo opcional. */
export type EstiloEixoCategorias = {
  mostrar?: boolean;
  fonte?: string;
  tamanho?: number;
  cor?: string;
  negrito?: boolean;
  italico?: boolean;
  /** Ausente = automática (acompanha o nome mais longo, até 40% do visual). */
  largura?: number;
  larguraUnidade?: "px" | "%";
  /** Padrão: "quebrar". */
  quandoNaoCouber?: "quebrar" | "encurtar" | "completo";
  maxLinhas?: 2 | 3;
  /** Colunas com "Mostrar completo" que não cabem: ângulo do nome (padrão -35°). */
  angulo?: number;
  alinhamento?: "esquerda" | "direita";
  titulo?: TituloEixo;
};

/** Eixo dos valores (aba Formatar → "Eixo X/Y (valores)"). */
export type EstiloEixoValores = {
  mostrar?: boolean;
  fonte?: string;
  tamanho?: number;
  cor?: string;
  minimo?: number;
  maximo?: number;
  grade?: boolean;
  corGrade?: string;
  estiloGrade?: "solido" | "tracejado" | "pontilhado";
  titulo?: TituloEixo;
};

/** Números em cada barra (aba Formatar → "Rótulos de dados"). */
export type EstiloRotulosDados = {
  fonte?: string;
  tamanho?: number;
  cor?: string;
  negrito?: boolean;
  italico?: boolean;
  fundo?: string;
};

/** Cor por regra numa coluna da planilha (ex.: dias até o prazo, do verde ao vermelho). */
export type RegraCorPlanilha = {
  /** Chave da coluna (a mesma do indicador). */
  coluna: string;
  /** Números: vale a primeira faixa com valor <= `ate`; faixa sem `ate` = qualquer valor acima das anteriores. Ordene do menor para o maior. */
  faixas?: { ate?: number; cor: string }[];
  /** Textos: cor por valor exato (ex.: "Prazo encerrado" → vermelho). */
  valores?: Record<string, string>;
  /** "linha" (padrão) tinge a linha inteira e destaca a célula da coluna; "celula" pinta só a célula. */
  aplicar?: "linha" | "celula";
};

/** Aparência da planilha (visual "planilha"): tudo opcional — sem nada, fica no padrão
 * (fonte do sistema, 15 px, cabeçalho em maiúsculas, linhas zebradas e destaque amarelo
 * na linha clicada). Ver PlanilhaVisual.tsx e a seção "Planilha" em FormatarVisual.tsx. */
export type EstiloPlanilha = {
  /** Família da fonte (mesma lista do título do card); vazio = padrão do sistema. */
  fonte?: string;
  /** Tamanho do texto das linhas, em px. */
  tamanhoFonte?: number;
  corTexto?: string;
  alinhamento?: "esquerda" | "centro" | "direita";
  /** Texto longo quebra em mais de uma linha (padrão: sim). */
  quebrarTexto?: boolean;
  /** Tamanho do texto do cabeçalho, em px. */
  tamanhoCabecalho?: number;
  maiusculasCabecalho?: boolean;
  corCabecalho?: string;
  corTextoCabecalho?: string;
  alinhamentoCabecalho?: "esquerda" | "centro" | "direita";
  /** Linhas alternadas com fundo diferente (padrão: sim). */
  zebra?: boolean;
  corZebra?: string;
  bordas?: "horizontal" | "grade" | "nenhuma";
  /** Clicar numa linha pinta ela com corDestaque (padrão: sim). */
  destacarAoClicar?: boolean;
  corDestaque?: string;
  /** Colunas de data: dd/mm ou dd/mm/aaaa (padrão). */
  formatoData?: "dd/mm" | "dd/mm/aaaa";
  /** Cores por valor/faixa de uma coluna (semáforo). Vale no Studio e nos painéis publicados. */
  regrasCor?: RegraCorPlanilha[];
};

/** Aparência do card de número (KPI). Tudo opcional: sem nada, fica como sempre foi
 * (rótulo "Resultado" em cima, número centralizado) — só que o número acompanha o
 * tamanho do card. Ver KpiVisual.tsx e a seção "Número (KPI)" em FormatarVisual.tsx. */
export type EstiloKpi = {
  /** Texto junto do número (padrão: "Resultado"). */
  rotulo?: string;
  mostrarRotulo?: boolean;
  posicaoRotulo?: "acima" | "abaixo";
  /** Em px; ausente = automático. */
  tamanhoRotulo?: number;
  corRotulo?: string;
  /** Rótulo em CAIXA ALTA espaçada (padrão: sim). */
  maiusculas?: boolean;
  /** Em px; ausente = automático (cresce/encolhe com o card). */
  tamanhoValor?: number;
  corValor?: string;
  negritoValor?: boolean;
  alinhamento?: "esquerda" | "centro" | "direita";
  vertical?: "topo" | "centro" | "base";
  /** "gradiente" (padrão), "nenhum" ou uma cor hex. */
  fundo?: string;
  /** Cartão com Eixo (um cartão por categoria): disposição dos cartões. */
  layoutCartoes?: "auto" | "coluna" | "linha" | "grade";
  /** "automatica": uma cor da paleta por categoria (texto branco/preto pelo contraste). */
  paletaCartoes?: "padrao" | "automatica";
  /** Cartão "Total" no início (total geral calculado no banco, na mesma consulta). */
  mostrarTotal?: boolean;
  rotuloTotal?: string;
};

export type CatalogDataset = {
  id: string;
  name: string;
  description?: string | null;
  domain?: string | null;
  fields: CatalogField[];
  metrics: CatalogField[];
  /** Conexão de onde vem o metadado (Conexões de dados); vazio = Oracle MV padrão. */
  conexao_id?: number | null;
  conexao_nome?: string | null;
  conexao_tipo?: string | null;
};

export type SqlLabColumn = {
  key: string;
  label: string;
  data_type: string;
};

export type SqlLabPreview = {
  columns: SqlLabColumn[];
  rows: Record<string, unknown>[];
  total_rows: number;
};

export type SqlLabFieldDraft = {
  key: string;
  label: string;
  data_type: "string" | "integer" | "number" | "date" | "datetime" | "boolean";
  semantic_type: "dimension" | "measure";
  default_aggregation:
    | "count"
    | "count_distinct"
    | "sum"
    | "sum_distinct"
    | "avg"
    | "avg_distinct"
    | "min"
    | "max"
    | "list"
    | "list_distinct"
    | "";
};

/** Uma tabela do catálogo de schema do MV (painel lateral do SQL Lab). */
export type OracleSchemaColumn = {
  name: string;
  data_type: string;
  nullable: boolean;
};

export type OracleSchemaTable = {
  name: string;
  columns: OracleSchemaColumn[];
};

export type OracleSchemaResponse = {
  owner: string;
  tables: OracleSchemaTable[];
};

/** Domínio/categoria que dá pra atribuir a uma fonte nova no SQL Lab — mesma tag
 * (FATURAMENTO, ASSISTENCIAL...) que as fontes prontas já têm. */
export type DomainOption = {
  id: number;
  slug: string;
  name: string;
};

export type UpdateFrequency =
  | ""
  | "tempo_real"
  | "diaria"
  | "semanal"
  | "mensal"
  | "trimestral"
  | "anual"
  | "sob_demanda";

export type DataClassification = "publico" | "interno" | "restrito" | "sensivel_lgpd";

/** Documentação de governança do indicador — ver docs/GOVERNANCA-DE-DADOS.md.
 * Opcional pra salvar como rascunho, mas exigida pelo backend antes de
 * aprovar/publicar (objective + formula_description). */
export type IndicatorDocumentation = {
  objective: string;
  formula_description: string;
  business_owner: string;
  technical_owner: string;
  update_frequency: UpdateFrequency;
  data_classification: DataClassification;
  known_limitations: string;
};

export type IndicatorDraft = IndicatorDocumentation & {
  name: string;
  description: string;
  dataset_id: string;
  visualization: VisualizationType;
  dimensions: string[];
  metrics: string[];
  /** Agregação e nome de cada campo em Valores (chave = campo; "*" = Contagem de
   * registros). Sem entrada, vale a agregação padrão do tipo (ver campos.ts). */
  medidas?: Record<string, MedidaConfig>;
  /** Nível de cada campo de data do Eixo (Ano, Trimestre, Mês…). Sem entrada: Mês. */
  granularidades?: Record<string, Granularidade>;
  filters: StudioFilter[];
  visualizationSettings: VisualizationSettings;
};

export type MedidaConfig = {
  aggregation: string;
  /** Nome escolhido no menu ▾ ("Quantidade de cirurgias"); sem ele, "Contagem de X". */
  label?: string;
};

export type IndicatorChangeLogEntry = {
  id: number;
  changed_by: string;
  changed_at: string;
  change_type: string;
  previous_status: string | null;
  new_status: string | null;
  justification: string | null;
};

export type SavedIndicator = IndicatorDraft & {
  id: number | string;
  created_at?: string;
};

export type IndicatorStatus = "draft" | "review" | "approved" | "published" | "archived";

/** Indicador já persistido, como devolvido por `GET /studio/indicators` — usado pra
 * listar/duplicar/publicar (diferente de `SavedIndicator`, que é só o retorno
 * imediato do save, sem status). */
export type IndicatorSummary = IndicatorDraft & {
  id: number | string;
  status: IndicatorStatus;
};

export type PreviewRow = Record<string, string | number | null>;

export type IndicatorPreview = {
  columns: string[];
  /** Rótulo de exibição por coluna (ex.: "Faturamento realizado" pra
   * `sum_valor_faturado`) — quando o backend não manda, cai no próprio key. */
  columnLabels?: Record<string, string>;
  /** Tipo de cada coluna (do metadado), quando o backend manda — booleano vira
   * Sim/Não, identificador é categoria (nunca série) e ordena como número. */
  columnTipos?: Record<string, TipoCampo>;
  /** Papel de cada coluna: dimensão (Eixo) ou medida (Valores). */
  columnPapeis?: Record<string, "dimensao" | "medida">;
  /** Dimensão de data agrupada por período (valor = início do período). */
  columnGranularidades?: Record<string, Granularidade>;
  /** Agregação de cada medida (count, sum…) — "Outros" por subtração só se for aditiva. */
  columnAgregacoes?: Record<string, string>;
  rows: PreviewRow[];
  /** Total de linhas do resultado antes do limite da prévia — para avisar quando o
   * gráfico mostra só parte das categorias. */
  total_rows?: number;
  value?: number | string | null;
  /** Total geral das medidas (pedido com incluir_total — cartão "Total"). */
  total?: Record<string, string | number | null> | null;
  query_duration_ms?: number;
};

/** Posição/tamanho livres no grid de 12 colunas do canvas (unidades de grid, não
 * pixels) — substituiu o antigo `size: "compact" | "wide" | "full"` de 3 tamanhos
 * fixos por drag/resize real via react-grid-layout. */
/** Cor de destaque do card, em hex (ex.: "#f43f5e") — escolhida livremente num
 * color picker (ver TileColorPicker em StudioPage.tsx), não mais restrita a um
 * conjunto fixo de tokens. `undefined`/ausente = sem cor de destaque (visual padrão
 * do card). */
export type TileColor = string;

/** Formatação de um texto do card (título/subtítulo) — aba Formatar → Geral. */
export type EstiloTexto = {
  visivel?: boolean;
  /** Só no subtítulo; o título usa o próprio title do card. */
  texto?: string;
  fonte?: string;
  tamanho?: number;
  negrito?: boolean;
  italico?: boolean;
  sublinhado?: boolean;
  cor?: string;
  fundo?: string;
  alinhamento?: "esquerda" | "centro" | "direita";
  quebra?: boolean;
};

/** Formatação do card no painel (estilo "Geral" do Power BI). Tudo opcional. */
export type EstiloCard = {
  /** Espaço interno do card, em px. */
  preenchimento?: { topo: number; direita: number; base: number; esquerda: number };
  /** Cor de fundo do card. */
  fundo?: string;
  titulo?: EstiloTexto;
  subtitulo?: EstiloTexto;
  divisor?: { visivel?: boolean; cor?: string; estilo?: "solido" | "tracejado" | "pontilhado"; largura?: number };
  /** Espaço entre o cabeçalho e o gráfico, em px. */
  espacoConteudo?: number;
};

export type DashboardTile = {
  id: string;
  indicator_id: number | string;
  title: string;
  visualization: VisualizationType;
  visualizationSettings?: VisualizationSettings;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Cor de destaque do card (barra lateral) — puramente visual, não afeta dado. */
  color?: TileColor;
  /** Formatação do card (aba Formatar → Geral): tamanho do título, subtítulo, divisor… */
  estilo?: EstiloCard;
  /** Seção/aba do dashboard a que o tile pertence — "Geral" pra tiles sem seção
   * explícita (dashboards antigos, de antes das seções existirem). */
  section?: string;
  /** Filtro extra só deste card, somado (nunca substitui) ao filtro global do
   * painel — ver `dashboardFiltersToPreviewBody` + merge em `TilePreview`. */
  filters?: StudioFilter[];
  /** Comentários deste card — anotações da equipe (ex.: "número provisório até
   * fechamento"), guardados junto do tile, sem tabela própria no backend. */
  comments?: TileComment[];
  preview?: IndicatorPreview;
  /** Aba "Dados" do Formatar: quando carregar, recarga periódica e cache do resultado. */
  dados?: OpcoesDados;
  /** Página fixa (Disposição "Fixo"): posição/tamanho livres em px da página, como no
   * Power BI. Sem isso, vale a conversão exata de x/y/w/h do grid (ver paginaFixa.ts). */
  pagina?: { x: number; y: number; w: number; h: number };
  /** Camada na página fixa ("Trazer para frente" / "Enviar para trás"): maior fica por cima. */
  z?: number;
  /** LGPD: indicador sensível aparece para quem não tem permissão com o nome do paciente abreviado. */
  lgpd_publico?: "abreviar_nome";
};

export type TileComment = {
  id: string;
  author: string;
  text: string;
  created_at: string;
};

/** Filtro global do painel — data (parâmetro de execução, ex.: dt_inicio/dt_fim) +
 * filtros de campo (aplicados por igualdade/comparação, ex.: cd_convenio) — propagado
 * pra `parameters`/`filters` da prévia de cada tile, em vez de cada card configurar o
 * próprio recorte de novo. */
export type DashboardFilters = {
  dtInicio: string;
  dtFim: string;
  filters: StudioFilter[];
  /** Campo de data que o filtro de período filtra (layout.periodo.campo); nos visuais de
   * outros metadados vale o campo ligado a ele na visão Modelo. */
  campoData?: { dataset: string; campo: string } | null;
  /** Período relativo (Últimos 6 meses…), calculado no Oracle a partir de SYSDATE. Com ele,
   * dtInicio/dtFim ficam vazios. */
  relativo?: PeriodoRelativo | null;
};

/** Convite de leitura pra um painel específico, fora do RBAC por domínio — ver
 * DashboardShareBar. Só existe papel "viewer" por enquanto (ver comentário no
 * schema do backend, `DashboardCollaboratorAdd`). */
export type DashboardCollaborator = {
  cd_usuario: string;
  role: string;
  added_by?: string;
  added_at?: string;
};

/** Envio periódico do link do painel por e-mail — ver DashboardShareBar e
 * `app/services/dashboard_schedule_service.py` no backend (não existe PDF em
 * anexo, o e-mail leva o link do painel público). */
export type DashboardSchedule = {
  enabled: boolean;
  frequency: "weekly" | "monthly";
  recipients: string[];
  last_sent_at?: string | null;
};

export type StudioDashboard = {
  id: number | string;
  name: string;
  description?: string | null;
  status?: string;
  share_token?: string | null;
  tiles?: DashboardTile[];
  layout?: DashboardTile[];
  filters?: DashboardFilters;
  /** Filtros em níveis (layout.filtros) — painel lateral "Filtros" e barra do topo. */
  filtros?: ConfigFiltros;
  /** Ordem das seções (abas) — layout.secoes, ou a derivada dos cards em painéis antigos (ver secoes.ts). */
  secoes?: string[];
  collaborators?: DashboardCollaborator[];
  schedule?: DashboardSchedule | null;
  /** Ids das fontes de dados ("metadados") deste painel — ver MetadadosModal. */
  metadados?: string[];
  /** Posições das caixas e ligações entre campos dos metadados — ver ModeloMetadados.tsx. */
  modelo?: ModeloMetadados;
  /** Pasta livre do painel (passo "Pastas" do Studio) — só organização, não é permissão. */
  /** Pasta de Painéis por setor (layout.pasta_id) — passo "Pastas" do Studio. */
  pastaId?: number;
  /** Dimensão do painel (layout.disposicao): livre ou página fixa — ver Disposicao.tsx. */
  disposicao?: Disposicao;
};

/** Um lado de uma ligação do modelo: campo `campo` do metadado (dataset) `dataset`. */
export type PontaRelacao = { dataset: string; campo: string };

/** Ligação entre um campo de um metadado e o campo equivalente de outro (ex.:
 * CD_CONVENIO ⇄ CD_CONVENIO). É o que leva o filtro cruzado de um gráfico pros outros. */
export type RelacaoMetadado = { id: string; origem: PontaRelacao; destino: PontaRelacao };

/** Exibição de modelo dos metadados do painel (`layout.modelo` do dashboard). */
export type ModeloMetadados = {
  posicoes: Record<string, { x: number; y: number }>;
  relacoes: RelacaoMetadado[];
};

/** Categoria clicada num gráfico do painel, aplicada como filtro nos outros. */
export type FiltroCruzado = {
  tileId: string;
  dataset: string;
  campo: string;
  valor: string | number | null;
  rotulo: string;
  /** Categoria de período (data no Eixo): filtra o intervalo inteiro do período. */
  granularidade?: Granularidade;
  /** Clique em "Outros": filtra o que NÃO está nestas categorias (as exibidas). */
  excluir?: (string | number)[];
};
