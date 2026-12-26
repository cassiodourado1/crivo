import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AssertionCheck, type AuditRun } from '@validador/core';
import { assertionMeta } from './helpers.js';

/** Regra de teste que roda nos três estados e mede algo que só muda com a interação. */
const sonda: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-sonda-estado' },
  states: ['loaded', 'menu-open', 'modal-open'],
  async run(ctx) {
    ordem.push(`${ctx.pageId}:${ctx.viewport.viewportId}:${ctx.stateId}`);
    const value = await ctx.page.evaluate(() => ({
      menu: document.querySelector('#abrir-menu')?.getAttribute('aria-expanded') ?? null,
      dialog: document.querySelector('dialog')?.hasAttribute('open') ?? null,
    }));
    return {
      status: 'passed',
      reason: 'medido',
      evidence: [
        {
          measurement: { name: 'estado', value: JSON.stringify(value) },
          reproductionStep: 'Medir.',
        },
      ],
    };
  },
};
const ordem: string[] = [];
const lenta: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-lenta-loaded' },
  async run(ctx) {
    ordem.push(`${ctx.pageId}:${ctx.viewport.viewportId}:lenta`);
    await ctx.page.waitForTimeout(2500);
    return { status: 'passed', reason: 'ok', evidence: [{ reproductionStep: 'x' }] };
  },
};
const soLoaded: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-so-loaded' },
  run: () =>
    Promise.resolve({ status: 'passed', reason: 'ok', evidence: [{ reproductionStep: 'x' }] }),
};

let server: FixtureServer;
let run: AuditRun;

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: [
      server.url,
      `${server.url}menu.html`,
      `${server.url}modal.html`,
      `${server.url}m1/estado-quebrado.html`,
    ],
    checks: [sonda, soLoaded],
  });
}, 180_000);
afterAll(async () => {
  await server.close();
});

const measure = (pageId: string, stateId: string, viewportId = 'desktop') =>
  run.results.find(
    (r) =>
      r.checkId === 'teste-sonda-estado' &&
      r.pageId === pageId &&
      r.stateId === stateId &&
      r.viewportId === viewportId,
  );
const record = (pageId: string, stateId: string, viewportId = 'desktop') =>
  run.sampledPages
    .find((p) => p.pageId === pageId)
    ?.states.find((s) => s.stateId === stateId && s.viewportId === viewportId);

describe('estados menu-open e modal-open', () => {
  it('execução válida; estados usados aparecem no plano com critério de segurança', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(run.executionPlan.states.map((s) => s.stateId)).toEqual([
      'loaded',
      'menu-open',
      'modal-open',
    ]);
    expect(run.executionPlan.states[1]?.safety).toMatch(/nunca link, nunca botão de envio/);
  });

  it('menu: alcançado e medido aberto; o loaded continua fechado', () => {
    expect(record('p2', 'menu-open')).toMatchObject({ status: 'reached', trigger: '#abrir-menu' });
    expect(measure('p2', 'loaded')?.evidence[0]?.measurement?.value).toBe(
      '{"menu":"false","dialog":null}',
    );
    expect(measure('p2', 'menu-open')?.evidence[0]?.measurement?.value).toBe(
      '{"menu":"true","dialog":null}',
    );
  });

  it('modal: alcançado com diálogo aberto', () => {
    expect(record('p3', 'modal-open')).toMatchObject({
      status: 'reached',
      trigger: '#abrir-modal',
    });
    expect(measure('p3', 'modal-open')?.evidence[0]?.measurement?.value).toBe(
      '{"menu":null,"dialog":true}',
    );
  });

  it('sem gatilho: estado não planejado e registrado como not-detected', () => {
    expect(record('p1', 'menu-open')?.status).toBe('not-detected');
    expect(measure('p1', 'menu-open')).toBeUndefined();
  });

  it('gatilho que não produz o estado: unidades not-verified, não executadas, com motivo', () => {
    expect(record('p4', 'menu-open')?.status).toBe('not-reached');
    const r = measure('p4', 'menu-open');
    expect(r).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
    expect(r?.reason).toMatch(
      /^Estado menu-open não alcançado: clique em .* não produziu o estado esperado/,
    );
  });

  it('regras sem estados declarados rodam só em loaded', () => {
    expect(
      new Set(run.results.filter((r) => r.checkId === 'teste-so-loaded').map((r) => r.stateId)),
    ).toEqual(new Set(['loaded']));
  });
});

describe('orçamento por página/viewport', () => {
  it('baseline dos dois viewports antes do interativo; adiado retoma ou fica not-verified', async () => {
    ordem.length = 0;
    const run2 = await runAudit({
      urls: [`${server.url}menu.html`],
      checks: [lenta, sonda],
      limits: { runTimeoutMs: 8000 },
    });
    expect(() => parseAuditRun(run2)).not.toThrow();
    // Cota local: 0,75 * 8000 / 2 viewports = 3000 ms. A regra lenta estoura a cota,
    // a sonda loaded é adiada e o menu dos dois viewports roda antes da retomada.
    expect(ordem.slice(0, 3)).toEqual([
      'p1:mobile:lenta',
      'p1:desktop:lenta',
      'p1:mobile:menu-open',
    ]);
    expect(run2.sampledPages[0]?.loads).toHaveLength(2);
    const states = run2.sampledPages[0]?.states ?? [];
    expect(new Set(states.map((st) => `${st.viewportId}:${st.stateId}`)).size).toBe(states.length);
    expect(run2.limitations.join(' ')).toMatch(/Orçamento por página\/viewport/);
    // Ordem canônica do plano: página, viewport, estado, regra.
    expect(run2.executionPlan.units.map((u) => u.unitId)).toEqual([
      'teste-lenta-loaded::p1::loaded::mobile',
      'teste-sonda-estado::p1::loaded::mobile',
      'teste-sonda-estado::p1::menu-open::mobile',
      'teste-lenta-loaded::p1::loaded::desktop',
      'teste-sonda-estado::p1::loaded::desktop',
      'teste-sonda-estado::p1::menu-open::desktop',
    ]);
    expect(run2.results.map((r) => r.unitId)).toEqual(
      run2.executionPlan.units.map((u) => u.unitId),
    );
  }, 120_000);
});
