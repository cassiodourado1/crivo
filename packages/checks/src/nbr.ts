import type { CheckDefinition } from '@validador/core';

/**
 * Correspondência das regras de produção com itens da ABNT NBR 17225:2025 (tabela conferida no
 * texto oficial, em `@validador/core`). Critério de atribuição, aplicado item a item:
 * 1. o Anexo C da norma liga o item a um critério WCAG que a regra também cita;
 * 2. o assunto do item é o que a regra efetivamente verifica (não basta o mesmo critério: 1.3.1,
 *    por exemplo, aparece em itens de cabeçalhos, listas, tabelas, regiões e formulários).
 * Citar um item não significa verificá-lo por inteiro, como já vale para `wcag`. Regra ausente
 * desta tabela não cita item da NBR; a razão fica em NBR_SEM_ITEM. Classificação sujeita a
 * revisão técnica.
 */
export const NBR_POR_REGRA: Readonly<Record<string, readonly string[]>> = {
  'content-heading-structure': ['5.3.1', '5.3.2', '5.3.3', '5.3.5'],
  'content-image-alternative': ['5.2.1', '5.2.2', '5.2.3'],
  'content-landmarks': ['5.4.1', '5.4.2', '5.4.4', '5.4.5'],
  'content-link-accessible-name': ['5.7.4', '5.13.10'],
  'content-link-purpose': ['5.7.3', '5.7.4'],
  'content-page-language': ['5.13.2'],
  'content-page-title': ['5.13.1'],
  'content-zoom': ['5.13.5'],
  'dynamic-color-only': ['5.11.1'],
  'dynamic-moving-content': ['5.15.1'],
  'dynamic-status-messages': ['5.13.8'],
  'dynamic-time-limits': ['5.16.2'],
  'form-accessible-name': ['5.9.1', '5.13.10'],
  'form-autocomplete': ['5.9.8'],
  'form-captcha': ['5.9.18'],
  'form-errors': ['5.9.9', '5.9.10'],
  'form-paste-password': ['5.9.18'],
  'form-required': ['5.9.7'],
  'keyboard-focus-not-obscured': ['5.1.3'],
  'keyboard-focus-order': ['5.1.4'],
  'keyboard-focus-visible': ['5.1.1'],
  'keyboard-menu': ['5.1.13'],
  'keyboard-modal': ['5.1.4', '5.1.6'],
  'keyboard-skip-link': ['5.7.11', '5.7.12'],
  'keyboard-traversal': ['5.1.6', '5.1.13'],
  'layout-nontext-contrast': ['5.11.4'],
  'layout-orientation': ['5.10.3'],
  'layout-reduced-motion': ['5.15.2'],
  'layout-reflow': ['5.10.4'],
  'layout-text-resize': ['5.12.7'],
  'layout-text-spacing': ['5.12.1', '5.12.2', '5.12.3', '5.12.4'],
  'media-autoplay-audio': ['5.14.7'],
  'media-captions': ['5.14.2'],
  'pointer-drag-alternative': ['5.8.13'],
  'pointer-hover-focus': ['5.1.8', '5.1.9'],
  'pointer-target-size': ['5.8.7'],
};

/** Regras de produção sem item da NBR, com a razão. */
export const NBR_SEM_ITEM: Readonly<Record<string, string>> = {
  'axe-wcag':
    'Agregadora de sub-regras do axe-core (21 critérios): a correspondência por sub-regra não foi registrada; atribuir itens pela lista de critérios superestimaria o alcance.',
  'axe-best-practice': 'Boas práticas sem critério WCAG; sem item correspondente no Anexo C.',
  'brasil-libras-presence':
    'Observa a presença de recurso de Libras na página; o item 5.14.6 trata de janela de Libras para conteúdo em áudio, outro objeto.',
  'brasil-overlay-detection': 'Informativa sobre overlays; a norma não tem item correspondente.',
  'content-new-window':
    'Informativa, sem critério WCAG. O assunto corresponde ao item 5.7.6 (recomendação), mas a atribuição exige critério WCAG em comum.',
  'layout-forced-colors': 'Sem critério WCAG citado; sem item correspondente no Anexo C.',
};

/** Aplica os itens da NBR aos metadados (sem alterar o restante da regra). */
export function withNbr<T extends CheckDefinition>(check: T, table = NBR_POR_REGRA): T {
  const nbr = table[check.meta.id];
  return nbr ? { ...check, meta: { ...check.meta, nbr: [...nbr] } } : check;
}
