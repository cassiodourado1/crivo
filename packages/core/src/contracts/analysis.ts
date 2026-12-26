import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  CheckFamilySchema,
  CheckIdSchema,
  NormativeSchema,
  SeveritySchema,
  WcagRefSchema,
  type CheckFamily,
  type CheckMeta,
} from './check-meta.js';
import { PageIdSchema, StateIdSchema, ViewportIdSchema, type UnitResult } from './result.js';

/**
 * Análise do M3: reúne ocorrências da mesma causa no mesmo componente em "problemas"
 * utilizáveis, sem alterar resultados, cobertura nem o agrupamento por equivalência
 * (`groupedFindings`). É um dado derivado: sempre recalculável a partir de `results` e
 * `checks`, e o contrato exige que seja exatamente o derivado.
 */
export const ANALYSIS_VERSION = '1.1.0';
export const ANALYSIS_VERSION_V100 = '1.0.0';

export function analysisMethod(version: string): string {
  const reviewNote =
    version === ANALYSIS_VERSION
      ? ' Causas de revisão de keyboard-focus-visible (focus-visible-unstable, focus-visible-outside, focus-visible-caret e focus-visible-budget) contam como needs-review mesmo dentro de unidade failed: a unidade reprova por outra parada, e essas ocorrências são inconclusivas (1.1.0).'
      : '';
  return [
    `Análise ${version}.`,
    'Problema = ocorrências de regras avaliativas com a mesma regra, a mesma causa, o mesmo seletor (ou sem seletor) e o mesmo trecho de HTML registrado na evidência, somadas entre páginas, estados e viewports.',
    'Seletor igual não basta: elementos diferentes que compartilham seletor (ex.: "main > p:nth-of-type(2)" em páginas distintas) só são reunidos se o trecho de HTML da evidência também for idêntico; caso contrário viram problemas separados. Cada ocorrência de origem continua listada no problema.',
    'Só entram ocorrências de unidades failed ou needs-review; regras informativas nunca viram problema.',
    `Status de origem: failed se alguma ocorrência veio de unidade failed (exceto causas axe ":incomplete", que contam como needs-review); senão needs-review.${reviewNote} Uma ocorrência dentro de unidade reprovada pode ser só um indício: consulte a regra.`,
    'Prioridade (heurística, não é nota nem severidade WCAG): alta = origem failed com severidade critical/serious em regra WCAG; média = demais origens failed, ou needs-review com severidade critical; baixa = demais needs-review. Boa prática nunca passa de média.',
    'IDs estáveis: hash da regra, causa, seletor e trecho de HTML; o mesmo componente recebe o mesmo ID em outra execução se seletor e marcação não mudarem.',
    'Seletores e marcação dependem da página: o mesmo componente pode ter seletor ou atributos diferentes em páginas distintas (ou HTML truncado diferente) e não ser reunido; dois elementos idênticos em seletor e marcação são tratados como o mesmo componente.',
  ].join(' ');
}

export const ANALYSIS_METHOD = analysisMethod(ANALYSIS_VERSION);

/**
 * Causas inconclusivas por regra (1.1.0): o método da regra as classifica como revisão
 * humana, mas elas podem vir dentro de uma unidade `failed` por outra ocorrência
 * conclusiva. Herdar o status da unidade promovia essas ocorrências a falha de
 * prioridade alta. Correspondência exata por regra e causa; outras regras entram só
 * com caso reproduzido.
 */
export const REVIEW_CAUSES: Readonly<Record<string, ReadonlySet<string>>> = {
  'keyboard-focus-visible': new Set([
    'focus-visible-unstable',
    'focus-visible-outside',
    'focus-visible-caret',
    'focus-visible-budget',
  ]),
};

const count = z.number().int().nonnegative();
export const PrioritySchema = z.enum(['alta', 'media', 'baixa']);

/**
 * Causas de inventário: a regra registra que algo existe na página (campo de senha, animações,
 * controles em cores forçadas, candidatos a arrastar) para a revisão humana, sem apontar suspeita.
 * Continuam como needs-review no findings.json; na apresentação entram como checklist, não como
 * indício encontrado.
 */
