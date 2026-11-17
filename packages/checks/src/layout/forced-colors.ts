import type { AssertionCheck } from '@validador/core';
import { visualMeta, visualResult } from './shared.js';
export const forcedColorsCheck: AssertionCheck = {
  isolation: 'context',
  conditions: () => ({
    forcedColors: 'active',
    description: 'cores forçadas ativas no Chromium, viewport da unidade preservado',
  }),
  meta: {
    ...visualMeta(
      'layout-forced-colors',
      'Cores forçadas (revisão)',
      '1.4.11',
      'AA',
      'non-text-contrast',
      'Inventaria controles e ícones em forced-colors: active. Não julga WCAG nem legibilidade automaticamente; sempre revisão se houver candidatos.',
      true,
    ),
    normative: 'best-practice',
    wcag: [],
  },
  async run(ctx) {
    const count = await ctx.page
      .locator('button,input:not([type=hidden]),select,textarea,a[href],svg,[role=img]')
      .count();
    return visualResult(
      ctx,
      count ? 'needs-review' : 'not-applicable',
      `${count} controles/ícones candidatos em cores forçadas. Conferir limites, ícones e estados manualmente.`,
      count
        ? [
            {
              cause: 'forced-colors-inventory',
              message: 'Inventário visual em cores forçadas, sem conclusão automática.',
              evidence: {
                reproductionStep:
                  'Ativar cores forçadas e conferir identificação e estados dos controles.',
                measurement: { name: 'candidatos', value: count },
              },
            },
          ]
        : [],
    );
  },
};
