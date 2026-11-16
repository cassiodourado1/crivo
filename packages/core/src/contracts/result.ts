import { z } from 'zod';
import { CheckIdSchema, WcagRefSchema } from './check-meta.js';

export const AssertionStatusSchema = z.enum([
  'passed',
  'failed',
  'needs-review',
  'not-verified',
  'not-applicable',
]);
export type AssertionStatus = z.infer<typeof AssertionStatusSchema>;

export const InformationalStatusSchema = z.enum(['observed', 'not-observed', 'not-verified']);
export type InformationalStatus = z.infer<typeof InformationalStatusSchema>;

/**
 * Completude de uma unidade avaliativa: se todas as verificações previstas para
 * ela foram concluídas. É um eixo separado do status (resultado).
 */
export const CompletenessSchema = z.enum(['complete', 'partial', 'not-executed']);
export type Completeness = z.infer<typeof CompletenessSchema>;

export const PageIdSchema = z.string().regex(/^p\d+$/, 'pageId deve ter o formato p1, p2…');
export const StateIdSchema = z.enum(['loaded', 'menu-open', 'modal-open', 'form-empty-validated']);
export type StateId = z.infer<typeof StateIdSchema>;
export const ViewportIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** Limite de caracteres de trechos HTML guardados como texto. */
export const HTML_SNIPPET_MAX = 300;

export const ScreenshotSchema = z.strictObject({
  /** Caminho relativo à pasta de saída. */
  path: z.string().min(1),
  highlight: z
    .strictObject({
      x: z.number(),
      y: z.number(),
      width: z.number().nonnegative(),
      height: z.number().nonnegative(),
    })
    .nullable(),
});

export const MeasurementSchema = z.strictObject({
  name: z.string().min(1),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  unit: z.string().min(1).optional(),
});

/** Regra de origem da evidência, para reprodução e deduplicação. */
export const RuleRefSchema = z.strictObject({
  engine: z.enum(['axe-core', 'validador']),
  ruleId: z.string().min(1),
  version: z.string().min(1),
});
export type RuleRef = z.infer<typeof RuleRefSchema>;

/**
 * Evidência reproduzível. Campos que não se aplicam a uma regra são opcionais.
 * Todo texto vindo do site (HTML, valores de atributos) é dado não confiável,
 * guardado apenas como texto.
 */
