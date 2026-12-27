import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { chromium } from 'playwright';
import {
  DOMINANT_TEXT_SHARE,
  LOADING_TEXT,
  parseAuditRun,
  READINESS_METHOD,
  readinessSampleInPage,
  runAudit,
  SMALL_PAGE_TEXT,
  stableBetween,
  type AuditRun,
  type InformationalCheck,
  type ReadinessSample,
} from '@validador/core';

/** Regra de teste: registra o h1 visto pela regra (prova do que foi avaliado). */
const h1Check: InformationalCheck = {
  readOnly: true,
  meta: {
    id: 'content-test-h1',
    kind: 'informational',
    normative: 'best-practice',
    wcag: [],
    title: 'h1 observado (teste)',
    description: 'Registra o texto do primeiro h1.',
    method: 'Lê o primeiro h1.',
    family: 'content',
    nbr: [],
    confidence: 'high',
    references: [{ title: 'Referência', url: 'https://www.w3.org/WAI/' }],
    applicability: 'Sempre.',
    version: '1.0.0',
    exceptions: [],
    manualReview: [],
  },
  async run(ctx) {
    const h1 = (await ctx.page.locator('h1').first().textContent()) ?? '(sem h1)';
    return { status: 'not-observed', reason: `h1: ${h1}` };
  },
};

/** Regra com contexto próprio: exercita a recarga em preparePage (não compartilhada). */
const isolatedCheck: InformationalCheck = {
  ...h1Check,
  readOnly: false,
  isolation: 'context',
  meta: { ...h1Check.meta, id: 'content-test-h1-isolated' },
};

/** Contexto com condições próprias (320×256): outro viewport na recarga. */
const narrowCheck: InformationalCheck = {
  ...h1Check,
  readOnly: false,
  viewports: ['desktop'],
  conditions: () => ({
    viewport: { width: 320, height: 256 },
    description: 'viewport 320×256 CSS px (teste de prontidão)',
  }),
  meta: { ...h1Check.meta, id: 'content-test-h1-narrow' },
};

let server: FixtureServer;
let run: AuditRun;
let elapsedMs: number;
const artifactsDir = mkdtempSync(join(tmpdir(), 'prontidao-'));
const READY_TIMEOUT = 4_000;

beforeAll(async () => {
  server = await startFixtureServer();
  const t0 = Date.now();
  run = await runAudit({
    urls: [
      'estatica',
      'tardia',
      'tardia-sem-indicador',
      'infinita',
      'continua',
      'provisoria',
      'provisoria-tardia',
      'main-oculto',
      'main-extra-vazio',
    ].map((p) => `${server.url}prontidao/${p}.html`),
    checks: [h1Check, isolatedCheck, narrowCheck],
    artifactsDir,
    limits: { readinessTimeoutMs: READY_TIMEOUT },
  });
  elapsedMs = Date.now() - t0;
}, 180_000);

afterAll(async () => {
  await server.close();
  rmSync(artifactsDir, { recursive: true, force: true });
});

const page = (file: string) =>
  run.sampledPages.find((p) => p.requestedUrl.endsWith(`/prontidao/${file}.html`))!;
const results = (file: string) => run.results.filter((r) => r.pageId === page(file).pageId);

