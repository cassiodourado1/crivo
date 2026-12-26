import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { runAudit, type AuditRun, type InformationalCheck } from '@validador/core';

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
    const loc = ctx.page.locator('h1').first();
    const h1 = (await loc.count()) > 0 ? ((await loc.textContent()) ?? '(sem h1)') : '(sem h1)';
    return { status: 'not-observed', reason: `h1: ${h1}` };
  },
};

let server: FixtureServer;
let run: AuditRun;
const artifactsDir = mkdtempSync(join(tmpdir(), 'prontidao-casca-'));

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: ['casca-semantica', 'galeria-sem-texto'].map((p) => `${server.url}prontidao/${p}.html`),
    checks: [h1Check],
    artifactsDir,
    limits: { readinessTimeoutMs: 4_000 },
  });
}, 180_000);

afterAll(async () => {
  await server.close();
  rmSync(artifactsDir, { recursive: true, force: true });
});

const page = (file: string) =>
  run.sampledPages.find((p) => p.requestedUrl.endsWith(`/prontidao/${file}.html`))!;
const results = (file: string) => run.results.filter((r) => r.pageId === page(file).pageId);

describe('política de prontidão 1.2.0: piso de texto vazio', () => {
  it('casca de SPA sem texto: não aceita a casca estável; regra vê o conteúdo real', () => {
    for (const load of page('casca-semantica').loads) {
      expect(load.readiness?.status).toBe('ready');
      expect(load.readiness?.policy).toBe('1.2.0');
      // Conteúdo chega aos 1,5 s; o piso impede aceitar a casca em ~500 ms.
      expect(load.readiness!.elapsedMs).toBeGreaterThanOrEqual(1_500);
      expect(load.readiness!.textLength).toBeGreaterThan(0);
    }
    const rs = results('casca-semantica');
    expect(rs).toHaveLength(2);
    for (const r of rs) expect(r.reason, r.unitId).toBe('h1: Conteúdo real carregado');
  });

  it('página legítima sem texto (galeria): pronta após o piso, sem virar not-verified', () => {
    for (const load of page('galeria-sem-texto').loads) {
      expect(load.readiness?.status).toBe('ready');
      expect(load.readiness!.textLength).toBe(0);
      expect(load.readiness!.elapsedMs).toBeGreaterThanOrEqual(2_000);
    }
    for (const r of results('galeria-sem-texto')) expect(r.reason).toBe('h1: (sem h1)');
  });
});
