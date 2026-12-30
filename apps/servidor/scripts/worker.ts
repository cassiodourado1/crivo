// Worker de auditoria (processo filho da fila). Usa o proxy de saída para todo o tráfego,
// grava findings.json e gera o relatório (HTML e PDF executivo) na pasta da auditoria.
import { rename, rm } from 'node:fs/promises';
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
import { criarRegistradorProgresso } from '../lib/progresso.ts';
import { orcamentoWorkerMs, restanteWorkerMs } from '../lib/prazo-worker.ts';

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
 * Orçamento do worker, passado pela fila já sem a reserva de fechamento do
 * proxy e persistência do terminal. Cada fase (acessibilidade, módulos
 * opcionais e relatório) recebe o restante; vencido, o worker falha explícito
 * antes do kill do servidor, com findings.json já gravado quando existir.
 * VALIDADOR_PRAZO_MS=0 é prazo vencido (a fila grava max(0, restante)), não
 * ausência de prazo: só variável ausente/vazia (manual) é sem limite.
 */
const orcamentoMs = orcamentoWorkerMs(process.env.VALIDADOR_PRAZO_MS);
const inicioWorker = Date.now();
const restanteWorker = () => restanteWorkerMs(orcamentoMs, inicioWorker, Date.now());

async function comPrazoWorker<T>(
  etapa: string,
  ms: number,
  trabalho: () => Promise<T>,
): Promise<T> {
  // Vencido não começa a fase: nada de auditoria/módulo rodando em segundo
  // plano depois que o worker já falhou por prazo.
  if (ms <= 0) throw new Error(`Tempo máximo da auditoria excedido (${etapa}).`);
  const promessa = trabalho();
  if (!Number.isFinite(ms)) return promessa;
  promessa.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promessa,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Tempo máximo da auditoria excedido (${etapa}).`)),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Reserva para as fases seguintes; vencido, reserva nenhuma. */
const reservaMs = (fracao: number): number => {
  const restante = restanteWorker();
  return restante <= 0 ? 0 : Math.min(120_000, Math.max(5_000, restante * fracao));
};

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
  const progresso = criarRegistradorProgresso(job.dir);
  // Sem navegador nenhuma verificação roda: a análise falha (não vira concluída, sem relatório).
  // O findings.json parcial fica na pasta, com o motivo, para diagnóstico.
  // Reserva para gravar findings e gerar o relatório antes do limite externo.
  const reservaFinalizacaoMs = reservaMs(0.2);
  const run = await comPrazoWorker(
    'verificação de acessibilidade',
    restanteWorker() - reservaFinalizacaoMs,
    () =>
      runAudit({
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
      }),
  );
  // Acessibilidade pronta: a tela passa a mostrar a finalização (etapa 4),
  // com heartbeat, em vez de congelar na etapa de verificação (caso 03).
  await progresso.fase('finalizacao', 'finalizando');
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
      await progresso.fase('relatorio', 'gerando prévia parcial');
      await generateReport({
        findingsPath: findings,
        outDir: parcialTmp,
        pdf: false,
        parcial: true,
        prazoMs: Math.max(0, Math.min(120_000, restanteWorker() * 0.3)),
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
      await progresso.fase('desempenho', 'medindo desempenho');
      const perf = await comPrazoWorker(
        'módulo de desempenho',
        restanteWorker() - reservaMs(0.3),
        () =>
          runDesempenho({
            urls,
            runs: 3,
            pagespeed: false,
            launchBrowser: () =>
              chromium.launch({
                headless: true,
                timeout: Math.max(1_000, Math.min(60_000, restanteWorker())),
                ...egressLaunchOptions(proxy),
              }),
          }),
      );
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
      await progresso.fase('diagnostico', 'diagnóstico complementar');
      const diag = await comPrazoWorker(
        'módulo de diagnóstico',
        restanteWorker() - reservaMs(0.3),
        () =>
          runDiagnostico({
            urls,
            ...(o.diagnosticoModulos ? { modulos: o.diagnosticoModulos } : {}),
            dns: false,
            certificado: false,
            launchBrowser: () =>
              chromium.launch({
                headless: true,
                timeout: Math.max(1_000, Math.min(60_000, restanteWorker())),
                ...egressLaunchOptions(proxy),
              }),
          }),
      );
      diagnosticoPath = await writeDiagnostico(diag, join(job.dir, 'diagnostico'));
    }
  }
  await progresso.fase('relatorio', 'gerando relatório');
  await generateReport({
    findingsPath: findings,
    outDir: join(job.dir, 'relatorio'),
    pdf: true,
    pdfTecnico: true,
    // Restante do orçamento, com reserva curta para o worker encerrar e a
    // fila persistir o terminal antes do limite externo.
    prazoMs: Math.max(0, restanteWorker() - 5_000),
    ...(desempenhoPath ? { desempenhoPath } : {}),
    ...(diagnosticoPath ? { diagnosticoPath } : {}),
  });
  progresso.parar();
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
