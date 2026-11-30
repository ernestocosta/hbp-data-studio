/** Cadastro de usuários do Studio (estilo weKnow) — ver backend
 * app/api/routes/usuarios.py. Contas locais, com senha própria (sem Soul MV). */

export type Papel = "visualizador" | "desenvolvedor" | "administrador" | "contato";

export const PAPEIS: { valor: Papel; rotulo: string; dica: string }[] = [
  { valor: "visualizador", rotulo: "Visualizador", dica: "Entra e vê só as pastas e painéis liberados." },
  { valor: "desenvolvedor", rotulo: "Desenvolvedor", dica: "Usa o Studio, metadados e consultas SQL (vê todos os painéis)." },
  { valor: "administrador", rotulo: "Administrador", dica: "Acesso total, inclusive ao cadastro de usuários." },
  { valor: "contato", rotulo: "Contato", dica: "Sempre marcado. Sozinho não entra no sistema (só recebe alertas)." },
];

export const ROTULO_PAPEL: Record<string, string> = Object.fromEntries(PAPEIS.map((p) => [p.valor, p.rotulo]));

export type GrupoRef = { id: number; nome: string };
export type UsuarioRef = { cd_usuario: string; nome: string };

export type UsuarioStudio = {
  cd_usuario: string;
  nome: string;
  email: string | null;
  celular: string | null;
  ativo: boolean;
  expirado: boolean;
  papeis: Papel[];
  expira_em: string | null;
  grupos: GrupoRef[];
  irrestrito: boolean;
  trocar_senha: boolean;
  pastas: number[];
  paineis: number[];
  criado_por: string | null;
};

export type UsuarioPayload = {
  cd_usuario: string;
  nome: string;
  email: string | null;
  celular: string | null;
  papeis: Papel[];
  ativo: boolean;
  senha: string | null;
  trocar_senha: boolean;
  expira_em: string | null;
  irrestrito: boolean;
  grupos: number[];
  pastas: number[];
  paineis: number[];
};

export type GrupoUsuarios = {
  id: number;
  nome: string;
  descricao: string | null;
  membros: UsuarioRef[];
  pastas: number[];
  paineis: number[];
};

export type GrupoPayload = {
  nome: string;
  descricao: string | null;
  membros: string[];
  pastas: number[];
  paineis: number[];
};

export type ArvorePainel = { id: number; nome: string; publicado: boolean };
export type ArvorePasta = { id: number; nome: string; paineis: ArvorePainel[] };
export type ArvoreCategoria = { id: number | null; nome: string; pastas: ArvorePasta[]; paineis: ArvorePainel[] };

export type Liberacoes = { pastas: number[]; paineis: number[] };

export const CHAVE_USUARIOS = ["admin", "usuarios"] as const;
export const CHAVE_GRUPOS = ["admin", "usuarios", "grupos"] as const;
export const CHAVE_ARVORE = ["admin", "usuarios", "arvore"] as const;

export function resumoLiberacoes(item: { pastas: number[]; paineis: number[]; irrestrito?: boolean }): string {
  if (item.irrestrito) return "Irrestrito";
  const partes: string[] = [];
  if (item.pastas.length) partes.push(`${item.pastas.length} pasta${item.pastas.length > 1 ? "s" : ""}`);
  if (item.paineis.length) partes.push(`${item.paineis.length} painel${item.paineis.length > 1 ? "is" : ""}`);
  return partes.join(", ") || "—";
}

export function formatarData(valor: string | null): string {
  if (!valor) return "";
  const [ano, mes, dia] = valor.slice(0, 10).split("-");
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : valor;
}
