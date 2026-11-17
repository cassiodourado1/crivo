import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AuditRun } from '@validador/core';
import {
  AXE_BEST_PRACTICE_RULES,
  AXE_CORE_VERSION,
  AXE_EXCLUDED_RULES,
  AXE_WCAG_RULES,
  axeBestPracticeCheck,
  axeOutcome,
  axeRuleCriteria,
  axeWcagCheck,
  pageLanguageCheck,
} from '@validador/checks';

describe('conjunto axe-core do M1 (catálogo v3, seção 4)', () => {
  it('versão fixada 4.14.1', () => {
    expect(AXE_CORE_VERSION).toBe('4.14.1');
  });

  it('64 regras WCAG A/AA e 27 de boa prática, iguais ao anexo', async () => {
    const annex = await readFile(
      new URL('../../../docs/planejamento/catalogo-m1-axe-conjunto.md', import.meta.url),
      'utf8',
    );
    const [wcagPart, rest] = annex.split('## Boa prática');
    const annexWcag = [...(wcagPart ?? '').matchAll(/^\| `([a-z0-9-]+)` \|/gm)]
      .map((m) => m[1])
      .sort();
    const annexBp = [...(rest ?? '').split('## Observações')[0]!.matchAll(/`([a-z0-9-]+)`/g)]
      .map((m) => m[1])
      .sort();
    expect(AXE_WCAG_RULES).toHaveLength(64);
    expect(AXE_BEST_PRACTICE_RULES).toHaveLength(27);
    expect([...AXE_WCAG_RULES]).toEqual(annexWcag);
    expect([...AXE_BEST_PRACTICE_RULES]).toEqual(annexBp);
    expect(AXE_EXCLUDED_RULES).toHaveLength(14);
  });

  it('critérios AAA ficam fora do escopo reportado (scrollable-region-focusable só 2.1.1)', () => {
    expect(axeRuleCriteria('scrollable-region-focusable')).toEqual([
      { criterion: '2.1.1', level: 'A' },
    ]);
    expect(axeRuleCriteria('link-name')).toEqual([
      { criterion: '2.4.4', level: 'A' },
      { criterion: '4.1.2', level: 'A' },
    ]);
  });

  it('metadados: axe-wcag normativo; axe-best-practice fora da WCAG; ambos agregadores', () => {
    expect(axeWcagCheck.meta).toMatchObject({
      normative: 'wcag',
      aggregator: true,
      automationLevel: 'conclusive-capable',
    });
    expect(axeWcagCheck.meta.wcag.every((w) => w.level !== 'AAA')).toBe(true);
    expect(axeBestPracticeCheck.meta).toMatchObject({
      normative: 'best-practice',
      wcag: [],
      aggregator: true,
    });
  });
});

describe('mapeamento de status (seção 3.1)', () => {
  const node = (sel: string) => ({
    axeTarget: [sel],
    selector: sel,
    html: `<${sel}>`,
    summary: null,
  });
  const data = (over: Partial<Parameters<typeof axeOutcome>[0]> = {}) => ({
    error: null,
    violations: new Map(),
    incomplete: new Map(),
    passes: new Map([
      ['r1', 1],
      ['r2', 1],
    ]),
    inapplicable: new Set<string>(),
    ...over,
  });

  it('violação reprova mesmo com inconclusivos, e preserva os nós das duas categorias', () => {
    const out = axeOutcome(
      data({
        violations: new Map([['r1', { impact: 'serious', nodes: [node('img')] }]]),
        incomplete: new Map([['r1', { impact: 'serious', nodes: [node('p')] }]]),
      }),
      ['r1', 'r2'],
      'teste',
      'u',
    );
    expect(out).toMatchObject({ status: 'failed', completeness: 'partial' });
    const r1 = out.subResults?.find((s) => s.ruleId === 'r1');
    expect(r1?.nodes.map((n) => n.category)).toEqual(['violation', 'incomplete']);
    expect(r1?.nodes.map((n) => n.occurrenceId)).toEqual(['u#1', 'u#2']);
    expect(out.occurrences?.map((o) => o.cause)).toEqual(['axe:r1', 'axe:r1:incomplete']);
  });

  it('só inconclusivo → needs-review parcial; regra prevista ausente → not-verified', () => {
    expect(
      axeOutcome(
        data({ incomplete: new Map([['r1', { impact: null, nodes: [node('p')] }]]) }),
        ['r1', 'r2'],
        't',
        'u',
      ),
    ).toMatchObject({ status: 'needs-review', completeness: 'partial' });
    const missing = axeOutcome(data(), ['r1', 'r2', 'r3'], 't', 'u');
    expect(missing).toMatchObject({ status: 'not-verified', completeness: 'partial' });
    expect(missing.subResults?.find((s) => s.ruleId === 'r3')?.error).toBe(
      'regra prevista ausente da resposta do axe',
    );
  });

  it('tudo aprovado → passed completo; tudo inaplicável → not-applicable; erro → not-verified', () => {
    expect(axeOutcome(data(), ['r1', 'r2'], 't', 'u')).toMatchObject({
      status: 'passed',
      completeness: 'complete',
    });
    expect(
      axeOutcome(data({ passes: new Map(), inapplicable: new Set(['r1']) }), ['r1'], 't', 'u'),
    ).toMatchObject({ status: 'not-applicable', completeness: 'complete' });
    expect(
      axeOutcome(data({ error: 'falhou', passes: new Map() }), ['r1'], 't', 'u'),
    ).toMatchObject({
      status: 'not-verified',
    });
  });
});

