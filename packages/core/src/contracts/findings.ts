import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { redactUrlSecrets } from './redacao-url.js';
import { CheckIdSchema, CheckMetaSchema } from './check-meta.js';
import { AnalysisSchema, computeAnalysisVersion } from './analysis.js';
import { computeCoverage, computeSummary, CoverageSchema, SummarySchema } from './metrics.js';
import {
  GroupedFindingSchema,
  HTML_SNIPPET_MAX,
  PageIdSchema,
  ScreenshotSchema,
  StateIdSchema,
  UnitResultSchema,
  ViewportIdSchema,
} from './result.js';

/**
 * Versão do contrato do findings.json. Toda mudança incompatível aumenta esta
 * versão e exige testes e migração declarada (ver migrate.ts).
 */
export const SCHEMA_VERSION = '0.4.0';
/** Versões anteriores, aceitas apenas pela migração para a versão atual. */
export const SCHEMA_VERSION_V030 = '0.3.0';
export const SCHEMA_VERSION_V020 = '0.2.0';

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
  /** Critério de segurança da transição para o estado. */
  safety: z.string().min(1),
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

/**
 * Prontidão de conteúdo observada na sondagem (contrato 0.4.0). Dados do site (trecho de
 * texto, sinais) são não confiáveis e guardados só como texto.
 */
export const ReadinessSchema = z.strictObject({
  policy: z.string().min(1),
  status: z.enum(['ready', 'continuous-updates', 'not-ready']),
  elapsedMs: z.number().int().nonnegative(),
  timeoutMs: z.number().int().positive(),
  samples: z.number().int().positive(),
  /** Sinais de conteúdo não pronto na última leitura. */
  signals: z.array(z.string().min(1)).max(10),
  textLength: z.number().int().nonnegative(),
  elements: z.number().int().nonnegative(),
  /** Início do texto visível na última leitura (texto, não HTML). */
  excerpt: z.string().max(HTML_SNIPPET_MAX),
  /** Captura da página no fim da espera, quando não pronta e há pasta de saída. */
  screenshot: ScreenshotSchema.nullable(),
});
export type Readiness = z.infer<typeof ReadinessSchema>;

const PageLoadBaseShape = {
  viewportId: ViewportIdSchema,
  status: z.enum(['loaded', 'failed', 'skipped']),
  finalUrl: z.url().nullable(),
  httpStatus: z.number().int().nullable(),
  contentType: z.string().nullable(),
  /** Motivo quando `failed` ou `skipped`. */
  error: z.string().min(1).nullable(),
};

export const PageLoadSchema = z.strictObject({
  ...PageLoadBaseShape,
  /** null quando a página não carregou ou o arquivo foi migrado de versão sem prontidão. */
  readiness: ReadinessSchema.nullable(),
});
/** Carregamento nos contratos 0.2.0 e 0.3.0 (sem prontidão). */
const PageLoadLegacySchema = z.strictObject(PageLoadBaseShape);

/** Resultado da detecção/transição de um estado além de `loaded`. */
export const PageStateSchema = z.strictObject({
  viewportId: ViewportIdSchema,
  stateId: StateIdSchema,
  status: z.enum(['planned', 'not-detected', 'reached', 'not-reached']),
  /** Gatilho usado (seletor, como texto) quando detectado. */
  trigger: z.string().min(1).nullable(),
  detail: z.string().min(1),
});

const SampledPageShape = {
  pageId: PageIdSchema,
  requestedUrl: z.url(),
  /** Como a página entrou na amostra. */
  selection: z.enum(['user-provided', 'home', 'menu', 'sitemap']),
  loads: z.array(PageLoadSchema),
  states: z.array(PageStateSchema),
};
export const SampledPageSchema = z.strictObject(SampledPageShape);
const SampledPageLegacySchema = z.strictObject({
  ...SampledPageShape,
  loads: z.array(PageLoadLegacySchema),
});
export type SampledPage = z.infer<typeof SampledPageSchema>;

export const DiscoverySchema = z.strictObject({
  mode: z.enum(['user-provided', 'discovered']),
  requestedPages: z.number().int().positive(),
  /** Descrição legível do método de seleção. */
  method: z.string().min(1),
  sources: z.array(
    z.strictObject({
      kind: z.enum(['robots', 'sitemap', 'menu']),
      url: z.url(),
      status: z.enum(['ok', 'failed', 'not-found', 'skipped']),
      detail: z.string().min(1).nullable(),
    }),
  ),
  candidates: z.number().int().nonnegative(),
  omitted: z.array(z.strictObject({ url: z.string().min(1), reason: z.string().min(1) })),
  omittedTruncated: z.number().int().nonnegative(),
});
export type Discovery = z.infer<typeof DiscoverySchema>;

