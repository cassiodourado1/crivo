import { z } from 'zod';

/** Identificador estável de regra: minúsculas, números e hífens (ex.: `content-page-language`). */
export const CheckIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'checkId deve usar minúsculas, números e hífens');

export const CheckKindSchema = z.enum(['assertion', 'informational']);
export type CheckKind = z.infer<typeof CheckKindSchema>;

/** Apenas regras avaliativas possuem nível de automação. */
export const AutomationLevelSchema = z.enum(['conclusive-capable', 'human-review-required']);
export type AutomationLevel = z.infer<typeof AutomationLevelSchema>;

/** Famílias previstas no catálogo (prefixos dos IDs). */
export const CheckFamilySchema = z.enum([
  'content',
  'keyboard',
  'form',
  'layout',
  'pointer',
  'media',
  'dynamic',
  'brasil',
]);
export type CheckFamily = z.infer<typeof CheckFamilySchema>;

/** Nível WCAG do critério, ou `best-practice` quando não há critério normativo direto. */
export const ConformanceLevelSchema = z.enum(['A', 'AA', 'AAA', 'best-practice']);
export const SeveritySchema = z.enum(['critical', 'serious', 'moderate', 'minor']);
export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);

/** Número de critério de sucesso WCAG, ex.: `3.1.1`, `2.4.11`. */
export const WcagCriterionSchema = z
  .string()
  .regex(/^[1-4]\.\d{1,2}\.\d{1,2}$/, 'critério WCAG deve ter o formato 3.1.1');

export const ReferenceSchema = z.strictObject({
  title: z.string().min(1),
  url: z.url({ protocol: /^https$/ }),
});

export const SemverSchema = z.string().regex(/^\d+\.\d+\.\d+$/, 'versão deve seguir x.y.z');

const checkMetaBase = {
  id: CheckIdSchema,
  title: z.string().min(1),
  description: z.string().min(1),
  method: z.string().min(1),
  family: CheckFamilySchema,
  /** Itens da ABNT NBR 17225 somente quando conferidos no texto oficial; vazio caso contrário. */
  nbr: z.array(z.string().min(1)),
  confidence: ConfidenceSchema,
  references: z.array(ReferenceSchema).min(1),
  /** Descrição de quando a regra se aplica. */
  applicability: z.string().min(1),
  version: SemverSchema,
  /** O que a regra NÃO verifica e exige revisão humana. */
  manualReview: z.array(z.string().min(1)),
  /** Exceções normativas ou técnicas consideradas. */
  exceptions: z.array(z.string().min(1)),
};

export const AssertionCheckMetaSchema = z
  .strictObject({
    ...checkMetaBase,
    kind: z.literal('assertion'),
    wcag: z.array(WcagCriterionSchema),
    level: ConformanceLevelSchema,
    severity: SeveritySchema,
    automationLevel: AutomationLevelSchema,
  })
  .superRefine((meta, ctx) => {
    const isBestPractice = meta.level === 'best-practice';
    if (isBestPractice && meta.wcag.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['wcag'],
        message: 'regras de boa prática não podem citar critério WCAG',
      });
    }
    if (!isBestPractice && meta.wcag.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['wcag'],
        message: 'regra com nível WCAG precisa citar ao menos um critério',
      });
    }
  });

/**
 * Regras informativas descrevem presença/ausência de algo. Não têm nível WCAG,
 * severidade nem nível de automação, e não podem citar critérios WCAG — assim
 * não há como uma observação ser lida como aprovação ou violação.
 */
export const InformationalCheckMetaSchema = z.strictObject({
  ...checkMetaBase,
  kind: z.literal('informational'),
  wcag: z.tuple([]),
});

export const CheckMetaSchema = z.discriminatedUnion('kind', [
  AssertionCheckMetaSchema,
  InformationalCheckMetaSchema,
]);

export type AssertionCheckMeta = z.infer<typeof AssertionCheckMetaSchema>;
export type InformationalCheckMeta = z.infer<typeof InformationalCheckMetaSchema>;
export type CheckMeta = z.infer<typeof CheckMetaSchema>;
