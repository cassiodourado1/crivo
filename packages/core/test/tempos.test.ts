import { describe, expect, it } from 'vitest';
import { agregarTempos, RESIDUO_ROTULO, type TimingEvent } from '@validador/core';

const ev = (partial: Partial<TimingEvent> & Pick<TimingEvent, 'kind' | 'ms'>): TimingEvent => ({
  label: partial.kind,
  ...partial,
});

describe('agregarTempos', () => {
  const eventos: TimingEvent[] = [
    ev({ kind: 'startup', label: 'inicialização do navegador', ms: 2000 }),
    ev({
      kind: 'navigation',
      label: 'sondagem',
      ms: 1000,
      pageId: 'p1',
      viewportId: 'mobile',
    }),
    ev({
      kind: 'readiness',
      label: 'sondagem',
      ms: 500,
      pageId: 'p1',
      viewportId: 'mobile',
    }),
    ev({
      kind: 'check',
      label: 'axe-wcag',
      ms: 4000,
      pageId: 'p1',
      viewportId: 'mobile',
      stateId: 'loaded',
      checkId: 'axe-wcag',
    }),
    // Dentro da verificação acima: não pode entrar na soma.
    ev({
      kind: 'capture',
      label: 'captura de evidência',
      ms: 300,
      pageId: 'p1',
      viewportId: 'mobile',
      stateId: 'loaded',
      checkId: 'axe-wcag',
      nested: true,
    }),
    ev({
      kind: 'rule-step',
      label: 'axe-wcag: captura de área',
      ms: 200,
      pageId: 'p1',
      viewportId: 'mobile',
      stateId: 'loaded',
      checkId: 'axe-wcag',
      nested: true,
    }),
    ev({
      kind: 'check',
      label: 'axe-wcag',
      ms: 6000,
      pageId: 'p1',
      viewportId: 'desktop',
      stateId: 'loaded',
      checkId: 'axe-wcag',
    }),
    ev({
      kind: 'transition',
      label: 'menu-open',
      ms: 800,
      pageId: 'p2',
      viewportId: 'desktop',
      stateId: 'menu-open',
    }),
    ev({ kind: 'close', label: 'fechar navegador', ms: 100 }),
  ];
  const total = 15000;
  const r = agregarTempos(eventos, total);

  it('soma só os eventos não aninhados e explicita o resíduo', () => {
    // 2000 + 1000 + 500 + 4000 + 6000 + 800 + 100 = 14400
    expect(r.somaNaoAninhadosMs).toBe(14400);
    expect(r.residuoNaoAtribuidoMs).toBe(600);
    expect(r.residuoPercentual).toBe(4);
    expect(r.totalParedeMs).toBe(total);
  });

  it('cada dimensão fecha com o total de parede (linha de resíduo incluída)', () => {
    for (const tabela of [r.fases, r.paginas, r.viewports, r.estados, r.regras]) {
      expect(tabela.reduce((soma, l) => soma + l.somaMs, 0)).toBe(total);
    }
    const residuo = r.fases.find((l) => l.chave === RESIDUO_ROTULO);
    expect(residuo).toMatchObject({ n: 0, somaMs: 600, mediaMs: null, maxMs: null });
  });

  it('agrupa por fase, com n, média e máximo', () => {
    const check = r.fases.find((l) => l.chave === 'check');
    expect(check).toEqual({ chave: 'check', n: 2, somaMs: 10000, mediaMs: 5000, maxMs: 6000 });
    expect(r.fases.map((l) => l.chave)[0]).toBe('check');
  });

  it('agrupa por página, viewport, estado e regra; eventos sem contexto caem em balde explícito', () => {
    const porPagina = Object.fromEntries(r.paginas.map((l) => [l.chave, l.somaMs]));
    expect(porPagina).toEqual({
      p1: 1000 + 500 + 4000 + 6000,
      p2: 800,
      'sem página': 2000 + 100,
      [RESIDUO_ROTULO]: 600,
    });
    const porViewport = Object.fromEntries(r.viewports.map((l) => [l.chave, l.somaMs]));
    expect(porViewport).toMatchObject({ mobile: 5500, desktop: 6800 });
    const porEstado = Object.fromEntries(r.estados.map((l) => [l.chave, l.somaMs]));
    expect(porEstado).toMatchObject({ loaded: 10000, 'menu-open': 800, 'sem estado': 3600 });
    const porRegra = Object.fromEntries(r.regras.map((l) => [l.chave, l.somaMs]));
    expect(porRegra).toMatchObject({ 'axe-wcag': 10000, 'sem regra': 4400 });
  });

  it('eventos aninhados ficam à parte, com a regra a que pertencem', () => {
    expect(r.eventosAninhados).toEqual([
      {
        chave: 'capture · axe-wcag',
        fase: 'capture',
        regra: 'axe-wcag',
        n: 1,
        somaMs: 300,
        mediaMs: 300,
        maxMs: 300,
      },
      {
        chave: 'rule-step · axe-wcag',
        fase: 'rule-step',
        regra: 'axe-wcag',
        n: 1,
        somaMs: 200,
        mediaMs: 200,
        maxMs: 200,
      },
    ]);
    expect(r.fases.some((l) => l.chave === 'capture' || l.chave === 'rule-step')).toBe(false);
  });

  it('sem eventos, todo o total é resíduo', () => {
    const vazio = agregarTempos([], 500);
    expect(vazio.somaNaoAninhadosMs).toBe(0);
    expect(vazio.residuoNaoAtribuidoMs).toBe(500);
    expect(vazio.fases).toEqual([
      { chave: RESIDUO_ROTULO, n: 0, somaMs: 500, mediaMs: null, maxMs: null },
    ]);
  });

  it('soma maior que o total (eventos sobrepostos) aparece como resíduo negativo', () => {
    const sobreposto = agregarTempos([ev({ kind: 'check', ms: 900, checkId: 'x' })], 500);
    expect(sobreposto.residuoNaoAtribuidoMs).toBe(-400);
    expect(sobreposto.residuoPercentual).toBe(-80);
  });

  it('total zero não divide por zero', () => {
    expect(agregarTempos([], 0).residuoPercentual).toBe(0);
  });
});

