import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import {
  comPrazo,
  detectTriggers,
  enterState,
  evaluateWithoutGesture,
  fecharComGraca,
  parseAuditRun,
  PrazoEsgotadoError,
  runAudit,
  waitForReadiness,
  type InformationalCheck,
} from '@validador/core';
import { newGuardedContext, VIEWPORTS } from '../src/engine/run-audit.js';
import type { ViewportSpec } from '../src/contracts/findings.js';

/**
 * Regressões do caso 03 no core: operações em volta da regra (contexto, CDP,
 * amostra de prontidão, gatilhos, estado, captura e fechamentos) têm prazo
 * efetivo; penduradas, viram not-verified com motivo e a auditoria termina
 * com findings válido, preservando as unidades já coletadas/planejadas.
 */

const pendente = <T>() => new Promise<T>(() => undefined);

const regra = (id: string, run: InformationalCheck['run']): InformationalCheck => ({
  readOnly: true,
  meta: {
    id,
    kind: 'informational',
    normative: 'best-practice',
    wcag: [],
    title: `${id} (teste caso 03)`,
    description: 'Regra controlada de regressão.',
    method: 'Execução controlada.',
    family: 'content',
    nbr: [],
    confidence: 'high',
    references: [{ title: 'Referência', url: 'https://www.w3.org/WAI/' }],
    applicability: 'Sempre.',
    version: '1.0.0',
    exceptions: [],
    manualReview: [],
  },
  run,
});

const regraOk = regra('content-caso03-ok', async () => ({
  status: 'not-observed',
  reason: 'observado sem pendurar',
}));

describe('prazos de operação (unidade)', () => {
  it('comPrazo rejeita operação pendurada e consome a rejeição tardia', async () => {
    await expect(comPrazo('operação', 50, pendente())).rejects.toBeInstanceOf(PrazoEsgotadoError);
    let rejeitar!: (e: Error) => void;
    const tardia = new Promise<never>((_ok, reject) => {
      rejeitar = reject;
    });
    await expect(comPrazo('operação', 50, tardia)).rejects.toThrow(/Tempo esgotado/);
    rejeitar(new Error('falha tardia'));
    await new Promise((r) => setTimeout(r, 20));
  });

  it('fecharComGraca não espera fechamento pendurado nem lança em erro', async () => {
    const t0 = Date.now();
    await expect(fecharComGraca(() => pendente(), 50)).resolves.toBe(false);
    expect(Date.now() - t0).toBeLessThan(2_000);
    await expect(
      fecharComGraca(async () => {
        throw new Error('não fechou');
      }, 50),
    ).resolves.toBe(false);
    await expect(fecharComGraca(async () => undefined, 50)).resolves.toBe(true);
  });

  it('amostra de prontidão pendurada vira not-ready dentro do prazo', async () => {
    const page = {
      context: () => ({
        newCDPSession: async () => ({
          send: () => pendente(),
          detach: async () => undefined,
        }),
      }),
    } as unknown as Page;
    const t0 = Date.now();
    const r = await waitForReadiness(page, { timeoutMs: 200 });
    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(r.status).toBe('not-ready');
    expect(r.signals.join(' ')).toMatch(/leitura interrompida.*Tempo esgotado/);
  });

  it('leitura CDP pendurada (abrir sessão) rejeita no prazo', async () => {
    const page = {
      context: () => ({ newCDPSession: () => pendente() }),
      evaluate: () => pendente(),
    } as unknown as Page;
    await expect(evaluateWithoutGesture(page, '1', 50)).rejects.toBeInstanceOf(PrazoEsgotadoError);
  });

  it('detecção de gatilhos pendurada rejeita no prazo', async () => {
    const page = { evaluate: () => pendente() } as unknown as Page;
    await expect(detectTriggers(page, 50)).rejects.toBeInstanceOf(PrazoEsgotadoError);
  });

  it('entrada em estado pendurada (contagem e validação) rejeita no prazo', async () => {
    const contagemPendente = {
      locator: () => ({ first: () => ({ count: () => pendente() }) }),
      on: () => undefined,
    } as unknown as Page;
    await expect(
      enterState(contagemPendente, 'menu-open', { selector: '#m', label: 'menu' }, 50),
    ).rejects.toBeInstanceOf(PrazoEsgotadoError);

    const validacaoPendente = {
      locator: () => ({
        first: () => ({ count: async () => 1, evaluate: () => pendente() }),
      }),
      on: () => undefined,
      mainFrame: () => ({}),
    } as unknown as Page;
    await expect(
      enterState(validacaoPendente, 'form-empty-validated', { selector: 'form', label: '' }, 50),
    ).rejects.toBeInstanceOf(PrazoEsgotadoError);
  });
});