export const EnvironmentSchema = z.strictObject({
  tool: z.strictObject({ name: z.string().min(1), version: z.string().min(1) }),
  node: z.string().min(1),
  /** Versões de ICU/CLDR do Node: afetam o reconhecimento de idiomas pelas regras. */
  nodeIntl: z.strictObject({ icu: z.string().nullable(), cldr: z.string().nullable() }),
  platform: z.string().min(1),
  browser: z.strictObject({ name: z.literal('chromium'), version: z.string().min(1) }),
  axeCore: z.strictObject({ used: z.boolean(), version: z.string().min(1).nullable() }),
  /** Tabela de critérios usada para os níveis WCAG. */
  wcagTable: z.strictObject({ recommendation: z.string().min(1), sha256: z.string().min(1) }),
  /** Política de autoplay de mídia do navegador usado. */
  autoplayPolicy: z.string().min(1),
  userAgent: z.string().min(1).nullable(),
});

export const TargetSchema = z.strictObject({
  origin: z.url(),
  requestedUrls: z.array(z.url()).min(1),
  discovery: DiscoverySchema,
});

const AuditRunBaseShape = {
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
};

const AuditRunObjectSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  ...AuditRunBaseShape,
  /** Problemas agregados e resumos (M3); dado derivado de results e checks. */
  analysis: AnalysisSchema,
});

const LegacyBaseShape = {
  ...AuditRunBaseShape,
  sampledPages: z.array(SampledPageLegacySchema).min(1),
};

const AuditRunV020ObjectSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION_V020),
  ...LegacyBaseShape,
});