export const INVENTORY_CAUSES: ReadonlySet<string> = new Set([
  'reduced-motion-inventory',
  'forced-colors-inventory',
  'form-password-field',
  'drag-candidate',
]);
export type Priority = z.infer<typeof PrioritySchema>;

export const IssueSchema = z.strictObject({
  issueId: z.string().regex(/^i-[0-9a-f]{12}$/),
  checkId: CheckIdSchema,
  family: CheckFamilySchema,
  normative: NormativeSchema,
  severity: SeveritySchema,
  wcag: z.array(WcagRefSchema),
  cause: z.string().min(1),
  selector: z.string().min(1).nullable(),
  /** Trecho de HTML (texto) da evidência que identifica o elemento junto com o seletor. */
  html: z.string().nullable(),
  /** Mensagem da primeira ocorrência (texto da regra; dados do site só como texto). */
  message: z.string().min(1),
  sourceStatus: z.enum(['failed', 'needs-review']),
  priority: PrioritySchema,
  occurrenceCount: count,
  pages: z.array(PageIdSchema).min(1),
  states: z.array(StateIdSchema).min(1),
  viewports: z.array(ViewportIdSchema).min(1),
  /** Trilha de origem: unidades e ocorrências que compõem o problema. */
  units: z.array(z.string().min(1)).min(1),
  occurrences: z.array(z.string().min(1)).min(1),
});
export type Issue = z.infer<typeof IssueSchema>;

const assertionStatusCounts = z.strictObject({
  passed: count,
  failed: count,
  'needs-review': count,
  'not-verified': count,
  'not-applicable': count,
});
const informationalStatusCounts = z.strictObject({
  observed: count,
  'not-observed': count,
  'not-verified': count,
});

export const FamilySummarySchema = z.strictObject({
  family: CheckFamilySchema,
  /** Unidades (não ocorrências) por status. */
  assertion: assertionStatusCounts,
  informational: informationalStatusCounts,
  issues: count,
});

export const AnalysisSchema = z.strictObject({
  version: z.enum([ANALYSIS_VERSION_V100, ANALYSIS_VERSION]),
  method: z.string().min(1),
  issues: z.array(IssueSchema),
  byFamily: z.array(FamilySummarySchema),
  byPriority: z.strictObject({ alta: count, media: count, baixa: count }),
  bySourceStatus: z.strictObject({ failed: count, 'needs-review': count }),
});
export type Analysis = z.infer<typeof AnalysisSchema>;

export function issueIdFor(
  checkId: string,
  cause: string,
  selector: string | null,
  html: string | null = null,
): string {
  const h = createHash('sha256')
    .update(JSON.stringify([checkId, cause, selector, html]))
    .digest('hex');
  return `i-${h.slice(0, 12)}`;
}

export function priorityFor(
  sourceStatus: Issue['sourceStatus'],
  severity: Issue['severity'],
  normative: Issue['normative'],
): Priority {
  let p: Priority;
  if (sourceStatus === 'failed')
    p = severity === 'critical' || severity === 'serious' ? 'alta' : 'media';
  else p = severity === 'critical' ? 'media' : 'baixa';
  return normative === 'best-practice' && p === 'alta' ? 'media' : p;
}

const PRIORITY_ORDER: Record<Priority, number> = { alta: 0, media: 1, baixa: 2 };
const sortedUnique = <T extends string>(xs: Iterable<T>): T[] => [...new Set(xs)].sort();

export function computeAnalysis(
  results: readonly UnitResult[],
  checks: readonly CheckMeta[],
): Analysis {
  return computeAnalysisVersion(results, checks, ANALYSIS_VERSION);
}

