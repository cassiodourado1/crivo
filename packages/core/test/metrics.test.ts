import { describe, expect, it } from 'vitest';
import { AuditRunSchema, computeCoverage, computeSummary } from '@validador/core';
import { assertionMeta, buildRun, informationalMeta, result } from './helpers.js';

const humanMeta = {
  ...assertionMeta,
  id: 'teste-humana',
  automationLevel: 'human-review-required' as const,
};

const conclusive = [
  result('assertion', 'passed', assertionMeta.id, 'mobile', 'p1'),
  result('assertion', 'failed', assertionMeta.id, 'desktop', 'p1'),
  result('assertion', 'needs-review', assertionMeta.id, 'mobile', 'p2'),
  result('assertion', 'not-verified', assertionMeta.id, 'desktop', 'p2'),
  result('assertion', 'not-applicable', assertionMeta.id, 'mobile', 'p3'),
];

describe('cobertura automatizável conclusiva', () => {
  it('(passed + failed) / (passed + failed + needs-review + not-verified), sem not-applicable', () => {
    const c = computeCoverage(conclusive, [assertionMeta]).conclusiveAutomatable;
    expect(c).toEqual({
      passed: 1,
      failed: 1,
      needsReview: 1,
      notVerified: 1,
      numerator: 2,
      denominator: 4,
      ratio: 0.5,
    });
  });

  it('resultados informativos não alteram cobertura nem painéis avaliativos', () => {
    const informational = [
      result('informational', 'observed', informationalMeta.id, 'mobile', 'p1'),
      result('informational', 'observed', informationalMeta.id, 'desktop', 'p1'),
      result('informational', 'not-observed', informationalMeta.id, 'mobile', 'p2'),
      result('informational', 'not-verified', informationalMeta.id, 'desktop', 'p2'),
    ];
    const without = computeCoverage(conclusive, [assertionMeta, informationalMeta]);
    const withInfo = computeCoverage(
      [...conclusive, ...informational],
      [assertionMeta, informationalMeta],
    );
    expect(withInfo.conclusiveAutomatable).toEqual(without.conclusiveAutomatable);
    expect(withInfo.humanReview).toEqual(without.humanReview);
    expect(withInfo.notVerifiedUnits.assertion).toBe(without.notVerifiedUnits.assertion);
    expect(withInfo.notVerifiedUnits.informational).toBe(1);

    const summary = computeSummary([...conclusive, ...informational], 9, 0);
    expect(summary.assertion).toEqual(computeSummary(conclusive, 5, 0).assertion);
    expect(summary.informational).toEqual({ observed: 2, 'not-observed': 1, 'not-verified': 1 });
  });

  it('somente informativas: denominador zero e ratio null', () => {
    const c = computeCoverage(
      [result('informational', 'observed', informationalMeta.id)],
      [informationalMeta],
    );
    expect(c.conclusiveAutomatable.denominator).toBe(0);
    expect(c.conclusiveAutomatable.ratio).toBeNull();
  });

  it('regras human-review-required ficam fora do denominador, em painel separado', () => {
    const results = [
      ...conclusive,
      result('assertion', 'needs-review', humanMeta.id, 'mobile', 'p1'),
      result('assertion', 'passed', humanMeta.id, 'desktop', 'p1'),
      result('assertion', 'not-applicable', humanMeta.id, 'mobile', 'p2'),
    ];
    const c = computeCoverage(results, [assertionMeta, humanMeta]);
    expect(c.conclusiveAutomatable.denominator).toBe(4);
    expect(c.humanReview).toEqual({ needsReviewUnits: 2, humanReviewRequiredUnits: 2 });
    expect(c.catalog).toEqual({
      totalChecks: 2,
      assertionConclusiveCapable: 1,
      assertionHumanReviewRequired: 1,
      informational: 0,
    });
  });

  it('ocorrências não multiplicam a cobertura', () => {
    const many = result('assertion', 'failed', assertionMeta.id);
    many.occurrences = Array.from({ length: 50 }, (_, i) => ({
      ...many.occurrences[0]!,
      occurrenceId: `${many.unitId}#${i + 1}`,
    }));
    const c = computeCoverage([many], [assertionMeta]).conclusiveAutomatable;
    expect(c.failed).toBe(1);
    expect(c.denominator).toBe(1);
    expect(computeSummary([many], 1, 0).occurrences).toBe(50);
  });

  it('execução só com informativas permanece válida e sem cobertura', () => {
    const run = buildRun(
      [informationalMeta],
      [result('informational', 'observed', informationalMeta.id)],
    );
    expect(AuditRunSchema.safeParse(run).success).toBe(true);
    expect(run.coverage.conclusiveAutomatable.ratio).toBeNull();
  });
});
