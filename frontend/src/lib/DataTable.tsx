import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp, ChevronDown, Download, Search } from "lucide-react";

import { normalizarBusca } from "@/lib/format";

export type DataTableColumn<T> = {
  /** Chave única da coluna. */
  key: string;
  /** Rótulo exibido no cabeçalho. */
  label: string;
  /** Como renderizar a célula. Recebe a linha inteira. */
  render: (row: T) => React.ReactNode;
  /** Função usada para ordenar por essa coluna (quando omitida, a coluna não ordena). */
  sortValue?: (row: T) => string | number;
  /** Valor exportado pro CSV (quando omitido, cai pra `sortValue`; sem os dois, a
   * coluna fica fora do arquivo exportado — `render` devolve JSX, não texto puro). */
  exportValue?: (row: T) => string | number;
  /** Alinhamento da coluna. */
  align?: "left" | "right";
  /** Largura mínima da coluna, ex.: "10rem". */
  width?: string;
};

type DataTableProps<T> = {
  /** Título curto usado na mensagem de "nenhum resultado". */
  itemLabelPlural: string;
  columns: DataTableColumn<T>[];
  rows: T[];
  /** Chave única de cada linha, pra usar no React key e não perder posição ao filtrar/ordenar. */
  rowKey: (row: T) => string | number;
  /** Campos pesquisáveis por texto livre (busca client-side, case-insensitive). */
  searchFields?: (row: T) => string[];
  searchPlaceholder?: string;
  pageSizeOptions?: number[];
  /** Nome do arquivo baixado ao clicar em "Exportar CSV" — só aparece o botão quando
   * esse nome é informado (opt-in por tabela, não em toda tabela do Studio). Exporta
   * as linhas filtradas/ordenadas na tela, não só a página atual. */
  exportFilename?: string;
};

/** ";" + BOM é o que o Excel em pt-BR abre direto em colunas e com acento certo
 * (com "," ele joga tudo numa coluna só, porque "," é o separador decimal). */
const SEPARADOR_CSV = ";";

function paraCsv<T>(columns: DataTableColumn<T>[], rows: T[]): string {
  const exportaveis = columns.filter((col) => col.exportValue || col.sortValue);
  const linhaParaCsv = (valores: (string | number)[]) =>
    valores
      .map((valor) => {
        const texto = String(valor ?? "");
        return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
      })
      .join(SEPARADOR_CSV);
  const cabecalho = linhaParaCsv(exportaveis.map((col) => col.label));
  const linhas = rows.map((row) =>
    linhaParaCsv(exportaveis.map((col) => (col.exportValue ?? col.sortValue!)(row))),
  );
  return ["\uFEFF" + cabecalho, ...linhas].join("\r\n");
}

