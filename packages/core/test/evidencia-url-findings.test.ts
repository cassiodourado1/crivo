import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import {
  parseAuditRun,
  parseFindingsJson,
  runAudit,
  serializeAuditRun,
  type AssertionCheck,
  type AuditRun,
} from '@validador/core';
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
          evidence: {
            reproductionStep: 'Observar a ocorrência.',
            // Token com apóstrofo dentro de atributo com aspas duplas: o
            // sufixo depois do apóstrofo faz parte do valor e não pode
            // sobrar no htmlSnippet nem no JSON serializado.
            html: '<a href="/?token=abc\'sufixo-segredo&lang=pt">x</a>',
          },
        },
      ],
    }),
};

let server: FixtureServer;
let run: AuditRun;

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: [`${server.url}conteudo.html?next=//abc&token=valor@segredo-sintetico-123&lang=pt`],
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

  it('JSON completo serializado sem o token, inclusive alvo, páginas e carregamentos', () => {
    const texto = serializeAuditRun(run);
    expect(texto).not.toContain('segredo-sintetico-123');
    const gravado = parseFindingsJson(texto);
    expect(texto).not.toContain('valor@');
    expect(gravado.target.requestedUrls[0]).toContain('token=[redigido]');
    // O // dentro da query não é autoridade: o parâmetro next fica
    // intacto e o separador do parâmetro sensível não é consumido.
    expect(gravado.target.requestedUrls[0]).toContain('next=//abc');
    expect(gravado.sampledPages.length).toBeGreaterThan(0);
    for (const pagina of gravado.sampledPages) {
      expect(pagina.requestedUrl).toContain('token=[redigido]');
      expect(pagina.loads.length).toBeGreaterThan(0);
      for (const load of pagina.loads)
        if (load.finalUrl !== null) expect(load.finalUrl).toContain('token=[redigido]');
    }
    // A redação é só na serialização: em memória a URL original continua
    // disponível para comparação e reauditoria na mesma execução.
    expect(run.target.requestedUrls[0]).toContain('segredo-sintetico-123');
    expect(run.sampledPages[0]?.requestedUrl).toContain('segredo-sintetico-123');
  });

  it('htmlSnippet com token com apóstrofo: sufixo fora do JSON completo', () => {
    const snippets = run.results.flatMap((r) =>
      r.occurrences.map((o) => o.evidence.htmlSnippet ?? ''),
    );
    expect(snippets.length).toBeGreaterThan(0);
    for (const snippet of snippets) {
      expect(snippet).not.toContain('sufixo-segredo');
      expect(snippet).toContain('token=[redigido]');
      expect(snippet).toContain('lang=pt');
    }
    expect(serializeAuditRun(run)).not.toContain('sufixo-segredo');
  });

  it('falha de navegação: loads[].error sem o token sintético da URL', async () => {
    const fechado = await startFixtureServer();
    const url = fechado.url;
    await fechado.close();
    const r = await runAudit({
      urls: [`${url}?token=segredo-navegacao-456`],
      checks: [sonda],
      limits: { navigationTimeoutMs: 5_000 },
    });
    const loads = r.sampledPages.flatMap((pagina) => pagina.loads);
    expect(loads.length).toBeGreaterThan(0);
    for (const load of loads) {
      expect(load.status).toBe('failed');
      expect(load.error).not.toContain('segredo-navegacao-456');
      expect(load.error).toContain('token=[redigido]');
    }
    for (const resultado of r.results)
      expect(resultado.reason).not.toContain('segredo-navegacao-456');
    expect(serializeAuditRun(r)).not.toContain('segredo-navegacao-456');
  }, 120_000);
});
