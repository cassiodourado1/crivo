import {
  computeAnalysis,
  computeCoverage,
  computeSummary,
  makeUnitId,
  SCHEMA_VERSION,
  STATE_SPECS,
  VIEWPORTS,
  WCAG22_SOURCE,
  type AssertionCheckMeta,
  type AuditRun,
  type CheckMeta,
  type Evidence,
  type InformationalCheckMeta,
  type PlanUnit,
  type UnitResult,
} from '@validador/core';

export const assertionMeta: AssertionCheckMeta = {
  id: 'teste-avaliativa',
  kind: 'assertion',
  title: 'Regra avaliativa de teste',
  description: 'Usada apenas nos testes de contrato.',
  method: 'Fixo.',
  family: 'content',
  normative: 'wcag',
  wcag: [{ criterion: '3.1.1', level: 'A' }],
  nbr: [],
  severity: 'serious',
  confidence: 'high',
  automationLevel: 'conclusive-capable',
  aggregator: false,
  references: [{ title: 'WCAG', url: 'https://www.w3.org/TR/WCAG22/' }],
  applicability: 'Sempre.',
  version: '1.0.0',
  manualReview: [],
  exceptions: [],
};

export const humanMeta: AssertionCheckMeta = {
  ...assertionMeta,
  id: 'teste-humana',
  automationLevel: 'human-review-required',
};

export const bestPracticeMeta: AssertionCheckMeta = {
  ...assertionMeta,
  id: 'teste-boa-pratica',
  normative: 'best-practice',
  wcag: [],
};

export const informationalMeta: InformationalCheckMeta = {
  id: 'teste-informativa',
  kind: 'informational',
  normative: 'best-practice',
  wcag: [],
  title: 'Regra informativa de teste',
  description: 'Usada apenas nos testes de contrato.',
  method: 'Fixo.',
  family: 'brasil',
  nbr: [],
  confidence: 'medium',
  references: [{ title: 'Referência', url: 'https://www.w3.org/WAI/' }],
  applicability: 'Sempre.',
  version: '1.0.0',
  manualReview: [],
  exceptions: [],
};

export const URL_BASE = 'https://exemplo.com.br/';

export function evidence(viewportId = 'mobile', selector?: string, html?: string): Evidence {
  return {
    requestedUrl: URL_BASE,
    finalUrl: URL_BASE,
    viewportId,
    stateId: 'loaded',
    reproduction: 'Abrir a página.',
    ...(selector ? { selector } : {}),
    ...(html !== undefined ? { htmlSnippet: html, htmlTruncated: false } : {}),
  };
}

type Kind = 'assertion' | 'informational';

const DEFAULT_COMPLETENESS: Record<string, string> = {
  passed: 'complete',
  failed: 'complete',
  'not-applicable': 'complete',
  'needs-review': 'partial',
  'not-verified': 'partial',
};

export interface ResultOptions {
  completeness?: string;
  occurrences?: number;
  cause?: string;
  selector?: string;
  html?: string | undefined;
}

export function result(
  kind: Kind,
  status: string,
  checkId: string,
  viewportId = 'mobile',
  pageId = 'p1',
  options: ResultOptions = {},
): UnitResult {
  const unitId = makeUnitId(checkId, pageId, 'loaded', viewportId);
  const n = options.occurrences ?? (['failed', 'observed'].includes(status) ? 1 : 0);
  const base = {
    kind,
    status,
    unitId,
    checkId,
    pageId,
    stateId: 'loaded',
    viewportId,
    reason: 'Motivo de teste.',
    evidence: [],
    occurrences: Array.from({ length: n }, (_, i) => ({
      occurrenceId: `${unitId}#${i + 1}`,
      unitId,
      cause: options.cause ?? 'teste',
      message: 'Ocorrência.',
      evidence: evidence(viewportId, options.selector, options.html),
    })),
    durationMs: 1,
  };
  if (kind === 'informational') return base as UnitResult;
  return {
    ...base,
    completeness: options.completeness ?? DEFAULT_COMPLETENESS[status],
  } as UnitResult;
}

/** Monta uma execução coerente a partir de resultados por unidade. */
export function buildRun(
  checks: CheckMeta[],
  results: UnitResult[],
  notExecuted = new Set<string>(),
): AuditRun {
  const units: PlanUnit[] = results.map((r) => ({
    unitId: r.unitId,
    checkId: r.checkId,
    pageId: r.pageId,
    stateId: r.stateId,
    viewportId: r.viewportId,
    executed: !notExecuted.has(r.unitId),
    ...(notExecuted.has(r.unitId) ? { notExecutedReason: 'Página não carregada.' } : {}),
  }));
  const pageIds = [...new Set(results.map((r) => r.pageId))];
  const executed = units.filter((u) => u.executed).length;
  return {
    schemaVersion: SCHEMA_VERSION,
    runId: '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
    createdAt: '2026-11-16T12:00:00.000Z',
    target: {
      origin: 'https://exemplo.com.br',
      requestedUrls: [URL_BASE],
      discovery: {
        mode: 'user-provided',
        requestedPages: 1,
        method: 'URLs informadas.',
        sources: [],
        candidates: 1,
        omitted: [],
        omittedTruncated: 0,
      },
    },
    environment: {
      tool: { name: 'validador-acessibilidade', version: '0.1.0' },
      node: 'v22.22.0',
      nodeIntl: { icu: '77.1', cldr: '47.0' },
      platform: 'darwin-arm64',
      browser: { name: 'chromium', version: '1.0' },
      axeCore: { used: false, version: null },
      wcagTable: { recommendation: WCAG22_SOURCE.recommendation, sha256: WCAG22_SOURCE.sha256 },
      autoplayPolicy: 'teste',
      userAgent: 'teste',
    },
    sampledPages: (pageIds.length ? pageIds : ['p1']).map((pageId) => ({
      pageId,
      requestedUrl: URL_BASE,
      selection: 'user-provided' as const,
      loads: [],
      states: [],
    })),
    checks,
    executionPlan: { states: [STATE_SPECS.loaded], viewports: [...VIEWPORTS], units },
    results,
    groupedFindings: [],
    summary: computeSummary(results, executed, 0),
    coverage: computeCoverage(results, checks),
    analysis: computeAnalysis(results, checks),
    limitations: ['Execução sintética de teste.'],
  };
}

/** Execução válida com uma regra de cada tipo nos dois viewports. */
export function validRun(): AuditRun {
  return buildRun(
    [assertionMeta, informationalMeta],
    [
      result('assertion', 'passed', assertionMeta.id, 'mobile'),
      result('assertion', 'failed', assertionMeta.id, 'desktop'),
      result('informational', 'observed', informationalMeta.id, 'mobile'),
      result('informational', 'not-observed', informationalMeta.id, 'desktop'),
    ],
  );
}
