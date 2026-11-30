import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRightLeft, CheckCircle2, Info, LayoutDashboard, Loader2, Search, XCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";
import { DataTable } from "@/lib/DataTable";
import { normalizarBusca } from "@/lib/format";
import type { WkPacote } from "@/features/weknow/parseWkdata";
import {
  graficosMigraveis,
  migrar,
  montarPaineis,
  planejar,
  type OpcoesMigracao,
  type ResultadoMigracao,
  type ResultadoPainel,
  type StatusMigracao,
} from "@/features/weknow/migrarStudio";

const CARD = "rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900";
const AREA_PILOTO = "BENEFICENTE PORTUGUESA";

const STATUS: Record<StatusMigracao, { rotulo: string; classe: string }> = {
  ok: { rotulo: "Criado", classe: "text-emerald-700 dark:text-emerald-400" },
  atualizado: { rotulo: "Atualizado", classe: "text-emerald-700 dark:text-emerald-400" },
  ja_migrado: { rotulo: "Já revisado", classe: "text-emerald-700 dark:text-emerald-400" },
  nao_processado: { rotulo: "Não processado", classe: "text-neutral-500" },
  nao_migravel: { rotulo: "Não migrável", classe: "text-neutral-500" },
  formula_nao_suportada: { rotulo: "Fórmula não suportada", classe: "text-amber-600 dark:text-amber-400" },
  erro_sql: { rotulo: "Erro no SQL", classe: "text-red-600 dark:text-red-400" },
  erro: { rotulo: "Erro", classe: "text-red-600 dark:text-red-400" },
};

type Dominio = { id: number; slug: string; name: string };

function mesAnterior(): { ini: string; fin: string } {
  const hoje = new Date();
  const ini = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
  const fin = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { ini: iso(ini), fin: iso(fin) };
}

