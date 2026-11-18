import type { AssertionCheck } from '@validador/core';
import {
  inspectVisualPage,
  MAX_BLOCOS,
  occurrence,
  pairShot,
  settle,
  visualMeta,
  visualResult,
} from './shared.js';
export const reflowCheck: AssertionCheck = {
  viewports: ['desktop'],
  isolation: 'context',
  conditions: () => ({
    viewport: { width: 320, height: 256 },
    isMobile: false,
    hasTouch: false,
    description: 'viewport 320×256 CSS px, fluxo vertical; não é emulação de zoom',
  }),
  // 1.1.0: até 1500 blocos.
  meta: {
    ...visualMeta(
      'layout-reflow',
      'Reflow a 320 CSS px',
      '1.4.10',
      'AA',
      'reflow',
      'Mede texto e rolagem a 320×256. Reprova texto comum sem quebra que exige rolagem nos dois eixos, fora de tabelas/código. Corte, outras causas e exceções são revisão. Amostra máxima 1500 blocos; fluxo vertical apenas.',
    ),
    version: '1.1.0',
  },
  async run(ctx) {
    const m = await ctx.page.evaluate(inspectVisualPage);
    const bad = m.rows.filter(
      (r) =>
        r.overflow &&
        r.nowrap &&
        !r.exceptional &&
        !r.uncertain &&
        r.writingMode === 'horizontal-tb',
    );
    const failed = m.scrollWidth > 322 && m.scrollHeight > 258 && bad.length > 0;
    const candidates = m.rows.filter((r) => r.overflow || r.clipped);
    const uncertain =
      m.unsupported ||
      m.total > MAX_BLOCOS ||
      m.rows.some((r) => r.writingMode !== 'horizontal-tb') ||
      candidates.length > 0 ||
      m.scrollWidth > 322;
    const rows = failed ? bad : candidates;
    // Par de capturas: a medição (320×256) e, depois dela, a referência no viewport da unidade.
    const after = await pairShot(ctx, 'depois', 'viewport 320×256 CSS px (condição medida)');
    const { width, height } = ctx.viewport;
    await ctx.page.setViewportSize({ width, height });
    await settle(ctx);
    const before = await pairShot(
      ctx,
      'antes',
      `viewport de referência ${width}×${height} CSS px, redimensionado após a medição (não medido)`,
    );
    await ctx.page.setViewportSize({ width: 320, height: 256 });
    return visualResult(
      ctx,
      failed ? 'failed' : uncertain ? 'needs-review' : m.rows.length ? 'passed' : 'not-applicable',
      `Documento ${m.scrollWidth}×${m.scrollHeight}; viewport 320×256. Texto amostrado: ${m.rows.length}/${m.total}.`,
      rows
        .slice(0, 20)
        .map((r) =>
          occurrence(
            r,
            failed ? 'reflow-unwrapped-text' : 'reflow-review',
            failed
              ? 'Texto sem quebra exige rolagem em duas dimensões.'
              : 'Extravasamento ou corte exige revisão de contexto e exceções.',
            'Ler o texto a 320 CSS px e verificar rolagem e alternativas.',
          ),
        ),
      m.unsupported || m.total > MAX_BLOCOS,
      [before, after],
    );
  },
};
