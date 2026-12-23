import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseFindingsJson } from '@validador/core';
import { loadConfig } from '../lib/config.ts';
import { childRunner } from '../lib/fila.ts';
import { startEgressProxy, type EgressProxy } from '../lib/proxy.ts';
import { DEFAULT_POLICY } from '../lib/ssrf.ts';

/**
 * Ponta a ponta: worker em processo filho, todo o tráfego pelo proxy de saída, auditoria real
 * e relatório (HTML e PDF executivo). A fixture roda em 127.0.0.1, por isso este teste usa
 * allowPrivate — configuração exclusiva de teste local.
 */
let fixture: FixtureServer;
let proxy: EgressProxy;
const out = mkdtempSync(join(tmpdir(), 'e2e-servidor-'));

beforeAll(async () => {
  fixture = await startFixtureServer();
  const port = Number(new URL(fixture.url).port);
  proxy = await startEgressProxy({ ...DEFAULT_POLICY, allowPrivate: true, ports: [port] });
});
afterAll(async () => {
  await proxy.close();
  await fixture.close();
  rmSync(out, { recursive: true, force: true });
});

describe('worker real com proxy de saída', () => {
  it('audita a fixture, grava findings.json válido e gera relatório e PDF executivo', async () => {
    const cfg = { ...loadConfig({}), timeoutAuditoriaMs: 240_000 };
    const r = await childRunner(
      cfg,
      proxy.url,
    )({
      id: 'e2e',
      url: `${fixture.url}m6/tabelas.html`,
      paginas: 1,
      dir: out,
      opcoes: {
        pacoteEducacao: false,
        inspecionarPdf: false,
        instituicaoFederal: false,
        desempenho: false,
        diagnostico: false,
        diagnosticoModulos: [],
      },
    });
    expect(r).toEqual({ ok: true });
    const run = parseFindingsJson(readFileSync(join(out, 'findings.json'), 'utf8'));
    expect(run.sampledPages[0]!.loads.every((l) => l.status === 'loaded')).toBe(true);
    expect(existsSync(join(out, 'relatorio', 'index.html'))).toBe(true);
    expect(existsSync(join(out, 'relatorio', 'relatorio-executivo.pdf'))).toBe(true);
    expect(existsSync(join(out, 'relatorio', 'relatorio-tecnico.pdf'))).toBe(true);
    // O tráfego passou pelo proxy.
    expect(proxy.stats.allowed).toBeGreaterThan(0);
  }, 300_000);
});

