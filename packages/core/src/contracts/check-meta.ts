import { z } from 'zod';
import { NBR17225_ITEMS } from './nbr17225-table.js';
import { lookupWcagCriterion } from './wcag.js';

/** Identificador estável de regra: minúsculas, números e hífens (ex.: `content-page-language`). */
export const CheckIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'checkId deve usar minúsculas, números e hífens');

export const CheckKindSchema = z.enum(['assertion', 'informational']);
export type CheckKind = z.infer<typeof CheckKindSchema>;

/** Apenas regras avaliativas possuem nível de automação. */
export const AutomationLevelSchema = z.enum(['conclusive-capable', 'human-review-required']);
export type AutomationLevel = z.infer<typeof AutomationLevelSchema>;

/** Classificação normativa: só `wcag` entra na cobertura WCAG. */
export const NormativeSchema = z.enum(['wcag', 'best-practice']);
export type Normative = z.infer<typeof NormativeSchema>;

/** Famílias previstas no catálogo (prefixos dos IDs). */
export const CheckFamilySchema = z.enum([
  'axe',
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

export const WcagLevelSchema = z.enum(['A', 'AA', 'AAA']);
export const SeveritySchema = z.enum(['critical', 'serious', 'moderate', 'minor']);
export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);

/**
 * Referência a critério da WCAG 2.2 com o nível do texto oficial. O par
 * critério/nível é conferido contra a tabela gerada do texto oficial.
 */
export const WcagRefSchema = z
  .strictObject({
    criterion: z
      .string()
      .regex(/^[1-4]\.\d{1,2}\.\d{1,2}$/, 'critério WCAG deve ter o formato 3.1.1'),
    level: WcagLevelSchema,
  })
  .superRefine((ref, ctx) => {
    const found = lookupWcagCriterion(ref.criterion);
    if (!found) {
      ctx.addIssue({
        code: 'custom',
        path: ['criterion'],
        message: `critério inexistente na WCAG 2.2: ${ref.criterion}`,
      });
    } else if (found.level !== ref.level) {
      ctx.addIssue({
        code: 'custom',
        path: ['level'],
        message: `nível divergente para ${ref.criterion}: ${ref.level} (WCAG 2.2: ${found.level})`,
      });
    }
  });
export type WcagRef = z.infer<typeof WcagRefSchema>;

/** Item da ABNT NBR 17225:2025 (seção 5), conferido na tabela extraída do texto oficial. */
export const NbrItemIdSchema = z.enum(
  NBR17225_ITEMS.map((i) => i.id) as [string, ...string[]],
  'item inexistente na ABNT NBR 17225:2025',
);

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
  /**
   * Itens da ABNT NBR 17225:2025 relacionados à regra (tabela conferida no texto oficial). Como em
   * `wcag`, citar um item não significa que a regra verifica o item por inteiro.
   */
  nbr: z
    .array(NbrItemIdSchema)
    .refine((ids) => new Set(ids).size === ids.length, 'itens da NBR repetidos'),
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
    normative: NormativeSchema,
    wcag: z.array(WcagRefSchema),
    severity: SeveritySchema,
    automationLevel: AutomationLevelSchema,
    /** Unidade agregadora (ex.: axe): resultados por sub-regra em `subResults`. */
    aggregator: z.boolean(),
  })
  .superRefine((meta, ctx) => {
    if (meta.normative === 'best-practice' && meta.wcag.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['wcag'],
        message: 'regras de boa prática não podem citar critério WCAG',
      });
    }
    if (meta.normative === 'wcag' && meta.wcag.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['wcag'],
        message: 'regra normativa WCAG precisa citar ao menos um critério',
      });
    }
    const criteria = meta.wcag.map((w) => w.criterion);
    if (new Set(criteria).size !== criteria.length) {
      ctx.addIssue({ code: 'custom', path: ['wcag'], message: 'critério WCAG repetido' });
    }
  });

/**
 * Regras informativas descrevem presença/ausência de algo. São sempre
 * `best-practice`, sem critério WCAG, severidade nem nível de automação — uma
 * observação nunca pode ser lida como aprovação ou violação.
 */
export const InformationalCheckMetaSchema = z.strictObject({
  ...checkMetaBase,
  kind: z.literal('informational'),
  normative: z.literal('best-practice'),
  wcag: z.tuple([]),
});

export const CheckMetaSchema = z.discriminatedUnion('kind', [
  AssertionCheckMetaSchema,
  InformationalCheckMetaSchema,
]);

export type AssertionCheckMeta = z.infer<typeof AssertionCheckMetaSchema>;
export type InformationalCheckMeta = z.infer<typeof InformationalCheckMetaSchema>;
export type CheckMeta = z.infer<typeof CheckMetaSchema>;
