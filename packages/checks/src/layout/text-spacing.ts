import type { AssertionCheck } from '@validador/core';
import {
  inspectVisualPage,
  occurrence,
  pairShot,
  settle,
  visualMeta,
  visualResult,
} from './shared.js';
export const textSpacingCheck: AssertionCheck = {
  isolation: 'context',
  meta: visualMeta(
    'layout-text-spacing',
    'Espaçamento de texto',
    '1.4.12',
    'AA',
    'text-spacing',
    'Aplica line-height 1.5, margem após parágrafos 2em, letter-spacing .12em e word-spacing .16em. Compara cortes de texto antes/depois e verifica aplicação real. Corte novo em texto comum sem alternativa é falha; truncamento deliberado, scripts e aplicação incompleta são revisão. Até 300 blocos.',
  ),
  async run(ctx) {
    const before = await ctx.page.evaluate(inspectVisualPage);
    const shotBefore = await pairShot(ctx, 'antes', 'estilos do autor, sem a folha de espaçamento');
    await ctx.page.addStyleTag({
      content:
        '* { line-height:1.5 !important; letter-spacing:.12em !important; word-spacing:.16em !important } p { margin-bottom:2em !important }',
    });
    await settle(ctx);
    const after = await ctx.page.evaluate(inspectVisualPage);
    const shotAfter = await pairShot(
      ctx,
      'depois',
      'folha de espaçamento 1.4.12 aplicada (line-height 1,5; letter-spacing 0,12em; word-spacing 0,16em; parágrafos 2em)',
    );
    const applied = await ctx.page.evaluate(() =>
      Array.from(document.querySelectorAll('p,h1,h2,h3,li')).every((el) => {
        const s = getComputedStyle(el);
        const n = parseFloat(s.fontSize);
        return (
          parseFloat(s.lineHeight) >= 1.5 * n - 0.1 &&
          parseFloat(s.letterSpacing) >= 0.12 * n - 0.1 &&
          parseFloat(s.wordSpacing) >= 0.16 * n - 0.1 &&
          (el.localName !== 'p' || parseFloat(s.marginBottom) >= 2 * n - 0.1)
        );
      }),
    );
    const newCuts = after.rows.filter(
      (r) =>
        r.clipped &&
        before.rows.some((b) => b.selector === r.selector && b.text === r.text && !b.clipped),
    );
    const bad = newCuts.filter(
      (r) => !r.uncertain && !r.exceptional && r.writingMode === 'horizontal-tb',
    );
    const partial = !applied || after.unsupported || after.total > 300;
    return visualResult(
      ctx,
      bad.length
        ? 'failed'
        : partial || newCuts.length || after.rows.some((r) => r.clipped && r.uncertain)
          ? 'needs-review'
          : after.rows.length
            ? 'passed'
            : 'not-applicable',
      `Comparação de ${after.rows.length} blocos: ${newCuts.length} corte(s) novo(s). Estilos aplicados: ${applied}. Sobreposição e alternativas exigem revisão manual.`,
      newCuts
        .slice(0, 20)
        .map((r) =>
          occurrence(
            r,
            'text-spacing-new-clip',
            'Texto passou a ser cortado após o espaçamento.',
            'Comparar o mesmo texto antes e após os quatro valores de espaçamento.',
          ),
        ),
      partial,
      [shotBefore, shotAfter],
    );
  },
};
