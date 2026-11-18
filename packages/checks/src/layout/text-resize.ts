import type { AssertionCheck } from '@validador/core';
import { inspectVisualPage, MAX_BLOCOS, occurrence, visualMeta, visualResult } from './shared.js';
export const textResizeCheck: AssertionCheck = {
  viewports: ['desktop'],
  isolation: 'context',
  conditions: () => ({
    viewport: { width: 683, height: 384 },
    deviceScaleFactor: 2,
    isMobile: false,
    description:
      'viewport 683×384 CSS px e DPR 2: aproximação de layout, NÃO zoom real comprovado de 200%',
  }),
  // 1.1.0: até 1500 blocos.
  meta: {
    ...visualMeta(
      'layout-text-resize',
      'Redimensionamento: aproximação de layout (revisão)',
      '1.4.4',
      'AA',
      'resize-text',
      'Observa corte em viewport reduzido com DPR 2. Não altera nem comprova escala real do texto; nunca aprova/reprova. Requer conferência manual com zoom real a 200%.',
      true,
    ),
    version: '1.1.0',
  },
  async run(ctx) {
    const m = await ctx.page.evaluate(inspectVisualPage);
    return visualResult(
      ctx,
      m.rows.length ? 'needs-review' : m.unsupported ? 'not-verified' : 'not-applicable',
      'Aproximação de layout, não medição de zoom real. Conferir texto a 200% e funcionalidade manualmente.',
      m.rows
        .filter((r) => r.clipped || r.overflow)
        .slice(0, 20)
        .map((r) =>
          occurrence(
            r,
            'text-resize-review',
            'Corte ou extravasamento na aproximação de layout.',
            'Conferir também em zoom real a 200%.',
          ),
        ),
      m.unsupported || m.total > MAX_BLOCOS,
    );
  },
};
