# Canvas da página fixa (estilo Power BI) e KPI que se ajusta ao card

## Problema 1: arrastar/redimensionar no modo "Página fixa 1920 × 1080"

### Diagnóstico (código da main)

- O canvas usa o react-grid-layout 2.2 com um compactador próprio (`resolverLayout`, StudioPage.tsx).
  Ao arrastar, o card arrastado fica onde a pessoa pôs e **todo card que encosta nele é
  empurrado para baixo, em cascata**.
- No modo fixo existe `maxLinhas = floor((altura - 16) / 52)` (20 linhas em 1080 px). A cada
  movimento, `foraDaPagina(resolvido, maxLinhas)` confere **todos** os cards do layout já
  resolvido. Se qualquer um passar da linha 20, a sombra fica vermelha
  (`posicao-invalida`) e, ao soltar, o grid é remontado na posição de antes: o card "não é solto".
- Consequências: (1) soltar um card perto de outros que já estão no meio/fim da página
  empurra a pilha para fora e o drop é recusado; (2) num painel em que algum card já passa
  da linha 20 (layout montado no modo livre e depois trocado para fixo), **todo** arraste
  fica vermelho, mesmo sem colisão; (3) o card nunca pode ficar por cima de outro.
- A escala (página a 50–69 %) não é a causa do vermelho: o `calcDragPosition` já tinha
  sido removido e o grid divide pela escala. Mas o grid continua preso a colunas de ~143 px
  e linhas de 52 px, então o card "pula" de célula em célula e não acompanha o cursor.
- Confirmação em tela: pendente de login com conta que abre o Studio (ver MR).

### Abordagem

Grade fina no react-grid-layout (ex.: células de 10 px, 192 colunas) foi avaliada e
descartada: o RGL continua resolvendo colisão/compactação por célula, só redimensiona pelo
canto que ele desenha, não tem guias de alinhamento nem camadas, e o encaixe nas guias
exigiria mexer na sombra interna do RGL a cada movimento. Em vez de trocar de biblioteca,
o modo fixo ganhou um canvas próprio, pequeno e sem dependência nova
(`CanvasPaginaFixa.tsx` + `paginaFixa.ts`). O modo responsivo continua no react-grid-layout,
sem mudança.

- Posição livre em px (x, y, largura, altura) salva em `layout.items[].pagina` e camada em
  `layout.items[].z`. Nada é compactado nem empurrado; sobreposição permitida.
- Arrasta pelo card inteiro (menos barra de ações, botões, campos, popovers). Clique sem
  mover continua sendo clique (seleção, filtro cruzado).
- 8 alças de redimensionar; guias inteligentes (bordas e centros dos outros cards e do
  centro/bordas da página, limiar de 6 px); "Ajustar à grade" (5/10/20/40 px) e grade
  visível, na janela Dimensão; setas movem 1 px (ou 1 célula da grade), Shift = 10×,
  Alt + setas mudam o tamanho; Esc cancela o arraste; o card não sai da página.
- O deslocamento do mouse é dividido pela escala da página: o card acompanha o cursor em
  qualquer zoom.
- "Trazer para frente" / "Enviar para trás" na barra de ações do card (só no modo fixo).

### Compatibilidade (painéis existentes)

- Sem `pagina` salvo, a posição vem da **mesma conta do react-grid-layout** (12 colunas,
  linha 36, margem 16, padding 16, largura da página): o painel abre exatamente onde estava.
  Nada é convertido no banco; o `pagina` só aparece quando alguém mexe no card.
- Ao mexer, o x/y/w/h do grid é recalculado (aproximado) para o modo livre e para quem ainda
  usa o grid (tela pequena com "Empilhar").
- Os painéis usam `layout.items` (nunca `dashboard.items`).

### Onde a página fixa é desenhada

| Lugar | Antes | Agora |
|---|---|---|
| Editor | react-grid-layout | CanvasPaginaFixa |
| Apresentação / PDF (impressão) | grid com margem 6 | PaginaFixaEstatica, mesmas posições do editor |
| Painéis por setor e link público | grid CSS de 12 colunas (ignorava o modo fixo) | página escalada à largura, mesmas posições e camadas |

## Problema 2: valor do KPI cortado em cards baixos

### Diagnóstico

- `AtualizadoHa` (carregamento.tsx) é `absolute bottom-0 right-0` e os selos de período/"ignora"
  são `absolute top-0`: em card baixo ficam por cima do número.
- O tamanho automático do número estimava 0,62 em por caractere e tinha piso de 14 px; o
  valor usava `truncate` (corte com reticências).
- A fonte definida à mão em "Formatar visual" substituía o automático: não encolhia.

### Correção

- Card de número: selos e "Atualizado há" em faixas próprias no fluxo (flex column, corpo
  `flex: 1; min-height: 0`), nunca por cima do valor.
- Tamanho medido de verdade (canvas `measureText`, `ajusteTexto.ts`) por largura e altura, via
  ResizeObserver. Navegador de referência: Chrome atual (testado no Chrome).
- Fonte definida à mão = teto; ainda encolhe se não couber. Rótulo interno some antes de o
  número perder tamanho.
- Card baixo (< 150 px): somem selo de período e "Atualizado há". Muito baixo (< 110 px):
  menos respiro e título menor. O número é o último a perder espaço.
- Vale para "Número (KPI)" e "Cartões por categoria", no editor, apresentação, PDF, Painéis
  por setor e link público. A apresentação (MR !48) não muda: lá o "Atualizado" já fica no
  cabeçalho.

## Desfazer/refazer e grade (revisão do MR)

- **Ctrl+Z** desfaz e **Ctrl+Y** (ou Ctrl+Shift+Z; Cmd no Mac) refaz mover, redimensionar
  (mouse, setas, Alt+setas) e mudar camada no canvas da página fixa (`historicoPagina.ts`).
  Cada passo guarda uma foto da posição/camada de todos os cards; título, filtros,
  formatação e dados não entram. Até 100 passos, zera ao trocar de painel, só na tela
  (vai para o servidor no "Salvar painel"). Dentro de campos de texto vale o desfazer do
  próprio campo; durante um arraste o Esc cancela.
- **"Ajustar à grade" ligado por padrão** (grade de 10 px). Painel sem `disposicao.grade` salva
  usa o padrão; só fica desligado quem desmarcar (`ajustar: false` salvo).
