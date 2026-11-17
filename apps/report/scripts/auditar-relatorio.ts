// Audita o próprio relatório gerado com o catálogo de produção (aceite do M4).
// Uso: node scripts/auditar-relatorio.ts <pasta-do-relatorio> <pasta-de-saida>
import { runAudit, writeAuditOutput } from '@validador/core';
import { productionChecks } from '@validador/checks';
import { serveDirectory } from '../lib/static-server.ts';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) {
  console.error('Uso: node scripts/auditar-relatorio.ts <pasta-do-relatorio> <pasta-de-saida>');
  process.exit(2);
}
const server = await serveDirectory(dir);
try {
  const run = await runAudit({ urls: [server.url], checks: productionChecks, artifactsDir: out });
  const file = await writeAuditOutput(run, out);
  const a = run.summary.assertion;
  console.log(`findings: ${file}`);
  console.log(
    `aprovadas ${a.passed} · reprovadas ${a.failed} · revisão ${a['needs-review']} · não verificadas ${a['not-verified']} · não aplicáveis ${a['not-applicable']}`,
  );
  for (const r of run.results.filter((x) => x.status === 'failed'))
    console.log(`REPROVADA ${r.checkId}/${r.viewportId}: ${r.reason}`);
  for (const r of run.results.filter((x) => x.status === 'needs-review'))
    console.log(`revisão ${r.checkId}/${r.viewportId}: ${r.reason.slice(0, 140)}`);
} finally {
  await server.close();
}
