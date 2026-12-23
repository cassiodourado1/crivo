import { z } from 'zod';
import type { AssertionCheckMeta, CheckMeta, WcagRef } from './check-meta.js';
import {
  AuditRunSchema,
  AuditRunSchemaV020,
  AuditRunSchemaV030,
  SCHEMA_VERSION,
  SCHEMA_VERSION_V020,
  SCHEMA_VERSION_V030,
  type AuditRun,
  type PlanUnit,
  type StateSpec,
} from './findings.js';
import {
  AuditRunSchemaV010,
  SCHEMA_VERSION_V010,
  type AuditRunV010,
  type CheckMetaV010,
  type UnitResultV010,
} from './legacy/v0_1_0/index.js';
import { computeAnalysis } from './analysis.js';
import { computeCoverage, computeSummary } from './metrics.js';
import type { Completeness, UnitResult } from './result.js';
import {
  highestWcagLevel,
  isRemovedWcagCriterion,
  lookupWcagCriterion,
  WCAG22_SOURCE,
} from './wcag.js';

/** Versão da transformação dos contratos históricos para o contrato atual. */
export const VERSAO_MIGRACAO_FINDINGS = '1.0.0';

export interface MigrationReport {
  sourceSchemaVersion: string;
  targetSchemaVersion: string;
  wcagTable: { recommendation: string; sha256: string; extractedAt: string };
  /** Itens convertidos (regras e unidades), com a regra de conversão aplicada. */
  converted: string[];
  /** Divergências encontradas; cada uma bloqueia a conversão. */
  divergences: string[];
  /** Itens que não puderam ser convertidos. */
  notConverted: string[];
}

export interface MigrationResult {
  /** null quando algum item não pôde ser convertido: nada é inventado. */
  run: AuditRun | null;
  report: MigrationReport;
}

/**
 * Regras cuja completude legada pode ser comprovada pelo contrato original:
 * a regra única do M0 lê um atributo do DOM numa única etapa, sem sub-verificações.
 * Se a execução chegou a um status conclusivo, todas as verificações previstas
 * foram concluídas.
 */
const COMPLETENESS_PROVABLE: Record<string, RegExp> = {
  'content-page-language': /^1\./,
};

const LOADED_STATE: StateSpec = {
  stateId: 'loaded',
  description: 'Página após o evento load, sem nenhuma interação.',
  safety: 'Sem interação: somente leitura do DOM e da árvore de acessibilidade.',
};

function migrateMeta(meta: CheckMetaV010, report: MigrationReport): CheckMeta | null {
  if (meta.kind === 'informational') {
    const { kind, wcag: _wcag, ...rest } = meta;
    report.converted.push(`regra ${meta.id}: informativa preservada, normative=best-practice`);
    return { ...rest, kind, normative: 'best-practice', wcag: [] };
  }
  const { level, wcag, ...rest } = meta;
  let normative: 'wcag' | 'best-practice';
  if (level === 'best-practice' && wcag.length === 0) normative = 'best-practice';
  else if (level !== 'best-practice' && wcag.length > 0) normative = 'wcag';
  else {
    report.notConverted.push(`regra ${meta.id}: combinação de level e wcag sem mapeamento`);
    return null;
  }

  const refs: WcagRef[] = [];
  let blocked = false;
  for (const criterion of wcag) {
    const found = lookupWcagCriterion(criterion);
    if (!found) {
      blocked = true;
      report.notConverted.push(
        `regra ${meta.id}: critério ${criterion} ${isRemovedWcagCriterion(criterion) ? 'removido na' : 'inexistente na'} WCAG 2.2`,
      );
      continue;
    }
    refs.push({ criterion, level: found.level });
  }
  if (blocked) return null;
  if (normative === 'wcag') {
    const highest = highestWcagLevel(refs.map((r) => r.level));
    if (highest !== level) {
      report.divergences.push(
        `regra ${meta.id}: level antigo ${level} diverge da tabela WCAG 2.2 (${refs.map((r) => `${r.criterion}=${r.level}`).join(', ')}); nenhum lado foi escolhido`,
      );
      return null;
    }
  }
  report.converted.push(
    `regra ${meta.id}: normative=${normative}, critérios ${refs.map((r) => `${r.criterion} (${r.level})`).join(', ') || '—'}`,
  );
  const migrated: AssertionCheckMeta = { ...rest, normative, wcag: refs, aggregator: false };
  return migrated;
}

