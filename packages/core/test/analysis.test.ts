import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_VERSION,
  computeAnalysis,
  computeAnalysisVersion,
  issueIdFor,
  migrateFindings020To030,
  migrateFindingsLegacy,
  parseAuditRun,
  priorityFor,
  SCHEMA_VERSION,
  SCHEMA_VERSION_V020,
  SCHEMA_VERSION_V030,
  type UnitResult,
} from '@validador/core';
import {
  assertionMeta,
  bestPracticeMeta,
  buildRun,
  humanMeta,
  informationalMeta,
  result,
} from './helpers.js';

const failed = (
  viewport: string,
  page: string,
  selector = '#a',
  cause = 'causa-x',
  html?: string,
) => result('assertion', 'failed', assertionMeta.id, viewport, page, { selector, cause, html });

describe('análise M3: problemas agregados', () => {
  it('reúne a mesma regra, causa e seletor entre páginas e viewports', () => {
    const results = [
      failed('mobile', 'p1'),
      failed('desktop', 'p1'),
      failed('mobile', 'p2'),
      failed('desktop', 'p2', '#b'),
    ];
    const a = computeAnalysis(results, [assertionMeta]);
    expect(a.issues).toHaveLength(2);
    const main = a.issues.find((i) => i.selector === '#a')!;
    expect(main).toMatchObject({
      occurrenceCount: 3,
      pages: ['p1', 'p2'],
      viewports: ['desktop', 'mobile'],
      states: ['loaded'],
      sourceStatus: 'failed',
    });
    // Trilha de origem: as ocorrências e unidades citadas existem nos resultados.
    const occIds = new Set(results.flatMap((r) => r.occurrences.map((o) => o.occurrenceId)));
    for (const id of main.occurrences) expect(occIds.has(id)).toBe(true);
    expect(main.units).toHaveLength(3);
  });

  it('mesmo seletor com marcação diferente não é reunido; origem preservada', () => {
    const sel = 'main > p:nth-of-type(2) > a';
    const results = [
      failed('mobile', 'p1', sel, 'causa-x', '<a href="/contato">'),
      failed('desktop', 'p1', sel, 'causa-x', '<a href="/contato">'),
      failed('mobile', 'p2', sel, 'causa-x', '<a href="/precos">'),
    ];
    const a = computeAnalysis(results, [assertionMeta]);
    expect(a.issues).toHaveLength(2);
    const contato = a.issues.find((i) => i.html === '<a href="/contato">')!;
    const precos = a.issues.find((i) => i.html === '<a href="/precos">')!;
    expect(contato).toMatchObject({ pages: ['p1'], occurrenceCount: 2 });
    expect(precos).toMatchObject({ pages: ['p2'], occurrenceCount: 1 });
    expect(contato.issueId).not.toBe(precos.issueId);
    expect(precos.occurrences).toEqual([results[2]!.occurrences[0]!.occurrenceId]);
    // Mesmo seletor e mesma marcação em páginas distintas: mesmo componente (ex.: cabeçalho).
    const shared = computeAnalysis(
      [
        failed('mobile', 'p1', sel, 'causa-x', '<a href="/">'),
        failed('mobile', 'p2', sel, 'causa-x', '<a href="/">'),
      ],
      [assertionMeta],
    );
    expect(shared.issues).toHaveLength(1);
    expect(shared.issues[0]!.pages).toEqual(['p1', 'p2']);
  });

  it('IDs estáveis: dependem só de regra, causa, seletor e marcação', () => {
    const a1 = computeAnalysis([failed('mobile', 'p1')], [assertionMeta]);
    const a2 = computeAnalysis([failed('desktop', 'p3')], [assertionMeta]);
    expect(a1.issues[0]!.issueId).toBe(a2.issues[0]!.issueId);
    expect(a1.issues[0]!.issueId).toBe(issueIdFor(assertionMeta.id, 'causa-x', '#a'));
    expect(issueIdFor(assertionMeta.id, 'causa-x', '#b')).not.toBe(a1.issues[0]!.issueId);
  });

  it('causas axe ":incomplete" em unidade reprovada contam como revisão', () => {
    const r = failed('mobile', 'p1', '#a', 'axe:color-contrast:incomplete');
    expect(computeAnalysis([r], [assertionMeta]).issues[0]!.sourceStatus).toBe('needs-review');
  });

  it('causas de revisão do foco em unidade reprovada não viram falha alta (1.1.0)', () => {
    const focusMeta = {
      ...assertionMeta,
      id: 'keyboard-focus-visible',
      family: 'keyboard' as const,
    };
    const base = result('assertion', 'failed', focusMeta.id, 'mobile', 'p1', {
      completeness: 'partial',
    });
    const causes = [
      'focus-visible-hidden',
      'focus-visible-none',
      'focus-visible-unstable',
      'focus-visible-outside',
      'focus-visible-caret',
      'focus-visible-budget',
    ];
    const mixed: UnitResult = {
      ...base,
      occurrences: causes.map((cause, i) => ({
        occurrenceId: `${base.unitId}#${i + 1}`,
        unitId: base.unitId,
        cause,
        message: 'Ocorrência.',
        evidence: {
          requestedUrl: 'https://exemplo.com.br/',
          finalUrl: 'https://exemplo.com.br/',
          viewportId: 'mobile',
          stateId: 'loaded',
          reproduction: 'Pressionar Tab.',
          selector: `#el-${i}`,
        },
      })),
    } as UnitResult;
    const a = computeAnalysis([mixed], [focusMeta]);
    expect(a.version).toBe(ANALYSIS_VERSION);
    const byCause = new Map(a.issues.map((i) => [i.cause, i]));
    for (const cause of ['focus-visible-hidden', 'focus-visible-none']) {
      expect(byCause.get(cause)).toMatchObject({ sourceStatus: 'failed', priority: 'alta' });
    }
    for (const cause of causes.slice(2)) {
      expect(byCause.get(cause), cause).toMatchObject({
        sourceStatus: 'needs-review',
        priority: 'baixa',
      });
    }
    expect(a.bySourceStatus).toEqual({ failed: 2, 'needs-review': 4 });
    // Leitura de findings antigos: a análise 1.0.0 continua recalculável como era.
    const legacy = computeAnalysisVersion([mixed], [focusMeta], '1.0.0');
    expect(legacy.version).toBe('1.0.0');
    expect(legacy.bySourceStatus).toEqual({ failed: 6, 'needs-review': 0 });
  });

  it('informativas, aprovadas, não aplicáveis e não verificadas não viram problema', () => {
    const results: UnitResult[] = [
      result('informational', 'observed', informationalMeta.id, 'mobile', 'p1', {
        selector: '#i',
      }),
      result('assertion', 'passed', assertionMeta.id, 'mobile', 'p1', { occurrences: 1 }),
      result('assertion', 'not-verified', assertionMeta.id, 'desktop', 'p1', { occurrences: 1 }),
    ];
    const a = computeAnalysis(results, [assertionMeta, informationalMeta]);
    expect(a.issues).toEqual([]);
    expect(a.byFamily.reduce((n, f) => n + f.informational.observed, 0)).toBe(1);
  });

  it('revisão humana gera problema needs-review de prioridade baixa ou média', () => {
    const r = result('assertion', 'needs-review', humanMeta.id, 'mobile', 'p1', {
      occurrences: 2,
      selector: '#h',
    });
    const a = computeAnalysis([r], [humanMeta]);
    expect(a.issues[0]).toMatchObject({ sourceStatus: 'needs-review', occurrenceCount: 2 });
    expect(['baixa', 'media']).toContain(a.issues[0]!.priority);
  });

  it('prioridade: heurística documentada, boa prática nunca alta', () => {
    expect(priorityFor('failed', 'serious', 'wcag')).toBe('alta');
    expect(priorityFor('failed', 'moderate', 'wcag')).toBe('media');
    expect(priorityFor('needs-review', 'critical', 'wcag')).toBe('media');
    expect(priorityFor('needs-review', 'serious', 'wcag')).toBe('baixa');
    expect(priorityFor('failed', 'critical', 'best-practice')).toBe('media');
    const r = result('assertion', 'failed', bestPracticeMeta.id, 'mobile', 'p1', {
      selector: '#bp',
    });
    expect(computeAnalysis([r], [bestPracticeMeta]).issues[0]!.priority).not.toBe('alta');
  });

  it('ocorrências nunca são denominador: resumo por família conta unidades', () => {
    const r = result('assertion', 'failed', assertionMeta.id, 'mobile', 'p1', { occurrences: 7 });
    const a = computeAnalysis([r], [assertionMeta]);
    expect(a.byFamily[0]!.assertion.failed).toBe(1);
    expect(a.issues[0]!.occurrenceCount).toBe(7);
  });
});

