import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ControlePainel } from "@/features/public/PublicDashboardPage";
import { apiFetch } from "@/lib/api";
import { naFila } from "./carregamento";

type Cache = { sqlserver_agregacao?: boolean; caches: { nome: string; itens: number; mb: number }[]; eventos?: { em: number; evento: string; fonte?: number; recurso?: string }[] };
type Linha = { id: string; titulo: string; apiMs: number; filaMs: number; cache: string; erro: string | null };
type Rodada = { tipo: string; totalMs: number; estruturaMs: number; antes: Cache; depois: Cache; linhas: Linha[]; fallbacks: string[] };

/** Diagnóstico opt-in de admin, na página real: chamadas normais, mesma fila e filtros.
 * Guarda apenas tempos/contagens. As respostas abastecem o cache React dos visuais. */
export function MedicaoPainel({ controle }: { controle: ControlePainel }) {
  const [rodadas, setRodadas] = useState<Rodada[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const client = useQueryClient();
  async function medir(frio: boolean) {
    if (!controle.base || ocupado) return;
    setOcupado(true); setErro("");
    try {
      if (frio) await apiFetch("/system/cache/limpar", { method: "POST" });
      const antes = await apiFetch<Cache>("/system/cache?eventos=0");
      const inicioEpoch = Date.now() / 1000;
      const inicio = performance.now();
      const estrutura = await apiFetch<{ tiles: { id: string; title: string }[] }>(`${controle.base}/consulta`, {
        method: "POST", body: JSON.stringify({ ...controle.corpo, sem_dados: true }),
      });
      const estruturaMs = performance.now() - inicio;
      const linhas = await Promise.all(estrutura.tiles.map((tile) => {
        const entrada = performance.now();
        return naFila(0, async () => {
          const inicioApi = performance.now();
          const resposta = await apiFetch<{ preview?: { cache_status?: string }; preview_error?: string }>(`${controle.base}/visual/${encodeURIComponent(tile.id)}`, {
            method: "POST", body: JSON.stringify(controle.corpo),
          });
          const apiMs = performance.now() - inicioApi;
          client.setQueryData(["painel-visual", controle.base, tile.id, controle.corpo], resposta);
          return { id: tile.id, titulo: tile.title, apiMs, filaMs: inicioApi - entrada,
            cache: resposta.preview?.cache_status ?? "—", erro: resposta.preview_error ?? null };
        });
      }));
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const totalMs = performance.now() - inicio;
      const depois = await apiFetch<Cache>("/system/cache?eventos=300");
      const fallbacks = (depois.eventos ?? []).filter(e => e.em >= inicioEpoch && e.evento === 'sqlserver_fallback').map(e => `fonte ${e.fonte}: ${e.recurso}`);
      setRodadas((anteriores) => [...anteriores, { tipo: frio ? "Frio" : "Quente", totalMs, estruturaMs, antes, depois, linhas, fallbacks }].slice(-4));
    } catch (e) { setErro(e instanceof Error ? e.message : "Falha na medição"); }
    finally { setOcupado(false); }
  }
  return <section className="mb-4 rounded-lg border border-blue-300 bg-white p-4 text-sm text-neutral-900 dark:bg-neutral-900 dark:text-white" aria-label="Medição da API do painel">
    <h2 className="font-semibold">Medição da API real no navegador</h2>
    <p>Prévia administrativa, inclusive de rascunho, sem publicar. Todos os visuais, filtros atuais, fila de quatro. Frio limpa o cache da API; quente reaproveita. Inclui estrutura, espera na fila e respostas, mais dois frames de renderização.</p>
    <div className="my-2 flex gap-3">
      <button disabled={ocupado || !controle.query.data} onClick={() => void medir(true)}>Medir com cache frio</button>
      <button disabled={ocupado || !controle.query.data} onClick={() => void medir(false)}>Medir com cache quente</button>
    </div>
    {ocupado && <p role="status">Medindo todos os visuais…</p>}
    {erro && <p role="alert">{erro}</p>}
    {rodadas.map((r, i) => <div key={i} className="my-3 overflow-x-auto">
      <h3 className="font-semibold">{r.tipo}: {(r.totalMs / 1000).toFixed(3)} s; estrutura: {r.estruturaMs.toFixed(0)} ms; visuais: {r.linhas.length}; SQL Server: {r.depois.sqlserver_agregacao ? "ativo" : "desligado"}</h3>
      <p>Cache antes: {r.antes.caches.map(c => `${c.nome}=${c.mb.toFixed(2)} MB (${c.itens} itens)`).join("; ")}. Depois: {r.depois.caches.map(c => `${c.nome}=${c.mb.toFixed(2)} MB (${c.itens} itens)`).join("; ")}.</p>
      <p>Fallbacks registrados durante a rodada: {r.fallbacks.length ? r.fallbacks.join('; ') : 'nenhum'}.</p>
      <table className="w-full text-left"><thead><tr><th>Visual</th><th>API ms</th><th>Fila ms</th><th>Cache</th><th>Erro</th></tr></thead>
        <tbody>{r.linhas.map(l => <tr key={l.id}><td>{l.titulo} ({l.id})</td><td>{l.apiMs.toFixed(0)}</td><td>{l.filaMs.toFixed(0)}</td><td>{l.cache}</td><td>{l.erro ?? "—"}</td></tr>)}</tbody></table>
    </div>)}
  </section>;
}
