import type { AssertionCheck } from '@validador/core';
import { visualMeta, visualResult } from './shared.js';
export const reducedMotionCheck: AssertionCheck = {
  isolation: 'context',
  conditions: () => ({
    reducedMotion: 'reduce',
    description: 'prefers-reduced-motion: reduce; nenhuma interação disparada',
  }),
  meta: visualMeta(
    'layout-reduced-motion',
    'Redução de movimento (revisão)',
    '2.3.3',
    'AAA',
    'animation-from-interactions',
    'Inventaria animações ativas com preferência reduce. Não dispara interações e não demonstra 2.3.3: sempre revisão, inclusive sem animação observada. Fora da cobertura conclusiva.',
    true,
  ),
  async run(ctx) {
    const data = await ctx.page.evaluate(() => ({
      animations: document.getAnimations().filter((a) => a.playState === 'running').length,
      media: Array.from(document.querySelectorAll('video')).filter((v) => !v.paused).length,
    }));
    return visualResult(
      ctx,
      'needs-review',
      `Preferência reduce: ${data.animations} animações e ${data.media} vídeos em execução. Animações disparadas por interação precisam de revisão.`,
      [
        {
          cause: 'reduced-motion-inventory',
          message: 'Observação descritiva; não comprova comportamento após interação.',
          evidence: {
            measurement: { name: 'animações em execução', value: data.animations },
            reproductionStep:
              'Ativar reduce e revisar, com segurança, animações decorrentes de interações.',
          },
        },
      ],
    );
  },
};
