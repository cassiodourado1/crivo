import { AxeBuilder } from '@axe-core/playwright';
import axe from 'axe-core';
import {
  criterionFromAxeTag,
  describeElementInPage,
  lookupWcagCriterion,
  truncateText,
  type AssertionOutcome,
  type CheckContext,
  type OccurrenceInput,
  type SubResult,
  type WcagRef,
} from '@validador/core';

export const AXE_CORE_VERSION: string = axe.version;
export const AXE_ENGINE = { name: 'axe-core', version: AXE_CORE_VERSION } as const;

/** Tags de nível A/AA existentes no axe-core 4.14.1 (não há `wcag22a`). */
export const AXE_WCAG_LEVEL_TAGS = [
  'wcag2a',
  'wcag21a',
  'wcag2aa',
  'wcag21aa',
  'wcag22aa',
] as const;

const isExcludedByStatus = (tags: readonly string[]) =>
  tags.includes('deprecated') || tags.includes('experimental');

const ALL_RULES = axe.getRules();
const isWcagRule = (tags: readonly string[]) =>
  tags.some((t) => (AXE_WCAG_LEVEL_TAGS as readonly string[]).includes(t));

/** 64 regras WCAG A/AA selecionadas (catálogo M1 v3, seção 4.2). */
export const AXE_WCAG_RULES: readonly string[] = ALL_RULES.filter(
  (r) => isWcagRule(r.tags) && !isExcludedByStatus(r.tags),
)
  .map((r) => r.ruleId)
  .sort();

/** 27 regras de boa prática selecionadas. */
export const AXE_BEST_PRACTICE_RULES: readonly string[] = ALL_RULES.filter(
  (r) => r.tags.includes('best-practice') && !isWcagRule(r.tags) && !isExcludedByStatus(r.tags),
)
  .map((r) => r.ruleId)
  .sort();

/** Demais regras do pacote: AAA-only, obsoletas, deprecated e experimental. */
export const AXE_EXCLUDED_RULES: readonly string[] = ALL_RULES.map((r) => r.ruleId)
  .filter((id) => !AXE_WCAG_RULES.includes(id) && !AXE_BEST_PRACTICE_RULES.includes(id))
  .sort();

const TAGS_BY_RULE = new Map(ALL_RULES.map((r) => [r.ruleId, r.tags]));

/**
 * Critérios A/AA reportados para uma regra. Critérios AAA (ex.: 2.1.3 em
 * scrollable-region-focusable) e removidos (4.1.1) ficam só nas tags originais.
 */
export function axeRuleCriteria(ruleId: string): WcagRef[] {
  const refs: WcagRef[] = [];
  for (const tag of TAGS_BY_RULE.get(ruleId) ?? []) {
    const criterion = criterionFromAxeTag(tag);
    const found = criterion ? lookupWcagCriterion(criterion) : undefined;
    if (found && found.level !== 'AAA' && !refs.some((r) => r.criterion === found.criterion)) {
      refs.push({ criterion: found.criterion, level: found.level });
    }
  }
  return refs;
}

/** União dos critérios das regras WCAG selecionadas (metadados de axe-wcag). */
export function axeWcagCriteria(): WcagRef[] {
  const map = new Map<string, WcagRef>();
  for (const id of AXE_WCAG_RULES)
    for (const ref of axeRuleCriteria(id)) map.set(ref.criterion, ref);
  return [...map.values()].sort((a, b) =>
    a.criterion.localeCompare(b.criterion, 'en', { numeric: true }),
  );
}

/** Máximo de nós guardados por regra e unidade (os demais são contados em nodesOmitted). */
export const MAX_NODES_PER_RULE = 25;

interface AxeNode {
  target: unknown[];
  html: string;
  failureSummary?: string;
  impact?: string | null;
}
interface AxeRuleResult {
  id: string;
  impact?: string | null;
  tags: string[];
  nodes: AxeNode[];
}
interface AxeRawResults {
  violations: AxeRuleResult[];
  incomplete: AxeRuleResult[];
  passes: AxeRuleResult[];
  inapplicable: AxeRuleResult[];
}

