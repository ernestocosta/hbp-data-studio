/** Pasta de painéis (Painéis por setor › categoria › pasta › painéis), criada por quem
 * usa o Studio. O painel aponta pra pasta em "layout.pasta_id" — ver backend
 * app/api/routes/paineis.py. */
export type PastaPainel = {
  id: number;
  nome: string;
  domain_id: number | null;
  setor_slug: string;
  setor_nome: string;
  created_by: string;
  created_at: string;
};

/** Categoria (setor) de Painéis por setor — GET /paineis/categorias. "em_uso" lista o
 * que impede excluir (pastas, painéis, metadados…); vazio = pode excluir. */
export type CategoriaPainel = {
  id: number;
  slug: string;
  nome: string;
  total_pastas: number;
  total_paineis: number;
  em_uso: string[];
};

export const CHAVE_PASTAS = ["paineis", "pastas"] as const;
export const CHAVE_CATEGORIAS = ["paineis", "categorias"] as const;
