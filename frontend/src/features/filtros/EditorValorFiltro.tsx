import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LoaderCircle, Search } from "lucide-react";

import { SeletorPeriodo, type ValorPeriodo } from "@/features/studio/SeletorPeriodo";
import { compararIdentificadores } from "@/features/studio/campos";
import {
  OPERADORES,
  ehCampoData,
  ehCampoNumerico,
  rotuloDoValor,
  type AgregacaoTopN,
  type TipoFiltro,
  type ValorAvancado,
  type ValorData,
  type ValorEscalar,
  type ValorFiltro,
  type ValorLista,
  type ValorTopN,
} from "./tipos";

export type ResultadoValores = { valores: ValorEscalar[]; mais: boolean };
export type BuscarValores = (busca: string) => Promise<ResultadoValores>;

const CAMPO = "rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs outline-none focus:border-bp-primary dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100";

/** Editor do valor de um filtro (padrão no Studio, escolha na barra do visualizador). */
export function EditorValorFiltro({
  tipo,
  tipoCampo,
  valor,
  onChange,
  buscarValores,
  chave,
  camposValor = [],
}: {
  tipo: TipoFiltro;
  tipoCampo?: string | null;
  valor: ValorFiltro;
  onChange: (valor: ValorFiltro) => void;
  /** Lista de valores (SELECT DISTINCT no backend). */
  buscarValores?: BuscarValores;
  /** Chave do cache da lista (filtro + fonte + campo). */
  chave: string;
  /** Top N: campos numéricos para "por". */
  camposValor?: { key: string; label: string }[];
}) {
  if (tipo === "lista") return <EditorLista tipoCampo={tipoCampo} valor={valor as ValorLista} onChange={onChange} buscarValores={buscarValores} chave={chave} />;
  if (tipo === "avancado") return <EditorAvancado tipoCampo={tipoCampo} valor={valor as ValorAvancado} onChange={onChange} />;
  if (tipo === "data") return <EditorData valor={valor as ValorData} onChange={onChange} />;
  return <EditorTopN valor={valor as ValorTopN} onChange={onChange} camposValor={camposValor} />;
}

function useDebounce<T>(valor: T, ms: number): T {
  const [atual, setAtual] = useState(valor);
  useEffect(() => {
    const t = window.setTimeout(() => setAtual(valor), ms);
    return () => window.clearTimeout(t);
  }, [valor, ms]);
  return atual;
}

function mesmoValor(a: ValorEscalar, b: ValorEscalar): boolean {
  return a === b || (a !== null && b !== null && String(a) === String(b));
}

function EditorLista({ tipoCampo, valor, onChange, buscarValores, chave }: { tipoCampo?: string | null; valor: ValorLista; onChange: (valor: ValorFiltro) => void; buscarValores?: BuscarValores; chave: string }) {
  const [busca, setBusca] = useState("");
  const buscaAtrasada = useDebounce(busca.trim(), 300);
  const consulta = useQuery({
    queryKey: ["filtros", "valores", chave, buscaAtrasada],
    queryFn: () => (buscarValores ? buscarValores(buscaAtrasada) : Promise.resolve({ valores: [], mais: false })),
    enabled: Boolean(buscarValores),
    staleTime: 60 * 1000,
  });
  const selecionados = valor.valores ?? [];
  const todos = selecionados.length === 0;
  const opcoes = [...(consulta.data?.valores ?? [])];
  if (tipoCampo === "identificador") opcoes.sort(compararIdentificadores);
  // Escolhidos que não vieram na lista (busca ou limite) continuam visíveis para desmarcar.
  const extras = selecionados.filter((item) => !opcoes.some((opcao) => mesmoValor(opcao, item)));
  const marcado = (item: ValorEscalar) => selecionados.some((s) => mesmoValor(s, item));
  function alternar(item: ValorEscalar) {
    const proximos = marcado(item) ? selecionados.filter((s) => !mesmoValor(s, item)) : [...selecionados, item];
    onChange({ valores: proximos, excluir: valor.excluir ?? false });
  }
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-900">
        <Search className="size-3.5 shrink-0 text-neutral-400" />
        <input value={busca} onChange={(event) => setBusca(event.target.value)} placeholder="Buscar valores…" className="w-full bg-transparent text-xs outline-none dark:text-neutral-100" />
        {consulta.isFetching && <LoaderCircle className="size-3.5 shrink-0 animate-spin text-bp-primary" />}
      </label>
      <div className="max-h-56 space-y-0.5 overflow-y-auto pr-1 text-xs">
        <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 font-semibold hover:bg-neutral-50 dark:hover:bg-neutral-800">
          <input type="checkbox" checked={todos} onChange={() => onChange({ valores: [], excluir: false })} />
          Selecionar tudo
        </label>
        {[...extras, ...opcoes].map((item, indice) => (
          <label key={String(item) + "|" + indice} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-neutral-50 dark:hover:bg-neutral-800">
            <input type="checkbox" checked={!todos && marcado(item)} onChange={() => alternar(item)} />
            <span className={"truncate " + (item === null || item === "" ? "italic text-neutral-400" : "text-neutral-700 dark:text-neutral-200")}>{rotuloDoValor(item, tipoCampo)}</span>
          </label>
        ))}
        {consulta.isError && <p className="px-1 py-1 text-red-600 dark:text-red-400">Não foi possível carregar os valores.</p>}
        {!consulta.isFetching && !consulta.isError && opcoes.length === 0 && <p className="px-1 py-1 text-neutral-400">Nenhum valor encontrado.</p>}
        {consulta.data?.mais && <p className="px-1 pt-1 text-[10px] text-neutral-400">Mostrando os primeiros 500 — use a busca para achar outros.</p>}
      </div>
      {!todos && (
        <label className="flex items-center gap-1.5 text-[11px] text-neutral-600 dark:text-neutral-300">
          <input type="checkbox" checked={valor.excluir ?? false} onChange={(event) => onChange({ valores: selecionados, excluir: event.target.checked })} />
          Mostrar tudo, exceto os selecionados
        </label>
      )}
    </div>
  );
}