describe('política de prontidão de conteúdo', () => {
  it('execução válida (contrato 0.4.0) e método documentado nas limitações', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(run.schemaVersion).toBe('0.4.0');
    expect(run.limitations).toContain(READINESS_METHOD);
    expect(READINESS_METHOD).toMatch(/não existe detector universal/);
  });

  it('página estática: pronta logo, sem esperar o prazo', () => {
    for (const load of page('estatica').loads) {
      expect(load.readiness).toMatchObject({ status: 'ready', signals: [] });
      expect(load.readiness!.elapsedMs).toBeLessThan(2_000);
    }
    for (const r of results('estatica')) expect(r.reason).toBe('h1: Conteúdo estático pronto');
  });

  it('conteúdo que chega após o load (com indicador ou casca vazia): regras veem o conteúdo real', () => {
    for (const file of ['tardia', 'tardia-sem-indicador']) {
      for (const load of page(file).loads) {
        expect(load.readiness?.status, file).toBe('ready');
        expect(load.readiness!.elapsedMs, file).toBeGreaterThanOrEqual(1_000);
      }
      const rs = results(file);
      expect(rs).toHaveLength(5);
      for (const r of rs)
        expect(r.reason, `${file} ${r.unitId}`).toBe('h1: Conteúdo real carregado');
    }
  });

  it('carregamento que nunca termina: not-verified com motivo, sinais e captura; nunca avalia a tela', () => {
    const load = page('infinita').loads[0]!;
    expect(load.readiness).toMatchObject({ status: 'not-ready', timeoutMs: READY_TIMEOUT });
    expect(load.readiness!.signals.join(' ')).toMatch(/aria-busy/);
    // Indicador de progresso em caixa alta (role="PROGRESSBAR") domina a página e
    // também é sinal; a tela segue não pronta pelo aria-busy e pelo texto.
    expect(load.readiness!.signals.join(' ')).toMatch(/indicador de progresso/);
    expect(load.readiness!.signals.join(' ')).toMatch(/texto de carregamento "Preparando o portal/);
    expect(load.readiness!.excerpt).toContain('Preparando o portal');
    const shot = load.readiness!.screenshot!;
    expect(existsSync(join(artifactsDir, shot.path))).toBe(true);
    const rs = results('infinita');
    expect(rs).toHaveLength(5);
    for (const r of rs) {
      expect(r.status).toBe('not-verified');
      expect(r.reason).toMatch(/Conteúdo não pronto após .* A tela de carregamento não é avaliada/);
      expect(r.evidence[0]?.measurement?.name).toBe('prontidão do conteúdo');
      expect(r.evidence[0]?.screenshot?.path).toBeDefined();
    }
    const units = run.executionPlan.units.filter((u) => u.pageId === page('infinita').pageId);
    expect(units.every((u) => !u.executed && /não pronto/.test(u.notExecutedReason ?? ''))).toBe(
      true,
    );
  });

  it('atualização contínua: não bloqueia indefinidamente; segue com limitação registrada', () => {
    for (const load of page('continua').loads) {
      expect(load.readiness?.status).toBe('continuous-updates');
      expect(load.readiness!.elapsedMs).toBeLessThanOrEqual(READY_TIMEOUT + 1_000);
    }
    for (const r of results('continua')) expect(r.reason).toBe('h1: Feed ao vivo');
    expect(run.limitations.some((l) => /atualização contínua/.test(l))).toBe(true);
    // Prazo por carregamento + recargas sem exigir estabilidade: execução limitada.
    // A garantia é o prazo por carregamento (acima). O tempo total da execução (8 páginas ×
    // 2 viewports) só recebe um teto folgado: depende da carga da máquina na suíte paralela.
    expect(elapsedMs).toBeLessThan(120_000);
  });

  it('adversarial: recarga com conteúdo provisório de mesmo tamanho e estrutura não usa o atalho', () => {
    const p = page('provisoria');
    // Sondagem em viewport largo, primeira visita: conteúdo definitivo, pronto.
    for (const load of p.loads) expect(load.readiness?.status).toBe('ready');
    const rs = results('provisoria');
    expect(rs).toHaveLength(5);
    // Recargas: no mesmo contexto (revisita) e em 320×256 (outra condição de viewport) a
    // primeira leitura é provisória, sem sinais e com contagens iguais; a impressão digital
    // difere, o caminho conservador espera a estabilidade e a regra vê o conteúdo definitivo.
    for (const r of rs) expect(r.reason, r.unitId).toBe('h1: Conteudo definitivo');
    expect(rs.some((r) => r.checkId === 'content-test-h1-narrow')).toBe(true);
  });

  it('limite conhecido: provisório estável por mais que o intervalo é aceito também pelo caminho conservador', () => {
    // Troca aos 2,5 s: duas leituras estáveis (500 ms) do provisório satisfazem a política.
    // Não há detector universal; o caso fica documentado em vez de escondido.
    const rs = results('provisoria-tardia');
    // O grupo de observação reaproveita a página da sondagem (primeira visita, conteúdo
    // definitivo aceito pela prontidão), sem a recarga que veria o provisório.
    const shared = rs.filter((r) => r.checkId === 'content-test-h1');
    expect(shared.map((r) => r.reason)).toEqual([
      'h1: Conteudo definitivo',
      'h1: Conteudo definitivo',
    ]);
    // Contextos novos em viewport largo (primeira visita) recebem o definitivo.
    for (const r of rs.filter((x) => x.checkId === 'content-test-h1-isolated')) {
      expect(r.reason).toBe('h1: Conteudo definitivo');
    }
    // A recarga em viewport estreito (condições próprias) ainda exercita o limite:
    // o provisório estável é aceito e é o que a regra vê.
    for (const r of rs.filter((x) => x.checkId === 'content-test-h1-narrow')) {
      expect(r.reason).toBe('h1: Conteudo provisorio');
    }
  });

  it('main oculto e vazio não bloqueia: o principal exibido com conteúdo é avaliado', () => {
    for (const load of page('main-oculto').loads) {
      expect(load.readiness).toMatchObject({ status: 'ready', signals: [] });
    }
    for (const r of results('main-oculto')) expect(r.reason).toBe('h1: Conteúdo principal visível');
  });

  it('role=main extra vazio (embed) não bloqueia quando o main tem conteúdo', () => {
    for (const load of page('main-extra-vazio').loads) {
      expect(load.readiness).toMatchObject({ status: 'ready', signals: [] });
    }
    for (const r of results('main-extra-vazio'))
      expect(r.reason).toBe('h1: Conteúdo principal visível');
  });

  it('estabilidade estrutural tolera pequenas mudanças e detecta crescimento', () => {
    const s = (textLength: number, elements: number): ReadinessSample => ({
      textLength,
      elements,
      semantic: 1,
      signals: [],
      excerpt: '',
      fingerprint: '',
    });
    expect(stableBetween(s(1000, 100), s(1005, 101))).toBe(true); // relógio
    expect(stableBetween(s(1000, 100), s(1200, 110))).toBe(false); // feed
  });
});

describe('limite da leitura de aria-busy', () => {
  it('aria-busy=false/vazio não consome o limite de 50 antes do ativo', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const inativos = Array.from(
        { length: 60 },
        (_, i) => `<div aria-busy="${i % 2 === 0 ? 'false' : ''}">item ${i}</div>`,
      ).join('');
      await page.setContent(
        `<main aria-busy="true"><h1>Portal</h1><p>Conteúdo principal da página.</p>${inativos}</main>`,
      );
      const sample = await page.evaluate(readinessSampleInPage, {
        loading: LOADING_TEXT.source,
        small: SMALL_PAGE_TEXT,
        share: DOMINANT_TEXT_SHARE,
      });
      expect(sample.signals).toContain('aria-busy em main');
    } finally {
      await browser.close();
    }
  });
});
