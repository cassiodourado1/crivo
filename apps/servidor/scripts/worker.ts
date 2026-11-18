// Worker de auditoria (processo filho da fila). Usa o proxy de saída para todo o tráfego,
// grava findings.json e gera o relatório (HTML e PDF executivo) na pasta da auditoria.
import { join } from 'node:path';
import { productionChecks } from '@validador/checks';
import { egressLaunchOptions, runAudit, writeAuditOutput } from '@validador/core';
import { runDesempenho, writeDesempenho } from '@validador/desempenho';
import { runDiagnostico, writeDiagnostico } from '@validador/diagnostico';
import { createEducacaoChecks } from '@validador/packs';
import { chromium } from 'playwright';
import { generateReport } from '../../report/lib/generate.ts';

const job = JSON.parse(process.argv[2] ?? '{}') as {
  id: string;
  url: string;
  paginas: number;
  dir: string;
  opcoes?: {
    pacoteEducacao?: boolean;
    inspecionarPdf?: boolean;
    instituicaoFederal?: boolean;
    desempenho?: boolean;
    diagnostico?: boolean;
  };
};
const proxy = process.env.VALIDADOR_PROXY_SAIDA;

async function main(): Promise<void> {
  if (process.getuid?.() === 0 && process.env.VALIDADOR_PERMITIR_ROOT !== '1') {
    throw new Error('Worker recusado: não executar o Chromium como root.');
  }
  if (!proxy) throw new Error('Proxy de saída ausente: auditoria recusada.');
  const o = job.opcoes ?? {};
  // Todo acesso de rede passa pelo proxy de saída: auditoria, download de PDF (egressProxy no
  // pacote) e desempenho (Chromium lançado com o proxy). PageSpeed fica desligado no servidor.
  const extra = o.pacoteEducacao
    ? createEducacaoChecks({
        inspecionarPdf: o.inspecionarPdf === true,
        instituicaoFederal: o.instituicaoFederal === true,
        egressProxy: proxy,
      })
    : [];
  const run = await runAudit({
    urls: [job.url],
    pages: job.paginas,
    checks: [...productionChecks, ...extra],
    artifactsDir: job.dir,
    egressProxy: proxy,
  });
  const findings = await writeAuditOutput(run, job.dir);
  let desempenhoPath: string | undefined;
  if (o.desempenho) {
    const urls = run.sampledPages
      .filter((p) => p.loads.some((l) => l.status === 'loaded'))
      .map((p) => p.requestedUrl);
    if (urls.length) {
      const perf = await runDesempenho({
        urls,
        runs: 3,
        pagespeed: false,
        launchBrowser: () => chromium.launch({ headless: true, ...egressLaunchOptions(proxy) }),
      });
      desempenhoPath = await writeDesempenho(perf, join(job.dir, 'desempenho'));
    }
  }
  let diagnosticoPath: string | undefined;
  if (o.diagnostico) {
    const urls = run.sampledPages
      .filter((p) => p.loads.some((l) => l.status === 'loaded'))
      .map((p) => p.requestedUrl)
      .slice(0, 5);
    if (urls.length) {
      // Tudo pelo proxy (Chromium e requisições do contexto). DNS e TLS direto não passariam pelo
      // proxy: ficam desligados no servidor e aparecem como não verificados.
      const diag = await runDiagnostico({
        urls,
        dns: false,
        certificado: false,
        launchBrowser: () => chromium.launch({ headless: true, ...egressLaunchOptions(proxy) }),
      });
      diagnosticoPath = await writeDiagnostico(diag, join(job.dir, 'diagnostico'));
    }
  }
  await generateReport({
    findingsPath: findings,
    outDir: join(job.dir, 'relatorio'),
    pdf: true,
    ...(desempenhoPath ? { desempenhoPath } : {}),
    ...(diagnosticoPath ? { diagnosticoPath } : {}),
  });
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
