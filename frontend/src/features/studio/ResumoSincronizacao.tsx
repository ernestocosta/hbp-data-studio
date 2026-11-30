import { AlertTriangle, CircleCheck, Plus } from "lucide-react";

import { ehTipoCampo, nomeDaAgregacao, rotuloDoTipo } from "./campos";

/** Situação de cada campo no MERGE campos x colunas do SQL (backend: sincronizar_campos.py). */
export type SituacaoCampo = "novo" | "sem_mudanca" | "ausente" | "calculado" | "fora_do_padrao";

export type CampoSincronizado = {
  key: string;
  label: string;
  situacao: SituacaoCampo;
  tipo: string | null;
  data_type: string;
  semantic_type: string;
  default_aggregation: string | null;
  is_filterable: boolean;
  /** Posição no SELECT; null = não veio do SQL. */
  posicao: number | null;
  coluna_oracle: string | null;
  motivo: string | null;
  /** Só nos ausentes: blocos (indicadores) e painéis que ainda usam o campo. */
  uso?: { indicadores: string[]; paineis: string[] } | null;
};

/** Resposta de POST /studio/catalog/{id}/campos/sincronizar e /admin/queries/dataset/{id}/campos/previa. */
export type ResumoCampos = {
  dataset_id: number;
  aplicado: boolean;
  novos: number;
  sem_mudanca: number;
  ausentes: number;
  calculados: number;
  fora_do_padrao: number;
  removidos: string[];
  campos: CampoSincronizado[];
};

function plural(n: number, singular: string, pluralForm: string): string {
  return n + " " + (n === 1 ? singular : pluralForm);
}

/** "6 campos novos, 12 sem mudança, 0 ausentes no SQL". */
export function resumoEmFrase(resumo: Pick<ResumoCampos, "novos" | "sem_mudanca" | "ausentes">): string {
  return [
    plural(resumo.novos, "campo novo", "campos novos"),
    resumo.sem_mudanca + " sem mudança",
    plural(resumo.ausentes, "ausente no SQL", "ausentes no SQL"),
  ].join(", ");
}

function rotuloTipo(tipo: string | null): string {
  return tipo && ehTipoCampo(tipo) ? rotuloDoTipo(tipo) : tipo ?? "—";
}

/** Resumo do que a sincronização vai gravar, com a escolha de remover campos ausentes no SQL.
 * Usado no modal "Editar metadado" (Atualizar campos) e na confirmação do Salvar do SQL. */
export function ResumoSincronizacao({
  resumo,
  remover,
  onAlternarRemover,
}: {
  resumo: ResumoCampos;
  remover: string[];
  onAlternarRemover: (key: string) => void;
}) {
  const novos = resumo.campos.filter((campo) => campo.situacao === "novo");
  const ausentes = resumo.campos.filter((campo) => campo.situacao === "ausente");
  const foraDoPadrao = resumo.campos.filter((campo) => campo.situacao === "fora_do_padrao");
  const nadaMuda = novos.length === 0 && ausentes.length === 0 && foraDoPadrao.length === 0;

  return (
    <section aria-label="Resumo da atualização de campos" className="space-y-2 text-xs">
      <p className="flex items-center gap-1.5 font-semibold text-neutral-800 dark:text-neutral-100">
        {nadaMuda ? <CircleCheck className="size-3.5 shrink-0 text-emerald-600" /> : <Plus className="size-3.5 shrink-0 text-bp-primary" />}
        {resumoEmFrase(resumo)}
        {resumo.fora_do_padrao > 0 && <span className="font-normal text-red-700 dark:text-red-400">· {plural(resumo.fora_do_padrao, "coluna fora do padrão", "colunas fora do padrão")}</span>}
      </p>
      {nadaMuda && <p className="text-neutral-500 dark:text-neutral-400">Os campos já batem com as colunas do SQL.</p>}

      {novos.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
          <table className="w-full">
            <caption className="bg-neutral-50 px-2 py-1.5 text-left font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
              Campos que vão ser adicionados
            </caption>
            <thead className="text-left text-[10px] uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              <tr className="border-t border-neutral-100 dark:border-neutral-800">
                <th className="px-2 py-1 font-semibold">Coluna</th>
                <th className="px-2 py-1 font-semibold">Rótulo</th>
                <th className="px-2 py-1 font-semibold">Tipo</th>
                <th className="px-2 py-1 font-semibold">Papel</th>
                <th className="px-2 py-1 font-semibold">Agregação</th>
              </tr>
            </thead>
            <tbody>
              {novos.map((campo) => (
                <tr key={campo.key} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td className="px-2 py-1 font-mono text-[11px] text-neutral-600 dark:text-neutral-300">{campo.key}</td>
                  <td className="px-2 py-1 text-neutral-800 dark:text-neutral-100">{campo.label}</td>
                  <td className="px-2 py-1 text-neutral-600 dark:text-neutral-300">{rotuloTipo(campo.tipo)}</td>
                  <td className="px-2 py-1 text-neutral-600 dark:text-neutral-300">{campo.semantic_type === "measure" ? "Medida" : "Dimensão"}</td>
                  <td className="px-2 py-1 text-neutral-600 dark:text-neutral-300">{campo.default_aggregation ? nomeDaAgregacao(campo.default_aggregation) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {ausentes.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="size-3.5 shrink-0" /> Ausentes no SQL — continuam cadastrados, a não ser que você marque para remover
          </p>
          <ul className="space-y-1.5">
            {ausentes.map((campo) => {
              const blocos = campo.uso?.indicadores ?? [];
              const paineis = campo.uso?.paineis ?? [];
              const emUso = blocos.length + paineis.length > 0;
              const marcado = remover.includes(campo.key);
              return (
                <li key={campo.key} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <div className="min-w-0 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-1.5">
                      <span className={"rounded px-1.5 py-0.5 font-mono " + (emUso ? "bg-red-600 font-semibold text-white" : "bg-amber-100 dark:bg-amber-900/50")}>{campo.key}</span>
                      {campo.label !== campo.key && <span>{campo.label}</span>}
                    </p>
                    {emUso ? (
                      <p className="text-red-700 dark:text-red-300">
                        {blocos.length > 0 && <>Usado em {plural(blocos.length, "bloco", "blocos")}: {blocos.join(", ")}. </>}
                        {paineis.length > 0 && <>{plural(paineis.length, "Painel", "Painéis")}: {paineis.join(", ")}.</>}
                      </p>
                    ) : (
                      <p className="text-amber-800 dark:text-amber-300">Nenhum bloco ou painel usa este campo.</p>
                    )}
                  </div>
                  <label className="flex shrink-0 cursor-pointer items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={() => onAlternarRemover(campo.key)}
                      className="size-3.5 accent-red-600"
                    />
                    Remover
                  </label>
                </li>
              );
            })}
          </ul>
          {ausentes.some((campo) => remover.includes(campo.key) && ((campo.uso?.indicadores.length ?? 0) + (campo.uso?.paineis.length ?? 0) > 0)) && (
            <p className="font-semibold text-red-700 dark:text-red-400">Os blocos que usam um campo removido deixam de funcionar até serem ajustados.</p>
          )}
        </div>
      )}

      {foraDoPadrao.length > 0 && (
        <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 p-2 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {foraDoPadrao.map((campo) => (
            <li key={campo.key}>{campo.motivo}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
