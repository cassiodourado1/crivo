import type { CheckDefinition } from '@validador/core';
import { pageLanguageCheck } from './content/page-language.js';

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
export { pageLanguageCheck } from './content/page-language.js';

/** Catálogo de produção: somente regras aprovadas para o marco atual. */
export const productionChecks: readonly CheckDefinition[] = [pageLanguageCheck];
