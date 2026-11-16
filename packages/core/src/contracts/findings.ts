import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { CheckIdSchema, CheckMetaSchema } from './check-meta.js';
import { computeCoverage, computeSummary, CoverageSchema, SummarySchema } from './metrics.js';
import {
  GroupedFindingSchema,
  PageIdSchema,
  StateIdSchema,
  UnitResultSchema,
  ViewportIdSchema,
} from './result.js';

/**
 * Versão do contrato do findings.json. Toda mudança incompatível aumenta esta
 * versão e exige testes e migração declarada.
 */
export const SCHEMA_VERSION = '0.1.0';

/** ID estável da unidade de execução dentro de uma execução. */
export function makeUnitId(
  checkId: string,
  pageId: string,
  stateId: string,
  viewportId: string,
): string {
  return `${checkId}::${pageId}::${stateId}::${viewportId}`;
}

export const ViewportSpecSchema = z.strictObject({
  viewportId: ViewportIdSchema,
  label: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  isMobile: z.boolean(),
  hasTouch: z.boolean(),
  deviceScaleFactor: z.number().positive(),
});
export type ViewportSpec = z.infer<typeof ViewportSpecSchema>;

export const StateSpecSchema = z.strictObject({
  stateId: StateIdSchema,
  description: z.string().min(1),
});
export type StateSpec = z.infer<typeof StateSpecSchema>;

export const PlanUnitSchema = z
  .strictObject({
    unitId: z.string().min(1),
    checkId: CheckIdSchema,
    pageId: PageIdSchema,
    stateId: StateIdSchema,
    viewportId: ViewportIdSchema,
    /** A regra chegou a ser invocada nesta unidade. */
    executed: z.boolean(),
    /** Obrigatório quando `executed=false`: por que a unidade não foi executada. */
    notExecutedReason: z.string().min(1).optional(),
  })
  .superRefine((u, ctx) => {
    if (!u.executed && !u.notExecutedReason) {
      ctx.addIssue({
        code: 'custom',
        path: ['notExecutedReason'],
        message: 'unidade não executada exige motivo',
      });
    }
    if (u.executed && u.notExecutedReason) {
      ctx.addIssue({
        code: 'custom',
        path: ['notExecutedReason'],
        message: 'unidade executada não deve ter motivo de não execução',
      });
    }
  });
export type PlanUnit = z.infer<typeof PlanUnitSchema>;

export const ExecutionPlanSchema = z.strictObject({
  states: z.array(StateSpecSchema).min(1),
  viewports: z.array(ViewportSpecSchema).min(1),
  units: z.array(PlanUnitSchema),
});
export type ExecutionPlan = z.infer<typeof ExecutionPlanSchema>;

export const PageLoadSchema = z.strictObject({
  viewportId: ViewportIdSchema,
  status: z.enum(['loaded', 'failed', 'skipped']),
  finalUrl: z.url().nullable(),
  httpStatus: z.number().int().nullable(),
  contentType: z.string().nullable(),
  /** Motivo quando `failed` ou `skipped`. */
  error: z.string().min(1).nullable(),
});

export const SampledPageSchema = z.strictObject({
  pageId: PageIdSchema,
  requestedUrl: z.url(),
  /** Como a página entrou na amostra. No M0, sempre informada pelo usuário. */
  selection: z.literal('user-provided'),
  loads: z.array(PageLoadSchema),
});
export type SampledPage = z.infer<typeof SampledPageSchema>;

export const EnvironmentSchema = z.strictObject({
  tool: z.strictObject({ name: z.string().min(1), version: z.string().min(1) }),
  node: z.string().min(1),
  /** Versões de ICU/CLDR do Node: afetam o reconhecimento de idiomas pelas regras. */
  nodeIntl: z.strictObject({ icu: z.string().nullable(), cldr: z.string().nullable() }),
  platform: z.string().min(1),
  browser: z.strictObject({ name: z.literal('chromium'), version: z.string().min(1) }),
  /** axe-core só entra no M1; no M0 a versão é null. */
  axeCore: z.strictObject({ used: z.boolean(), version: z.string().min(1).nullable() }),
  userAgent: z.string().min(1).nullable(),
});

export const TargetSchema = z.strictObject({
  origin: z.url(),
  requestedUrls: z.array(z.url()).min(1),
});

const AuditRunObjectSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  runId: z.uuid(),
  createdAt: z.iso.datetime({ offset: true }),
  target: TargetSchema,
  environment: EnvironmentSchema,
  sampledPages: z.array(SampledPageSchema).min(1),
  checks: z.array(CheckMetaSchema),
  executionPlan: ExecutionPlanSchema,
  results: z.array(UnitResultSchema),
  groupedFindings: z.array(GroupedFindingSchema),
  summary: SummarySchema,
  coverage: CoverageSchema,
  limitations: z.array(z.string().min(1)),
});

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const v of values) (seen.has(v) ? dup : seen).add(v);
  return [...dup];
}

/**
 * Contrato completo do findings.json. Além da forma, valida a coerência entre
 * plano, resultados, ocorrências, agrupamentos e indicadores.
 */
