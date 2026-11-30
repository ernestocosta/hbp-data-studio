import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Pencil, Plus, Search, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/app/useAuth";
import {
  ArvoreLiberacoes,
  Caixa,
  Campo,
  CampoSenha,
  MultiSelecao,
} from "@/features/admin/usuarios/componentes";
import {
  CHAVE_ARVORE,
  CHAVE_GRUPOS,
  CHAVE_USUARIOS,
  PAPEIS,
  ROTULO_PAPEL,
  formatarData,
  resumoLiberacoes,
  type ArvoreCategoria,
  type GrupoPayload,
  type GrupoUsuarios,
  type Liberacoes,
  type Papel,
  type UsuarioPayload,
  type UsuarioStudio,
} from "@/features/admin/usuarios/tipos";
import { apiFetch } from "@/lib/api";

type Aba = "usuarios" | "grupos";
type Edicao =
  | { tipo: "usuario"; item: UsuarioStudio | null }
  | { tipo: "grupo"; item: GrupoUsuarios | null };

const PAPEIS_COM_LOGIN: Papel[] = ["visualizador", "desenvolvedor", "administrador"];

function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : "Não foi possível salvar.";
}

/** Cadastro de usuários e grupos no estilo do weKnow. O admin cria a conta (com
 * senha própria, sem Soul MV), marca os papéis e libera as pastas/painéis de
 * "Painéis por setor" que a pessoa vai enxergar. */