const AuditRunV030ObjectSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION_V030),
  ...LegacyBaseShape,
  analysis: AnalysisSchema,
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
function refineRun(
  run:
    | z.infer<typeof AuditRunV020ObjectSchema>
    | z.infer<typeof AuditRunV030ObjectSchema>
    | z.infer<typeof AuditRunObjectSchema>,
  ctx: z.RefinementCtx,
): void {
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

  // Carregamento e estado por página: no máximo um por viewport (e um por viewport e estado).
  run.sampledPages.forEach((p, i) => {
    for (const d of duplicates(p.loads.map((l) => l.viewportId))) {
      issue(['sampledPages', i, 'loads'], `carregamento duplicado para o viewport ${d}`);
    }
    const estados = p.states.map((s) => JSON.stringify([s.viewportId, s.stateId]));
    for (const d of duplicates(estados)) {
      issue(['sampledPages', i, 'states'], `estado duplicado para viewport e estado: ${d}`);
    }
  });

  const checks = new Map(run.checks.map((c) => [c.id, c]));
  const pages = new Set(run.sampledPages.map((p) => p.pageId));
  const states = new Set<string>(run.executionPlan.states.map((s) => s.stateId));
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
  const occurrences = new Map<
    string,
    { unitId: string; checkId: string; cause: string; selector: string | undefined }
  >();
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
    if (r.kind === 'assertion' && meta?.kind === 'assertion') {
      if ((r.completeness === 'not-executed') !== !unit.executed) {
        issue(
          path,
          `completeness not-executed deve coincidir com unidade não executada: ${r.unitId}`,
        );
      }
      if (
        meta.automationLevel === 'human-review-required' &&
        (r.status === 'passed' || r.status === 'failed')
      ) {
        issue(path, `regra human-review-required não pode ter status ${r.status}: ${r.unitId}`);
      }
      if (
        meta.automationLevel === 'conclusive-capable' &&
        r.status === 'needs-review' &&
        r.completeness !== 'partial'
      ) {
        issue(path, `needs-review em regra conclusiva exige completeness partial: ${r.unitId}`);
      }
      if (meta.aggregator !== (r.subResults !== undefined) && unit.executed) {
        issue(path, `subResults deve existir somente em regras agregadoras: ${r.unitId}`);
      }
    }
    r.occurrences.forEach((o, j) => {
      if (o.unitId !== r.unitId) {
        issue([...path, 'occurrences', j], 'ocorrência aponta para outra unidade');
      }
      if (occurrences.has(o.occurrenceId)) {
        issue([...path, 'occurrences', j], `occurrenceId duplicado: ${o.occurrenceId}`);
      }
      occurrences.set(o.occurrenceId, {
        unitId: r.unitId,
        checkId: r.checkId,
        cause: o.cause,
        selector: o.evidence.selector,
      });
    });
  });
  for (const unitId of plan.keys()) {
    if (!answered.has(unitId)) issue(['results'], `unidade sem resultado: ${unitId}`);
  }

  // Achados agrupados: mesma causa, elemento, página, estado e viewport; regras distintas.
  run.groupedFindings.forEach((g, i) => {
    const path = ['groupedFindings', i];
    const checkIds = new Set<string>();
    for (const m of g.members) {
      checkIds.add(m.checkId);
      const occ = occurrences.get(m.occurrenceId);
      const unit = plan.get(m.unitId);
      if (!occ || occ.unitId !== m.unitId || occ.checkId !== m.checkId) {
        issue(path, `membro inexistente ou incoerente: ${m.occurrenceId}`);
        continue;
      }
      if (
        !unit ||
        unit.pageId !== g.pageId ||
        unit.stateId !== g.stateId ||
        unit.viewportId !== g.viewportId
      ) {
        issue(path, `membro de outra página, estado ou viewport: ${m.occurrenceId}`);
      }
      if (occ.selector !== g.selector) issue(path, `membro em outro elemento: ${m.occurrenceId}`);
    }
    if (checkIds.size < 2) issue(path, 'agrupamento exige ocorrências de regras distintas');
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
  if ('analysis' in run) {
    if (
      !isDeepStrictEqual(
        computeAnalysisVersion(run.results, run.checks, run.analysis.version),
        run.analysis,
      )
    ) {
      issue(['analysis'], 'analysis diverge dos resultados');
    }
  }
}

export const AuditRunSchema = AuditRunObjectSchema.superRefine(refineRun);

/**
 * Contrato 0.2.0, usado só para ler arquivos antigos na migração. Compartilha os
 * subesquemas atuais (a única diferença do 0.3.0 é o campo derivado `analysis`).
 */
export const AuditRunSchemaV020 = AuditRunV020ObjectSchema.superRefine(refineRun);
export type AuditRunV020 = z.infer<typeof AuditRunSchemaV020>;
/** Contrato 0.3.0 (sem prontidão nos carregamentos), usado só na migração. */
export const AuditRunSchemaV030 = AuditRunV030ObjectSchema.superRefine(refineRun);
export type AuditRunV030 = z.infer<typeof AuditRunSchemaV030>;

export type AuditRun = z.infer<typeof AuditRunSchema>;

/** Valida um objeto já desserializado. Lança ZodError se inválido. */
export function parseAuditRun(data: unknown): AuditRun {
  return AuditRunSchema.parse(data);
}

/** Desserializa e valida o conteúdo textual de um findings.json. */
export function parseFindingsJson(text: string): AuditRun {
  return parseAuditRun(JSON.parse(text) as unknown);
}

/**
 * Serializa para o findings.json redigindo segredo embutido nas URLs de
 * alvo e de página (target.requestedUrls, sampledPages[].requestedUrl e
 * loads[].finalUrl), como já sai redigido na evidência: o arquivo pode ser
 * compartilhado e a URL auditada pode carregar token ou credencial. A
 * redação é só na saída; o objeto em memória fica intacto, para
 * comparação e reauditoria na mesma execução usarem a URL original.
 */
export function serializeAuditRun(run: AuditRun): string {
  const parsed = parseAuditRun(run);
  const redigido: AuditRun = {
    ...parsed,
    target: {
      ...parsed.target,
      requestedUrls: parsed.target.requestedUrls.map((url) =>
        redactUrlSecrets(url, { urlInteira: true }),
      ),
    },
    sampledPages: parsed.sampledPages.map((pagina) => ({
      ...pagina,
      requestedUrl: redactUrlSecrets(pagina.requestedUrl, { urlInteira: true }),
      loads: pagina.loads.map((load) => ({
        ...load,
        finalUrl:
          load.finalUrl === null ? null : redactUrlSecrets(load.finalUrl, { urlInteira: true }),
      })),
    })),
  };
  return `${JSON.stringify(redigido, null, 2)}\n`;
}
