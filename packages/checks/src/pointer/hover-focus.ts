import type { AssertionCheck, OccurrenceInput } from '@validador/core';
import { visualMeta, visualResult } from '../layout/shared.js';
export const hoverFocusCheck: AssertionCheck = {
  viewports: ['desktop'],
  interaction: true,
  isolation: 'context',
  meta: visualMeta(
    'pointer-hover-focus',
    'Conteúdo adicional em hover ou foco',
    '1.4.13',
    'AA',
    'content-on-hover-or-focus',
    'Até 20 gatilhos com aria-describedby/aria-controls. Observa conteúdo antes/depois de hover e foco, Escape, deslocamento ao conteúdo e permanência por 1s. Falta de Escape não prova ausência de outro mecanismo; desaparecimento exige revisar atraso, trajeto e validade da informação. Revisão humana nesta versão: conteúdo observado é needs-review, ausência de candidato é not-verified. Nunca ativa por clique.',
    true,
  ),
  async run(ctx) {
    const triggers = ctx.page.locator('[aria-describedby],[aria-controls]');
    const total = await triggers.count();
    let observed = 0;
    const occurrences: OccurrenceInput[] = [];
    for (let i = 0; i < Math.min(total, 20); i++) {
      const trigger = triggers.nth(i);
      if (!(await trigger.isVisible())) continue;
      const ids = (
        (await trigger.getAttribute('aria-describedby')) ??
        (await trigger.getAttribute('aria-controls')) ??
        ''
      )
        .split(/\s+/)
        .filter(Boolean);
      for (const id of ids) {
        const target = ctx.page.locator(`[id=${JSON.stringify(id)}]`).first();
        if (!(await target.count()) || (await target.isVisible())) continue;
        await trigger.hover({ timeout: 1500 }).catch(() => undefined);
        await ctx.page.waitForTimeout(150);
        const viaHover = await target.isVisible();
        if (!viaHover) {
          await trigger.focus({ timeout: 1500 }).catch(() => undefined);
          await ctx.page.waitForTimeout(150);
        }
        if (!(await target.isVisible())) continue;
        observed++;
        const html = await target.evaluate((e) => e.outerHTML.slice(0, 300));
        await ctx.page.keyboard.press('Escape');
        await ctx.page.waitForTimeout(100);
        const dismissed = !(await target.isVisible());
        await ctx.page.mouse.move(0, 0);
        await trigger.evaluate((e) => (e as HTMLElement).blur());
        await trigger.hover({ timeout: 1500 }).catch(() => undefined);
        await ctx.page.waitForTimeout(150);
        let hoverable: boolean | null = null;
        let persistent: boolean | null = null;
        if (viaHover && (await target.isVisible())) {
          const box = await target.boundingBox();
          if (box) {
            await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
            await ctx.page.waitForTimeout(150);
            hoverable = await target.isVisible();
            if (hoverable) {
              await ctx.page.waitForTimeout(1000);
              persistent = await target.isVisible();
            }
          }
        }
        occurrences.push({
          cause: 'hover-focus-review',
          message: `Conteúdo adicional: Escape dispensa=${dismissed}; alcançável pelo ponteiro=${hoverable}; visível após 1s=${persistent}. Conferir sobreposição, outros mecanismos e persistência.`,
          evidence: {
            selector: `[id=${JSON.stringify(id)}]`,
            html,
            reproductionStep:
              'Reproduzir hover/foco, Escape sem mover foco, deslocar ponteiro ao conteúdo e verificar persistência e exceções.',
          },
        });
        await ctx.page.mouse.move(0, 0);
        await trigger.evaluate((e) => (e as HTMLElement).blur());
      }
    }
    if (!observed)
      return {
        status: 'not-verified',
        reason:
          'Nenhum conteúdo adicional observado pelo método limitado a relações ARIA; não comprova inaplicabilidade.',
      };
    return visualResult(
      ctx,
      'needs-review',
      `${observed} conteúdos observados. A janela finita e a detecção limitada não demonstram todas as condições do critério.`,
      occurrences.slice(0, 20),
      total > 20,
    );
  },
};
