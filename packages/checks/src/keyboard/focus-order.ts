import type { AssertionCheck, OccurrenceInput } from '@validador/core';
import { pageIntact, sequenceText, TAB_BUDGET, tabSequence } from './focus.js';
import { INTERACTION_NOTE, KEYBOARD_BASE, UNDERSTANDING } from './shared.js';

export const focusOrderCheck: AssertionCheck = {
  interaction: true,
  meta: {
    ...KEYBOARD_BASE,
    id: 'keyboard-focus-order',
    title: 'Ordem de foco (revisão)',
    description:
      'Registra a sequência de foco por Tab e aponta indícios de ordem que não preserva o significado, para revisão humana.',
    method: [
      `Tab até ${TAB_BUDGET} vezes, com a posição de cada parada. ${INTERACTION_NOTE}`,
      '',
      '- **needs-review:** sempre que houver paradas, com indícios: tabindex positivo; parada seguinte inteiramente acima e à esquerda da anterior (salto visual para trás); foco em elemento sem área visível ou fora da tela. Ausência de indícios continua needs-review.',
      '- **not-applicable:** nenhuma parada de foco. Nunca passed nem failed.',
    ].join('\n'),
    wcag: [{ criterion: '2.4.3', level: 'A' }],
    severity: 'moderate',
    confidence: 'low',
    automationLevel: 'human-review-required',
    references: [UNDERSTANDING('focus-order', '2.4.3 Ordem do foco')],
    applicability: 'Páginas com elementos focáveis por Tab, no estado loaded.',
    exceptions: [
      'Ordens diferentes da visual podem preservar o significado (ex.: layouts em colunas).',
    ],
    manualReview: ['Se a ordem de foco preserva o significado e a operabilidade.'],
  },

  async run(ctx) {
    const seq = await tabSequence(ctx.page);
    if (!pageIntact(ctx.page, ctx.finalUrl))
      throw new Error('A página navegou durante a navegação por teclado.');
    if (seq.stops.length === 0)
      return { status: 'not-applicable', reason: 'Nenhuma parada de foco por Tab.' };
    const occurrences: OccurrenceInput[] = [];
    const step =
      'Pressionar Tab a partir do início do documento e comparar a ordem com a posição visual.';
    seq.stops.forEach((stop, i) => {
      if (occurrences.length >= 40) return;
      if ((stop.tabindex ?? 0) > 0) {
        occurrences.push({
          cause: 'focus-order-positive-tabindex',
          message: `tabindex="${stop.tabindex}" altera a ordem natural de foco.`,
          evidence: { selector: stop.selector, html: stop.startTag, reproductionStep: step },
        });
      }
      if (!stop.visible || !stop.inViewport) {
        occurrences.push({
          cause: 'focus-order-hidden-stop',
          message: 'O foco vai para um elemento sem área visível ou fora da tela.',
          evidence: { selector: stop.selector, html: stop.startTag, reproductionStep: step },
        });
      }
      const prev = seq.stops[i - 1];
      if (prev && stop.visible && prev.visible) {
        const above = stop.rect.y + stop.rect.height <= prev.rect.y;
        const left = stop.rect.x + stop.rect.width <= prev.rect.x;
        if (above && left) {
          occurrences.push({
            cause: 'focus-order-visual-jump',
            message: `A parada ${i + 1} está inteiramente acima e à esquerda da anterior (${prev.selector}).`,
            evidence: {
              selector: stop.selector,
              html: stop.startTag,
              measurement: {
                name: 'posição (x, y)',
                value: `${Math.round(stop.rect.x)}, ${Math.round(stop.rect.y)} após ${Math.round(prev.rect.x)}, ${Math.round(prev.rect.y)}`,
              },
              reproductionStep: step,
            },
          });
        }
      }
    });
    return {
      status: 'needs-review',
      reason:
        occurrences.length > 0
          ? `${seq.stops.length} parada(s), ${occurrences.length} indício(s). A ordem depende de julgamento humano.`
          : `${seq.stops.length} parada(s), sem indícios automáticos. Ausência de indícios não é aprovação.`,
      occurrences,
      evidence: [
        {
          measurement: { name: 'sequência de foco', value: sequenceText(seq.stops) },
          reproductionStep: step,
        },
      ],
    };
  },
};
