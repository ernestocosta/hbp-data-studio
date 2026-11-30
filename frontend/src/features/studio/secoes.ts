/**
 * Seções (abas) do painel: criar, renomear, duplicar, reordenar e excluir — tudo só no
 * estado da tela; vai para o servidor no "Salvar painel" (layout.secoes + layout.items +
 * layout.filtros). O backend confere as mesmas regras no PATCH — ver
 * backend/app/services/secoes_painel.py.
 *
 * A seção de um card é o nome em `tile.section` (vínculo pelo nome); filtros de página
 * apontam para a seção pelo nome (`secao`) e os de visual, para o card (`tile_id`).
 * Excluir uma seção tira só os cards (vínculos) do painel: os indicadores continuam em
 * "Meus indicadores".
 */
import { novoIdFiltro, type ConfigFiltros, type ItemFiltro } from "@/features/filtros/tipos";
import type { DashboardTile } from "./types";

export const SECAO_PADRAO = "Geral";
export const SECAO_MAX = 120;
export const MSG_MINIMO = "O painel precisa ter pelo menos uma seção.";

export type EstadoSecoes = { secoes: string[]; tiles: DashboardTile[]; filtros: ConfigFiltros };

const chave = (nome: string) => nome.toLocaleLowerCase("pt-BR");

export function secaoDoTile(tile: Pick<DashboardTile, "section">): string {
  return tile.section?.trim() || SECAO_PADRAO;
}

/** Ordem das abas de um layout salvo. Sem layout.secoes (painel antigo): "Geral" e as
 * seções na ordem dos cards — igual era antes. Com a lista, "Geral" é seção comum. */
export function secoesDoLayout(layout: unknown, tiles: Pick<DashboardTile, "section">[]): string[] {
  const lista = layout && typeof layout === "object" && !Array.isArray(layout) ? (layout as { secoes?: unknown }).secoes : undefined;
  const base = Array.isArray(lista) ? lista.filter((nome): nome is string => typeof nome === "string" && nome.trim() !== "").map((nome) => nome.trim()) : [SECAO_PADRAO];
  return secoesCoerentes(base.length ? base : [SECAO_PADRAO], tiles);
}

/** A lista com toda seção usada por algum card (as que faltam entram no fim). */
export function secoesCoerentes(secoes: string[], tiles: Pick<DashboardTile, "section">[]): string[] {
  const resultado = [...new Set(secoes)];
  for (const tile of tiles) {
    const secao = secaoDoTile(tile);
    if (!resultado.includes(secao)) resultado.push(secao);
  }
  return resultado.length ? resultado : [SECAO_PADRAO];
}

/** Mensagem de erro do nome (null = válido). `atual` = seção sendo renomeada. */
export function erroDoNome(nome: string, secoes: string[], atual?: string): string | null {
  const limpo = nome.trim();
  if (!limpo) return "Dê um nome à seção.";
  if (limpo.length > SECAO_MAX) return `O nome da seção aceita no máximo ${SECAO_MAX} caracteres.`;
  const repetida = secoes.find((secao) => secao !== atual && chave(secao) === chave(limpo));
  return repetida ? `Já existe uma seção chamada "${repetida}".` : null;
}

export function contarCards(tiles: Pick<DashboardTile, "section">[]): Record<string, number> {
  const contagem: Record<string, number> = {};
  for (const tile of tiles) contagem[secaoDoTile(tile)] = (contagem[secaoDoTile(tile)] ?? 0) + 1;
  return contagem;
}

export function criarSecao(estado: EstadoSecoes, nome: string): EstadoSecoes {
  return { ...estado, secoes: [...estado.secoes, nome.trim()] };
}

export function renomearSecao(estado: EstadoSecoes, de: string, para: string): EstadoSecoes {
  const novo = para.trim();
  if (novo === de) return estado;
  return {
    secoes: estado.secoes.map((secao) => (secao === de ? novo : secao)),
    tiles: estado.tiles.map((tile) => (secaoDoTile(tile) === de ? { ...tile, section: novo } : tile)),
    filtros: {
      ...estado.filtros,
      itens: estado.filtros.itens.map((item) => (item.nivel === "pagina" && (item.secao || SECAO_PADRAO) === de ? { ...item, secao: novo } : item)),
    },
  };
}

/** Move a seção para a posição `destino` (índice na lista final). */
export function moverSecao(estado: EstadoSecoes, nome: string, destino: number): EstadoSecoes {
  const sem = estado.secoes.filter((secao) => secao !== nome);
  if (sem.length === estado.secoes.length) return estado;
  const indice = Math.max(0, Math.min(destino, sem.length));
  return { ...estado, secoes: [...sem.slice(0, indice), nome, ...sem.slice(indice)] };
}

/** "Nome (cópia)", "Nome (cópia 2)"… — sem repetir nome existente. */
export function nomeDaCopia(nome: string, secoes: string[]): string {
  const cortar = (sufixo: string) => nome.slice(0, SECAO_MAX - sufixo.length).trimEnd() + sufixo;
  for (let n = 1; ; n++) {
    const candidato = cortar(n === 1 ? " (cópia)" : ` (cópia ${n})`);
    if (!secoes.some((secao) => chave(secao) === chave(candidato))) return candidato;
  }
}

/** Copia a seção logo à direita, com cópia dos cards (mesmos indicadores, ids novos) e
 * dos filtros da página e dos visuais copiados. */