function legacyCompleteness(
  r: Extract<UnitResultV010, { kind: 'assertion' }>,
  unit: PlanUnit,
  meta: CheckMeta,
  report: MigrationReport,
): Completeness | null {
  if (!unit.executed) return 'not-executed';
  if (r.status === 'needs-review' || r.status === 'not-verified') return 'partial';
  const provable = COMPLETENESS_PROVABLE[meta.id];
  if (provable?.test(meta.version)) return 'complete';
  report.notConverted.push(
    `unidade ${r.unitId}: completude de ${r.status} não comprovável para ${meta.id}@${meta.version}`,
  );
  return null;
}

/**
 * Migra um findings.json 0.1.0 para 0.2.0 (catálogo M1 v3, seção 6). O objeto
 * de entrada não é alterado. Indicadores são recalculados somente após uma
 * conversão válida.
 */
export function migrateFindings010To020(input: unknown): MigrationResult {
  const report: MigrationReport = {
    sourceSchemaVersion: SCHEMA_VERSION_V010,
    targetSchemaVersion: SCHEMA_VERSION,
    wcagTable: {
      recommendation: WCAG22_SOURCE.recommendation,
      sha256: WCAG22_SOURCE.sha256,
      extractedAt: WCAG22_SOURCE.extractedAt,
    },
    converted: [],
    divergences: [],
    notConverted: [],
  };
  const parsed = AuditRunSchemaV010.safeParse(input, { error: z.locales.pt().localeError });
  if (!parsed.success) {
    report.notConverted.push(
      `arquivo não é um findings.json 0.1.0 válido: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => i.message)
        .join('; ')}`,
    );
    return { run: null, report };
  }
  const old: AuditRunV010 = structuredClone(parsed.data);

  const metas = old.checks.map((m) => migrateMeta(m, report));
  if (metas.some((m) => m === null)) return { run: null, report };
  const checks = metas as CheckMeta[];
  const byId = new Map(checks.map((c) => [c.id, c]));

  const units = old.executionPlan.units as PlanUnit[];
  const unitById = new Map(units.map((u) => [u.unitId, u]));
  const results: UnitResult[] = [];
  for (const r of old.results) {
    const meta = byId.get(r.checkId) as CheckMeta;
    const unit = unitById.get(r.unitId) as PlanUnit;
    const occurrences = r.occurrences.map((o) => ({ ...o, cause: `legado:${r.checkId}` }));
    if (r.kind === 'informational') {
      results.push({ ...r, occurrences } as UnitResult);
      continue;
    }
    const completeness = legacyCompleteness(r, unit, meta, report);
    if (completeness === null) continue;
    results.push({ ...r, completeness, occurrences } as UnitResult);
  }
  if (report.notConverted.length > 0 || report.divergences.length > 0) {
    return { run: null, report };
  }
  report.converted.push(
    `${results.length} unidades: não executadas → not-executed; needs-review e not-verified após início → partial; passed/failed/not-applicable → complete (método comprovável)`,
  );

  const executed = units.filter((u) => u.executed).length;
  const migrated: AuditRun = {
    schemaVersion: SCHEMA_VERSION,
    runId: old.runId,
    createdAt: old.createdAt,
    target: {
      origin: old.target.origin,
      requestedUrls: old.target.requestedUrls,
      discovery: {
        mode: 'user-provided',
        requestedPages: old.target.requestedUrls.length,
        method: 'URLs informadas pelo usuário (execução 0.1.0, sem descoberta).',
        sources: [],
        candidates: old.target.requestedUrls.length,
        omitted: [],
        omittedTruncated: 0,
      },
    },
    environment: {
      ...old.environment,
      wcagTable: { recommendation: WCAG22_SOURCE.recommendation, sha256: WCAG22_SOURCE.sha256 },
      autoplayPolicy: 'não registrada (execução 0.1.0)',
    },
    sampledPages: old.sampledPages.map((p) => ({
      ...p,
      loads: p.loads.map((l) => ({ ...l, readiness: null })),
      states: [],
    })),
    checks,
    executionPlan: {
      states: [LOADED_STATE],
      viewports: old.executionPlan.viewports,
      units,
    },
    results,
    groupedFindings: [],
    summary: computeSummary(results, executed, 0),
    coverage: computeCoverage(results, checks),
    analysis: computeAnalysis(results, checks),
    limitations: [
      ...old.limitations,
      READINESS_NOT_EVALUATED(SCHEMA_VERSION_V010),
      `Arquivo migrado de ${SCHEMA_VERSION_V010} para ${SCHEMA_VERSION}; indicadores recalculados com a fórmula ${SCHEMA_VERSION}. O original não foi alterado.`,
    ],
  };
  const valid = AuditRunSchema.safeParse(migrated, { error: z.locales.pt().localeError });
  if (!valid.success) {
    report.notConverted.push(
      `resultado da migração inválido: ${valid.error.issues
        .slice(0, 3)
        .map((i) => i.message)
        .join('; ')}`,
    );
    return { run: null, report };
  }
  return { run: valid.data, report };
}

