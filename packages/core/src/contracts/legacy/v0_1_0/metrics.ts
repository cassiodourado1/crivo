import { z } from 'zod';
import type { CheckMeta } from './check-meta.js';
import type { UnitResult } from './result.js';

const count = z.number().int().nonnegative();

export const SummarySchema = z.strictObject({
  units: z.strictObject({ planned: count, executed: count, notExecuted: count }),
  assertion: z.strictObject({
    passed: count,
    failed: count,
    'needs-review': count,
    'not-verified': count,
    'not-applicable': count,
  }),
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
   * (passed + failed) / (passed + failed + needs-review + not-verified), somente
   * unidades aplicáveis de regras `assertion` com `automationLevel=conclusive-capable`.
   * Não é nota nem percentual de conformidade WCAG.
   */
  conclusiveAutomatable: z.strictObject({
    passed: count,
    failed: count,
    needsReview: count,
    notVerified: count,
    numerator: count,
    denominator: count,
    /** null quando o denominador é zero. */
    ratio: z.number().min(0).max(1).nullable(),
  }),
  /** Painel separado: nunca entra no denominador acima. */
  humanReview: z.strictObject({
    /** Unidades `needs-review` de qualquer regra avaliativa. */
    needsReviewUnits: count,
    /** Unidades aplicáveis de regras `human-review-required`. */
    humanReviewRequiredUnits: count,
  }),
  /** Unidades `not-verified`, separadas por tipo para não misturar painéis. */
  notVerifiedUnits: z.strictObject({ assertion: count, informational: count }),
  catalog: z.strictObject({
    totalChecks: count,
    assertionConclusiveCapable: count,
    assertionHumanReviewRequired: count,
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
    informational: { observed: 0, 'not-observed': 0, 'not-verified': 0 },
    occurrences: 0,
    groupedFindings,
  };
  for (const r of results) {
    if (r.kind === 'assertion') summary.assertion[r.status] += 1;
    else summary.informational[r.status] += 1;
    summary.occurrences += r.occurrences.length;
  }
  return summary;
}

/**
 * Indicadores de cobertura. Ocorrências não são contadas: a unidade é a menor
 * parcela (checkId + pageId + stateId + viewportId). Resultados informativos são
 * ignorados por construção.
 */
export function computeCoverage(
  results: readonly UnitResult[],
  checks: readonly CheckMeta[],
): Coverage {
  const byId = new Map(checks.map((c) => [c.id, c]));
  const conclusive = { passed: 0, failed: 0, needsReview: 0, notVerified: 0 };
  let needsReviewUnits = 0;
  let humanReviewRequiredUnits = 0;
  const notVerifiedUnits = { assertion: 0, informational: 0 };

  for (const r of results) {
    if (r.status === 'not-verified') notVerifiedUnits[r.kind] += 1;
    if (r.kind !== 'assertion') continue;
    const meta = byId.get(r.checkId);
    if (meta?.kind !== 'assertion') continue;
    if (r.status === 'needs-review') needsReviewUnits += 1;
    if (r.status === 'not-applicable') continue;
    if (meta.automationLevel === 'human-review-required') {
      humanReviewRequiredUnits += 1;
      continue;
    }
    if (r.status === 'passed') conclusive.passed += 1;
    else if (r.status === 'failed') conclusive.failed += 1;
    else if (r.status === 'needs-review') conclusive.needsReview += 1;
    else conclusive.notVerified += 1;
  }

  const numerator = conclusive.passed + conclusive.failed;
  const denominator = numerator + conclusive.needsReview + conclusive.notVerified;
  return {
    conclusiveAutomatable: {
      ...conclusive,
      numerator,
      denominator,
      ratio: denominator === 0 ? null : numerator / denominator,
    },
    humanReview: { needsReviewUnits, humanReviewRequiredUnits },
    notVerifiedUnits,
    catalog: {
      totalChecks: checks.length,
      assertionConclusiveCapable: checks.filter(
        (c) => c.kind === 'assertion' && c.automationLevel === 'conclusive-capable',
      ).length,
      assertionHumanReviewRequired: checks.filter(
        (c) => c.kind === 'assertion' && c.automationLevel === 'human-review-required',
      ).length,
      informational: checks.filter((c) => c.kind === 'informational').length,
    },
  };
}