describe('axe-core no fixture (estado loaded)', () => {
  let server: FixtureServer;
  let run: AuditRun;
  beforeAll(async () => {
    server = await startFixtureServer();
    run = await runAudit({
      urls: [server.url, `${server.url}idioma/sem-lang.html`],
      checks: [axeWcagCheck, axeBestPracticeCheck, pageLanguageCheck],
    });
  });
  afterAll(async () => {
    await server.close();
  });
  const unit = (checkId: string, pageId: string, viewportId = 'desktop') =>
    run.results.find(
      (r) => r.checkId === checkId && r.pageId === pageId && r.viewportId === viewportId,
    );

  it('execução válida e versão do axe registrada', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(run.environment.axeCore).toEqual({ used: true, version: '4.14.1' });
  });

  it('home: axe-wcag aprovado e completo, com resultado de cada uma das 64 regras', () => {
    const r = unit('axe-wcag', 'p1');
    expect(r).toMatchObject({ status: 'passed', completeness: 'complete' });
    expect(r?.kind === 'assertion' ? r.subResults : undefined).toHaveLength(64);
  });

  it('página sem lang: html-has-lang reprova e é agrupada com content-page-language', () => {
    const r = unit('axe-wcag', 'p2');
    expect(r?.status).toBe('failed');
    const sub =
      r?.kind === 'assertion' ? r.subResults?.find((s) => s.ruleId === 'html-has-lang') : undefined;
    expect(sub).toMatchObject({ status: 'failed', counts: { violations: 1 } });
    expect(r?.occurrences[0]?.evidence.ruleRef).toEqual({
      engine: 'axe-core',
      ruleId: 'html-has-lang',
      version: '4.14.1',
    });
    const groups = run.groupedFindings.filter((g) => g.pageId === 'p2');
    expect(groups).toHaveLength(2); // um por viewport
    expect(groups[0]).toMatchObject({ cause: 'lang-missing', selector: 'html' });
    expect(groups[0]!.members.map((m) => m.checkId).sort()).toEqual([
      'axe-wcag',
      'content-page-language',
    ]);
  });

  it('axe-best-practice fica no painel próprio, fora da cobertura WCAG', () => {
    const bp = run.coverage.bestPractice;
    expect(
      bp.passed + bp.failed + bp['needs-review'] + bp['not-verified'] + bp['not-applicable'],
    ).toBe(4);
    // 2 páginas × 2 viewports × (axe-wcag + content-page-language) = 8 unidades elegíveis
    expect(run.coverage.conclusiveAutomatable.denominator).toBe(8);
  });
});

describe('axe-core nos estados interativos (regressão)', () => {
  let server: FixtureServer;
  let run: AuditRun;
  beforeAll(async () => {
    server = await startFixtureServer();
    run = await runAudit({
      urls: [`${server.url}menu.html`, `${server.url}modal.html`, `${server.url}formulario.html`],
      checks: [axeWcagCheck, axeBestPracticeCheck],
    });
  }, 240_000);
  afterAll(async () => {
    await server.close();
  });

  it('roda em menu-open, modal-open e form-empty-validated, no contexto descartável com a trava armada', () => {
    // O @axe-core/playwright abre uma página em branco no contexto para concluir a execução;
    // a trava não pode fechá-la (falha encontrada: todas as unidades viravam not-verified).
    for (const stateId of ['menu-open', 'modal-open', 'form-empty-validated']) {
      const units = run.results.filter((r) => r.stateId === stateId);
      expect(units.length, stateId).toBe(4); // 2 regras × 2 viewports
      for (const u of units) {
        expect(u.status, `${stateId} ${u.unitId}: ${u.reason}`).not.toBe('not-verified');
      }
    }
  });
});