function EditorAvancado({ tipoCampo, valor, onChange }: { tipoCampo?: string | null; valor: ValorAvancado; onChange: (valor: ValorFiltro) => void }) {
  const numero = ehCampoNumerico(tipoCampo);
  const data = ehCampoData(tipoCampo);
  // "maior/menor que" só em número e data; texto usa contém/começa com/é/não é.
  const opcoes = OPERADORES.filter((item) => !item.comparacao || numero || data);
  const operador = OPERADORES.find((item) => item.value === valor.operador);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <select value={valor.operador} onChange={(event) => onChange({ operador: event.target.value as ValorAvancado["operador"], valor: valor.valor })} className={CAMPO} aria-label="Condição">
        {opcoes.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
      {!operador?.semValor && (
        <input
          type={data ? "date" : numero ? "number" : "text"}
          value={valor.valor === null || valor.valor === undefined ? "" : String(valor.valor).slice(0, data ? 10 : undefined)}
          onChange={(event) => {
            const texto = event.target.value;
            const convertido: ValorEscalar = texto === "" ? null : numero && Number.isFinite(Number(texto)) ? Number(texto) : texto;
            onChange({ operador: valor.operador, valor: convertido });
          }}
          placeholder="valor"
          aria-label="Valor"
          className={CAMPO + " min-w-0 flex-1"}
        />
      )}
    </div>
  );
}

function paraPeriodo(valor: ValorData): ValorPeriodo {
  if (valor.modo === "relativo") return { tipo: "relativo", relativo: valor.relativo };
  if (valor.modo === "absoluto") return { tipo: "absoluto", de: valor.de ?? "", ate: valor.ate ?? "" };
  return { tipo: "nenhum" };
}

function dePeriodo(valor: ValorPeriodo): ValorData {
  if (valor.tipo === "relativo") return { modo: "relativo", relativo: valor.relativo };
  if (valor.tipo === "absoluto") return { modo: "absoluto", de: valor.de || null, ate: valor.ate || null };
  return { modo: "nenhum" };
}

function EditorData({ valor, onChange }: { valor: ValorData; onChange: (valor: ValorFiltro) => void }) {
  return (
    <div className="text-xs">
      <SeletorPeriodo valor={paraPeriodo(valor)} onChange={(novo) => onChange(dePeriodo(novo))} />
      <p className="mt-1.5 text-[10px] text-neutral-400">Data relativa calculada no Oracle a partir da data de hoje (SYSDATE).</p>
    </div>
  );
}

const AGREGACOES: { value: AgregacaoTopN; label: string }[] = [
  { value: "sum", label: "Soma" },
  { value: "avg", label: "Média" },
  { value: "min", label: "Mínimo" },
  { value: "max", label: "Máximo" },
  { value: "count", label: "Contagem" },
];

function EditorTopN({ valor, onChange, camposValor }: { valor: ValorTopN; onChange: (valor: ValorFiltro) => void; camposValor: { key: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <select value={valor.direcao} onChange={(event) => onChange({ ...valor, direcao: event.target.value === "bottom" ? "bottom" : "top" })} className={CAMPO} aria-label="Superior ou inferior">
        <option value="top">Superior</option>
        <option value="bottom">Inferior</option>
      </select>
      <input
        type="number"
        min={1}
        max={1000}
        value={valor.n}
        onChange={(event) => {
          const n = Math.floor(Number(event.target.value));
          if (Number.isFinite(n) && n >= 1 && n <= 1000) onChange({ ...valor, n });
        }}
        className={CAMPO + " w-16"}
        aria-label="Quantidade"
      />
      <span className="text-neutral-500">por</span>
      <select
        value={valor.por}
        onChange={(event) => onChange({ ...valor, por: event.target.value, agregacao: event.target.value === "*" ? "count" : valor.agregacao === "count" ? "sum" : valor.agregacao })}
        className={CAMPO + " max-w-40"}
        aria-label="Valor"
      >
        <option value="*">Contagem de registros</option>
        {camposValor.map((campo) => (
          <option key={campo.key} value={campo.key}>
            {campo.label}
          </option>
        ))}
      </select>
      {valor.por !== "*" && (
        <select value={valor.agregacao} onChange={(event) => onChange({ ...valor, agregacao: event.target.value as AgregacaoTopN })} className={CAMPO} aria-label="Agregação">
          {AGREGACOES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