function exportarCsv(nomeArquivo: string, conteudo: string): void {
  const blob = new Blob([conteudo], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  link.click();
  URL.revokeObjectURL(url);
}

type SortState = { key: string; direction: "asc" | "desc" } | null;

const DEFAULT_PAGE_SIZES = [25, 50, 100];

export function DataTable<T>({
  itemLabelPlural,
  columns,
  rows,
  rowKey,
  searchFields,
  searchPlaceholder = "Buscar...",
  pageSizeOptions = DEFAULT_PAGE_SIZES,
  exportFilename,
}: DataTableProps<T>) {
  const [busca, setBusca] = useState("");
  const [sort, setSort] = useState<SortState>(null);
  const [pagina, setPagina] = useState(1);
  const [tamanhoPagina, setTamanhoPagina] = useState(pageSizeOptions[0]);

  const filtradas = useMemo(() => {
    if (!searchFields || busca.trim() === "") return rows;
    const termo = normalizarBusca(busca);
    return rows.filter((row) => searchFields(row).some((campo) => normalizarBusca(campo).includes(termo)));
  }, [rows, busca, searchFields]);

  const ordenadas = useMemo(() => {
    if (!sort) return filtradas;
    const coluna = columns.find((c) => c.key === sort.key);
    if (!coluna?.sortValue) return filtradas;
    const copia = [...filtradas];
    copia.sort((a, b) => {
      const va = coluna.sortValue!(a);
      const vb = coluna.sortValue!(b);
      const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "pt-BR");
      return sort.direction === "asc" ? cmp : -cmp;
    });
    return copia;
  }, [filtradas, sort, columns]);

  const totalPaginas = Math.max(1, Math.ceil(ordenadas.length / tamanhoPagina));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicio = (paginaAtual - 1) * tamanhoPagina;
  const visiveis = ordenadas.slice(inicio, inicio + tamanhoPagina);

  function alternarOrdenacao(key: string) {
    setPagina(1);
    setSort((atual) => {
      if (atual?.key !== key) return { key, direction: "asc" };
      if (atual.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  }

  return (
    <div className="chart-card overflow-hidden rounded-lg border border-[#e1e0d9] bg-[#fcfcfb] dark:border-neutral-800 dark:bg-neutral-900">
      {(searchFields || exportFilename) && (
        <div className="flex items-center gap-2 border-b border-[#e1e0d9] px-4 py-2.5 dark:border-neutral-800">
          {searchFields && (
            <>
              <Search className="size-4 text-[#898781] dark:text-neutral-500" />
              <input
                value={busca}
                onChange={(e) => {
                  setBusca(e.target.value);
                  setPagina(1);
                }}
                placeholder={searchPlaceholder}
                className="w-full max-w-xs bg-transparent text-sm text-[#0b0b0b] outline-none placeholder:text-[#898781] dark:text-neutral-100 dark:placeholder:text-neutral-500"
              />
              {busca !== "" && (
                <span className="text-xs text-[#898781] dark:text-neutral-500">
                  {ordenadas.length.toLocaleString("pt-BR")} de {rows.length.toLocaleString("pt-BR")}
                </span>
              )}
            </>
          )}
          {exportFilename && (
            <button
              type="button"
              onClick={() => exportarCsv(exportFilename, paraCsv(columns, ordenadas))}
              className="ml-auto flex shrink-0 items-center gap-1.5 rounded-md border border-[#e1e0d9] px-2.5 py-1.5 text-xs font-medium text-[#52514e] hover:border-bp-primary/40 hover:text-bp-primary dark:border-neutral-700 dark:text-neutral-300"
            >
              <Download className="size-3.5" /> Exportar CSV
            </button>
          )}
        </div>
      )}

      {ordenadas.length === 0 ? (
        <p className="p-4 text-sm text-[#898781] dark:text-neutral-500">{busca.trim() ? <>Nenhum resultado para “{busca.trim()}” em {itemLabelPlural}.</> : <>Nenhum registro em {itemLabelPlural}.</>}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e1e0d9] text-left text-[#52514e] dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-300">
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 py-2 font-medium ${col.align === "right" ? "text-right" : "text-left"}`}
                      style={{ width: col.width }}
                    >
                      {col.sortValue ? (
                        <button
                          type="button"
                          onClick={() => alternarOrdenacao(col.key)}
                          className={`inline-flex items-center gap-1 hover:text-[#0b0b0b] dark:hover:text-neutral-100 ${
                            col.align === "right" ? "flex-row-reverse" : ""
                          }`}
                        >
                          {col.label}
                          {sort?.key === col.key ? (
                            sort.direction === "asc" ? (
                              <ChevronUp className="size-3.5" />
                            ) : (
                              <ChevronDown className="size-3.5" />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3.5 text-[#c3c2b7] dark:text-neutral-600" />
                          )}
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((row) => (
                  <tr key={rowKey(row)} className="border-b border-[#e1e0d9] last:border-0 hover:bg-black/[0.02] dark:border-neutral-800 dark:hover:bg-white/3">
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-2 ${col.align === "right" ? "text-right" : "text-left"}`}
                        style={col.align === "right" ? { fontVariantNumeric: "tabular-nums" } : undefined}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e1e0d9] px-4 py-2.5 text-xs text-[#898781] dark:border-neutral-800 dark:text-neutral-500">
            <div className="flex items-center gap-2">
              <span>
                {inicio + 1}–{Math.min(inicio + tamanhoPagina, ordenadas.length)} de{" "}
                {ordenadas.length.toLocaleString("pt-BR")}
              </span>
              <select
                value={tamanhoPagina}
                onChange={(e) => {
                  setTamanhoPagina(Number(e.target.value));
                  setPagina(1);
                }}
                className="rounded-md border border-[#e1e0d9] bg-[#fcfcfb] px-1.5 py-1 text-xs text-[#52514e] dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
              >
                {pageSizeOptions.map((n) => (
                  <option key={n} value={n}>
                    {n} por página
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={paginaAtual <= 1}
                onClick={() => setPagina((p) => p - 1)}
                className="flex items-center gap-1 rounded-md border border-[#e1e0d9] px-2 py-1 text-[#52514e] disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-300"
              >
                <ChevronLeft className="size-3.5" /> Anterior
              </button>
              <span className="px-2">
                Página {paginaAtual} de {totalPaginas}
              </span>
              <button
                type="button"
                disabled={paginaAtual >= totalPaginas}
                onClick={() => setPagina((p) => p + 1)}
                className="flex items-center gap-1 rounded-md border border-[#e1e0d9] px-2 py-1 text-[#52514e] disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-300"
              >
                Próxima <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}