describe('runAudit com operações penduradas', () => {
  it('criação de contexto pendurada: unidades not-verified e findings válido', async () => {
    let contextos = 0;
    const browser = {
      version: () => 'fake',
      newContext: async () => {
        contextos += 1;
        if (contextos > 1) return pendente();
        return {
          newPage: async () => ({ evaluate: async () => 'UA de teste' }),
          close: async () => undefined,
        };
      },
      close: async () => undefined,
    } as unknown as Browser;
    const t0 = Date.now();
    const run = await runAudit({
      urls: ['https://site.exemplo/'],
      checks: [regraOk],
      launchBrowser: async () => browser,
      limits: { operationTimeoutMs: 150, closeGraceMs: 50, runTimeoutMs: 5_000 },
    });
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(run.results.length).toBeGreaterThan(0);
    expect(run.results.every((r) => r.status === 'not-verified')).toBe(true);
    expect(run.results[0]?.reason).toMatch(/Tempo esgotado em criação de contexto/);
    expect(run.executionPlan.units).toHaveLength(run.results.length);
  });
});

describe('runAudit em navegador real com captura/fechamento pendurados', () => {
  let server: FixtureServer;
  const artifactsDir = mkdtempSync(join(tmpdir(), 'caso03-core-'));
  beforeAll(async () => {
    server = await startFixtureServer();
  }, 60_000);
  afterAll(async () => {
    await server.close();
    rmSync(artifactsDir, { recursive: true, force: true });
  });

  it('captura pendurada vira not-verified da unidade e preserva a seguinte', async () => {
    const capturaPendente = regra('content-caso03-captura', async (ctx) => {
      Object.assign(ctx.page, { screenshot: () => pendente() });
      await ctx.capture();
      return { status: 'not-observed', reason: 'não deveria chegar' };
    });
    const t0 = Date.now();
    const run = await runAudit({
      urls: [`${server.url}prontidao/estatica.html`],
      checks: [capturaPendente, regraOk],
      artifactsDir,
      limits: {
        operationTimeoutMs: 300,
        closeGraceMs: 100,
        readinessTimeoutMs: 4_000,
        runTimeoutMs: 60_000,
      },
    });
    expect(Date.now() - t0).toBeLessThan(60_000);
    expect(() => parseAuditRun(run)).not.toThrow();
    const captura = run.results.filter((r) => r.checkId === 'content-caso03-captura');
    expect(captura.length).toBeGreaterThan(0);
    expect(captura.every((r) => r.status === 'not-verified')).toBe(true);
    expect(captura[0]?.reason).toMatch(/Tempo esgotado em captura de evidência/);
    const ok = run.results.filter((r) => r.checkId === 'content-caso03-ok');
    expect(ok.some((r) => r.status === 'not-observed')).toBe(true);
  }, 90_000);

  it('regra pendurada com page.close pendurado: graça fecha e a auditoria termina', async () => {
    const regraPendente = regra('content-caso03-pendurada', async (ctx) => {
      Object.assign(ctx.page, { close: () => pendente() });
      return pendente();
    });
    const t0 = Date.now();
    const run = await runAudit({
      urls: [`${server.url}prontidao/estatica.html`],
      checks: [regraPendente, regraOk],
      artifactsDir,
      limits: {
        checkTimeoutMs: 300,
        operationTimeoutMs: 300,
        closeGraceMs: 100,
        readinessTimeoutMs: 4_000,
        runTimeoutMs: 60_000,
      },
    });
    expect(Date.now() - t0).toBeLessThan(60_000);
    expect(() => parseAuditRun(run)).not.toThrow();
    const pendurada = run.results.filter((r) => r.checkId === 'content-caso03-pendurada');
    expect(pendurada.length).toBeGreaterThan(0);
    expect(pendurada.every((r) => r.status === 'not-verified')).toBe(true);
    expect(pendurada[0]?.reason).toMatch(/Tempo esgotado/);
    expect(run.executionPlan.units).toHaveLength(run.results.length);
  }, 90_000);
});

describe('newGuardedContext: guarda pendurada ou rejeitada fecha o contexto adquirido', () => {
  const desktop = VIEWPORTS[1] as ViewportSpec;
  // guardContext arma a guarda com pages/on e aguarda addInitScript e route:
  // pendurar/rejeitar no addInitScript simula a guarda sem assentar.
  const cenario = (guarda: () => Promise<void>) => {
    const fechar = vi.fn(async () => undefined);
    const context = {
      pages: () => [],
      on: vi.fn(),
      addInitScript: vi.fn(guarda),
      route: vi.fn(async () => undefined),
      close: fechar,
    } as unknown as BrowserContext;
    const browser = { newContext: async () => context } as unknown as Browser;
    return { browser, fechar };
  };

  it('guardContext pendurada: prazo rejeita e o contexto adquirido é fechado uma vez', async () => {
    const { browser, fechar } = cenario(() => pendente<undefined>());
    const t0 = Date.now();
    await expect(
      newGuardedContext(
        browser,
        desktop,
        null,
        'https://site.exemplo',
        null,
        null,
        false,
        undefined,
        60,
      ),
    ).rejects.toBeInstanceOf(PrazoEsgotadoError);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(fechar).toHaveBeenCalledTimes(1);
  });

  it('guardContext rejeita: erro original sobe e o contexto adquirido é fechado uma vez', async () => {
    const { browser, fechar } = cenario(async () => {
      throw new Error('guarda falhou');
    });
    await expect(
      newGuardedContext(
        browser,
        desktop,
        null,
        'https://site.exemplo',
        null,
        null,
        false,
        undefined,
        5_000,
      ),
    ).rejects.toThrow('guarda falhou');
    expect(fechar).toHaveBeenCalledTimes(1);
  });
});