describe('worker com pacote educacional, PDF e desempenho pelo proxy', () => {
  it('inspeciona PDFs e mede desempenho pelo proxy; relatório ganha a seção separada', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-opcoes-'));
    const cfg = { ...loadConfig({}), timeoutAuditoriaMs: 280_000 };
    const before = proxy.stats.allowed;
    try {
      const r = await childRunner(
        cfg,
        proxy.url,
      )({
        id: 'e2e-opcoes',
        url: `${fixture.url}m6/documentos.html`,
        paginas: 1,
        dir,
        opcoes: {
          pacoteEducacao: true,
          inspecionarPdf: true,
          instituicaoFederal: false,
          desempenho: true,
          diagnostico: true,
          diagnosticoModulos: ['seguranca', 'email', 'privacidade', 'seo', 'tracking', 'ecommerce'],
        },
      });
      expect(r).toEqual({ ok: true });
      const run = parseFindingsJson(readFileSync(join(dir, 'findings.json'), 'utf8'));
      const pdf = run.results.find((u) => u.checkId === 'edu-documento-pdf')!;
      expect(pdf.status).not.toBe('not-verified');
      expect(pdf.occurrences.length).toBeGreaterThan(0);
      // Pacote ativo não altera a fórmula: só regras de produção + pacote, sem desempenho.
      expect(run.results.some((u) => u.checkId.startsWith('desempenho'))).toBe(false);
      expect(existsSync(join(dir, 'desempenho', 'desempenho.json'))).toBe(true);
      const html = readFileSync(join(dir, 'relatorio', 'index.html'), 'utf8');
      expect(html).toContain('id="desempenho"');
      expect(existsSync(join(dir, 'diagnostico', 'diagnostico.json'))).toBe(true);
      expect(html).toContain('id="diagnostico"');
      expect(proxy.stats.allowed).toBeGreaterThan(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 300_000);
});

describe('PDF, desempenho e diagnóstico com proxy recusando tudo: o site não recebe pedidos', () => {
  it('download de PDF, Chromium do desempenho e diagnóstico (inclusive robots, sitemap e canonical) obedecem ao proxy', async () => {
    const site = await startFixtureServer();
    const blockAll = await startEgressProxy({
      ...DEFAULT_POLICY,
      ports: [Number(new URL(site.url).port)],
      resolve: async () => ['127.0.0.1'],
      isBlocked: () => true,
    });
    try {
      const { downloadLimited } = await import('@validador/packs');
      const { runDesempenho } = await import('@validador/desempenho');
      const { egressLaunchOptions } = await import('@validador/core');
      const { chromium } = await import('playwright');
      const d = await downloadLimited(`${site.url}m6/edital-marcado.pdf`, {
        origin: new URL(site.url).origin,
        maxBytes: 1024 * 1024,
        timeoutMs: 10_000,
        maxRedirects: 3,
        egressProxy: blockAll.url,
      });
      expect(d.ok).toBe(false);
      const perf = await runDesempenho({
        urls: [`${site.url}m6/simples.html`],
        runs: 1,
        pagespeed: false,
        launchBrowser: () =>
          chromium.launch({ headless: true, ...egressLaunchOptions(blockAll.url) }),
      });
      const { runDiagnostico } = await import('@validador/diagnostico');
      const diag = await runDiagnostico({
        urls: [`${site.url}m8/produto-ok.html`],
        dns: false,
        certificado: false,
        launchBrowser: () =>
          chromium.launch({ headless: true, ...egressLaunchOptions(blockAll.url) }),
      });
      expect(diag.paginas[0]!.status).toBe('falhou');
      expect(perf.pages[0]!.lab.every((vp) => vp.summary === null)).toBe(true);
      expect(site.requests).toEqual([]);
      expect(blockAll.stats.blocked).toBeGreaterThan(0);
    } finally {
      await blockAll.close();
      await site.close();
    }
  }, 180_000);
});

describe('todo o tráfego da auditoria passa pelo proxy (inclusive a descoberta)', () => {
  it('com o proxy recusando tudo, o site não recebe nenhum pedido (navegador, robots.txt e sitemap)', async () => {
    const site = await startFixtureServer();
    const blockAll = await startEgressProxy({
      ...DEFAULT_POLICY,
      ports: [Number(new URL(site.url).port)],
      resolve: async () => ['127.0.0.1'],
      isBlocked: () => true,
    });
    try {
      const { runAudit } = await import('@validador/core');
      const { pageTitleCheck } = await import('@validador/checks');
      const run = await runAudit({
        urls: [site.url],
        pages: 3,
        checks: [pageTitleCheck],
        egressProxy: blockAll.url,
        limits: { navigationTimeoutMs: 10_000, readinessTimeoutMs: 1_000 },
      });
      expect(site.requests).toEqual([]);
      expect(blockAll.stats.blocked).toBeGreaterThan(0);
      expect(run.sampledPages[0]!.loads.every((l) => l.status === 'failed')).toBe(true);
      expect(run.target.discovery.sources.every((s) => s.status !== 'ok')).toBe(true);
    } finally {
      await blockAll.close();
      await site.close();
    }
  }, 120_000);
});

describe('página que não responde com conteúdo: análise falha, sem relatório (M9.1)', () => {
  it('HTTP 404: o worker devolve falha com o motivo, grava o findings.json e não gera relatório', async () => {
    const dirJob = mkdtempSync(join(tmpdir(), 'job-404-'));
    try {
      const cfg = { ...loadConfig({}), timeoutAuditoriaMs: 240_000 };
      const r = await childRunner(
        cfg,
        proxy.url,
      )({
        id: 'pagina-404',
        url: `${fixture.url}nao-existe.html`,
        paginas: 1,
        dir: dirJob,
        opcoes: {
          pacoteEducacao: false,
          inspecionarPdf: false,
          instituicaoFederal: false,
          desempenho: false,
          diagnostico: false,
          diagnosticoModulos: [],
        },
      });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.erro).toBe('Nenhuma verificação foi concluída: a página respondeu com HTTP 404');
      const run = parseFindingsJson(readFileSync(join(dirJob, 'findings.json'), 'utf8'));
      expect(run.results.every((x) => x.status === 'not-verified')).toBe(true);
      expect(existsSync(join(dirJob, 'relatorio'))).toBe(false);
    } finally {
      rmSync(dirJob, { recursive: true, force: true });
    }
  }, 300_000);
});

describe('falha de navegador no worker: a análise falha, sem relatório concluído', () => {
  it('Chromium ausente: devolve falha, grava findings.json parcial com o motivo e não gera relatório', async () => {
    const semChromium = mkdtempSync(join(tmpdir(), 'sem-chromium-'));
    const dirJob = mkdtempSync(join(tmpdir(), 'job-sem-chromium-'));
    const anterior = process.env.PLAYWRIGHT_BROWSERS_PATH;
    process.env.PLAYWRIGHT_BROWSERS_PATH = semChromium;
    try {
      const cfg = loadConfig({});
      const r = await childRunner(
        cfg,
        proxy.url,
      )({
        id: 'sem-chromium',
        url: `${fixture.url}m6/tabelas.html`,
        paginas: 1,
        dir: dirJob,
        opcoes: {
          pacoteEducacao: false,
          inspecionarPdf: false,
          instituicaoFederal: false,
          desempenho: false,
          diagnostico: false,
          diagnosticoModulos: [],
        },
      });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.erro).toMatch(
        /^O navegador não pôde ser iniciado: o Chromium do Playwright não está instalado/,
      );
      const run = parseFindingsJson(readFileSync(join(dirJob, 'findings.json'), 'utf8'));
      expect(run.executionPlan.units.every((u) => !u.executed)).toBe(true);
      expect(run.results.every((x) => x.status === 'not-verified')).toBe(true);
      expect(existsSync(join(dirJob, 'relatorio'))).toBe(false);
    } finally {
      if (anterior === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
      else process.env.PLAYWRIGHT_BROWSERS_PATH = anterior;
      rmSync(semChromium, { recursive: true, force: true });
      rmSync(dirJob, { recursive: true, force: true });
    }
  }, 120_000);
});