export function MigrarStudioView({ pacote }: { pacote: WkPacote }) {
  const graficos = useMemo(() => graficosMigraveis(pacote), [pacote]);
  const areas = useMemo(() => [...new Set(graficos.map((g) => g.area || "(sem área)"))].sort(), [graficos]);
  const [area, setArea] = useState(areas.includes(AREA_PILOTO) ? AREA_PILOTO : (areas[0] ?? ""));
  const [busca, setBusca] = useState("");
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const empresaPadrao = pacote.variaveis.find((v) => v.nome.toLowerCase() === "vc_cd_empresa_mv")?.valor ?? "1";
  const [opcoes, setOpcoes] = useState<OpcoesMigracao>({ ...mesAnterior(), empresa: empresaPadrao });
  const [dominio, setDominio] = useState<string>("");
  const [executando, setExecutando] = useState<{ feitos: number; total: number } | null>(null);
  const [resultados, setResultados] = useState<ResultadoMigracao[]>([]);
  const [montando, setMontando] = useState(false);
  const [paineis, setPaineis] = useState<ResultadoPainel[]>([]);

  const dominios = useQuery({ queryKey: ["studio", "domains"], queryFn: () => apiFetch<Dominio[]>("/studio/domains") });

  // Plano de cada gráfico da área: diz antes de clicar o que migra e o que não migra.
  const lista = useMemo(() => {
    const termo = normalizarBusca(busca);
    return graficos
      .filter((g) => (g.area || "(sem área)") === area)
      .filter((g) => !termo || normalizarBusca(`${g.titulo} ${g.metadadoNome} ${g.oid}`).includes(termo))
      .map((g) => ({ ...g, plano: planejar(pacote, g.oid, opcoes) }));
  }, [graficos, area, busca, pacote, opcoes]);
  const migraveis = lista.filter((g) => !g.plano.bloqueio);

  function alternar(oid: string) {
    setSelecionados((atual) => {
      const novo = new Set(atual);
      if (novo.has(oid)) novo.delete(oid);
      else novo.add(oid);
      return novo;
    });
  }

  async function executar() {
    const planos = graficos.filter((g) => selecionados.has(g.oid)).map((g) => planejar(pacote, g.oid, opcoes));
    if (!planos.length) return;
    const aviso =
      `Criar no Studio, como rascunho, ${planos.length} indicador(es) e as fontes deles?\n\n` +
      `Período padrão das fontes: ${opcoes.ini} a ${opcoes.fin} · empresa ${opcoes.empresa}.\n` +
      "O que já foi migrado é reaproveitado, não duplicado; rascunhos de rodadas anteriores são atualizados.";
    if (!window.confirm(aviso)) return;
    setResultados([]);
    setExecutando({ feitos: 0, total: planos.length });
    try {
      const saida = await migrar(planos, dominio ? Number(dominio) : null, (feitos, r) => {
        setExecutando({ feitos, total: planos.length });
        setResultados((atual) => [...atual, r]);
      });
      const criados = saida.filter((r) => r.status === "ok").length;
      const problemas = saida.filter((r) => !["ok", "atualizado", "ja_migrado"].includes(r.status)).length;
      toast.success(`${criados} criado(s), ${saida.length - criados - problemas} já existente(s), ${problemas} com problema.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha na migração.");
    } finally {
      setExecutando(null);
    }
  }

  async function montar() {
    const daArea = graficos.filter((g) => (g.area || "(sem área)") === area).map((g) => g.oid);
    const aviso =
      `Montar no Studio, como rascunho, um painel por metadado com os indicadores já migrados de "${area}"?\n\n` +
      "Painel que já existe em rascunho só ganha os indicadores que faltam, no fim; posições ajustadas à mão são mantidas.";
    if (!window.confirm(aviso)) return;
    setPaineis([]);
    setMontando(true);
    try {
      const saida = await montarPaineis(daArea, dominio ? Number(dominio) : null, (r) => setPaineis((atual) => [...atual, r]));
      if (!saida.length) toast.info("Nenhum indicador migrado dessa área ainda — migre os gráficos antes.");
      else toast.success(`${saida.filter((r) => r.status === "criado").length} painel(is) criado(s), ${saida.filter((r) => r.status === "atualizado").length} atualizado(s).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao montar os painéis.");
    } finally {
      setMontando(false);
    }
  }

  const inputClasse = "rounded-lg border border-neutral-200 bg-transparent px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900";

  return (
    <div className="flex flex-col gap-4">
      <section className={`${CARD} flex gap-3 p-4 text-sm text-neutral-600 dark:text-neutral-300`}>
        <Info className="mt-0.5 size-4 shrink-0 text-bp-primary" />
        <p>
          Cria no Studio uma fonte por metadado (<span className="font-mono">weknow-6-…</span>) e um indicador por gráfico
          (<span className="font-mono">weknow-13-…</span>), tudo como <strong>rascunho</strong>. Rodar de novo não duplica.
          Fórmulas que não traduzem ficam fora da fonte e aparecem no relatório. Comece por um piloto pequeno e compare
          os valores com o weKnow no mesmo período.
        </p>
      </section>

      <section className={`${CARD} grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5`}>
        <label className="text-xs text-neutral-500">
          Área de negócio
          <select value={area} onChange={(e) => { setArea(e.target.value); setSelecionados(new Set()); }} className={`mt-1 w-full ${inputClasse}`}>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label className="text-xs text-neutral-500">
          Período padrão — início
          <input type="date" value={opcoes.ini} onChange={(e) => setOpcoes({ ...opcoes, ini: e.target.value })} className={`mt-1 w-full ${inputClasse}`} />
        </label>
        <label className="text-xs text-neutral-500">
          Período padrão — fim
          <input type="date" value={opcoes.fin} onChange={(e) => setOpcoes({ ...opcoes, fin: e.target.value })} className={`mt-1 w-full ${inputClasse}`} />
        </label>
        <label className="text-xs text-neutral-500">
          Empresa (CD_MULTI_EMPRESA)
          <input value={opcoes.empresa} inputMode="numeric" onChange={(e) => setOpcoes({ ...opcoes, empresa: e.target.value.replace(/\D/g, "") })} className={`mt-1 w-full ${inputClasse}`} />
        </label>
        <label className="text-xs text-neutral-500">
          Domínio no Studio
          <select value={dominio} onChange={(e) => setDominio(e.target.value)} className={`mt-1 w-full ${inputClasse}`}>
            <option value="">{dominios.isLoading ? "Carregando…" : "Sem domínio"}</option>
            {(dominios.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
      </section>

      <section className={`${CARD} flex max-h-[60vh] flex-col overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 p-3 dark:border-neutral-800">
          <div className="flex flex-1 items-center gap-2 rounded-lg border border-neutral-200 px-2 py-1.5 dark:border-neutral-700">
            <Search className="size-3.5 text-neutral-400" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar gráfico ou metadado…" className="w-full bg-transparent text-sm outline-none placeholder:text-neutral-400" />
          </div>
          <span className="text-xs text-neutral-500">
            {migraveis.length} migrável(is) de {lista.length} · {selecionados.size} selecionado(s)
          </span>
          <button type="button" onClick={() => setSelecionados(new Set(migraveis.slice(0, 10).map((g) => g.oid)))} className="text-xs text-bp-primary hover:underline">
            10 primeiros
          </button>
          <button type="button" onClick={() => setSelecionados(new Set(migraveis.map((g) => g.oid)))} className="text-xs text-bp-primary hover:underline">
            Todos
          </button>
          <button type="button" onClick={() => setSelecionados(new Set())} className="text-xs text-neutral-500 hover:underline">
            Limpar
          </button>
        </div>
        <ul className="flex-1 overflow-y-auto text-sm">
          {lista.map(({ oid, titulo, metadadoNome, plano }) => (
            <li key={oid} className="border-b border-neutral-100 dark:border-neutral-800">
              <label className={`flex items-start gap-3 px-3 py-2 ${plano.bloqueio ? "opacity-60" : "cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800"}`}>
                <input type="checkbox" disabled={Boolean(plano.bloqueio)} checked={selecionados.has(oid)} onChange={() => alternar(oid)} className="mt-1 accent-bp-primary" />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{titulo}</span>
                  <span className="ml-2 font-mono text-[11px] text-neutral-400">{oid}</span>
                  <span className="block truncate text-xs text-neutral-500">{metadadoNome}</span>
                  {plano.bloqueio && <span className="block text-xs text-neutral-500"><XCircle className="mr-1 inline size-3" />{plano.bloqueio}</span>}
                  {!plano.bloqueio && plano.avisos.length > 0 && (
                    <span className="block text-xs text-amber-600 dark:text-amber-400" title={plano.avisos.join("\n")}>
                      <AlertTriangle className="mr-1 inline size-3" />
                      {plano.avisos.length} aviso(s): {plano.avisos[0]}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-neutral-400">{plano.indicador ? String(plano.indicador.visualization.type) : ""}</span>
              </label>
            </li>
          ))}
          {!lista.length && <li className="p-4 text-sm text-neutral-500">Nenhum gráfico nessa área.</li>}
        </ul>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-neutral-100 p-3 dark:border-neutral-800">
          <button
            type="button"
            disabled={montando || Boolean(executando)}
            onClick={() => void montar()}
            title="Um painel por metadado, com os indicadores desta área que já foram migrados"
            className="mr-auto flex items-center gap-2 rounded-md border border-bp-primary px-4 py-2 text-sm font-semibold text-bp-primary hover:bg-bp-primary-muted disabled:opacity-50"
          >
            {montando ? <Loader2 className="size-4 animate-spin" /> : <LayoutDashboard className="size-4" />} Montar painéis da área
          </button>
          {executando && (
            <span className="flex items-center gap-2 text-xs text-neutral-500">
              <Loader2 className="size-3.5 animate-spin" /> {executando.feitos} de {executando.total}…
            </span>
          )}
          <button
            type="button"
            disabled={!selecionados.size || Boolean(executando)}
            onClick={() => void executar()}
            className="flex items-center gap-2 rounded-md bg-bp-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            <ArrowRightLeft className="size-4" /> Migrar {selecionados.size || ""} para o Studio
          </button>
        </div>
      </section>

      {paineis.length > 0 && (
        <section className={`${CARD} p-4`}>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Painéis ({paineis.length})</h2>
            <Link to="/studio" className="text-xs text-bp-primary hover:underline">Abrir o Studio</Link>
          </div>
          <ul className="divide-y divide-neutral-100 text-sm dark:divide-neutral-800">
            {paineis.map((p) => (
              <li key={p.slug} className="flex flex-wrap items-center gap-2 py-1.5">
                {p.status === "erro" ? <AlertTriangle className="size-4 text-red-500" /> : <CheckCircle2 className="size-4 text-emerald-600" />}
                <span className="font-medium">{p.nome}</span>
                <span className="font-mono text-[11px] text-neutral-400">{p.slug}{p.painelId ? ` · #${p.painelId}` : ""}</span>
                <span className="ml-auto text-xs text-neutral-500">
                  {{ criado: "Criado", atualizado: "Atualizado", sem_mudanca: "Sem mudança", ja_revisado: "Já revisado", erro: "Erro" }[p.status]} · {p.cards} card(s) · {p.mensagem}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {resultados.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Relatório da migração</h2>
            <Link to="/studio" className="text-xs text-bp-primary hover:underline">Abrir o Studio</Link>
          </div>
          <DataTable<ResultadoMigracao>
            itemLabelPlural="resultados"
            rows={resultados}
            rowKey={(r) => r.componenteOid}
            searchFields={(r) => [r.titulo, r.mensagem, STATUS[r.status].rotulo]}
            exportFilename="weknow-migracao.csv"
            columns={[
              {
                key: "status",
                label: "Status",
                render: (r) => (
                  <span className={`flex items-center gap-1 text-xs font-medium ${STATUS[r.status].classe}`}>
                    {["ok", "atualizado", "ja_migrado"].includes(r.status) ? <CheckCircle2 className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
                    {STATUS[r.status].rotulo}
                  </span>
                ),
                sortValue: (r) => STATUS[r.status].rotulo,
              },
              { key: "titulo", label: "Gráfico", render: (r) => <span>{r.titulo} <span className="font-mono text-[11px] text-neutral-400">{r.componenteOid}</span></span>, sortValue: (r) => r.titulo, exportValue: (r) => `${r.titulo} (${r.componenteOid})` },
              { key: "mensagem", label: "Resultado", render: (r) => <span className="text-xs">{r.mensagem}</span>, exportValue: (r) => r.mensagem },
              { key: "avisos", label: "Conferir", render: (r) => <span className="text-xs text-neutral-500" title={r.avisos.join("\n")}>{r.avisos.length ? `${r.avisos.length}: ${r.avisos[0]}` : "—"}</span>, exportValue: (r) => r.avisos.join(" | ") },
              { key: "ids", label: "Fonte / indicador", render: (r) => <span className="font-mono text-xs">{r.fonteId ?? "—"} / {r.indicadorId ?? "—"}</span>, exportValue: (r) => `${r.fonteId ?? ""}/${r.indicadorId ?? ""}` },
            ]}
          />
        </section>
      )}
    </div>
  );
}
