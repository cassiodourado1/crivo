import { WCAG22_CRITERIA, WCAG22_REMOVED, type WcagLevel } from './wcag22-table.js';

export { WCAG22_SOURCE, type WcagLevel } from './wcag22-table.js';

const BY_CRITERION = new Map(WCAG22_CRITERIA.map(([c, level, title]) => [c, { level, title }]));
const REMOVED = new Map(WCAG22_REMOVED.map(([c, title]) => [c, title]));

export interface WcagLookup {
  criterion: string;
  level: WcagLevel;
  title: string;
}

/** Critério da WCAG 2.2 com nível, ou undefined se não existir (ou tiver sido removido). */
export function lookupWcagCriterion(criterion: string): WcagLookup | undefined {
  const hit = BY_CRITERION.get(criterion);
  return hit ? { criterion, ...hit } : undefined;
}

export function isRemovedWcagCriterion(criterion: string): boolean {
  return REMOVED.has(criterion);
}

const LEVEL_ORDER: Record<WcagLevel, number> = { A: 1, AA: 2, AAA: 3 };

export function highestWcagLevel(levels: readonly WcagLevel[]): WcagLevel | undefined {
  return [...levels].sort((a, b) => LEVEL_ORDER[b] - LEVEL_ORDER[a])[0];
}

/**
 * Converte uma tag de critério do axe-core (`wcagNNN`) em número de critério.
 * Princípio e diretriz têm um dígito; o restante é o critério
 * (ex.: `wcag111` → 1.1.1, `wcag1411` → 1.4.11). Devolve undefined para tags
 * de nível (`wcag2a`, `wcag21aa`…) e outras.
 */
export function criterionFromAxeTag(tag: string): string | undefined {
  const m = /^wcag(\d)(\d)(\d{1,2})$/.exec(tag);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : undefined;
}
