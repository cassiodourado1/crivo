import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AssertionCheck, type AuditRun } from '@validador/core';
import { assertionMeta } from './helpers.js';

/** Regra de teste que sempre produz evidência e ocorrência. */
const sonda: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-sonda-evidencia' },
  readOnly: true,
  run: () =>
    Promise.resolve({
      status: 'needs-review' as const,
      reason: 'sonda',
      evidence: [{ reproductionStep: 'Observar a página.' }],
      occurrences: [
        {
          cause: 'sonda',
          message: 'Ocorrência da sonda.',
          evidence: { reproductionStep: 'Observar a ocorrência.' },
        },
      ],
    }),
};

let server: FixtureServer;
let run: AuditRun;

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: [`${server.url}conteudo.html?token=segredo-sintetico-123&lang=pt`],
    checks: [sonda],
  });
}, 120_000);
afterAll(async () => {
  await server.close();
});

describe('findings: segredo na URL auditada sai redigido da evidência', () => {
  it('execução válida pelo contrato', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
  });

  it('requestedUrl, finalUrl e reproduction da evidência e da ocorrência sem o token', () => {
    const evidencias = run.results.flatMap((r) => [
      ...r.evidence,
      ...r.occurrences.map((o) => o.evidence),
    ]);
    expect(evidencias.length).toBeGreaterThan(0);
    for (const e of evidencias) {
      expect(e.requestedUrl).not.toContain('segredo-sintetico-123');
      expect(e.finalUrl).not.toContain('segredo-sintetico-123');
      expect(e.reproduction).not.toContain('segredo-sintetico-123');
      expect(e.requestedUrl).toContain('token=[redigido]');
      expect(e.finalUrl).toContain('token=[redigido]');
      expect(e.reproduction).toContain('token=[redigido]');
      // O restante da query continua identificando a página auditada.
      expect(e.requestedUrl).toContain('lang=pt');
    }
  });
});
