import { apiFetch } from "@/lib/api";

export type Fase = "recebido" | "levantamento" | "desenvolvimento" | "validacao" | "entregue";
export type Prioridade = "baixa" | "media" | "alta" | "urgente";
export type Fonte = "SOUL MV" | "GLPI" | "TOTVS RM" | "Planilha" | "Outra";

export const FASES: { id: Fase; label: string }[] = [
  { id: "recebido", label: "Recebido" },
  { id: "levantamento", label: "Levantamento" },
  { id: "desenvolvimento", label: "Desenvolvimento" },
  { id: "validacao", label: "Validação" },
  { id: "entregue", label: "Entregue" },
];

export const PRIORIDADES: { id: Prioridade; label: string; peso: number }[] = [
  { id: "urgente", label: "Urgente", peso: 4 },
  { id: "alta", label: "Alta", peso: 3 },
  { id: "media", label: "Média", peso: 2 },
  { id: "baixa", label: "Baixa", peso: 1 },
];

export const FONTES: Fonte[] = ["SOUL MV", "GLPI", "TOTVS RM", "Planilha", "Outra"];

export type Pedido = {
  id: number;
  codigo: string;
  titulo: string;
  solicitante: string | null;
  setor: string | null;
  prioridade: Prioridade;
  prazo: string | null; // "AAAA-MM-DD"
  fonte: Fonte;
  destino: string | null;
  descricao: string | null;
  notas: string | null;
  fase: Fase;
  travado: boolean;
  motivo: string | null;
  numero_chamado: string | null;
  criado: string;
  atualizado: string;
  entregue_em: string | null;
  // Calculados no backend no fuso America/Belem.
  atrasado: boolean;
  dias_atraso: number;
  prazo_hoje: boolean;
  entregue_no_mes: boolean;
};

export type HistoricoFase = { fase: Fase; em: string; ate: string | null; dias: number; atual: boolean };
export type PedidoDetalhe = Pedido & { historico: HistoricoFase[] };

export type Resumo = { pendentes: number; atrasados: number; aguardando: number; entregues_mes: number };
export type FilaResposta = { hoje: string; resumo: Resumo; itens: Pedido[] };

export type PedidoEntrada = {
  titulo: string;
  solicitante: string;
  setor: string;
  prioridade: Prioridade;
  prazo: string;
  fonte: Fonte;
  destino: string;
  descricao: string;
  notas: string;
  fase: Fase;
  travado: boolean;
  motivo: string;
  numero_chamado: string;
};

export const PEDIDO_VAZIO: PedidoEntrada = {
  titulo: "",
  solicitante: "",
  setor: "",
  prioridade: "media",
  prazo: "",
  fonte: "SOUL MV",
  destino: "",
  descricao: "",
  notas: "",
  fase: "recebido",
  travado: false,
  motivo: "",
  numero_chamado: "",
};

export function entradaDoPedido(p: Pedido): PedidoEntrada {
  return {
    titulo: p.titulo,
    solicitante: p.solicitante ?? "",
    setor: p.setor ?? "",
    prioridade: p.prioridade,
    prazo: p.prazo ?? "",
    fonte: p.fonte,
    destino: p.destino ?? "",
    descricao: p.descricao ?? "",
    notas: p.notas ?? "",
    fase: p.fase,
    travado: p.travado,
    motivo: p.motivo ?? "",
    numero_chamado: p.numero_chamado ?? "",
  };
}

export const CHAVE_FILA = ["fila-indicadores"] as const;
const BASE = "/fila-indicadores";

export const filaApi = {
  listar: () => apiFetch<FilaResposta>(BASE),
  obter: (id: number) => apiFetch<PedidoDetalhe>(`${BASE}/${id}`),
  criar: (dados: PedidoEntrada) =>
    apiFetch<PedidoDetalhe>(BASE, { method: "POST", body: JSON.stringify({ ...dados, prazo: dados.prazo || null }) }),
  atualizar: (id: number, dados: PedidoEntrada) =>
    apiFetch<PedidoDetalhe>(`${BASE}/${id}`, { method: "PUT", body: JSON.stringify({ ...dados, prazo: dados.prazo || null }) }),
  mudarFase: (id: number, fase: Fase) =>
    apiFetch<PedidoDetalhe>(`${BASE}/${id}/fase`, { method: "POST", body: JSON.stringify({ fase }) }),
  excluir: (id: number) => apiFetch<void>(`${BASE}/${id}`, { method: "DELETE" }),
};

export function indiceFase(fase: Fase): number {
  return FASES.findIndex((f) => f.id === fase);
}

export function rotuloFase(fase: Fase): string {
  return FASES.find((f) => f.id === fase)?.label ?? fase;
}

export function pesoPrioridade(p: Prioridade): number {
  return PRIORIDADES.find((x) => x.id === p)?.peso ?? 0;
}

/** Prioridade (maior primeiro) e depois prazo (mais cedo primeiro; sem prazo por último). */
export function compararPrioridadePrazo(a: Pedido, b: Pedido): number {
  const peso = pesoPrioridade(b.prioridade) - pesoPrioridade(a.prioridade);
  if (peso !== 0) return peso;
  if (a.prazo && b.prazo) return a.prazo.localeCompare(b.prazo);
  if (a.prazo) return -1;
  if (b.prazo) return 1;
  return 0;
}

const FUSO = "America/Belem";

/** "AAAA-MM-DD" → "dd/mm" sem passar por Date (evita deslocar o dia pelo fuso). */
export function diaMes(iso: string): string {
  const [, mes, dia] = iso.split("-");
  return `${dia}/${mes}`;
}

export function dataCurta(iso: string): string {
  const [ano, mes, dia] = iso.split("-");
  return `${dia}/${mes}/${ano}`;
}

export function dataHoraBelem(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: FUSO,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