/** Recalcula a análise numa versão específica (leitura de findings antigos). */
export function computeAnalysisVersion(
  results: readonly UnitResult[],
  checks: readonly CheckMeta[],
  version: string,
): Analysis {
  const metas = new Map(checks.map((c) => [c.id, c]));
  type Acc = Omit<Issue, 'pages' | 'states' | 'viewports' | 'units' | 'priority'> & {
    pages: Set<string>;
    states: Set<string>;
    viewports: Set<string>;
    units: Set<string>;
  };
  const acc = new Map<string, Acc>();
  for (const r of results) {
    if (r.kind !== 'assertion' || (r.status !== 'failed' && r.status !== 'needs-review')) continue;
    const meta = metas.get(r.checkId);
    if (!meta || meta.kind !== 'assertion') continue;
    for (const o of r.occurrences) {
      const selector = o.evidence.selector ?? null;
      const html = o.evidence.htmlSnippet ?? null;
      const issueId = issueIdFor(r.checkId, o.cause, selector, html);
      const reviewCause =
        version === ANALYSIS_VERSION && (REVIEW_CAUSES[r.checkId]?.has(o.cause) ?? false);
      const occStatus =
        r.status === 'failed' && !o.cause.endsWith(':incomplete') && !reviewCause
          ? 'failed'
          : 'needs-review';
      let a = acc.get(issueId);
      if (!a) {
        a = {
          issueId,
          checkId: r.checkId,
          family: meta.family,
          normative: meta.normative,
          severity: meta.severity,
          wcag: meta.wcag,
          cause: o.cause,
          selector,
          html,
          message: o.message,
          sourceStatus: occStatus,
          occurrenceCount: 0,
          pages: new Set(),
          states: new Set(),
          viewports: new Set(),
          units: new Set(),
          occurrences: [],
        };
        acc.set(issueId, a);
      }
      if (occStatus === 'failed') a.sourceStatus = 'failed';
      a.occurrenceCount += 1;
      a.pages.add(r.pageId);
      a.states.add(r.stateId);
      a.viewports.add(r.viewportId);
      a.units.add(r.unitId);
      a.occurrences.push(o.occurrenceId);
    }
  }
  const issues: Issue[] = [...acc.values()]
    .map((a) => ({
      ...a,
      priority: priorityFor(a.sourceStatus, a.severity, a.normative),
      pages: sortedUnique(a.pages),
      states: sortedUnique(a.states) as Issue['states'],
      viewports: sortedUnique(a.viewports),
      units: sortedUnique(a.units),
      occurrences: [...a.occurrences].sort(),
    }))
    .sort(
      (x, y) =>
        PRIORITY_ORDER[x.priority] - PRIORITY_ORDER[y.priority] ||
        y.occurrenceCount - x.occurrenceCount ||
        x.issueId.localeCompare(y.issueId),
    );

  const families = new Map<CheckFamily, Analysis['byFamily'][number]>();
  const familyOf = (f: CheckFamily) => {
    let s = families.get(f);
    if (!s) {
      s = {
        family: f,
        assertion: {
          passed: 0,
          failed: 0,
          'needs-review': 0,
          'not-verified': 0,
          'not-applicable': 0,
        },
        informational: { observed: 0, 'not-observed': 0, 'not-verified': 0 },
        issues: 0,
      };
      families.set(f, s);
    }
    return s;
  };
  for (const r of results) {
    const meta = metas.get(r.checkId);
    if (!meta) continue;
    const s = familyOf(meta.family);
    if (r.kind === 'assertion') s.assertion[r.status] += 1;
    else s.informational[r.status] += 1;
  }
  for (const i of issues) familyOf(i.family).issues += 1;

  const byPriority = { alta: 0, media: 0, baixa: 0 };
  const bySourceStatus = { failed: 0, 'needs-review': 0 };
  for (const i of issues) {
    byPriority[i.priority] += 1;
    bySourceStatus[i.sourceStatus] += 1;
  }
  return {
    version: version as Analysis['version'],
    method: analysisMethod(version),
    issues,
    byFamily: [...families.values()].sort((a, b) => a.family.localeCompare(b.family)),
    byPriority,
    bySourceStatus,
  };
}