export function duplicarSecao(estado: EstadoSecoes, nome: string, gerarId: () => string): { estado: EstadoSecoes; nova: string } {
  const nova = nomeDaCopia(nome, estado.secoes);
  const mapa = new Map<string, string>();
  const copias: DashboardTile[] = [];
  for (const tile of estado.tiles) {
    if (secaoDoTile(tile) !== nome) continue;
    const id = gerarId();
    mapa.set(tile.id, id);
    copias.push({ ...structuredClone(tile), id, section: nova });
  }
  const comCopias = (lista: string[] | undefined) => (lista ? [...lista, ...lista.filter((id) => mapa.has(id)).map((id) => mapa.get(id)!)] : lista);
  const itens: ItemFiltro[] = [];
  const barra = [...estado.filtros.barra];
  for (const item of estado.filtros.itens) {
    // Filtros de painel/página de outras seções passam a valer igual para as cópias.
    const atualizado: ItemFiltro = { ...item, ...(item.ignorar ? { ignorar: comCopias(item.ignorar) } : {}), ...(item.visuais ? { visuais: comCopias(item.visuais) } : {}) };
    itens.push(atualizado);
    const daSecao = item.nivel === "pagina" && (item.secao || SECAO_PADRAO) === nome;
    const doCard = item.nivel === "visual" && item.tile_id != null && mapa.has(item.tile_id);
    if (!daSecao && !doCard) continue;
    const id = novoIdFiltro();
    const trocar = (lista: string[] | undefined) => (lista ? lista.map((tile) => mapa.get(tile) ?? tile) : lista);
    itens.push({
      ...structuredClone(item),
      id,
      ...(daSecao ? { secao: nova, ignorar: trocar(item.ignorar), visuais: trocar(item.visuais) } : { tile_id: mapa.get(item.tile_id!) }),
    });
    const posicao = barra.indexOf(item.id);
    if (posicao >= 0) barra.splice(posicao + 1, 0, id);
  }
  for (const item of itens) {
    if (item.ignorar === undefined) delete item.ignorar;
    if (item.visuais === undefined) delete item.visuais;
  }
  let interacoes = estado.filtros.interacoes;
  if (interacoes) {
    const novas: Record<string, string[]> = {};
    for (const [origem, destinos] of Object.entries(interacoes)) {
      novas[origem] = comCopias(destinos)!;
      const copia = mapa.get(origem);
      if (copia) novas[copia] = destinos.map((destino) => mapa.get(destino) ?? destino);
    }
    interacoes = novas;
  }
  const indice = estado.secoes.indexOf(nome);
  return {
    nova,
    estado: {
      secoes: [...estado.secoes.slice(0, indice + 1), nova, ...estado.secoes.slice(indice + 1)],
      tiles: [...estado.tiles, ...copias],
      filtros: { ...estado.filtros, itens, barra, ...(interacoes ? { interacoes } : {}) },
    },
  };
}

/** Tira da configuração o que aponta para seção ou card que não existe mais. */
export function limparFiltros(filtros: ConfigFiltros, secoes: string[], tileIds: Set<string>): ConfigFiltros {
  const itens = filtros.itens
    .filter((item) => !(item.nivel === "pagina" && !secoes.includes(item.secao || SECAO_PADRAO)))
    .filter((item) => !(item.nivel === "visual" && !(item.tile_id && tileIds.has(item.tile_id))))
    .map((item) => {
      const limpo: ItemFiltro = { ...item };
      if (item.ignorar) {
        const ignorar = item.ignorar.filter((id) => tileIds.has(id));
        if (ignorar.length) limpo.ignorar = ignorar;
        else delete limpo.ignorar;
      }
      if (item.visuais) limpo.visuais = item.visuais.filter((id) => tileIds.has(id));
      return limpo;
    });
  const ids = new Set(itens.map((item) => item.id));
  const resultado: ConfigFiltros = { ...filtros, itens, barra: filtros.barra.filter((id) => ids.has(id)) };
  const interacoes = Object.fromEntries(
    Object.entries(filtros.interacoes ?? {})
      .filter(([origem]) => tileIds.has(origem))
      .map(([origem, destinos]) => [origem, destinos.filter((id) => tileIds.has(id))] as const)
      .filter(([, destinos]) => destinos.length > 0),
  );
  if (Object.keys(interacoes).length) resultado.interacoes = interacoes;
  else delete resultado.interacoes;
  return resultado;
}

/** Exclui a seção: tira os cards dela do painel (os indicadores ficam em "Meus
 * indicadores") e os filtros/interações que apontavam para ela ou para esses cards.
 * Recusa excluir a última seção. */
export function excluirSecao(estado: EstadoSecoes, nome: string): EstadoSecoes {
  if (!estado.secoes.includes(nome)) return estado;
  if (estado.secoes.length <= 1) throw new Error(MSG_MINIMO);
  const secoes = estado.secoes.filter((secao) => secao !== nome);
  const tiles = estado.tiles.filter((tile) => secaoDoTile(tile) !== nome);
  return { secoes, tiles, filtros: limparFiltros(estado.filtros, secoes, new Set(tiles.map((tile) => tile.id))) };
}

/** Seção que fica ativa depois de excluir `nome`: a da direita, ou a da esquerda. */
export function vizinhaDe(secoes: string[], nome: string): string | undefined {
  const indice = secoes.indexOf(nome);
  return secoes[indice + 1] ?? secoes[indice - 1];
}
