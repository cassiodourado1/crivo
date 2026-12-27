import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
let relogioFalso = 0;
let avancoLenta = 4000;
const lenta: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-lenta-loaded' },
  run(ctx) {
    ordem.push(`${ctx.pageId}:${ctx.viewport.viewportId}:lenta`);
    relogioFalso += avancoLenta;
    return Promise.resolve({
      status: 'passed',
      reason: 'ok',
      evidence: [{ reproductionStep: 'x' }],
    });
  },
};
// Grupo unificado de observação: leitura somente-leitura e motor externo
// (axe) compartilham a página, com o motor por último.
const leituraUnificada: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-leitura-unificada' },
  readOnly: true,
  run(ctx) {
    ordem.push(`${ctx.pageId}:${ctx.viewport.viewportId}:leitura`);
    relogioFalso += avancoLenta;
    return Promise.resolve({
      status: 'passed',
      reason: 'ok',
      evidence: [{ reproductionStep: 'x' }],
    });
  },
};
const axeUnificado: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-axe-unificado' },
  engine: { name: 'axe-core', version: 'teste' },
  run(ctx) {
    ordem.push(`${ctx.pageId}:${ctx.viewport.viewportId}:axe`);
    return Promise.resolve({
      status: 'passed',
      reason: 'ok',
      evidence: [{ reproductionStep: 'x' }],
    });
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
    // A fixture traz aria-expanded="FALSE" (caixa alta conta como fechado).
    expect(measure('p2', 'loaded')?.evidence[0]?.measurement?.value).toBe(
      '{"menu":"FALSE","dialog":null}',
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
  it('baseline dos dois viewports antes do interativo; adiado retoma com saldo', async () => {
    ordem.length = 0;
    relogioFalso = 0;
    avancoLenta = 4000;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => relogioFalso);
    try {
      const run2 = await runAudit({
        urls: [`${server.url}menu.html`],
        checks: [lenta, sonda],
        limits: { runTimeoutMs: 10_000 },
      });
      expect(() => parseAuditRun(run2)).not.toThrow();
      // Cota local: 0,75 * 10000 / 2 viewports = 3750 ms. A regra lenta avança o
      // relógio controlado além da cota, a sonda loaded é adiada nos dois viewports,
      // o menu roda na fase 2 e a sonda loaded retoma na fase 3 com o saldo.
      expect(ordem).toEqual([
        'p1:mobile:lenta',
        'p1:desktop:lenta',
        'p1:mobile:menu-open',
        'p1:desktop:menu-open',
        'p1:mobile:loaded',
        'p1:desktop:loaded',
      ]);
      expect(run2.sampledPages[0]?.loads).toHaveLength(2);
      const states = run2.sampledPages[0]?.states ?? [];
      expect(new Set(states.map((st) => `${st.viewportId}:${st.stateId}`)).size).toBe(
        states.length,
      );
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
      expect(run2.executionPlan.units.every((u) => u.executed)).toBe(true);
    } finally {
      spy.mockRestore();
    }
  }, 120_000);

  it('corte antes da retomada: pendente not-verified sem abrir contexto de retomada', async () => {
    ordem.length = 0;
    relogioFalso = 0;
    avancoLenta = 5000;
    const rotulos: string[] = [];
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => relogioFalso);
    try {
      const run3 = await runAudit({
        urls: [`${server.url}menu.html`],
        checks: [lenta, sonda],
        limits: { runTimeoutMs: 8000 },
        onTiming: (e) => rotulos.push(e.label),
      });
      expect(ordem).toEqual(['p1:mobile:lenta', 'p1:desktop:lenta']);
      const sondaLoaded = run3.executionPlan.units.filter(
        (u) => u.checkId === 'teste-sonda-estado' && u.stateId === 'loaded',
      );
      expect(sondaLoaded.every((u) => !u.executed)).toBe(true);
      for (const unit of sondaLoaded) {
        const result = run3.results.find((r) => r.unitId === unit.unitId);
        expect(result).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
        expect(result?.reason).toMatch(/Orçamento de tempo da execução/);
      }
      expect(rotulos).not.toContain('contexto da retomada');
    } finally {
      spy.mockRestore();
    }
  }, 120_000);

  it('cota local vence antes do prazo global: axe do grupo unificado é adiado e retomado', async () => {
    ordem.length = 0;
    relogioFalso = 0;
    avancoLenta = 4000;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => relogioFalso);
    try {
      const run4 = await runAudit({
        urls: [`${server.url}menu.html`],
        checks: [axeUnificado, leituraUnificada],
        limits: { runTimeoutMs: 10_000 },
      });
      expect(() => parseAuditRun(run4)).not.toThrow();
      // Cota local: 0,75 * 10000 / 2 viewports = 3750 ms. A leitura do grupo
      // unificado avança o relógio 4000 ms em cada viewport: a cota vence
      // antes do prazo global (10000 ms) e o axe, último do grupo, não é
      // admitido na fase 1; fica adiado e retoma na fase 3 com o saldo,
      // depois do baseline dos dois viewports.
      expect(ordem).toEqual([
        'p1:mobile:leitura',
        'p1:desktop:leitura',
        'p1:mobile:axe',
        'p1:desktop:axe',
      ]);
      expect(run4.executionPlan.units.every((u) => u.executed)).toBe(true);
      expect(run4.limitations.join(' ')).toMatch(/Orçamento por página\/viewport/);
    } finally {
      spy.mockRestore();
    }
  }, 120_000);
});
