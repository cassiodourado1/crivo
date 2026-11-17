import { z } from 'zod';

/**
 * Contrato do desempenho.json (M5). Módulo independente: não altera o findings.json, a
 * cobertura nem os resultados de acessibilidade. Core Web Vitals não são requisitos WCAG.
 */
export const DESEMPENHO_SCHEMA_VERSION = 'desempenho-0.1.0';

const ms = z.number().nonnegative();

/** Métricas de uma medição de laboratório local. */
export const LabMetricsSchema = z.strictObject({
  lcpMs: ms.nullable(),
  cls: z.number().nonnegative(),
  fcpMs: ms.nullable(),
  ttfbMs: ms.nullable(),
  transferBytes: z.number().int().nonnegative(),
  /** Elemento do LCP (texto: seletor e tag), quando identificado. */
  lcpElement: z.string().max(300).nullable(),
  /** Origens dos deslocamentos de layout da maior janela de sessão (seletores, texto). */
  shiftSources: z.array(z.strictObject({ selector: z.string().max(300), value: z.number() })),
});
export type LabMetrics = z.infer<typeof LabMetricsSchema>;

export const LabRunSchema = z.discriminatedUnion('status', [
  z.strictObject({
    run: z.number().int().positive(),
    status: z.literal('measured'),
    metrics: LabMetricsSchema,
  }),
  z.strictObject({
    run: z.number().int().positive(),
    status: z.literal('not-verified'),
    reason: z.string().min(1),
  }),
]);

const Spread = z.strictObject({ min: z.number(), max: z.number(), median: z.number() });

export const LabViewportSchema = z.strictObject({
  viewportId: z.string().min(1),
  conditions: z.string().min(1),
  runs: z.array(LabRunSchema).min(1),
  /** Mediana e variação das medições bem-sucedidas (null se nenhuma foi medida). */
  summary: z
    .strictObject({
      measuredRuns: z.number().int().positive(),
      lcpMs: Spread.nullable(),
      cls: Spread,
      fcpMs: Spread.nullable(),
      ttfbMs: Spread.nullable(),
      transferBytes: Spread,
    })
    .nullable(),
  inp: z.strictObject({ status: z.literal('not-verified'), reason: z.string().min(1) }),
});

const FieldMetric = z.strictObject({
  p75: z.number().nonnegative(),
  unit: z.enum(['ms', 'score']),
  category: z.string().min(1),
});

export const FieldDataSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('observed'),
    source: z.literal('crux-via-pagespeed'),
    /** URL (dados da página) ou origin (dados agregados da origem, quando a página não tem). */
    scope: z.enum(['url', 'origin']),
    metrics: z.strictObject({
      lcp: FieldMetric.nullable(),
      inp: FieldMetric.nullable(),
      cls: FieldMetric.nullable(),
    }),
  }),
  z.strictObject({ status: z.literal('not-verified'), reason: z.string().min(1) }),
  z.strictObject({ status: z.literal('not-requested'), reason: z.string().min(1) }),
]);

export const PageSpeedSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('measured'),
    strategy: z.enum(['mobile', 'desktop']),
    lighthouseVersion: z.string().min(1),
    runs: z.number().int().positive(),
    failedRuns: z.array(z.string().min(1)),
    lcpMs: Spread.nullable(),
    cls: Spread.nullable(),
    tbtMs: Spread.nullable(),
  }),
  z.strictObject({
    status: z.literal('not-verified'),
    strategy: z.enum(['mobile', 'desktop']),
    reason: z.string().min(1),
  }),
  z.strictObject({ status: z.literal('not-requested'), reason: z.string().min(1) }),
]);

export const DesempenhoPageSchema = z.strictObject({
  pageId: z.string().min(1),
  url: z.url(),
  lab: z.array(LabViewportSchema),
  pagespeed: z.array(PageSpeedSchema),
  field: FieldDataSchema,
});

export const ObservationSchema = z.strictObject({
  kind: z.literal('coocorrencia'),
  text: z.string().min(1),
  pageId: z.string().min(1),
  selector: z.string().min(1),
  issueId: z.string().min(1),
});

export const DesempenhoRunSchema = z.strictObject({
  schemaVersion: z.literal(DESEMPENHO_SCHEMA_VERSION),
  runId: z.uuid(),
  createdAt: z.iso.datetime({ offset: true }),
  target: z.strictObject({ origin: z.url(), urls: z.array(z.url()).min(1) }),
  environment: z.strictObject({
    tool: z.strictObject({ name: z.string().min(1), version: z.string().min(1) }),
    node: z.string().min(1),
    browser: z.string().min(1),
    runsPerViewport: z.number().int().min(1).max(5),
  }),
  pages: z.array(DesempenhoPageSchema).min(1),
  observations: z.array(ObservationSchema),
  limitations: z.array(z.string().min(1)),
});
export type DesempenhoRun = z.infer<typeof DesempenhoRunSchema>;
export type DesempenhoPage = z.infer<typeof DesempenhoPageSchema>;
export type FieldData = z.infer<typeof FieldDataSchema>;
export type PageSpeedResult = z.infer<typeof PageSpeedSchema>;
export type LabViewport = z.infer<typeof LabViewportSchema>;
export type Observation = z.infer<typeof ObservationSchema>;

export function parseDesempenho(data: unknown): DesempenhoRun {
  return DesempenhoRunSchema.parse(data);
}

/** Mediana, mínimo e máximo de uma lista não vazia. */
export function spread(values: readonly number[]): z.infer<typeof Spread> {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? (sorted[mid] as number)
      : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  return { min: sorted[0] as number, max: sorted[sorted.length - 1] as number, median };
}
