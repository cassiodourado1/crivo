// Mede o custo por etapa (navegação, regra, captura, contexto) contra o fixture.
// Uso: node scripts/perfil.mjs [ids de regras separados por vírgula]
import { cpus, totalmem } from 'node:os';
import { startFixtureServer } from '../fixtures/site/dist/index.js';
import { runAudit } from '../packages/core/dist/index.js';
import { productionChecks } from '../packages/checks/dist/index.js';

const PAGES = [
  '',
  'menu.html',
  'modal.html',
  'formulario.html',
  'm1/estado-quebrado.html',
  'm1/interacao/formulario-sem-restricao.html',
  'm1/imagens-sem-alt.html',
  'm1/links-genericos.html',
  'm1/midia-autoplay.html',
  'idioma/sem-lang.html',
  ...(process.env.PERFIL_EXTRA ?? '').split(',').filter(Boolean),
];
const only = process.argv[2]?.split(',');
const selected = only ? productionChecks.filter((c) => only.includes(c.meta.id)) : productionChecks;
// PERFIL_SEM_COMPARTILHAR=1 reproduz o comportamento anterior (uma página por regra).
const checks = process.env.PERFIL_SEM_COMPARTILHAR
  ? selected.map((c) => ({ ...c, readOnly: false }))
  : selected;
const latency = Number(process.env.PERFIL_LATENCIA_MS ?? 0);
const server = await startFixtureServer(0, { htmlLatencyMs: latency });
const agg = new Map();
const t0 = Date.now();
try {
  const run = await runAudit({
    urls: PAGES.map((p) => server.url + p),
    checks,
    limits: { maxPages: PAGES.length },
    onTiming: (e) => {
      const key = `${e.kind} | ${e.label}`;
      const a = agg.get(key) ?? { n: 0, ms: 0, max: 0 };
      a.n += 1;
      a.ms += e.ms;
      a.max = Math.max(a.max, e.ms);
      agg.set(key, a);
    },
  });
  const total = Date.now() - t0;
  console.log(
    `Latência HTML simulada: ${latency} ms · compartilhamento: ${process.env.PERFIL_SEM_COMPARTILHAR ? 'desligado' : 'ligado'}`,
  );
  console.log(
    `Total: ${(total / 1000).toFixed(1)} s · ${run.results.length} unidades · ${run.sampledPages.length} páginas · ${checks.length} regras`,
  );
  console.log(
    `Ambiente: Node ${process.version}, ${process.platform}-${process.arch}, ${cpus()[0]?.model} ×${cpus().length}, ${(totalmem() / 2 ** 30).toFixed(0)} GB`,
  );
  const rows = [...agg.entries()].sort((a, b) => b[1].ms - a[1].ms);
  for (const [k, a] of rows.slice(0, 30)) {
    console.log(
      `${(a.ms / 1000).toFixed(1).padStart(6)} s  ${String(a.n).padStart(4)}×  média ${String(Math.round(a.ms / a.n)).padStart(5)} ms  máx ${String(a.max).padStart(5)}  ${k}`,
    );
  }
} finally {
  await server.close();
}