export function UsuariosPage() {
  const [aba, setAba] = useState<Aba>("usuarios");
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [busca, setBusca] = useState("");
  const queryClient = useQueryClient();

  const usuariosQuery = useQuery({
    queryKey: CHAVE_USUARIOS,
    queryFn: () => apiFetch<UsuarioStudio[]>("/admin/usuarios"),
  });
  const gruposQuery = useQuery({
    queryKey: CHAVE_GRUPOS,
    queryFn: () => apiFetch<GrupoUsuarios[]>("/admin/usuarios/grupos"),
  });
  const arvoreQuery = useQuery({
    queryKey: CHAVE_ARVORE,
    queryFn: () => apiFetch<ArvoreCategoria[]>("/admin/usuarios/arvore"),
  });

  const recarregar = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: CHAVE_USUARIOS }),
      queryClient.invalidateQueries({ queryKey: CHAVE_GRUPOS }),
    ]);

  const excluirUsuario = useMutation({
    mutationFn: (item: UsuarioStudio) => apiFetch<void>(`/admin/usuarios/${encodeURIComponent(item.cd_usuario)}`, { method: "DELETE" }),
    onSuccess: async (_, item) => {
      await recarregar();
      toast.success(`Usuário ${item.nome} excluído.`);
    },
    onError: (erro) => toast.error(mensagemErro(erro)),
  });
  const excluirGrupo = useMutation({
    mutationFn: (item: GrupoUsuarios) => apiFetch<void>(`/admin/usuarios/grupos/${item.id}`, { method: "DELETE" }),
    onSuccess: async (_, item) => {
      await recarregar();
      toast.success(`Grupo ${item.nome} excluído.`);
    },
    onError: (erro) => toast.error(mensagemErro(erro)),
  });

  const termo = normalizar(busca.trim());
  const usuarios = useMemo(
    () =>
      (usuariosQuery.data ?? []).filter(
        (item) =>
          !termo ||
          normalizar(`${item.cd_usuario} ${item.nome} ${item.email ?? ""} ${item.grupos.map((g) => g.nome).join(" ")}`).includes(termo),
      ),
    [usuariosQuery.data, termo],
  );
  const grupos = useMemo(
    () => (gruposQuery.data ?? []).filter((item) => !termo || normalizar(`${item.nome} ${item.descricao ?? ""}`).includes(termo)),
    [gruposQuery.data, termo],
  );

  if (edicao) {
    const fechar = () => setEdicao(null);
    return edicao.tipo === "usuario" ? (
      <FormUsuario
        item={edicao.item}
        grupos={gruposQuery.data ?? []}
        arvore={arvoreQuery.data ?? []}
        arvoreCarregando={arvoreQuery.isLoading}
        onFechar={fechar}
        onSalvo={async () => {
          await recarregar();
          fechar();
        }}
      />
    ) : (
      <FormGrupo
        item={edicao.item}
        usuarios={usuariosQuery.data ?? []}
        arvore={arvoreQuery.data ?? []}
        arvoreCarregando={arvoreQuery.isLoading}
        onFechar={fechar}
        onSalvo={async () => {
          await recarregar();
          fechar();
        }}
      />
    );
  }

  const carregando = aba === "usuarios" ? usuariosQuery.isLoading : gruposQuery.isLoading;
  const comErro = aba === "usuarios" ? usuariosQuery.isError : gruposQuery.isError;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">
            {aba === "usuarios" ? "Cadastro de usuários" : "Grupos de usuários"}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Contas com senha própria (sem Soul MV). O que cada um vê em Painéis por setor depende das pastas e painéis liberados.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <input
              value={busca}
              onChange={(evento) => setBusca(evento.target.value)}
              placeholder="Buscar..."
              className="w-56 rounded-md border border-neutral-300 bg-white py-2 pl-3 pr-9 text-sm outline-none focus:border-bp-primary focus:ring-2 focus:ring-bp-primary/15 dark:border-neutral-700 dark:bg-neutral-900"
            />
            <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
          </div>
          <button
            type="button"
            onClick={() => setEdicao(aba === "usuarios" ? { tipo: "usuario", item: null } : { tipo: "grupo", item: null })}
            className="flex items-center gap-1.5 rounded-md bg-bp-primary px-4 py-2 text-sm font-semibold uppercase tracking-wide text-white shadow-sm hover:opacity-90"
          >
            <Plus className="size-4" />
            {aba === "usuarios" ? "Novo usuário" : "Novo grupo"}
          </button>
        </div>
      </div>

      <div className="flex gap-1 border-b border-neutral-200 dark:border-neutral-800">
        {(
          [
            ["usuarios", `Usuários (${usuariosQuery.data?.length ?? 0})`],
            ["grupos", `Grupos de usuários (${gruposQuery.data?.length ?? 0})`],
          ] as const
        ).map(([valor, rotulo]) => (
          <button
            key={valor}
            type="button"
            onClick={() => setAba(valor)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              aba === valor
                ? "border-bp-primary text-bp-primary"
                : "border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
            }`}
          >
            {rotulo}
          </button>
        ))}
      </div>

      <section className="overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800">
        {carregando ? (
          <p className="px-6 py-8 text-sm text-neutral-500">Carregando…</p>
        ) : comErro ? (
          <p className="px-6 py-8 text-sm text-red-600 dark:text-red-400">Não foi possível carregar.</p>
        ) : aba === "usuarios" ? (
          <TabelaUsuarios
            itens={usuarios}
            onEditar={(item) => setEdicao({ tipo: "usuario", item })}
            onExcluir={(item) => {
              if (window.confirm(`Excluir o usuário "${item.nome}" (${item.cd_usuario})? Ele perde o acesso na hora.`)) excluirUsuario.mutate(item);
            }}
          />
        ) : (
          <TabelaGrupos
            itens={grupos}
            onEditar={(item) => setEdicao({ tipo: "grupo", item })}
            onExcluir={(item) => {
              if (window.confirm(`Excluir o grupo "${item.nome}"? Os membros perdem as liberações que vinham dele.`)) excluirGrupo.mutate(item);
            }}
          />
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Tabelas                                                                    */
/* ------------------------------------------------------------------------ */

const TH = "px-5 py-3 text-left text-xs font-normal text-neutral-500 dark:text-neutral-400";
const TD = "px-5 py-3 align-middle text-sm text-neutral-800 dark:text-neutral-200";

function Acoes({ onEditar, onExcluir }: { onEditar: () => void; onExcluir: () => void }) {
  return (
    <div className="flex items-center justify-end gap-1">
      <button type="button" onClick={onEditar} title="Editar" className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-bp-primary dark:hover:bg-neutral-800">
        <Pencil className="size-4" />
      </button>
      <button type="button" onClick={onExcluir} title="Excluir" className="rounded p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950">
        <Trash2 className="size-4" />
      </button>
    </div>
  );
}

function TabelaUsuarios({ itens, onEditar, onExcluir }: {
  itens: UsuarioStudio[];
  onEditar: (item: UsuarioStudio) => void;
  onExcluir: (item: UsuarioStudio) => void;
}) {
  if (!itens.length) {
    return <p className="px-6 py-10 text-center text-sm text-neutral-500">Nenhum usuário cadastrado. Clique em “Novo usuário”.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="border-b border-neutral-200 dark:border-neutral-800">
          <tr>
            <th className={TH}>Nome de acesso</th>
            <th className={TH}>Nome</th>
            <th className={TH}>Ativo</th>
            <th className={TH}>Papéis</th>
            <th className={TH}>Data de expiração</th>
            <th className={TH}>Grupos de usuário</th>
            <th className={TH}>Liberações</th>
            <th className={TH} />
          </tr>
        </thead>
        <tbody>
          {itens.map((item) => (
            <tr key={item.cd_usuario} className="border-b border-neutral-100 last:border-b-0 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800/50">
              <td className={`${TD} font-mono text-xs`}>{item.cd_usuario}</td>
              <td className={TD}>
                {item.nome}
                {item.email && <span className="block text-xs text-neutral-400">{item.email}</span>}
              </td>
              <td className={TD}>
                {item.expirado ? <span className="text-amber-600">Expirado</span> : item.ativo ? "Sim" : <span className="text-red-600">Não</span>}
              </td>
              <td className={`${TD} leading-5`}>
                {item.papeis.map((papel, indice) => (
                  <span key={papel} className="block">
                    {ROTULO_PAPEL[papel] ?? papel}
                    {indice < item.papeis.length - 1 && ","}
                  </span>
                ))}
              </td>
              <td className={TD}>{formatarData(item.expira_em)}</td>
              <td className={TD}>{item.grupos.map((g) => g.nome).join(", ")}</td>
              <td className={`${TD} text-xs text-neutral-500`}>{resumoLiberacoes(item)}</td>
              <td className={TD}>
                <Acoes onEditar={() => onEditar(item)} onExcluir={() => onExcluir(item)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TabelaGrupos({ itens, onEditar, onExcluir }: {
  itens: GrupoUsuarios[];
  onEditar: (item: GrupoUsuarios) => void;
  onExcluir: (item: GrupoUsuarios) => void;
}) {
  if (!itens.length) {
    return (
      <p className="px-6 py-10 text-center text-sm text-neutral-500">
        Nenhum grupo cadastrado. Grupos (ex.: Controladoria, Diretoria) recebem liberações que valem para todos os membros.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="border-b border-neutral-200 dark:border-neutral-800">
          <tr>
            <th className={TH}>Código</th>
            <th className={TH}>Nome</th>
            <th className={TH}>Descrição</th>
            <th className={TH}>Membros</th>
            <th className={TH}>Liberações</th>
            <th className={TH} />
          </tr>
        </thead>
        <tbody>
          {itens.map((item) => (
            <tr key={item.id} className="border-b border-neutral-100 last:border-b-0 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800/50">
              <td className={TD}>{item.id}</td>
              <td className={TD}>{item.nome}</td>
              <td className={`${TD} text-neutral-500`}>{item.descricao}</td>
              <td className={TD}>{item.membros.map((m) => m.nome).join(", ") || <span className="text-neutral-400">—</span>}</td>
              <td className={`${TD} text-xs text-neutral-500`}>{resumoLiberacoes(item)}</td>
              <td className={TD}>
                <Acoes onEditar={() => onEditar(item)} onExcluir={() => onExcluir(item)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Formulários                                                                */
/* ------------------------------------------------------------------------ */

function Moldura({ trilha, titulo, children, onCancelar, salvando, rodapeExtra }: {
  trilha: string;
  titulo: string;
  children: ReactNode;
  onCancelar: () => void;
  salvando: boolean;
  rodapeExtra?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 sm:p-6">
      <nav className="flex items-center gap-1 text-sm text-neutral-500 dark:text-neutral-400">
        <button type="button" onClick={onCancelar} className="hover:text-bp-primary hover:underline">
          {trilha}
        </button>
        <ChevronRight className="size-4" />
        <span className="font-medium text-neutral-800 dark:text-neutral-200">{titulo.startsWith("Novo") ? "Inserção" : "Edição"}</span>
      </nav>
      <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">{titulo}</h1>
      {children}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {rodapeExtra}
        <button
          type="button"
          onClick={onCancelar}
          className="rounded-md border border-neutral-300 bg-white px-5 py-2 text-sm font-medium text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
        >
          Cancelar
        </button>
        <button
          type="submit"
          form="form-cadastro"
          disabled={salvando}
          className="rounded-md bg-bp-primary px-6 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-60"
        >
          {salvando ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </div>
  );
}

function Secao({ titulo, descricao, children }: { titulo: string; descricao?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg bg-white p-5 shadow-sm ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800">
      <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">{titulo}</h2>
      {descricao && <p className="mb-4 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">{descricao}</p>}
      <div className={descricao ? "" : "mt-4"}>{children}</div>
    </section>
  );
}

function uniao(listas: number[][]): number[] {
  return [...new Set(listas.flat())].sort((a, b) => a - b);
}

function FormUsuario({ item, grupos, arvore, arvoreCarregando, onFechar, onSalvo }: {
  item: UsuarioStudio | null;
  grupos: GrupoUsuarios[];
  arvore: ArvoreCategoria[];
  arvoreCarregando: boolean;
  onFechar: () => void;
  onSalvo: () => Promise<void>;
}) {
  const { usuario: logado } = useAuth();
  const editando = item !== null;
  const ehVoceMesmo = editando && logado?.cd_usuario === item.cd_usuario;
  const [papeis, setPapeis] = useState<Papel[]>(item?.papeis ?? ["visualizador", "contato"]);
  const [nome, setNome] = useState(item?.nome ?? "");
  const [email, setEmail] = useState(item?.email ?? "");
  const [celular, setCelular] = useState(item?.celular ?? "");
  const [ativo, setAtivo] = useState(item?.ativo ?? true);
  const [login, setLogin] = useState(item?.cd_usuario ?? "");
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [gruposSel, setGruposSel] = useState<number[]>(item?.grupos.map((g) => g.id) ?? []);
  const [expiraEm, setExpiraEm] = useState(item?.expira_em ?? "");
  const [trocarSenha, setTrocarSenha] = useState(item?.trocar_senha ?? !editando);
  const [irrestrito, setIrrestrito] = useState(item?.irrestrito ?? false);
  const [liberacoes, setLiberacoes] = useState<Liberacoes>({ pastas: item?.pastas ?? [], paineis: item?.paineis ?? [] });
  const [erro, setErro] = useState<string | null>(null);

  const temLogin = papeis.some((papel) => PAPEIS_COM_LOGIN.includes(papel));
  const veTudo = irrestrito || papeis.includes("administrador") || papeis.includes("desenvolvedor");
  const herdadas = useMemo<Liberacoes>(() => {
    const selecionados = grupos.filter((g) => gruposSel.includes(g.id));
    return { pastas: uniao(selecionados.map((g) => g.pastas)), paineis: uniao(selecionados.map((g) => g.paineis)) };
  }, [grupos, gruposSel]);

  const salvar = useMutation({
    mutationFn: (corpo: UsuarioPayload) =>
      editando
        ? apiFetch<UsuarioStudio>(`/admin/usuarios/${encodeURIComponent(item.cd_usuario)}`, { method: "PUT", body: JSON.stringify(corpo) })
        : apiFetch<UsuarioStudio>("/admin/usuarios", { method: "POST", body: JSON.stringify(corpo) }),
    onSuccess: async (salvo) => {
      toast.success(editando ? `Usuário ${salvo.nome} atualizado.` : `Usuário ${salvo.nome} criado. Login: ${salvo.cd_usuario}`);
      await onSalvo();
    },
    onError: (falha) => setErro(mensagemErro(falha)),
  });

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    if (nome.trim().length < 2) return setErro("Informe o nome.");
    if (!/^[A-Za-z0-9._-]{3,20}$/.test(login.trim())) {
      return setErro("Nome de acesso: de 3 a 20 caracteres, só letras, números, ponto, hífen ou sublinhado (sem espaço).");
    }
    if (senha !== confirmacao) return setErro("A confirmação não confere com a senha.");
    if (senha && senha.length < 6) return setErro("A senha precisa ter pelo menos 6 caracteres.");
    if (!editando && temLogin && !senha) return setErro("Informe a senha do novo usuário.");
    salvar.mutate({
      cd_usuario: login.trim(),
      nome: nome.trim(),
      email: email.trim() || null,
      celular: celular.trim() || null,
      papeis,
      ativo,
      senha: senha || null,
      trocar_senha: trocarSenha,
      expira_em: expiraEm || null,
      irrestrito,
      grupos: gruposSel,
      pastas: liberacoes.pastas,
      paineis: liberacoes.paineis,
    });
  }

  return (
    <Moldura
      trilha="Cadastro de usuários"
      titulo={editando ? `Editar usuário — ${item.nome}` : "Novo usuário"}
      onCancelar={onFechar}
      salvando={salvar.isPending}
    >
      <form id="form-cadastro" onSubmit={enviar} className="flex flex-col gap-4" autoComplete="off">
        <Secao titulo="Papéis">
          <MultiSelecao
            rotulo="Papéis"
            className="max-w-md"
            opcoes={PAPEIS.map((p) => ({
              valor: p.valor,
              rotulo: p.rotulo,
              dica: p.dica,
              travada: p.valor === "contato" || (ehVoceMesmo && p.valor === "administrador"),
            }))}
            valores={papeis}
            onChange={(valores) => setPapeis(PAPEIS.map((p) => p.valor).filter((p) => p === "contato" || valores.includes(p)))}
          />
          {!temLogin && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Só “Contato”: o cadastro não entra no sistema (serve para receber alertas).</p>}
        </Secao>

        <Secao titulo="Dados pessoais">
          <div className="grid gap-4 md:grid-cols-2">
            <Campo rotulo="Nome" obrigatorio value={nome} onChange={(e) => setNome(e.target.value)} maxLength={200} autoFocus />
            <Campo rotulo="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
            <Campo rotulo="Celular" value={celular} onChange={(e) => setCelular(e.target.value)} maxLength={30} placeholder="(91) 90000-0000" />
          </div>
        </Secao>

        <Secao titulo="Dados de acesso">
          <div className="grid gap-4 md:grid-cols-[auto_1fr_1fr_1fr] md:items-center">
            <Caixa marcado={ativo} onChange={setAtivo} rotulo="Ativo" disabled={ehVoceMesmo} />
            <Campo
              rotulo="Nome de acesso"
              obrigatorio
              value={login}
              onChange={(e) => setLogin(e.target.value.replace(/\s/g, ""))}
              disabled={editando}
              maxLength={20}
              title={editando ? "O nome de acesso não muda depois de criado." : "Login que a pessoa vai digitar (ex.: controladoria)"}
            />
            <CampoSenha
              rotulo={editando ? "Nova senha" : "Senha"}
              obrigatorio={!editando && temLogin}
              valor={senha}
              onChange={setSenha}
              placeholder={editando ? "Deixe vazio pra manter" : undefined}
            />
            <CampoSenha rotulo="Confirmar senha" valor={confirmacao} onChange={setConfirmacao} />
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <MultiSelecao
              rotulo="Grupos (usuários)"
              opcoes={grupos.map((g) => ({ valor: String(g.id), rotulo: g.nome, dica: g.descricao ?? undefined }))}
              valores={gruposSel.map(String)}
              onChange={(valores) => setGruposSel(valores.map(Number))}
              vazio="Nenhum grupo"
            />
            <Campo rotulo="Data de expiração" type="date" value={expiraEm} onChange={(e) => setExpiraEm(e.target.value)} />
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <Caixa marcado={trocarSenha} onChange={setTrocarSenha} rotulo="Solicitar alteração de senha no próximo acesso" />
            <Caixa
              marcado={irrestrito}
              onChange={setIrrestrito}
              rotulo="Acesso irrestrito"
              dica="Vê todos os painéis publicados de todas as pastas, sem precisar marcar nada."
            />
          </div>
        </Secao>

        <Secao
          titulo="Liberação de pastas e painéis"
          descricao="Marque o que este usuário pode abrir em Painéis por setor. O que vem dos grupos aparece marcado como “via grupo”."
        >
          {veTudo ? (
            <p className="rounded-md bg-bp-primary-muted px-4 py-3 text-sm text-bp-primary">
              {irrestrito
                ? "Acesso irrestrito: vê todos os painéis publicados."
                : "Administrador e Desenvolvedor já veem todos os painéis — as liberações abaixo só valem se tirar esses papéis."}
            </p>
          ) : null}
          <div className={veTudo ? "mt-4" : ""}>
            <ArvoreLiberacoes
              arvore={arvore}
              valor={liberacoes}
              onChange={setLiberacoes}
              herdadas={herdadas}
              desabilitada={irrestrito}
              carregando={arvoreCarregando}
            />
          </div>
        </Secao>

        {erro && <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{erro}</p>}
      </form>
    </Moldura>
  );
}

function FormGrupo({ item, usuarios, arvore, arvoreCarregando, onFechar, onSalvo }: {
  item: GrupoUsuarios | null;
  usuarios: UsuarioStudio[];
  arvore: ArvoreCategoria[];
  arvoreCarregando: boolean;
  onFechar: () => void;
  onSalvo: () => Promise<void>;
}) {
  const editando = item !== null;
  const [nome, setNome] = useState(item?.nome ?? "");
  const [descricao, setDescricao] = useState(item?.descricao ?? "");
  const [membros, setMembros] = useState<string[]>(item?.membros.map((m) => m.cd_usuario) ?? []);
  const [liberacoes, setLiberacoes] = useState<Liberacoes>({ pastas: item?.pastas ?? [], paineis: item?.paineis ?? [] });
  const [erro, setErro] = useState<string | null>(null);

  // Membros que já estão no grupo mas não são contas do Studio continuam na lista.
  const opcoesMembros = useMemo(() => {
    const opcoes = usuarios.map((u) => ({ valor: u.cd_usuario, rotulo: `${u.nome} (${u.cd_usuario})` }));
    for (const membro of item?.membros ?? []) {
      if (!opcoes.some((o) => o.valor === membro.cd_usuario)) opcoes.push({ valor: membro.cd_usuario, rotulo: `${membro.nome} (${membro.cd_usuario})` });
    }
    return opcoes;
  }, [usuarios, item]);

  const salvar = useMutation({
    mutationFn: (corpo: GrupoPayload) =>
      editando
        ? apiFetch<GrupoUsuarios>(`/admin/usuarios/grupos/${item.id}`, { method: "PUT", body: JSON.stringify(corpo) })
        : apiFetch<GrupoUsuarios>("/admin/usuarios/grupos", { method: "POST", body: JSON.stringify(corpo) }),
    onSuccess: async (salvo) => {
      toast.success(editando ? `Grupo ${salvo.nome} atualizado.` : `Grupo ${salvo.nome} criado.`);
      await onSalvo();
    },
    onError: (falha) => setErro(mensagemErro(falha)),
  });

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    if (nome.trim().length < 2) return setErro("Informe o nome do grupo.");
    salvar.mutate({
      nome: nome.trim(),
      descricao: descricao.trim() || null,
      membros,
      pastas: liberacoes.pastas,
      paineis: liberacoes.paineis,
    });
  }

  return (
    <Moldura trilha="Grupos de usuários" titulo={editando ? `Editar grupo — ${item.nome}` : "Novo grupo"} onCancelar={onFechar} salvando={salvar.isPending}>
      <form id="form-cadastro" onSubmit={enviar} className="flex flex-col gap-4" autoComplete="off">
        <Secao titulo="Dados do grupo">
          <div className="grid gap-4 md:grid-cols-2">
            <Campo rotulo="Nome" obrigatorio value={nome} onChange={(e) => setNome(e.target.value)} maxLength={100} autoFocus />
            <Campo rotulo="Descrição" value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={400} />
            <MultiSelecao
              rotulo="Membros"
              className="md:col-span-2"
              opcoes={opcoesMembros}
              valores={membros}
              onChange={setMembros}
              vazio="Nenhum membro"
            />
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            <UsersRound className="size-3.5" /> Tudo o que for liberado para o grupo vale para todos os membros.
          </p>
        </Secao>

        <Secao titulo="Liberação de pastas e painéis" descricao="Pastas e painéis que os membros do grupo podem abrir em Painéis por setor.">
          <ArvoreLiberacoes arvore={arvore} valor={liberacoes} onChange={setLiberacoes} carregando={arvoreCarregando} />
        </Secao>

        {erro && <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{erro}</p>}
      </form>
    </Moldura>
  );
}