describe('contrato atual e migração', () => {
  it('rejeita analysis divergente dos resultados', () => {
    const run = buildRun([assertionMeta], [failed('mobile', 'p1')]);
    expect(() => parseAuditRun(run)).not.toThrow();
    const tampered = { ...run, analysis: { ...run.analysis, issues: [] } };
    expect(() => parseAuditRun(tampered)).toThrow(/analysis diverge/);
  });

  it('migra 0.2.0 → atual acrescentando análise e prontidão não avaliada', () => {
    const run = buildRun([assertionMeta], [failed('mobile', 'p1'), failed('desktop', 'p1')]);
    const { analysis: _a, ...rest } = run;
    const old = { ...rest, schemaVersion: SCHEMA_VERSION_V020 };
    expect(() => parseAuditRun(old)).toThrow();
    const { run: migrated, report } = migrateFindings020To030(old);
    expect(migrated?.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated?.results).toEqual(run.results);
    expect(migrated?.coverage).toEqual(run.coverage);
    expect(migrated?.analysis.issues).toHaveLength(1);
    expect(report.notConverted).toEqual([]);
  });

  it('migra 0.3.0 → 0.4.0: readiness null em cada carregamento e limitação explícita', () => {
    const run = buildRun([assertionMeta], [failed('mobile', 'p1')]);
    const load = {
      viewportId: 'mobile',
      status: 'loaded' as const,
      finalUrl: 'https://exemplo.com.br/',
      httpStatus: 200,
      contentType: 'text/html',
      error: null,
    };
    const old = {
      ...run,
      schemaVersion: SCHEMA_VERSION_V030,
      sampledPages: run.sampledPages.map((p) => ({ ...p, loads: [load] })),
    };
    expect(() => parseAuditRun(old)).toThrow();
    const { run: migrated, report } = migrateFindingsLegacy(old);
    expect(report.sourceSchemaVersion).toBe('0.3.0');
    expect(migrated?.schemaVersion).toBe('0.4.0');
    expect(migrated?.sampledPages[0]!.loads[0]).toEqual({ ...load, readiness: null });
    expect(migrated?.results).toEqual(run.results);
    expect(migrated?.limitations.at(-1)).toMatch(
      /Prontidão de conteúdo não avaliada \(arquivo 0\.3\.0/,
    );
    // Carregamento 0.4.0 sem o campo readiness é rejeitado.
    expect(() =>
      parseAuditRun({
        ...run,
        sampledPages: run.sampledPages.map((p) => ({ ...p, loads: [load] })),
      }),
    ).toThrow();
  });

  it('não migra arquivo 0.2.0 inválido', () => {
    const run = buildRun([assertionMeta], [failed('mobile', 'p1')]);
    const { analysis: _a, ...rest } = run;
    const old = { ...rest, schemaVersion: SCHEMA_VERSION_V020, coverage: { bad: true } };
    const { run: migrated, report } = migrateFindings020To030(old);
    expect(migrated).toBeNull();
    expect(report.notConverted.length).toBeGreaterThan(0);
  });
});
