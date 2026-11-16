import { z } from 'zod';
import { CheckIdSchema } from './check-meta.js';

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

export const PageIdSchema = z.string().regex(/^p\d+$/, 'pageId deve ter o formato p1, p2…');
export const StateIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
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
});
export type Evidence = z.infer<typeof EvidenceSchema>;

/** Ocorrência: elemento ou condição concreta detectada dentro de uma unidade. */
export const OccurrenceSchema = z.strictObject({
  occurrenceId: z.string().min(1),
  unitId: z.string().min(1),
  message: z.string().min(1),
  evidence: EvidenceSchema,
});
export type Occurrence = z.infer<typeof OccurrenceSchema>;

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

/** Status que exigem ao menos uma ocorrência e status que proíbem ocorrências. */
const STATUS_REQUIRES_OCCURRENCE = new Set(['failed', 'needs-review', 'observed']);

function occurrenceRule(
  result: { status: string; occurrences: unknown[] },
  ctx: z.RefinementCtx,
): void {
  const requires = STATUS_REQUIRES_OCCURRENCE.has(result.status);
  if (requires && result.occurrences.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['occurrences'],
      message: `status ${result.status} exige ao menos uma ocorrência`,
    });
  }
  if (!requires && result.occurrences.length > 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['occurrences'],
      message: `status ${result.status} não pode ter ocorrências`,
    });
  }
}

export const AssertionResultSchema = z
  .strictObject({ kind: z.literal('assertion'), status: AssertionStatusSchema, ...resultBase })
  .superRefine(occurrenceRule);

export const InformationalResultSchema = z
  .strictObject({
    kind: z.literal('informational'),
    status: InformationalStatusSchema,
    ...resultBase,
  })
  .superRefine(occurrenceRule);

/** Resultado por unidade, discriminado por `kind`: estados inválidos são rejeitados. */
export const UnitResultSchema = z.discriminatedUnion('kind', [
  AssertionResultSchema,
  InformationalResultSchema,
]);

export type AssertionResult = z.infer<typeof AssertionResultSchema>;
export type InformationalResult = z.infer<typeof InformationalResultSchema>;
export type UnitResult = z.infer<typeof UnitResultSchema>;

/**
 * Achado agrupado: reúne ocorrências da mesma causa (mesma regra, componente
 * e condição). A agregação é implementada em marco posterior; no M0 a lista
 * fica vazia, mas o formato é validado.
 */
export const GroupedFindingSchema = z.strictObject({
  groupId: z.string().min(1),
  checkId: CheckIdSchema,
  kind: z.enum(['assertion', 'informational']),
  status: z.enum(['failed', 'needs-review', 'observed']),
  summary: z.string().min(1),
  occurrenceIds: z.array(z.string().min(1)).min(1),
  unitIds: z.array(z.string().min(1)).min(1),
});
export type GroupedFinding = z.infer<typeof GroupedFindingSchema>;