describe('agregarTempos com durações fracionárias (performance.now)', () => {
  it('mantém a precisão até a saída: arredonda a 0,001 ms e as tabelas fecham dentro da tolerância', () => {
    const eventos: TimingEvent[] = [
      ev({
        kind: 'navigation',
        ms: 1000.4321,
        pageId: 'p1',
        viewportId: 'mobile',
        stateId: 'loaded',
      }),
      ev({
        kind: 'check',
        ms: 2000.1234567,
        pageId: 'p1',
        viewportId: 'mobile',
        stateId: 'loaded',
        checkId: 'r1',
      }),
      ev({
        kind: 'check',
        ms: 0.0004,
        pageId: 'p1',
        viewportId: 'mobile',
        stateId: 'loaded',
        checkId: 'r2',
      }),
    ];
    const total = 3000.5559567;
    const a = agregarTempos(eventos, total);
    expect(a.totalParedeMs).toBe(3000.556);
    expect(a.somaNaoAninhadosMs).toBe(3000.556);
    expect(a.residuoNaoAtribuidoMs).toBeCloseTo(0, 6);
    for (const tabela of [a.fases, a.paginas, a.viewports, a.estados, a.regras]) {
      for (const l of tabela) {
        expect(Number.isFinite(l.somaMs)).toBe(true);
        expect(Math.round(l.somaMs * 1000) / 1000).toBe(l.somaMs);
      }
      const soma = tabela.reduce((s, l) => s + l.somaMs, 0);
      expect(Math.abs(soma - total)).toBeLessThanOrEqual(0.001 * tabela.length);
    }
    expect(a.regras.find((l) => l.chave === 'r2')?.mediaMs).toBe(0);
  });
});

describe('fase load separada da navegação', () => {
  it('a espera por load aparece como fase própria; navegação mede só até o DOMContentLoaded', () => {
    const eventos: TimingEvent[] = [
      ev({ kind: 'navigation', label: 'sondagem', ms: 300, pageId: 'p1', viewportId: 'mobile' }),
      ev({ kind: 'load', label: 'sondagem', ms: 2_700, pageId: 'p1', viewportId: 'mobile' }),
    ];
    const t = agregarTempos(eventos, 3_000);
    const fases = Object.fromEntries(t.fases.map((f) => [f.chave, f.somaMs]));
    expect(fases.navigation).toBe(300);
    expect(fases.load).toBe(2_700);
    expect(t.residuoNaoAtribuidoMs).toBe(0);
    expect(t.fases.reduce((acc, f) => acc + f.somaMs, 0)).toBe(3_000);
  });
});
