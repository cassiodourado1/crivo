import { withNbr } from './nbr.js';
import { reflowCheck } from './layout/reflow.js';
import { textResizeCheck } from './layout/text-resize.js';
import { textSpacingCheck } from './layout/text-spacing.js';
import { orientationCheck } from './layout/orientation.js';
import { nontextContrastCheck } from './layout/nontext-contrast.js';
import { forcedColorsCheck } from './layout/forced-colors.js';
import { reducedMotionCheck } from './layout/reduced-motion.js';
import { targetSizeCheck } from './pointer/target-size.js';
import { dragAlternativeCheck } from './pointer/drag-alternative.js';
import { hoverFocusCheck } from './pointer/hover-focus.js';
import { statusMessagesCheck } from './dynamic/status-messages.js';
import { movingContentCheck } from './dynamic/moving-content.js';
import { timeLimitsCheck } from './dynamic/time-limits.js';
import { colorOnlyCheck } from './dynamic/color-only.js';
import { overlayDetectionCheck, librasPresenceCheck } from './brasil/overlay-detection.js';
import type { CheckDefinition } from '@validador/core';
import { axeBestPracticeCheck } from './axe/axe-best-practice.js';
import { axeWcagCheck } from './axe/axe-wcag.js';
import { headingStructureCheck } from './content/heading-structure.js';
import { imageAlternativeCheck } from './content/image-alternative.js';
import { landmarksCheck } from './content/landmarks.js';
import { linkAccessibleNameCheck } from './content/link-accessible-name.js';
import { linkPurposeCheck } from './content/link-purpose.js';
import { newWindowCheck } from './content/new-window.js';
import { pageLanguageCheck } from './content/page-language.js';
import { pageTitleCheck } from './content/page-title.js';
import { zoomCheck } from './content/zoom.js';
import { formAccessibleNameCheck } from './form/accessible-name.js';
import { formAutocompleteCheck } from './form/autocomplete.js';
import { formCaptchaCheck } from './form/captcha.js';
import { formErrorsCheck } from './form/errors.js';
import { formPastePasswordCheck } from './form/paste-password.js';
import { formRequiredCheck } from './form/required.js';
import { focusNotObscuredCheck } from './keyboard/focus-not-obscured.js';
import { focusOrderCheck } from './keyboard/focus-order.js';
import { focusVisibleCheck } from './keyboard/focus-visible.js';
import { keyboardMenuCheck } from './keyboard/menu.js';
import { keyboardModalCheck } from './keyboard/modal.js';
import { skipLinkCheck } from './keyboard/skip-link.js';
import { traversalCheck } from './keyboard/traversal.js';
import { autoplayAudioCheck } from './media/autoplay-audio.js';
import { captionsCheck } from './media/captions.js';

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
export {
  GENERIC_IMAGE_NAMES,
  GENERIC_LINK_TEXTS,
  looksLikeFileName,
  normalizeName,
} from './content/shared.js';
export { NEW_WINDOW_WARNINGS } from './content/new-window.js';
export {
  formAccessibleNameCheck,
  formAutocompleteCheck,
  formCaptchaCheck,
  formErrorsCheck,
  formPastePasswordCheck,
  formRequiredCheck,
  focusNotObscuredCheck,
  focusOrderCheck,
  focusVisibleCheck,
  keyboardMenuCheck,
  keyboardModalCheck,
  skipLinkCheck,
  traversalCheck,
  axeBestPracticeCheck,
  axeWcagCheck,
  autoplayAudioCheck,
  captionsCheck,
  headingStructureCheck,
  imageAlternativeCheck,
  landmarksCheck,
  linkAccessibleNameCheck,
  linkPurposeCheck,
  newWindowCheck,
  pageLanguageCheck,
  pageTitleCheck,
  zoomCheck,
};

/** Catálogo de produção do M1 (catálogo v3 aprovado). content-image-of-text está adiada. */
const productionList: readonly CheckDefinition[] = [
  axeWcagCheck,
  axeBestPracticeCheck,
  pageTitleCheck,
  pageLanguageCheck,
  linkAccessibleNameCheck,
  linkPurposeCheck,
  headingStructureCheck,
  landmarksCheck,
  imageAlternativeCheck,
  zoomCheck,
  captionsCheck,
  autoplayAudioCheck,
  newWindowCheck,
  // M2, entrega 1 (catálogo M2 v2): teclado, foco, menus e diálogos.
  traversalCheck,
  focusVisibleCheck,
  focusNotObscuredCheck,
  skipLinkCheck,
  focusOrderCheck,
  keyboardMenuCheck,
  keyboardModalCheck,
  // M2, entrega 2 (catálogo M2 v2): formulários e validação segura.
  formAccessibleNameCheck,
  formAutocompleteCheck,
  formErrorsCheck,
  formRequiredCheck,
  formPastePasswordCheck,
  formCaptchaCheck,
  // M2, entrega 3: adaptação visual e ponteiro.
  reflowCheck,
  textResizeCheck,
  textSpacingCheck,
  orientationCheck,
  nontextContrastCheck,
  forcedColorsCheck,
  reducedMotionCheck,
  targetSizeCheck,
  dragAlternativeCheck,
  hoverFocusCheck,
  // M3 (catálogo M3 v1 aprovado): conteúdo dinâmico (revisão humana) e informativas brasileiras.
  statusMessagesCheck,
  movingContentCheck,
  timeLimitsCheck,
  colorOnlyCheck,
  overlayDetectionCheck,
  librasPresenceCheck,
];

/**
 * Catálogo de produção com os itens da ABNT NBR 17225 aplicados (ver nbr.ts).
 */
export const productionChecks: readonly CheckDefinition[] = productionList.map((c) => withNbr(c));

export {
  reflowCheck,
  textResizeCheck,
  textSpacingCheck,
  orientationCheck,
  nontextContrastCheck,
  forcedColorsCheck,
  reducedMotionCheck,
  targetSizeCheck,
  dragAlternativeCheck,
  hoverFocusCheck,
  statusMessagesCheck,
  movingContentCheck,
  timeLimitsCheck,
  colorOnlyCheck,
  overlayDetectionCheck,
  librasPresenceCheck,
};
export { parseRefreshDelay } from './dynamic/time-limits.js';
export { STATE_CLASS } from './dynamic/color-only.js';
export {
  hostMatches,
  LIBRAS_SIGNATURES,
  OVERLAY_SIGNATURES,
  SIGNATURES_VERSION,
} from './brasil/signatures.js';
export { NBR_LIMITES, NBR_POR_REGRA, NBR_SEM_ITEM, withNbr } from './nbr.js';
