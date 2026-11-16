import { describe, expect, it } from 'vitest';
import { computeCoverage, computeSummary } from '@validador/core';
import {
  assertionMeta,
  bestPracticeMeta,
  humanMeta,
  informationalMeta,
  result,
} from './helpers.js';

const conclusive = [
  result('assertion', 'passed', assertionMeta.id, 'mobile', 'p1'),
  result('assertion', 'failed', assertionMeta.id, 'desktop', 'p1'),
  result('assertion', 'needs-review', assertionMeta.id, 'mobile', 'p2'),
  result('assertion', 'not-verified', assertionMeta.id, 'desktop', 'p2'),
  result('assertion', 'not-applicable', assertionMeta.id, 'mobile', 'p3'),
  result('assertion', 'failed', assertionMeta.id, 'desktop', 'p3', { completeness: 'partial' }),
  result('assertion', 'not-verified', assertionMeta.id, 'mobile', 'p4', {
    completeness: 'not-executed',
  }),
];

describe('cobertura automatizável conclusiva (catálogo M1 v3, 3.2)', () => {
  it('numerador: passed/failed complete; denominador: unidades elegíveis exceto not-applicable', () => {
    expect(computeCoverage(conclusive, [assertionMeta]).conclusiveAutomatable).toEqual({
      numerator: 2,
      denominator: 6,
      ratio: 2 / 6,
      passedComplete: 1,
      failedComplete: 1,
      partialUnits: 3,
      failedInPartialUnits: 1,
      needsReviewUnits: 1,
      notVerifiedUnits: 2,
      notApplicableExcluded: 1,
    });
  });

  it('reprovação em unidade parcial fica fora do numerador, mas continua reprovação', () => {
    const r = [
      result('assertion', 'failed', assertionMeta.id, 'mobile', 'p1', { completeness: 'partial' }),
    ];
    const c = computeCoverage(r, [assertionMeta]).conclusiveAutomatable;
    expect(c).toMatchObject({ numerator: 0, denominator: 1, failedInPartialUnits: 1 });
    expect(computeSummary(r, 1, 0).assertion.failed).toBe(1);
  });

  it('informativas, boa prática e revisão humana ficam em painéis separados', () => {
    const extras = [
      result('informational', 'observed', informationalMeta.id, 'mobile', 'p1'),
      result('informational', 'not-observed', informationalMeta.id, 'desktop', 'p1'),
      result('assertion', 'failed', bestPracticeMeta.id, 'mobile', 'p1'),
      result('assertion', 'needs-review', humanMeta.id, 'mobile', 'p1', {
        completeness: 'complete',
      }),
      result('assertion', 'not-applicable', humanMeta.id, 'desktop', 'p1'),
    ];
    const checks = [assertionMeta, informationalMeta, bestPracticeMeta, humanMeta];
    const base = computeCoverage(conclusive, checks);
    const all = computeCoverage([...conclusive, ...extras], checks);
    expect(all.conclusiveAutomatable).toEqual(base.conclusiveAutomatable);
    expect(all.informational).toEqual({ observed: 1, 'not-observed': 1, 'not-verified': 0 });
    expect(all.bestPractice.failed).toBe(1);
    expect(all.humanReview).toEqual({
      applicableUnits: 1,
      needsReviewUnits: 1,
      notVerifiedUnits: 0,
    });
    expect(all.catalog).toEqual({
      totalChecks: 4,
      wcagConclusiveCapable: 1,
      wcagHumanReviewRequired: 1,
      bestPractice: 1,
      informational: 1,
    });
  });

  it('ocorrências não multiplicam a cobertura e unidades repetidas contam uma vez', () => {
    const many = result('assertion', 'failed', assertionMeta.id, 'mobile', 'p1', {
      occurrences: 50,
    });
    const c = computeCoverage([many, many], [assertionMeta]).conclusiveAutomatable;
    expect(c.denominator).toBe(1);
    expect(c.numerator).toBe(1);
  });

  it('sem unidades elegíveis: ratio null', () => {
    expect(computeCoverage([], [assertionMeta]).conclusiveAutomatable.ratio).toBeNull();
  });

  it('resumo separa completude por unidade avaliativa', () => {
    expect(computeSummary(conclusive, 6, 0).completeness).toEqual({
      complete: 3,
      partial: 3,
      'not-executed': 1,
    });
  });
});
