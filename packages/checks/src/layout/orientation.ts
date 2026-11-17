import type { AssertionCheck } from '@validador/core';
import { occurrence, pairShot, settle, visualMeta, visualResult } from './shared.js';
export const orientationCheck: AssertionCheck = {
  viewports: ['mobile'],
  isolation: 'context',
  interaction: true,
  conditions: () => ({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    description:
      'comparação no mesmo documento: retrato 390×844 e paisagem 844×390 CSS px; rotação física não emulada',
  }),
  meta: visualMeta(
    'layout-orientation',
    'Apresentação em retrato e paisagem',
    '1.3.4',
    'AA',
    'orientation',
    'Compara visibilidade de main (ou body) e transformação em duas proporções, com captura de cada uma. Revisão humana nesta versão: sempre needs-review, com as medições e indícios de bloqueio como evidência; a essencialidade e o suporte real à rotação exigem julgamento. Não prova suporte a sensores ou rotação física.',
    true,
  ),
  async run(ctx) {
    const measure = () => {
      const e = document.querySelector('main') ?? document.body;
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return {
        visible: r.width > 0 && r.height > 0 && s.visibility === 'visible' && s.display !== 'none',
        transform: s.transform,
        selector: e.localName,
        html: e.outerHTML.slice(0, 300),
      };
    };
    const portrait = await ctx.page.evaluate(measure);
    const shotPortrait = await pairShot(ctx, 'antes', 'retrato 390×844 CSS px, móvel com toque');
    await ctx.page.setViewportSize({ width: 844, height: 390 });
    await settle(ctx);
    const landscape = await ctx.page.evaluate(measure);
    const shotLandscape = await pairShot(
      ctx,
      'depois',
      'paisagem 844×390 CSS px no mesmo documento (rotação física não emulada)',
    );
    const uncertain =
      portrait.visible !== landscape.visible ||
      portrait.transform !== 'none' ||
      landscape.transform !== 'none' ||
      !portrait.visible;
    return visualResult(
      ctx,
      'needs-review',
      `Conteúdo visível: retrato ${portrait.visible}, paisagem ${landscape.visible}; transformação: retrato ${portrait.transform}, paisagem ${landscape.transform}. ${uncertain ? 'Indício de restrição de orientação.' : 'Sem indício automático; ausência de indício não é aprovação.'} Avalia apenas main/body e proporção do viewport.`,
      uncertain
        ? [
            occurrence(
              landscape,
              'orientation-review',
              'Visibilidade ou transformação difere entre orientações.',
              'Comparar retrato/paisagem e verificar se há restrição essencial.',
            ),
          ]
        : [],
      false,
      [shotPortrait, shotLandscape],
    );
  },
};