export const EvidenceSchema = z.strictObject({
  requestedUrl: z.url(),
  finalUrl: z.url(),
  viewportId: ViewportIdSchema,
  stateId: StateIdSchema,
  selector: z.string().min(1).optional(),
  htmlSnippet: z.string().max(HTML_SNIPPET_MAX).optional(),
  htmlTruncated: z.boolean().optional(),
  screenshot: ScreenshotSchema.optional(),
  measurement: MeasurementSchema.optional(),
  threshold: z.string().min(1).optional(),
  reproduction: z.string().min(1),
  suggestion: z.string().min(1).optional(),
  ruleRef: RuleRefSchema.optional(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

/** Ocorrência: elemento ou condição concreta detectada dentro de uma unidade. */
export const OccurrenceSchema = z.strictObject({
  occurrenceId: z.string().min(1),
  unitId: z.string().min(1),
  /** Código estável da causa demonstrada (ex.: `axe:image-alt`, `image-missing-name`). */
  cause: z.string().min(1),
  message: z.string().min(1),
  evidence: EvidenceSchema,
});
export type Occurrence = z.infer<typeof OccurrenceSchema>;

export const AxeImpactSchema = z.enum(['minor', 'moderate', 'serious', 'critical']);

/** Nó original do axe, preservado com a categoria em que o axe o colocou. */
export const SubResultNodeSchema = z.strictObject({
  category: z.enum(['violation', 'incomplete']),
  target: z.array(z.string()),
  htmlSnippet: z.string().max(HTML_SNIPPET_MAX),
  htmlTruncated: z.boolean(),
  summary: z.string().max(600).nullable(),
  occurrenceId: z.string().min(1).nullable(),
});

/**
 * Resultado original de uma sub-regra de uma unidade agregadora (axe). Uma
 * mesma regra pode ter nós em `violations` e em `incomplete`: ambos são mantidos.
 */
export const SubResultSchema = z.strictObject({
  ruleId: z.string().min(1),
  impact: AxeImpactSchema.nullable(),
  /** Tags originais do axe, inclusive AAA e obsoletas. */
  tags: z.array(z.string()),
  /** Critérios reportados no escopo do M1 (A/AA da WCAG 2.2). */
  wcag: z.array(WcagRefSchema),
  status: AssertionStatusSchema,
  counts: z.strictObject({
    violations: z.number().int().nonnegative(),
    incomplete: z.number().int().nonnegative(),
    passes: z.number().int().nonnegative(),
  }),
  /** Nós de violations e incomplete (limitados; ver `nodesOmitted`). */
  nodes: z.array(SubResultNodeSchema),
  nodesOmitted: z.number().int().nonnegative(),
  error: z.string().min(1).nullable(),
});
export type SubResult = z.infer<typeof SubResultSchema>;

const resultBase = {
  unitId: z.string().min(1),
  checkId: CheckIdSchema,
  pageId: PageIdSchema,
  stateId: StateIdSchema,
  viewportId: ViewportIdSchema,
  /** Explicação legível do status, em português. */
  reason: z.string().min(1),
  /** Evidências do que foi observado na unidade (inclusive quando aprovado). */
  evidence: z.array(EvidenceSchema),
  occurrences: z.array(OccurrenceSchema),
  durationMs: z.number().int().nonnegative().nullable(),
};

export const AssertionResultSchema = z
  .strictObject({
    kind: z.literal('assertion'),
    status: AssertionStatusSchema,
    completeness: CompletenessSchema,
    ...resultBase,
    subResults: z.array(SubResultSchema).optional(),
  })
  .superRefine((r, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (r.status === 'failed' && r.occurrences.length === 0) {
      issue('occurrences', 'status failed exige ao menos uma ocorrência');
    }
    if (
      (r.status === 'passed' || r.status === 'not-applicable' || r.status === 'not-verified') &&
      r.occurrences.length > 0
    ) {
      issue('occurrences', `status ${r.status} não pode ter ocorrências`);
    }
    if ((r.status === 'passed' || r.status === 'not-applicable') && r.completeness !== 'complete') {
      issue('completeness', `status ${r.status} exige completeness complete`);
    }
    if (r.completeness === 'not-executed' && r.status !== 'not-verified') {
      issue('completeness', 'unidade não executada deve ser not-verified');
    }
    if (r.status === 'not-verified' && r.completeness === 'complete') {
      issue('completeness', 'not-verified não pode ser complete');
    }
    const ids = r.subResults?.map((s) => s.ruleId) ?? [];
    if (new Set(ids).size !== ids.length) issue('subResults', 'ruleId repetido em subResults');
  });

/**
 * Unidades informativas preservam exclusivamente observed/not-observed/not-verified,
 * sem completude: não entram em cobertura.
 */
export const InformationalResultSchema = z
  .strictObject({
    kind: z.literal('informational'),
    status: InformationalStatusSchema,
    ...resultBase,
  })
  .superRefine((r, ctx) => {
    if (r.status === 'observed' && r.occurrences.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['occurrences'],
        message: 'status observed exige ao menos uma ocorrência',
      });
    }
    if (r.status !== 'observed' && r.occurrences.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['occurrences'],
        message: `status ${r.status} não pode ter ocorrências`,
      });
    }
  });

/** Resultado por unidade, discriminado por `kind`: estados inválidos são rejeitados. */
export const UnitResultSchema = z.discriminatedUnion('kind', [
  AssertionResultSchema,
  InformationalResultSchema,
]);

export type AssertionResult = z.infer<typeof AssertionResultSchema>;
export type InformationalResult = z.infer<typeof InformationalResultSchema>;
export type UnitResult = z.infer<typeof UnitResultSchema>;

/**
 * Achado agrupado (deduplicação de apresentação): ocorrências de regras
 * diferentes com a mesma causa demonstrada, no mesmo elemento, página, estado e
 * viewport. Não altera resultados nem cobertura.
 */
export const GroupedFindingSchema = z.strictObject({
  groupId: z.string().min(1),
  cause: z.string().min(1),
  summary: z.string().min(1),
  pageId: PageIdSchema,
  stateId: StateIdSchema,
  viewportId: ViewportIdSchema,
  selector: z.string().min(1),
  members: z
    .array(
      z.strictObject({
        checkId: CheckIdSchema,
        unitId: z.string().min(1),
        occurrenceId: z.string().min(1),
      }),
    )
    .min(2),
});
export type GroupedFinding = z.infer<typeof GroupedFindingSchema>;
