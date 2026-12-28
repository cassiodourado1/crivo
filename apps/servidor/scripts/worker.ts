// Worker de auditoria (processo filho da fila). Usa o proxy de saída para todo o tráfego,
// grava findings.json e gera o relatório (HTML e PDF executivo) na pasta da auditoria.
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { productionChecks } from '@validador/checks';
import {
  avaliarIntegridade,
  BrowserUnavailableError,
  egressLaunchOptions,
  mensagemNaoAuditada,
  runAudit,
  writeAuditOutput,
} from '@validador/core';
import { runDesempenho, writeDesempenho } from '@validador/desempenho';
import { runDiagnostico, writeDiagnostico } from '@validador/diagnostico';
import type { Modulo } from '@validador/diagnostico';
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
    diagnosticoModulos?: Modulo[];
    permitirAutoPostPouso?: boolean;
  };
};
const proxy = process.env.VALIDADOR_PROXY_SAIDA;

/**
 * Progresso observável da análise: contagens reais de eventos do core (carregamentos e
 * verificações concluídos). Não há estimativa de término; isso não vira promessa de prazo.
 * Grava progresso.json de forma atômica (arquivo temporário e rename), no máximo uma vez por s.
 */
function registrarProgresso(dir: string) {
  const dados = { navegacoes: 0, verificacoes: 0, estado: 'iniciando' };
  let ultimo = 0;
  const gravar = async (forcar: boolean) => {
    const agora = Date.now();
    if (!forcar && agora - ultimo < 1000) return;
    ultimo = agora;
    const tmp = join(dir, 'progresso.json.tmp');
    await writeFile(tmp, JSON.stringify({ ...dados, atualizado: new Date().toISOString() }));
    await rename(tmp, join(dir, 'progresso.json'));
  };
  return {
    evento(ev: { kind: string; label: string }) {
      if (ev.kind === 'navigation') {
        dados.navegacoes += 1;
        dados.estado = ev.label;
      } else if (ev.kind === 'check') {
        dados.verificacoes += 1;
      } else {
        return;
      }
      void gravar(false).catch(() => undefined);
    },
    final: () => gravar(true).catch(() => undefined),
  };
}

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
  const progresso = registrarProgresso(job.dir);
  // Sem navegador nenhuma verificação roda: a análise falha (não vira concluída, sem relatório).
  // O findings.json parcial fica na pasta, com o motivo, para diagnóstico.
  const run = await runAudit({
    urls: [job.url],
    pages: job.paginas,
    checks: [...productionChecks, ...extra],
    artifactsDir: job.dir,
    egressProxy: proxy,
    requireBrowser: true,
    allowLandingAutoPost: o.permitirAutoPostPouso === true,
    onTiming: (ev) => progresso.evento(ev),
  }).catch(async (error: unknown) => {
    if (error instanceof BrowserUnavailableError) {
      await progresso.final();
      await writeAuditOutput(error.run, job.dir);
    }
    throw error;
  });
  await progresso.final();
  const findings = await writeAuditOutput(run, job.dir);
  // Nenhuma verificação concluída: a análise falha (não vira concluída nem gera relatório). O
  // findings.json fica na pasta, com os motivos, para diagnóstico.
  const integridade = avaliarIntegridade(run);
  if (integridade.situacao === 'nao-auditada') throw new Error(mensagemNaoAuditada(integridade));
  const temOpcional = o.pacoteEducacao || o.desempenho || o.diagnostico;
  if (temOpcional) {
    const parcialTmp = join(job.dir, 'relatorio-parcial.tmp');
    try {
      await rm(parcialTmp, { recursive: true, force: true });
      await generateReport({
        findingsPath: findings,
        outDir: parcialTmp,
        pdf: false,
        parcial: true,
      });
      await rename(parcialTmp, join(job.dir, 'relatorio-parcial'));
    } catch (error) {
      await rm(parcialTmp, { recursive: true, force: true });
      // A prévia é complementar. Uma falha nela não interrompe os módulos restantes.
      process.stderr.write(
        `PRÉVIA PARCIAL INDISPONÍVEL: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}\n`,
      );
    }
  }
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
        ...(o.diagnosticoModulos ? { modulos: o.diagnosticoModulos } : {}),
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
    pdfTecnico: true,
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