export const AuditRunSchema = AuditRunObjectSchema.superRefine((run, ctx) => {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: 'custom', path, message });

  for (const [field, ids] of [
    ['checks', run.checks.map((c) => c.id)],
    ['sampledPages', run.sampledPages.map((p) => p.pageId)],
    ['executionPlan.states', run.executionPlan.states.map((s) => s.stateId)],
    ['executionPlan.viewports', run.executionPlan.viewports.map((v) => v.viewportId)],
  ] as const) {
    for (const d of duplicates(ids)) issue([field], `ID duplicado: ${d}`);
  }

  const checks = new Map(run.checks.map((c) => [c.id, c]));
  const pages = new Set(run.sampledPages.map((p) => p.pageId));
  const states = new Set(run.executionPlan.states.map((s) => s.stateId));
  const viewports = new Set(run.executionPlan.viewports.map((v) => v.viewportId));

  // Unidades: unicidade de (checkId, pageId, stateId, viewportId) e de unitId.
  const plan = new Map<string, (typeof run.executionPlan.units)[number]>();
  const keys = new Set<string>();
  run.executionPlan.units.forEach((u, i) => {
    const path = ['executionPlan', 'units', i];
    const key = JSON.stringify([u.checkId, u.pageId, u.stateId, u.viewportId]);
    if (keys.has(key)) issue(path, `unidade duplicada: ${key}`);
    keys.add(key);
    if (plan.has(u.unitId)) issue(path, `unitId duplicado: ${u.unitId}`);
    plan.set(u.unitId, u);
    if (u.unitId !== makeUnitId(u.checkId, u.pageId, u.stateId, u.viewportId)) {
      issue(path, `unitId não corresponde à unidade: ${u.unitId}`);
    }
    if (!checks.has(u.checkId)) issue(path, `checkId inexistente: ${u.checkId}`);
    if (!pages.has(u.pageId)) issue(path, `pageId inexistente: ${u.pageId}`);
    if (!states.has(u.stateId)) issue(path, `stateId inexistente: ${u.stateId}`);
    if (!viewports.has(u.viewportId)) issue(path, `viewportId inexistente: ${u.viewportId}`);
  });

  // Resultados: exatamente um por unidade planejada, coerente com o tipo da regra.
  const answered = new Set<string>();
  const occurrenceIds = new Map<string, string>();
  run.results.forEach((r, i) => {
    const path = ['results', i];
    const unit = plan.get(r.unitId);
    if (!unit) {
      issue(path, `resultado sem unidade planejada: ${r.unitId}`);
      return;
    }
    if (answered.has(r.unitId)) issue(path, `mais de um resultado para ${r.unitId}`);
    answered.add(r.unitId);
    if (
      r.checkId !== unit.checkId ||
      r.pageId !== unit.pageId ||
      r.stateId !== unit.stateId ||
      r.viewportId !== unit.viewportId
    ) {
      issue(path, `resultado não corresponde à unidade ${r.unitId}`);
    }
    const meta = checks.get(r.checkId);
    if (meta && meta.kind !== r.kind) {
      issue(path, `resultado ${r.kind} para regra ${meta.kind}: ${r.checkId}`);
    }
    if (!unit.executed && r.status !== 'not-verified') {
      issue(path, `unidade não executada deve ser not-verified: ${r.unitId}`);
    }
    r.occurrences.forEach((o, j) => {
      if (o.unitId !== r.unitId) {
        issue([...path, 'occurrences', j], 'ocorrência aponta para outra unidade');
      }
      if (occurrenceIds.has(o.occurrenceId)) {
        issue([...path, 'occurrences', j], `occurrenceId duplicado: ${o.occurrenceId}`);
      }
      occurrenceIds.set(o.occurrenceId, r.unitId);
    });
  });
  for (const unitId of plan.keys()) {
    if (!answered.has(unitId)) issue(['results'], `unidade sem resultado: ${unitId}`);
  }

  // Achados agrupados referenciam ocorrências existentes da mesma regra.
  run.groupedFindings.forEach((g, i) => {
    const path = ['groupedFindings', i];
    const meta = checks.get(g.checkId);
    if (!meta) issue(path, `checkId inexistente: ${g.checkId}`);
    else if (meta.kind !== g.kind) issue(path, 'kind do agrupamento difere da regra');
    if (g.kind === 'informational' && g.status !== 'observed') {
      issue(path, 'agrupamento informativo só pode ter status observed');
    }
    if (g.kind === 'assertion' && g.status === 'observed') {
      issue(path, 'agrupamento avaliativo não pode ter status observed');
    }
    for (const id of g.occurrenceIds) {
      const unitId = occurrenceIds.get(id);
      if (!unitId) issue(path, `ocorrência inexistente: ${id}`);
      else if (plan.get(unitId)?.checkId !== g.checkId) {
        issue(path, `ocorrência de outra regra: ${id}`);
      }
    }
    for (const id of g.unitIds) if (!plan.has(id)) issue(path, `unidade inexistente: ${id}`);
  });

  // Indicadores devem ser exatamente os derivados dos resultados.
  const executed = run.executionPlan.units.filter((u) => u.executed).length;
  const summary = computeSummary(run.results, executed, run.groupedFindings.length);
  if (!isDeepStrictEqual(summary, run.summary)) {
    issue(['summary'], 'summary diverge dos resultados');
  }
  if (!isDeepStrictEqual(computeCoverage(run.results, run.checks), run.coverage)) {
    issue(['coverage'], 'coverage diverge dos resultados');
  }
});

export type AuditRun = z.infer<typeof AuditRunSchema>;

/** Valida um objeto já desserializado. Lança ZodError se inválido. */
export function parseAuditRun(data: unknown): AuditRun {
  return AuditRunSchema.parse(data);
}

/** Desserializa e valida o conteúdo textual de um findings.json. */
export function parseFindingsJson(text: string): AuditRun {
  return parseAuditRun(JSON.parse(text) as unknown);
}

export function serializeAuditRun(run: AuditRun): string {
  return `${JSON.stringify(parseAuditRun(run), null, 2)}\n`;
}
