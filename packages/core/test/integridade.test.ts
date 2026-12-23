import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import {
  avaliarIntegridade,
  mensagemNaoAuditada,
  runAudit,
  type AssertionCheck,
  type AuditRun,
  type CheckDefinition,
  type UnitResult,
} from '@validador/core';
import { assertionMeta } from './helpers.js';

/* Integridade do resultado (M9.1): sucesso só com verificação concluída. */

const passCheck: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-integridade-aprova' },
  run: () =>
    Promise.resolve({
      status: 'passed',
      reason: 'Verificação de teste concluída.',
      evidence: [
        {
          measurement: { name: 'teste', value: 1 },
          reproductionStep: 'Executar a verificação de integridade.',
        },
      ],
    }),
};

/** Servidor local com rotas controladas: códigos de erro, página lenta e página normal. */
let local: Server;
let base: string;
let fixtures: FixtureServer;

beforeAll(async () => {
  fixtures = await startFixtureServer();
  local = createServer((req, res) => {
    const caminho = req.url ?? '/';
    if (caminho === '/lenta') return; // nunca responde: estoura o tempo de navegação
    const status = ({ '/404': 404, '/403': 403, '/500': 500 } as Record<string, number>)[caminho];
    res.writeHead(status ?? 200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(
      `<!doctype html><html lang="pt-BR"><head><title>${status ?? 200}</title></head><body><main><h1>Página ${status ?? 200}</h1><p>Texto de teste.</p></main></body></html>`,
    );
  });
  await new Promise<void>((done) => local.listen(0, '127.0.0.1', () => done()));
  base = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await fixtures.close();
  await new Promise<void>((done) => local.close(() => done()));
});

const naoVerificada = (run: AuditRun) => run.results.filter((r) => r.status !== 'not-verified');

describe('integridade com navegador real: páginas que não foram auditadas', () => {
  it.each([
    ['404', '/404', /respondeu com HTTP 404/],
    ['403', '/403', /respondeu com HTTP 403/],
    ['500', '/500', /respondeu com HTTP 500/],
  ])(
    'HTTP %s: nenhuma verificação roda e a execução é não auditada',
    async (_nome, caminho, motivo) => {
      const run = await runAudit({ urls: [base + caminho], checks: [passCheck] });
      const integ = avaliarIntegridade(run);
      expect(integ.situacao).toBe('nao-auditada');
      expect(integ.paginas[0]?.situacao).toBe('inacessivel');
      expect(integ.paginas[0]?.resultado).toBeNull();
      expect(integ.paginas[0]?.motivo).toMatch(motivo);
      expect(run.executionPlan.units.some((u) => u.executed)).toBe(false);
      expect(run.summary.assertion.passed).toBe(0);
      expect(naoVerificada(run)).toEqual([]);
      expect(mensagemNaoAuditada(integ)).toMatch(/^Nenhuma verificação foi concluída: /);
    },
  );

  it('conexão recusada (nada escuta na porta): inacessível por erro de navegação', async () => {
    const fechado = await new Promise<number>((done) => {
      const s = createServer();
      s.listen(0, '127.0.0.1', () => {
        const porta = (s.address() as AddressInfo).port;
        s.close(() => done(porta));
      });
    });
    const run = await runAudit({
      urls: [`http://127.0.0.1:${fechado}/`],
      checks: [passCheck],
      limits: { navigationTimeoutMs: 5_000 },
    });
    const integ = avaliarIntegridade(run);
    expect(integ.situacao).toBe('nao-auditada');
    expect(integ.paginas[0]?.situacao).toBe('inacessivel');
    expect(integ.paginas[0]?.motivo).toMatch(/erro de navegação/);
  });

  it('timeout de navegação (servidor não responde): inacessível, sem aprovação', async () => {
    const run = await runAudit({
      urls: [`${base}/lenta`],
      checks: [passCheck],
      limits: { navigationTimeoutMs: 1_500 },
    });
    const integ = avaliarIntegridade(run);
    expect(integ.situacao).toBe('nao-auditada');
    expect(integ.paginas[0]?.situacao).toBe('inacessivel');
    expect(integ.paginas[0]?.motivo).toMatch(/erro de navegação/);
    expect(run.summary.assertion.passed).toBe(0);
  });

  it('navegador que não inicia: páginas com falha técnica, sem verificação', async () => {
    const run = await runAudit({
      urls: [`${base}/`],
      checks: [passCheck],
      launchBrowser: () => Promise.reject(new Error('sem navegador')),
    });
    const integ = avaliarIntegridade(run);
    expect(integ.situacao).toBe('nao-auditada');
    expect(integ.paginas[0]?.situacao).toBe('falha-tecnica');
    expect(integ.paginas[0]?.motivo).toMatch(/navegador indisponível/i);
    expect(run.summary.assertion.passed).toBe(0);
  });

  it('página que não fica pronta (carregamento sem fim): não auditada, com o motivo da prontidão', async () => {
    const run = await runAudit({
      urls: [`${fixtures.url}prontidao/infinita.html`],
      checks: [passCheck],
      limits: { readinessTimeoutMs: 1_500 },
    });
    const integ = avaliarIntegridade(run);
    expect(integ.situacao).toBe('nao-auditada');
    expect(integ.paginas[0]?.situacao).toBe('nao-auditada');
    expect(integ.paginas[0]?.motivo).toBeTruthy();
    expect(run.summary.assertion.passed).toBe(0);
  });

  it('orçamento de tempo da execução esgotado antes das unidades: não auditada, com o motivo do orçamento', async () => {
    const run = await runAudit({
      urls: [`${base}/`],
      checks: [passCheck],
      limits: { runTimeoutMs: 1 },
    });
    const integ = avaliarIntegridade(run);
    expect(integ.situacao).toBe('nao-auditada');
    expect(integ.motivo).toMatch(/Orçamento de tempo da execução/);
    expect(run.summary.assertion.passed).toBe(0);
  });

  it('zero verificações planejadas: nunca é auditada', async () => {
    const run = await runAudit({ urls: [`${base}/`], checks: [] as CheckDefinition[] });
    const integ = avaliarIntegridade(run);
    expect(integ.situacao).toBe('nao-auditada');
    expect(integ.verificacoesPlanejadas).toBe(0);
    expect(integ.motivo).toMatch(/nenhuma verificação foi planejada/);
  });
});

describe('integridade com navegador real: execuções válidas', () => {
  it('página saudável com verificação aprovada: auditada e sem problemas nas verificações', async () => {
    const run = await runAudit({ urls: [`${base}/`], checks: [passCheck] });
    const integ = avaliarIntegridade(run);
    expect(integ.situacao).toBe('auditada');
    expect(integ.motivo).toBeNull();
    expect(integ.paginas[0]).toMatchObject({
      situacao: 'auditada',
      resultado: 'sem-problemas-nas-verificacoes',
    });
    expect(run.summary.assertion.passed).toBeGreaterThan(0);
  });

  it('uma página acessível e outra 404: parcial, e a 404 não contribui para aprovação', async () => {
    const run = await runAudit({
      urls: [`${base}/`, `${base}/404`],
      checks: [passCheck],
    });
    const integ = avaliarIntegridade(run);
    expect(integ.situacao).toBe('parcial');
    expect(integ.paginas.map((p) => p.situacao)).toEqual(['auditada', 'inacessivel']);
    expect(integ.paginas[1]?.resultado).toBeNull();
    expect(integ.paginas[1]?.verificacoesConcluidas).toBe(0);
    expect(integ.paginas[0]?.verificacoesConcluidas).toBeGreaterThan(0);
  });
});

/** Resultado sintético para testar a classificação pura sem navegador. */
function resultado(
  pageId: string,
  status: UnitResult['status'],
  kind: 'assertion' | 'informational' = 'assertion',
  checkId = 'c1',
): UnitResult {
  const unitId = `${checkId}|${pageId}|loaded|mobile`;
  const base = {
    unitId,
    checkId,
    pageId,
    stateId: 'loaded' as const,
    viewportId: 'mobile',
    reason: 'r',
    evidence: [],
    occurrences: [],
    durationMs: null,
  };
  if (kind === 'informational') {
    return {
      kind: 'informational',
      status: status === 'passed' || status === 'failed' ? 'observed' : status,
      ...base,
    } as UnitResult;
  }
  return {
    kind: 'assertion',
    status,
    completeness: status === 'not-verified' ? 'partial' : 'complete',
    ...base,
  } as UnitResult;
}

function execucao(
  paginas: { pageId: string; resultados: UnitResult[]; loads?: unknown[] }[],
): Parameters<typeof avaliarIntegridade>[0] {
  const units = paginas.flatMap((p) =>
    p.resultados.map((r) => ({
      unitId: r.unitId,
      checkId: r.checkId,
      pageId: r.pageId,
      stateId: 'loaded' as const,
      viewportId: 'mobile',
      executed: r.status !== 'not-verified',
      ...(r.status === 'not-verified' ? { notExecutedReason: 'motivo sintético' } : {}),
    })),
  );
  return {
    sampledPages: paginas.map((p) => ({
      pageId: p.pageId,
      requestedUrl: `https://exemplo.test/${p.pageId}`,
      selection: 'user-provided' as const,
      loads: (p.loads ?? [
        {
          viewportId: 'mobile',
          status: 'loaded',
          finalUrl: `https://exemplo.test/${p.pageId}`,
          httpStatus: 200,
          contentType: 'text/html',
          error: null,
          readiness: null,
        },
      ]) as never,
      states: [],
    })),
    executionPlan: { states: [], viewports: [], units: units as never },
    results: paginas.flatMap((p) => p.resultados),
  };
}

describe('classificação pura (avaliarIntegridade)', () => {
  it('sem unidades planejadas: não auditada', () => {
    const integ = avaliarIntegridade(execucao([]));
    expect(integ.situacao).toBe('nao-auditada');
    expect(integ.motivo).toMatch(/nenhuma verificação foi planejada/);
  });

  it('só regras não aplicáveis: não auditada (sem conteúdo auditável), nunca "sem problemas"', () => {
    const integ = avaliarIntegridade(
      execucao([{ pageId: 'p1', resultados: [resultado('p1', 'not-applicable')] }]),
    );
    expect(integ.situacao).toBe('nao-auditada');
    expect(integ.paginas[0]).toMatchObject({
      situacao: 'nao-auditada',
      resultado: null,
      motivo: 'nenhum conteúdo aplicável às verificações desta página',
    });
  });

  it('só informativas observadas, sem avaliativa: não auditada', () => {
    const integ = avaliarIntegridade(
      execucao([
        { pageId: 'p1', resultados: [resultado('p1', 'observed', 'informational', 'info')] },
      ]),
    );
    expect(integ.situacao).toBe('nao-auditada');
  });

  it('aprovada e reprovada: auditada, com reprovações', () => {
    const integ = avaliarIntegridade(
      execucao([
        {
          pageId: 'p1',
          resultados: [
            resultado('p1', 'passed', 'assertion', 'a'),
            resultado('p1', 'failed', 'assertion', 'b'),
          ],
        },
      ]),
    );
    expect(integ.situacao).toBe('auditada');
    expect(integ.paginas[0]?.resultado).toBe('com-reprovacoes');
  });

  it('pedido de revisão humana (needs-review): auditada com revisão, não "sem problemas"', () => {
    const integ = avaliarIntegridade(
      execucao([
        {
          pageId: 'p1',
          resultados: [
            resultado('p1', 'passed', 'assertion', 'a'),
            resultado('p1', 'needs-review', 'assertion', 'b'),
          ],
        },
      ]),
    );
    expect(integ.situacao).toBe('auditada');
    expect(integ.paginas[0]?.resultado).toBe('revisao-humana');
  });

  it('uma unidade não verificada entre concluídas: parcial, sem resultado positivo da página', () => {
    const integ = avaliarIntegridade(
      execucao([
        {
          pageId: 'p1',
          resultados: [
            resultado('p1', 'passed', 'assertion', 'a'),
            resultado('p1', 'not-verified', 'assertion', 'b'),
          ],
        },
      ]),
    );
    expect(integ.situacao).toBe('parcial');
    expect(integ.paginas[0]).toMatchObject({ situacao: 'parcial', resultado: null });
    expect(integ.motivo).toMatch(/1 de 2 verificações não foram concluídas/);
  });

  it('página inacessível e outra auditada: parcial', () => {
    const integ = avaliarIntegridade(
      execucao([
        {
          pageId: 'p1',
          resultados: [resultado('p1', 'not-verified', 'assertion', 'a')],
          loads: [
            {
              viewportId: 'mobile',
              status: 'failed',
              finalUrl: null,
              httpStatus: 404,
              contentType: null,
              error: 'a página respondeu com HTTP 404',
              readiness: null,
            },
          ],
        },
        { pageId: 'p2', resultados: [resultado('p2', 'passed', 'assertion', 'a')] },
      ]),
    );
    expect(integ.situacao).toBe('parcial');
    expect(integ.paginas.map((p) => p.situacao)).toEqual(['inacessivel', 'auditada']);
    expect(integ.paginas[0]?.motivo).toMatch(/HTTP 404/);
  });

  it('regressão: página aprovada + página só com não aplicáveis: parcial, nunca auditada', () => {
    const integ = avaliarIntegridade(
      execucao([
        { pageId: 'p1', resultados: [resultado('p1', 'passed', 'assertion', 'a')] },
        { pageId: 'p2', resultados: [resultado('p2', 'not-applicable', 'assertion', 'a')] },
      ]),
    );
    // Todas as unidades têm veredito (nenhuma not-verified), mas p2 não tem avaliação.
    expect(integ.verificacoesConcluidas).toBe(integ.verificacoesPlanejadas);
    expect(integ.situacao).toBe('parcial');
    expect(integ.paginas.map((p) => p.situacao)).toEqual(['auditada', 'nao-auditada']);
    expect(integ.motivo).toMatch(/1 página da amostra de 2 não foi auditada/);
  });

  it('falha de navegador tem prioridade sobre falha de acesso na classificação', () => {
    const integ = avaliarIntegridade(
      execucao([
        {
          pageId: 'p1',
          resultados: [resultado('p1', 'not-verified', 'assertion', 'a')],
          loads: [
            {
              viewportId: 'mobile',
              status: 'failed',
              finalUrl: null,
              httpStatus: null,
              contentType: null,
              error: 'Falha no contexto do navegador: target closed',
              readiness: null,
            },
          ],
        },
      ]),
    );
    expect(integ.paginas[0]?.situacao).toBe('falha-tecnica');
  });
});