export interface MigrationResult020 {
  run: AuditRun | null;
  report: MigrationReport;
}

/** Limitação acrescentada a todo arquivo migrado de versão sem política de prontidão. */
export const READINESS_NOT_EVALUATED = (from: string) =>
  `Prontidão de conteúdo não avaliada (arquivo ${from}, anterior à política de prontidão): resultados podem refletir uma tela de carregamento; readiness = null nos carregamentos.`;

/**
 * Migração 0.2.0 ou 0.3.0 → atual (0.4.0): valida o arquivo no contrato de origem, marca a
 * prontidão como não avaliada (null) e calcula `analysis`. Nenhum resultado, cobertura ou
 * evidência é alterado.
 */
export function migrateFindingsLegacy(data: unknown): MigrationResult020 {
  const version =
    typeof data === 'object' && data !== null && 'schemaVersion' in data
      ? String((data as { schemaVersion: unknown }).schemaVersion)
      : '';
  const from = version === SCHEMA_VERSION_V030 ? SCHEMA_VERSION_V030 : SCHEMA_VERSION_V020;
  const report: MigrationReport = {
    sourceSchemaVersion: from,
    targetSchemaVersion: SCHEMA_VERSION,
    wcagTable: {
      recommendation: WCAG22_SOURCE.recommendation,
      sha256: WCAG22_SOURCE.sha256,
      extractedAt: WCAG22_SOURCE.extractedAt,
    },
    converted: [],
    divergences: [],
    notConverted: [],
  };
  const idioma = { error: z.locales.pt().localeError };
  const parsed =
    from === SCHEMA_VERSION_V030
      ? AuditRunSchemaV030.safeParse(data, idioma)
      : AuditRunSchemaV020.safeParse(data, idioma);
  if (!parsed.success) {
    report.notConverted.push(
      ...parsed.error.issues
        .slice(0, 50)
        .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`),
    );
    return { run: null, report };
  }
  const old = parsed.data;
  const run = AuditRunSchema.parse({
    ...old,
    schemaVersion: SCHEMA_VERSION,
    sampledPages: old.sampledPages.map((p) => ({
      ...p,
      loads: p.loads.map((l) => ({ ...l, readiness: null })),
    })),
    analysis: computeAnalysis(old.results, old.checks),
    limitations: [...old.limitations, READINESS_NOT_EVALUATED(from)],
  });
  report.converted.push(
    `execução ${old.runId}: readiness = null (não avaliada); analysis ${run.analysis.version} calculada (${run.analysis.issues.length} problema(s)); demais campos preservados`,
  );
  return { run, report };
}

/** Nome histórico: mantido por compatibilidade, aceita 0.2.0 e 0.3.0. */
export const migrateFindings020To030 = migrateFindingsLegacy;
