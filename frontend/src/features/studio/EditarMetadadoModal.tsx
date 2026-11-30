import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Code2, Database, LoaderCircle, RefreshCw, Search, X } from "lucide-react";

import { apiFetch, ApiError } from "@/lib/api";

import { OPCOES_DE_TIPO, ehTipoCampo, rotuloDoTipo, tipoDoCampo, tipoLegado } from "./campos";
import { ResumoSincronizacao, resumoEmFrase, type ResumoCampos } from "./ResumoSincronizacao";
import type { TipoCampo } from "./types";

/** Campo como o backend devolve em GET /studio/catalog (DatasetFieldRead). Guardamos
 * o objeto inteiro pra devolver no PATCH sem perder fórmula, parte de data etc. */
type CampoBruto = {
  id?: number;
  key: string;
  label: string;
  data_type: string;
  semantic_type?: "dimension" | "measure";
  default_aggregation?: string | null;
  is_filterable?: boolean;
  [extra: string]: unknown;
};

type DatasetBruto = {
  id: number | string;
  slug?: string;
  name: string;
  description?: string | null;
  sql_text?: string | null;
  /** Cache padrão da fonte (s): vazio = padrão; 0 = sem cache. */
  cache_seconds?: number | null;
  /** Intervalo mínimo da recarga periódica dos visuais (s). */
  min_refresh_seconds?: number | null;
  connection_id?: number | null;
  fields: CampoBruto[];
};

const AGREGACOES: { value: string; label: string }[] = [
  { value: "", label: "—" },
  { value: "sum", label: "Soma" },
  { value: "count", label: "Contagem" },
  { value: "count_distinct", label: "Contagem distinta" },
  { value: "avg", label: "Média" },
  { value: "median", label: "Mediana" },
  { value: "min", label: "Mínimo" },
  { value: "max", label: "Máximo" },
  { value: "sum_distinct", label: "Soma distinta" },
  { value: "avg_distinct", label: "Média distinta" },
  { value: "list", label: "Lista" },
  { value: "list_distinct", label: "Lista distinta" },
];

const SO_NUMERICAS = ["sum", "avg", "median", "sum_distinct", "avg_distinct"];

/** Tipo efetivo do campo (o gravado ou, em fonte antiga, o deduzido do data_type/nome). */
function tipoDoCampoBruto(campo: CampoBruto): TipoCampo {
  return tipoDoCampo({
    key: campo.key,
    data_type: campo.data_type,
    kind: campo.semantic_type === "measure" ? "metric" : "dimension",
    tipo: ehTipoCampo(campo.tipo) ? campo.tipo : null,
  });
}

