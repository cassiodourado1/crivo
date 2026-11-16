import { z } from 'zod';
import type { CheckMeta } from './check-meta.js';
import type { UnitResult } from './result.js';

const count = z.number().int().nonnegative();

const assertionCounts = z.strictObject({
  passed: count,
  failed: count,
  'needs-review': count,
  'not-verified': count,
  'not-applicable': count,
});

export const SummarySchema = z.strictObject({
  units: z.strictObject({ planned: count, executed: count, notExecuted: count }),
  assertion: assertionCounts,
  completeness: z.strictObject({ complete: count, partial: count, 'not-executed': count }),
  /** Contagens descritivas: nunca entram em cobertura, nota ou conformidade. */
  informational: z.strictObject({
    observed: count,
    'not-observed': count,
    'not-verified': count,
  }),
  occurrences: count,
  groupedFindings: count,
});
export type Summary = z.infer<typeof SummarySchema>;

export const CoverageSchema = z.strictObject({
  /**
   * Cobertura automatizável conclusiva (catálogo M1 v3, seção 3.2). Unidades de
   * regras `assertion`, `normative: wcag`, `conclusive-capable`. Cada unidade pesa 1.
   * - numerador: `passed` ou `failed` com `completeness: complete`;
   * - denominador: unidades elegíveis únicas, exceto `not-applicable`.
   * Não é nota nem percentual de conformidade.
   */
  conclusiveAutomatable: z.strictObject({
    numerator: count,
    denominator: count,
    /** null quando o denominador é zero. */
    ratio: z.number().min(0).max(1).nullable(),
    passedComplete: count,
    failedComplete: count,
    /** Unidades elegíveis com completude parcial (inclui as reprovadas). */
    partialUnits: count,
    /** Reprovações em unidades parciais: aparecem como falha, fora do numerador. */
    failedInPartialUnits: count,
    needsReviewUnits: count,
    notVerifiedUnits: count,
    notApplicableExcluded: count,
  }),
  /** Painel separado: regras `human-review-required` (nunca somado à cobertura). */
  humanReview: z.strictObject({
    applicableUnits: count,
    needsReviewUnits: count,
    notVerifiedUnits: count,
  }),
  /** Painel separado: regras `normative: best-practice` avaliativas (ex.: axe-best-practice). */
  bestPractice: assertionCounts,
  /** Painel separado: regras informativas. */
  informational: z.strictObject({
    observed: count,
    'not-observed': count,
    'not-verified': count,
  }),
  catalog: z.strictObject({
    totalChecks: count,
    wcagConclusiveCapable: count,
    wcagHumanReviewRequired: count,
    bestPractice: count,
    informational: count,
  }),
});
export type Coverage = z.infer<typeof CoverageSchema>;

export function computeSummary(
  results: readonly UnitResult[],
  executedUnits: number,
  groupedFindings: number,
): Summary {
  const summary: Summary = {
    units: {
      planned: results.length,
      executed: executedUnits,
      notExecuted: results.length - executedUnits,
    },
    assertion: {
      passed: 0,
      failed: 0,
      'needs-review': 0,
      'not-verified': 0,
      'not-applicable': 0,
    },
    completeness: { complete: 0, partial: 0, 'not-executed': 0 },
    informational: { observed: 0, 'not-observed': 0, 'not-verified': 0 },
    occurrences: 0,
    groupedFindings,
  };
  for (const r of results) {
    if (r.kind === 'assertion') {
      summary.assertion[r.status] += 1;
      summary.completeness[r.completeness] += 1;
    } else {
      summary.informational[r.status] += 1;
    }
    summary.occurrences += r.occurrences.length;
  }
  return summary;
}

/**
 * Indicadores de cobertura. A unidade é a menor parcela (checkId + pageId +
 * stateId + viewportId) e pesa 1: ocorrências e sub-regras do axe não contam.
 * Resultados informativos e de boa prática ficam em painéis próprios.
 */
export function computeCoverage(
  results: readonly UnitResult[],
  checks: readonly CheckMeta[],
): Coverage {
  const byId = new Map(checks.map((c) => [c.id, c]));
  const c = {
    passedComplete: 0,
    failedComplete: 0,
    partialUnits: 0,
    failedInPartialUnits: 0,
    needsReviewUnits: 0,
    notVerifiedUnits: 0,
    notApplicableExcluded: 0,
  };
  const eligible = new Set<string>();
  const humanReview = { applicableUnits: 0, needsReviewUnits: 0, notVerifiedUnits: 0 };
  const bestPractice = {
    passed: 0,
    failed: 0,
    'needs-review': 0,
    'not-verified': 0,
    'not-applicable': 0,
  };
  const informational = { observed: 0, 'not-observed': 0, 'not-verified': 0 };

  for (const r of results) {
    if (r.kind === 'informational') {
      informational[r.status] += 1;
      continue;
    }
    const meta = byId.get(r.checkId);
    if (meta?.kind !== 'assertion') continue;
    if (meta.normative === 'best-practice') {
      bestPractice[r.status] += 1;
      continue;
    }
    if (meta.automationLevel === 'human-review-required') {
      if (r.status !== 'not-applicable') humanReview.applicableUnits += 1;
      if (r.status === 'needs-review') humanReview.needsReviewUnits += 1;
      if (r.status === 'not-verified') humanReview.notVerifiedUnits += 1;
      continue;
    }
    if (r.status === 'not-applicable') {
      c.notApplicableExcluded += 1;
      continue;
    }
    if (eligible.has(r.unitId)) continue; // cada unidade entra uma única vez
    eligible.add(r.unitId);
    if (r.completeness === 'partial') c.partialUnits += 1;
    if (r.status === 'passed' && r.completeness === 'complete') c.passedComplete += 1;
    if (r.status === 'failed' && r.completeness === 'complete') c.failedComplete += 1;
    if (r.status === 'failed' && r.completeness === 'partial') c.failedInPartialUnits += 1;
    if (r.status === 'needs-review') c.needsReviewUnits += 1;
    if (r.status === 'not-verified') c.notVerifiedUnits += 1;
  }

  const numerator = c.passedComplete + c.failedComplete;
  const denominator = eligible.size;
  return {
    conclusiveAutomatable: {
      numerator,
      denominator,
      ratio: denominator === 0 ? null : numerator / denominator,
      ...c,
    },
    humanReview,
    bestPractice,
    informational,
    catalog: {
      totalChecks: checks.length,
      wcagConclusiveCapable: checks.filter(
        (m) =>
          m.kind === 'assertion' &&
          m.normative === 'wcag' &&
          m.automationLevel === 'conclusive-capable',
      ).length,
      wcagHumanReviewRequired: checks.filter(
        (m) =>
          m.kind === 'assertion' &&
          m.normative === 'wcag' &&
          m.automationLevel === 'human-review-required',
      ).length,
      bestPractice: checks.filter((m) => m.kind === 'assertion' && m.normative === 'best-practice')
        .length,
      informational: checks.filter((m) => m.kind === 'informational').length,
    },
  };
}
