import type { CheckDefinition } from '@validador/core';
import { axeBestPracticeCheck } from './axe/axe-best-practice.js';
import { axeWcagCheck } from './axe/axe-wcag.js';
import { pageLanguageCheck } from './content/page-language.js';

export {
  AXE_BEST_PRACTICE_RULES,
  AXE_CORE_VERSION,
  AXE_EXCLUDED_RULES,
  AXE_WCAG_RULES,
  axeOutcome,
  axeRuleCriteria,
  axeWcagCriteria,
} from './axe/run-axe.js';
export {
  analyzeLanguageTag,
  isWellFormedLanguageTag,
  parseLanguageTag,
  VERDICT_CATEGORY,
} from './content/language-tag.js';
export type {
  LanguageTagAnalysis,
  LanguageTagCategory,
  LanguageTagVerdict,
  ParsedLanguageTag,
} from './content/language-tag.js';
export { axeBestPracticeCheck, axeWcagCheck, pageLanguageCheck };

/**
 * Catálogo de produção — entrega 1 do M1 (catálogo v3 aprovado): axe-core no
 * estado loaded e a regra de idioma do M0. As demais regras aprovadas entram nas
 * próximas entregas.
 */
export const productionChecks: readonly CheckDefinition[] = [
  axeWcagCheck,
  axeBestPracticeCheck,
  pageLanguageCheck,
];
