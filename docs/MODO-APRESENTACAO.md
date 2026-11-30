# Modo apresentação — ajuste à tela

Vale só no Studio › **Apresentação** (o modo de edição, a visualização normal e o
Painéis por setor › Tela cheia não mudam neste MR).

- **Ajuste à tela:** o painel inteiro é escalado para caber na janela (padrão), com
  controles discretos no rodapé: Ajustar à tela, Ajustar à largura e zoom −/+ com a
  porcentagem. Recalcula ao redimensionar.
  - Página fixa: usa a largura da página e a altura do conteúdo (sem a sobra em branco);
    pode ampliar até 200% em telas maiores.
  - Painel livre: enche a largura sem esticar; com poucos cards fica em 100% (não amplia).
- **Tela cheia de verdade**, por cima do menu do app. Esc ou "Sair" saem.
- **Cabeçalho compacto** (título, filtros, "Atualizado há X min", atualizar, sair) em uma
  linha, que se esconde sozinho e volta ao passar o mouse no topo.
- **Cards enxutos:** menos margem, padding, borda e sombra (só na tela — o x/y/w/h salvo
  não muda).
- **Selos:** período só quando o card tem período próprio; "Atualizado" único no
  cabeçalho; card desatualizado ou com erro ganha só um ícone no canto, com tooltip.
  Nada fica por cima do gráfico.
- **Gráficos:** barras horizontais com rótulo em uma linha ("…" + tooltip) e eixo X
  sempre visível; barras por data tentam o rótulo na horizontal (data curta) antes de
  inclinar; rosca limitada ao card com legenda ao lado.
- **KPI:** respeita os tamanhos salvos em cada card (a apresentação só escala).

Componentes reaproveitáveis (para levar ao Painéis por setor depois):
`frontend/src/features/studio/apresentacao/EscalaApresentacao.tsx` e
`CabecalhoApresentacao.tsx`.

## Rolagem das barras ao trocar o período (bug do CID)

Gráficos com muitas categorias ficam numa caixa com rolagem. Antes, ao trocar o período
ou um filtro, os dados novos entravam no mesmo container e o `scrollTop` antigo ficava
(o navegador só o limita ao novo máximo): as primeiras barras sumiam no topo — caso do
"I - Infecciosas e parasitárias" no "Atestados por capítulo de CID".

Agora o container recebe uma `key` com a lista de categorias exibidas: quando ela muda, a
caixa é recriada e começa do topo (ou do início, nas colunas). Se só os valores mudam
(atualização automática), a posição é mantida. Vale no Studio em qualquer modo
(editor, visualização e apresentação). Painéis por setor fica para o próximo MR.

## Acabamento (contraste do KPI e rótulos cortados)

- **Título do KPI**: a cor salva em "Cor do rótulo" é respeitada, a menos que fique ilegível
  no tema atual (contraste < 3:1 com o fundo do card). Aí o card usa a cor padrão do tema e o
  Formatar mostra "Cor ajustada no tema escuro/claro para manter a leitura." O valor salvo não muda.
- **Barras horizontais**: a área dos nomes reserva 16 px além do texto (o Recharts afasta 8 e o
  nosso tick mais 6, + 2 de folga). Antes eram 12 e o nome mais longo saía 2–3 px pela esquerda.
  Nome longo encurta no fim com "…", nome inteiro no tooltip.
- **Colunas (datas)**: o 1º nome, inclinado ou centralizado, ganha margem esquerda quando o eixo
  de valores e a meia coluna não bastam — o "01/10" deixa de aparecer como "/10".

Vale no Studio todo (editor, visualização, apresentação e painéis publicados, que usam o mesmo gráfico).
O eixo X fixo embaixo da caixa com rolagem ficou para um MR próprio.
