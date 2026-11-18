// Worker de auditoria (processo filho da fila). Usa o proxy de saída para todo o tráfego,
// grava findings.json e gera o relatório (HTML e PDF executivo) na pasta da auditoria.
import { join } from 'node:path';
import { productionChecks } from '@validador/checks';
import { runAudit, writeAuditOutput } from '@validador/core';
import { generateReport } from '../../report/lib/generate.ts';

const job = JSON.parse(process.argv[2] ?? '{}') as {
  id: string;
  url: string;
  paginas: number;
  dir: string;
};
const proxy = process.env.VALIDADOR_PROXY_SAIDA;

async function main(): Promise<void> {
  if (process.getuid?.() === 0 && process.env.VALIDADOR_PERMITIR_ROOT !== '1') {
    throw new Error('Worker recusado: não executar o Chromium como root.');
  }
  if (!proxy) throw new Error('Proxy de saída ausente: auditoria recusada.');
  const run = await runAudit({
    urls: [job.url],
    pages: job.paginas,
    checks: productionChecks,
    artifactsDir: job.dir,
    egressProxy: proxy,
  });
  const findings = await writeAuditOutput(run, job.dir);
  await generateReport({ findingsPath: findings, outDir: join(job.dir, 'relatorio'), pdf: true });
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    // Primeira linha apenas (sem pilha, sem dados do site além da mensagem).
    process.stderr.write(
      `ERRO: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}\n`,
    );
    process.exit(1);
  },
);
