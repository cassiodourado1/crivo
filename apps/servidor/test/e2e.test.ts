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
    });
    expect(r).toEqual({ ok: true });
    const run = parseFindingsJson(readFileSync(join(out, 'findings.json'), 'utf8'));
    expect(run.sampledPages[0]!.loads.every((l) => l.status === 'loaded')).toBe(true);
    expect(existsSync(join(out, 'relatorio', 'index.html'))).toBe(true);
    expect(existsSync(join(out, 'relatorio', 'relatorio-executivo.pdf'))).toBe(true);
    // O tráfego passou pelo proxy.
    expect(proxy.stats.allowed).toBeGreaterThan(0);
  }, 300_000);
});
