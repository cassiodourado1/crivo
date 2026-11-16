import {
  computeCoverage,
  computeSummary,
  makeUnitId,
  SCHEMA_VERSION,
  STATES,
  VIEWPORTS,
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
  wcag: ['3.1.1'],
  nbr: [],
  level: 'A',
  severity: 'serious',
  confidence: 'high',
  automationLevel: 'conclusive-capable',
  references: [{ title: 'WCAG', url: 'https://www.w3.org/TR/WCAG22/' }],
  applicability: 'Sempre.',
  version: '1.0.0',
  manualReview: [],
  exceptions: [],
};

export const informationalMeta: InformationalCheckMeta = {
  id: 'teste-informativa',
  kind: 'informational',
  title: 'Regra informativa de teste',
  description: 'Usada apenas nos testes de contrato.',
  method: 'Fixo.',
  family: 'brasil',
  wcag: [],
  nbr: [],
  confidence: 'medium',
  references: [{ title: 'Referência', url: 'https://www.w3.org/WAI/' }],
  applicability: 'Sempre.',
  version: '1.0.0',
  manualReview: [],
  exceptions: [],
};

export const URL_BASE = 'https://exemplo.com.br/';

export function evidence(viewportId = 'mobile'): Evidence {
  return {
    requestedUrl: URL_BASE,
    finalUrl: URL_BASE,
    viewportId,
    stateId: 'loaded',
    reproduction: 'Abrir a página.',
  };
}

type Kind = 'assertion' | 'informational';

export function result(
  kind: Kind,
  status: string,
  checkId: string,
  viewportId = 'mobile',
  pageId = 'p1',
): UnitResult {
  const unitId = makeUnitId(checkId, pageId, 'loaded', viewportId);
  const withOccurrence = ['failed', 'needs-review', 'observed'].includes(status);
  return {
    kind,
    status,
    unitId,
    checkId,
    pageId,
    stateId: 'loaded',
    viewportId,
    reason: 'Motivo de teste.',
    evidence: [],
    occurrences: withOccurrence
      ? [
          {
            occurrenceId: `${unitId}#1`,
            unitId,
            message: 'Ocorrência.',
            evidence: evidence(viewportId),
          },
        ]
      : [],
    durationMs: 1,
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
  const executed = units.filter((u) => u.executed).length;
  return {
    schemaVersion: SCHEMA_VERSION,
    runId: '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
    createdAt: '2026-11-16T12:00:00.000Z',
    target: { origin: 'https://exemplo.com.br', requestedUrls: [URL_BASE] },
    environment: {
      tool: { name: 'validador-acessibilidade', version: '0.1.0' },
      node: 'v22.22.0',
      nodeIntl: { icu: '77.1', cldr: '47.0' },
      platform: 'darwin-arm64',
      browser: { name: 'chromium', version: '1.0' },
      axeCore: { used: false, version: null },
      userAgent: 'teste',
    },
    sampledPages: [{ pageId: 'p1', requestedUrl: URL_BASE, selection: 'user-provided', loads: [] }],
    checks,
    executionPlan: { states: [...STATES], viewports: [...VIEWPORTS], units },
    results,
    groupedFindings: [],
    summary: computeSummary(results, executed, 0),
    coverage: computeCoverage(results, checks),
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