export interface CanonicalNode {
  axeTarget: string[];
  /** Seletor canônico do validador (mesmo algoritmo das regras próprias), ou null. */
  selector: string | null;
  html: string;
  summary: string | null;
}

export interface AxeRunData {
  /** Erro da execução inteira (todas as regras ficam not-verified). */
  error: string | null;
  violations: Map<string, { impact: string | null; nodes: CanonicalNode[] }>;
  incomplete: Map<string, { impact: string | null; nodes: CanonicalNode[] }>;
  passes: Map<string, number>;
  inapplicable: Set<string>;
}

const flatTarget = (target: unknown[]): string[] =>
  target.map((t) => (Array.isArray(t) ? t.join(' >>> ') : String(t)));

/** Uma execução do axe por unidade (página × estado × viewport), compartilhada pelo memo. */
export function runAxeOnce(ctx: CheckContext): Promise<AxeRunData> {
  return ctx.memo('axe-core', async () => {
    try {
      const raw = (await new AxeBuilder({ page: ctx.page })
        .withRules([...AXE_WCAG_RULES, ...AXE_BEST_PRACTICE_RULES])
        .analyze()) as unknown as AxeRawResults;
      const canonical = async (node: AxeNode): Promise<CanonicalNode> => {
        const axeTarget = flatTarget(node.target);
        let selector: string | null = null;
        // Só alvos simples do documento principal (sem frame/shadow) recebem seletor canônico.
        if (node.target.length === 1 && typeof node.target[0] === 'string') {
          selector = await ctx.page
            .locator(node.target[0])
            .first()
            .evaluate(describeElementInPage)
            .then((info) => info.selector)
            .catch(() => null);
        }
        return {
          axeTarget,
          selector,
          html: node.html,
          summary: node.failureSummary ? truncateText(node.failureSummary, 600).text : null,
        };
      };
      const collect = async (list: AxeRuleResult[]) => {
        const map = new Map<string, { impact: string | null; nodes: CanonicalNode[] }>();
        for (const rule of list) {
          const nodes: CanonicalNode[] = [];
          for (const n of rule.nodes) nodes.push(await canonical(n));
          map.set(rule.id, { impact: rule.impact ?? null, nodes });
        }
        return map;
      };
      return {
        error: null,
        violations: await collect(raw.violations),
        incomplete: await collect(raw.incomplete),
        passes: new Map(raw.passes.map((r) => [r.id, r.nodes.length])),
        inapplicable: new Set(raw.inapplicable.map((r) => r.id)),
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message.split('\n')[0] : String(error);
      return {
        error: truncateText(msg ?? 'erro', 300).text,
        violations: new Map(),
        incomplete: new Map(),
        passes: new Map(),
        inapplicable: new Set(),
      };
    }
  });
}

const IMPACTS = new Set(['minor', 'moderate', 'serious', 'critical']);
const impactOf = (v: string | null | undefined): SubResult['impact'] =>
  v && IMPACTS.has(v) ? (v as SubResult['impact']) : null;

/**
 * Converte a execução do axe no resultado de uma unidade agregadora para o
 * conjunto de regras informado (catálogo M1 v3, seção 3.1).
 */
export function axeOutcome(
  data: AxeRunData,
  rules: readonly string[],
  label: string,
  unitId: string,
): AssertionOutcome {
  const subResults: SubResult[] = [];
  const occurrences: OccurrenceInput[] = [];
  const ruleRef = (ruleId: string) => ({
    engine: 'axe-core' as const,
    ruleId,
    version: AXE_CORE_VERSION,
  });

  for (const ruleId of rules) {
    const violation = data.violations.get(ruleId);
    const incomplete = data.incomplete.get(ruleId);
    const passes = data.passes.get(ruleId) ?? 0;
    const inapplicable = data.inapplicable.has(ruleId);
    const missing = !violation && !incomplete && !data.passes.has(ruleId) && !inapplicable;
    let status: SubResult['status'];
    if (violation) status = 'failed';
    else if (incomplete) status = 'needs-review';
    else if (data.error || missing) status = 'not-verified';
    else if (passes > 0) status = 'passed';
    else status = 'not-applicable';

    const nodes: SubResult['nodes'] = [];
    let omitted = 0;
    const addNodes = (category: 'violation' | 'incomplete', list: CanonicalNode[]) => {
      for (const node of list) {
        if (nodes.length >= MAX_NODES_PER_RULE) {
          omitted += 1;
          continue;
        }
        const html = truncateText(node.html);
        const message =
          category === 'violation'
            ? `axe-core ${ruleId}: violação.`
            : `axe-core ${ruleId}: resultado inconclusivo (incomplete), exige revisão.`;
        occurrences.push({
          cause: category === 'violation' ? `axe:${ruleId}` : `axe:${ruleId}:incomplete`,
          message: node.summary ? `${message} ${node.summary}` : message,
          evidence: {
            selector: node.selector ?? node.axeTarget.join(' , '),
            html: node.html,
            reproductionStep: `Executar axe-core ${AXE_CORE_VERSION} com a regra ${ruleId} e localizar o alvo ${truncateText(node.axeTarget.join(' , '), 200).text}.`,
            ruleRef: ruleRef(ruleId),
          },
        });
        // Mesmo formato de ID que o motor atribui às ocorrências (unitId#n).
        const occurrenceId = `${unitId}#${occurrences.length}`;
        nodes.push({
          category,
          target: node.axeTarget,
          htmlSnippet: html.text,
          htmlTruncated: html.truncated,
          summary: node.summary,
          occurrenceId,
        });
      }
    };
    if (violation) addNodes('violation', violation.nodes);
    if (incomplete) addNodes('incomplete', incomplete.nodes);
    subResults.push({
      ruleId,
      impact: impactOf(violation?.impact ?? incomplete?.impact),
      tags: [...(TAGS_BY_RULE.get(ruleId) ?? [])],
      wcag: axeRuleCriteria(ruleId),
      status,
      counts: {
        violations: violation?.nodes.length ?? 0,
        incomplete: incomplete?.nodes.length ?? 0,
        passes,
      },
      nodes,
      nodesOmitted: omitted,
      error: data.error ?? (missing ? 'regra prevista ausente da resposta do axe' : null),
    });
  }

  const count = (s: SubResult['status']) => subResults.filter((r) => r.status === s).length;
  const failed = count('failed');
  const review = count('needs-review');
  const notVerified = count('not-verified');
  const passed = count('passed');
  // A completude considera os nós originais: uma regra com violação e também com nós
  // incomplete não pode apagar os inconclusivos (catálogo M1 v3, seção 3.4).
  const partial = subResults.some((r) => r.counts.incomplete > 0) || notVerified > 0;
  const summary = `${label}: ${failed} regra(s) com violação, ${review} inconclusiva(s), ${notVerified} não verificada(s), ${passed} aprovada(s), ${count('not-applicable')} não aplicável(is), de ${rules.length} regras.`;
  if (failed > 0) {
    return {
      status: 'failed',
      completeness: partial ? 'partial' : 'complete',
      reason: summary,
      occurrences,
      subResults,
    };
  }
  if (review > 0)
    return {
      status: 'needs-review',
      completeness: 'partial',
      reason: summary,
      occurrences,
      subResults,
    };
  if (notVerified > 0) {
    return {
      status: 'not-verified',
      completeness: 'partial',
      reason: data.error ? `${summary} Erro do axe: ${data.error}` : summary,
      subResults,
    };
  }
  if (passed > 0)
    return { status: 'passed', completeness: 'complete', reason: summary, subResults };
  return { status: 'not-applicable', completeness: 'complete', reason: summary, subResults };
}