function lerDatasets(resposta: unknown): DatasetBruto[] {
  const envelope = resposta as { datasets?: unknown[]; items?: unknown[] } | null;
  const lista = Array.isArray(resposta) ? resposta : envelope?.datasets ?? envelope?.items ?? [];
  return lista as DatasetBruto[];
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

/** Marcas da última "Atualizar campos" na lista: campos recém-adicionados e ausentes no SQL. */
type Marcas = { novos: Set<string>; ausentes: Set<string> };
const SEM_MARCAS: Marcas = { novos: new Set(), ausentes: new Set() };

/** Edita um metadado (fonte de dados) já escolhido no painel: nome, descrição e, por
 * campo, rótulo, papel (dimensão/medida), agregação padrão e se aparece nos filtros.
 * Grava via PATCH /studio/catalog/{id}. O SQL não muda aqui (botão "SQL" abre o editor
 * de Consultas SQL). "Atualizar campos" lê as colunas do SQL salvo no Oracle (sem trazer
 * linhas) e acrescenta as colunas novas como campos — POST .../campos/sincronizar. */
export function EditarMetadadoModal({
  datasetId,
  onClose,
  onViewSql,
}: {
  datasetId: string;
  onClose: () => void;
  onViewSql?: (datasetId: string) => void;
}) {
  const queryClient = useQueryClient();
  const catalogQuery = useQuery({
    queryKey: ["studio", "catalog"],
    queryFn: () => apiFetch<unknown>("/studio/catalog"),
    staleTime: 5 * 60 * 1000,
  });
  const original = useMemo(
    () => lerDatasets(catalogQuery.data).find((item) => String(item.id) === datasetId),
    [catalogQuery.data, datasetId],
  );

  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [campos, setCampos] = useState<CampoBruto[]>([]);
  const [busca, setBusca] = useState("");
  const [carregado, setCarregado] = useState(false);
  // Carregamento dos visuais: cache padrão (min) e recarga mínima (s) da fonte. Vazio = padrão.
  const [cacheMinutos, setCacheMinutos] = useState("");
  const [recargaMinima, setRecargaMinima] = useState("");
  // Retrato do formulário logo após carregar: diferente disso = alteração não salva.
  const [base, setBase] = useState("");
  // "Atualizar campos": resumo antes de gravar, campos ausentes marcados para remover e
  // as marcas que ficam na lista depois de confirmar.
  const [resumo, setResumo] = useState<ResumoCampos | null>(null);
  const [remover, setRemover] = useState<string[]>([]);
  const [marcas, setMarcas] = useState<Marcas>(SEM_MARCAS);
  const [mensagemCampos, setMensagemCampos] = useState<string | null>(null);

  useEffect(() => {
    if (!original || carregado) return;
    const camposIniciais = (original.fields ?? []).map((campo) => ({ ...campo }));
    const cacheInicial = typeof original.cache_seconds === "number" ? String(Math.round(original.cache_seconds / 60)) : "";
    const recargaInicial = typeof original.min_refresh_seconds === "number" ? String(original.min_refresh_seconds) : "";
    setNome(original.name ?? "");
    setDescricao(original.description ?? "");
    setCampos(camposIniciais);
    setCacheMinutos(cacheInicial);
    setRecargaMinima(recargaInicial);
    setBase(JSON.stringify([original.name ?? "", original.description ?? "", camposIniciais, cacheInicial, recargaInicial]));
    setCarregado(true);
  }, [original, carregado]);

  const alterado = carregado && JSON.stringify([nome, descricao, campos, cacheMinutos, recargaMinima]) !== base;
  // Só fontes do SQL Lab no Oracle MV têm colunas lidas do SQL.
  const podeAtualizarCampos = !!original?.sql_text && !original?.connection_id;
  const motivoSemAtualizar = !original
    ? ""
    : !podeAtualizarCampos
      ? "Disponível só para metadados com SQL no Oracle MV."
      : alterado
        ? "Salve ou cancele as alterações antes de atualizar os campos."
        : "";

  const salvar = useMutation({
    mutationFn: () => {
      const fields = campos.map((campo) => {
        const { id: _id, ...resto } = campo;
        void _id;
        return {
          ...resto,
          label: campo.label.trim() || campo.key,
          default_aggregation: campo.default_aggregation ? campo.default_aggregation : null,
        };
      });
      return apiFetch<unknown>("/studio/catalog/" + datasetId, {
        method: "PATCH",
        body: JSON.stringify({
          name: nome.trim(),
          description: descricao.trim() || null,
          fields,
          cache_seconds: cacheMinutos.trim() === "" ? null : Math.max(0, Math.round(Number(cacheMinutos) * 60)),
          min_refresh_seconds: recargaMinima.trim() === "" ? null : Math.max(30, Math.round(Number(recargaMinima))),
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["studio", "catalog"] });
      onClose();
    },
  });

  // Prévia: só lê as colunas (Oracle, nenhuma linha) e compara com os campos cadastrados.
  const previaCampos = useMutation({
    mutationFn: () =>
      apiFetch<ResumoCampos>("/studio/catalog/" + datasetId + "/campos/sincronizar", {
        method: "POST",
        body: JSON.stringify({ aplicar: false }),
      }),
    onMutate: () => {
      setMensagemCampos(null);
      aplicarCampos.reset();
    },
    onSuccess: (dados) => {
      setResumo(dados);
      setRemover([]);
    },
  });

  const aplicarCampos = useMutation({
    mutationFn: () =>
      apiFetch<ResumoCampos>("/studio/catalog/" + datasetId + "/campos/sincronizar", {
        method: "POST",
        body: JSON.stringify({ aplicar: true, remover }),
      }),
    onSuccess: async (dados) => {
      const removidos = new Set(dados.removidos.map((chave) => chave.toLowerCase()));
      setMarcas({
        novos: new Set(dados.campos.filter((campo) => campo.situacao === "novo").map((campo) => campo.key)),
        ausentes: new Set(
          dados.campos
            .filter((campo) => campo.situacao === "ausente" && !removidos.has(campo.key.toLowerCase()))
            .map((campo) => campo.key),
        ),
      });
      const partes = [dados.novos + " " + (dados.novos === 1 ? "campo adicionado" : "campos adicionados")];
      if (dados.removidos.length > 0) partes.push(dados.removidos.length + " " + (dados.removidos.length === 1 ? "removido" : "removidos"));
      setMensagemCampos(partes.join(", ") + ".");
      setResumo(null);
      setRemover([]);
      // Recarrega o catálogo (painel "Dados" do editor incluso) e a lista deste modal.
      await queryClient.invalidateQueries({ queryKey: ["studio", "catalog"] });
      setCarregado(false);
    },
  });

  function mudarCampo(key: string, patch: Partial<CampoBruto>) {
    setCampos((atual) => atual.map((campo) => (campo.key === key ? { ...campo, ...patch } : campo)));
  }

  function alternarRemover(key: string) {
    setRemover((atual) => (atual.includes(key) ? atual.filter((item) => item !== key) : [...atual, key]));
  }

  function mensagemDeErro(erro: unknown, padrao: string): string {
    return erro instanceof ApiError ? erro.message : padrao;
  }

  const termo = normalizar(busca);
  const visiveis = campos.filter((campo) => !termo || normalizar(campo.label + " " + campo.key).includes(termo));
  const erro = salvar.isError
    ? mensagemDeErro(salvar.error, "Não foi possível salvar o metadado.")
    : aplicarCampos.isError
      ? mensagemDeErro(aplicarCampos.error, "Não foi possível atualizar os campos.")
      : null;
  const totalNovos = resumo?.novos ?? 0;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="editar-metadado-titulo"
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-xl dark:bg-neutral-900"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-neutral-100 p-4 dark:border-neutral-800">
          <div className="flex min-w-0 items-center gap-2">
            <Database className="size-4 shrink-0 text-bp-primary" />
            <h2 id="editar-metadado-titulo" className="truncate font-semibold text-neutral-900 dark:text-neutral-100">
              Editar metadado <span className="text-bp-primary">{original?.name ?? datasetId}</span>
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {onViewSql && (
              <button
                type="button"
                onClick={() => onViewSql(datasetId)}
                title="Ver/alterar o SQL — ao salvar, os campos são atualizados com as colunas novas"
                className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
              >
                <Code2 className="size-3.5" /> SQL
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Fechar" className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800">
              <X className="size-4" />
            </button>
          </div>
        </div>

        {catalogQuery.isLoading ? (
          <div className="grid min-h-60 place-items-center text-sm text-neutral-500">
            <LoaderCircle className="size-5 animate-spin" />
          </div>
        ) : !original ? (
          <p className="p-6 text-sm text-neutral-500 dark:text-neutral-400">Metadado {datasetId} não encontrado no catálogo.</p>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                Nome
                <input
                  value={nome}
                  onChange={(event) => setNome(event.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-2.5 py-2 text-sm font-normal outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
              </label>
              <label className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                Descrição
                <input
                  value={descricao}
                  onChange={(event) => setDescricao(event.target.value)}
                  placeholder="opcional"
                  className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-2.5 py-2 text-sm font-normal outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
              </label>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                Cache padrão dos visuais (minutos)
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={cacheMinutos}
                  onChange={(event) => setCacheMinutos(event.target.value)}
                  placeholder={original.connection_id ? "padrão: 1 min" : "padrão: sem cache"}
                  className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-2.5 py-2 text-sm font-normal outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
                <span className="mt-1 block text-[11px] font-normal text-neutral-500 dark:text-neutral-400">Ex.: 30 para RH/TOTVS, 5 para fontes do MV de tempo real. 0 = sem cache.</span>
              </label>
              <label className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                Recarga mínima permitida (segundos)
                <input
                  type="number"
                  min={30}
                  value={recargaMinima}
                  onChange={(event) => setRecargaMinima(event.target.value)}
                  placeholder="padrão: 30"
                  className="mt-1 w-full rounded-md border border-neutral-200 bg-white px-2.5 py-2 text-sm font-normal outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
                <span className="mt-1 block text-[11px] font-normal text-neutral-500 dark:text-neutral-400">Nenhum visual desta fonte recarrega mais rápido que isto.</span>
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Campos ({campos.length})</p>
                <button
                  type="button"
                  onClick={() => previaCampos.mutate()}
                  disabled={!!motivoSemAtualizar || previaCampos.isPending || aplicarCampos.isPending}
                  title={motivoSemAtualizar || "Lê as colunas do SQL salvo no Oracle (sem trazer linhas) e mostra o que muda antes de gravar"}
                  className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-2 py-1 text-xs font-semibold text-neutral-600 hover:border-bp-primary hover:text-bp-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bp-primary disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-neutral-200 disabled:hover:text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
                >
                  <RefreshCw className={"size-3.5" + (previaCampos.isPending ? " animate-spin" : "")} />
                  {previaCampos.isPending ? "Lendo colunas…" : "Atualizar campos"}
                </button>
                {mensagemCampos && (
                  <span role="status" className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                    <CircleCheck className="size-3.5" /> {mensagemCampos}
                  </span>
                )}
              </div>
              <label className="relative block w-56">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
                <input
                  value={busca}
                  onChange={(event) => setBusca(event.target.value)}
                  placeholder="Filtrar campos…"
                  aria-label="Filtrar campos"
                  className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-7 pr-2 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                />
              </label>
            </div>
            {motivoSemAtualizar && alterado && (
              <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">{motivoSemAtualizar}</p>
            )}

            {previaCampos.isError && (
              <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
                {mensagemDeErro(previaCampos.error, "Não foi possível ler as colunas do SQL.")}
              </p>
            )}

            {resumo && (
              <div className="mt-2 space-y-2 rounded-lg border border-bp-primary/30 bg-white p-3 dark:bg-neutral-900">
                <ResumoSincronizacao resumo={resumo} remover={remover} onAlternarRemover={alternarRemover} />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setResumo(null);
                      setRemover([]);
                    }}
                    className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => aplicarCampos.mutate()}
                    disabled={aplicarCampos.isPending || (totalNovos === 0 && remover.length === 0)}
                    title={totalNovos === 0 && remover.length === 0 ? "Nada para gravar: " + resumoEmFrase(resumo) : undefined}
                    className="flex items-center gap-1.5 rounded-lg bg-bp-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
                  >
                    {aplicarCampos.isPending && <LoaderCircle className="size-3.5 animate-spin" />}
                    Confirmar
                  </button>
                </div>
              </div>
            )}

            <div className="mt-2 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
              <table className="w-full text-xs">
                <thead className="bg-neutral-50 text-left text-[10px] uppercase tracking-wide text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                  <tr>
                    <th className="px-2 py-1.5 font-semibold">Coluna</th>
                    <th className="px-2 py-1.5 font-semibold">Rótulo</th>
                    <th className="px-2 py-1.5 font-semibold">Tipo</th>
                    <th className="px-2 py-1.5 font-semibold">Papel</th>
                    <th className="px-2 py-1.5 font-semibold">Agregação</th>
                    <th className="px-2 py-1.5 text-center font-semibold">Filtro</th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((campo) => {
                    const novo = marcas.novos.has(campo.key);
                    const ausente = marcas.ausentes.has(campo.key);
                    return (
                      <tr
                        key={campo.key}
                        className={
                          "border-t border-neutral-100 dark:border-neutral-800 " +
                          (ausente ? "bg-amber-50/70 dark:bg-amber-950/20" : novo ? "bg-bp-primary/5" : "")
                        }
                      >
                        <td className="px-2 py-1 font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                          <span className="flex flex-wrap items-center gap-1.5">
                            {campo.key}
                            {novo && (
                              <span className="rounded bg-bp-primary/10 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-bp-primary">novo</span>
                            )}
                            {ausente && (
                              <span
                                title="A coluna não vem mais no SQL. O campo continua cadastrado; para remover, use Atualizar campos e marque Remover."
                                className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200"
                              >
                                ausente no SQL
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-2 py-1">
                          <input
                            value={campo.label}
                            aria-label={"Rótulo de " + campo.key}
                            onChange={(event) => mudarCampo(campo.key, { label: event.target.value, rotulo_manual: true })}
                            className="w-full min-w-40 rounded border border-neutral-200 bg-white px-1.5 py-1 outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                          />
                        </td>
                        <td className="px-2 py-1">
                          <select
                            value={tipoDoCampoBruto(campo)}
                            aria-label={"Tipo de " + campo.key}
                            title={campo.tipo_manual ? "Tipo escolhido à mão — a redetecção não muda" : "Tipo detectado pelo Oracle"}
                            onChange={(event) => {
                              const tipo = event.target.value as TipoCampo;
                              const numerico = tipo === "inteiro" || tipo === "decimal" || tipo === "moeda";
                              const soma = numerico && !/^(SN|TP)_/i.test(campo.key);
                              mudarCampo(campo.key, {
                                tipo,
                                tipo_manual: true,
                                data_type: tipoLegado(tipo),
                                semantic_type: soma ? "measure" : "dimension",
                                default_aggregation: soma
                                  ? campo.default_aggregation || "sum"
                                  : SO_NUMERICAS.includes(String(campo.default_aggregation))
                                    ? null
                                    : campo.default_aggregation,
                              });
                            }}
                            className={"rounded border bg-white px-1 py-1 dark:bg-neutral-800 dark:text-neutral-100 " + (campo.tipo_manual ? "border-bp-primary/50" : "border-neutral-200 dark:border-neutral-700")}
                          >
                            {OPCOES_DE_TIPO.map((opcao) => (
                              <option key={opcao.value} value={opcao.value}>
                                {opcao.label}
                              </option>
                            ))}
                            {!OPCOES_DE_TIPO.some((opcao) => opcao.value === tipoDoCampoBruto(campo)) && <option value={tipoDoCampoBruto(campo)}>{rotuloDoTipo(tipoDoCampoBruto(campo))}</option>}
                          </select>
                        </td>
                        <td className="px-2 py-1">
                          <select
                            value={campo.semantic_type ?? "dimension"}
                            aria-label={"Papel de " + campo.key}
                            onChange={(event) => {
                              const papel = event.target.value as "dimension" | "measure";
                              mudarCampo(campo.key, {
                                semantic_type: papel,
                                default_aggregation: papel === "dimension" ? null : campo.default_aggregation || "sum",
                              });
                            }}
                            className="rounded border border-neutral-200 bg-white px-1 py-1 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                          >
                            <option value="dimension">Dimensão</option>
                            <option value="measure">Medida</option>
                          </select>
                        </td>
                        <td className="px-2 py-1">
                          <select
                            value={campo.default_aggregation ?? ""}
                            aria-label={"Agregação de " + campo.key}
                            onChange={(event) => mudarCampo(campo.key, { default_aggregation: event.target.value || null })}
                            className="rounded border border-neutral-200 bg-white px-1 py-1 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                          >
                            {AGREGACOES.map((agregacao) => (
                              <option key={agregacao.value} value={agregacao.value}>
                                {agregacao.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1 text-center">
                          <input
                            type="checkbox"
                            aria-label={"Filtro por " + campo.key}
                            checked={campo.is_filterable !== false}
                            onChange={(event) => mudarCampo(campo.key, { is_filterable: event.target.checked })}
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {visiveis.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-2 py-3 text-center text-neutral-400">
                        Nenhum campo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-neutral-100 p-3 dark:border-neutral-800">
          {erro && <p role="alert" className="mr-auto text-xs text-red-600 dark:text-red-400">{erro}</p>}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!original || nome.trim().length < 2 || salvar.isPending}
            onClick={() => salvar.mutate()}
            className="flex items-center gap-2 rounded-lg bg-bp-primary px-5 py-2 text-sm font-semibold text-white hover:bg-bp-primary-hover disabled:opacity-50"
          >
            {salvar.isPending && <LoaderCircle className="size-4 animate-spin" />}
            Salvar
          </button>
        </div>
      </div>
    </div>
  );
}
