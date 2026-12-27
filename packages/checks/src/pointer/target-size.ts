import type { AssertionCheck } from '@validador/core';
import { visualMeta, visualResult } from '../layout/shared.js';
export interface TargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function hasSpacing(a: TargetRect, others: readonly TargetRect[]): boolean {
  const cx = a.x + a.width / 2,
    cy = a.y + a.height / 2;
  return others.every((b) => {
    if (b.width < 24 || b.height < 24)
      return Math.hypot(cx - b.x - b.width / 2, cy - b.y - b.height / 2) >= 24;
    const dx = Math.max(b.x - cx, 0, cx - b.x - b.width),
      dy = Math.max(b.y - cy, 0, cy - b.y - b.height);
    return Math.hypot(dx, dy) >= 12;
  });
}
export const targetSizeCheck: AssertionCheck = {
  readOnly: true,
  meta: visualMeta(
    'pointer-target-size',
    'Tamanho e espaçamento de alvos',
    '2.5.8',
    'AA',
    'target-size-minimum',
    'Mede caixas de links/botões/controles (até 300). Calcula círculos de 24px para pequenos e distância a caixas dos demais; texto em linha e links equivalentes são tratados como candidatos a exceção. Revisão humana nesta versão: sempre needs-review quando há alvos, com as medidas como evidência; alvos pequenos sem espaçamento são indícios (área clicável real, essencialidade e aparência nativa exigem julgamento). Abaixo de 44px é só medida.',
    true,
  ),
  async run(ctx) {
    const rows = await ctx.page
      .locator(
        'a[href],button,input:not([type=hidden]),select,textarea,[role="button" i],[role="link" i]',
      )
      .evaluateAll((els) =>
        els
          .filter((e) => {
            const s = getComputedStyle(e),
              r = e.getBoundingClientRect(),
              ariaDisabled = (e.getAttribute('aria-disabled') ?? '').trim().toLowerCase();
            return (
              r.width > 0 &&
              r.height > 0 &&
              s.visibility === 'visible' &&
              s.display !== 'none' &&
              !e.closest('[aria-hidden="true" i]') &&
              !e.matches(':disabled,[aria-disabled=true]')
              !e.closest('[aria-hidden=true]') &&
              !e.matches(':disabled') &&
              !(ariaDisabled !== '' && ariaDisabled !== 'false')
            );
          })
          .slice(0, 301)
          .map((e) => {
            const r = e.getBoundingClientRect(),
              s = getComputedStyle(e);
            const siblings = Array.from(e.parentElement?.childNodes ?? []);
            return {
              x: r.x,
              y: r.y,
              width: r.width,
              height: r.height,
              html: e.outerHTML.slice(0, 300),
              selector: e.id ? `#${CSS.escape(e.id)}` : null,
              inline:
                s.display === 'inline' &&
                siblings.some((n) => n.nodeType === 3 && n.textContent?.trim()),
              href: e instanceof HTMLAnchorElement ? e.href : null,
              name: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim(),
              pseudo: ['::before', '::after'].some((p) => {
                const ps = getComputedStyle(e, p);
                return (
                  ps.content !== 'none' && ps.content !== 'normal' && ps.pointerEvents !== 'none'
                );
              }),
            };
          }),
      );
    const occurrences = [];
    for (const [i, r] of rows.slice(0, 300).entries()) {
      if (r.width >= 24 && r.height >= 24) continue;
      const equivalent =
        r.href &&
        r.name &&
        rows.some(
          (b, j) =>
            i !== j && b.width >= 24 && b.height >= 24 && b.href === r.href && b.name === r.name,
        );
      if (
        r.inline ||
        equivalent ||
        hasSpacing(
          r,
          rows.filter((_, j) => j !== i),
        )
      )
        continue;
      occurrences.push({
        cause: 'target-size-review',
        message: `Alvo ${r.width.toFixed(1)}×${r.height.toFixed(1)} CSS px sem espaçamento suficiente. Confirmar área clicável e exceções.`,
        evidence: {
          ...(r.selector ? { selector: r.selector } : {}),
          html: r.html,
          measurement: {
            name: 'menor dimensão',
            value: Math.min(r.width, r.height),
            unit: 'CSS px',
          },
          threshold: '24×24 CSS px ou exceção',
          reproductionStep:
            'Medir área clicável, círculos de 24px, alternativas equivalentes e essencialidade.',
        },
      });
    }
    const measured = rows.slice(0, 300);
    const under24 = measured.filter((r) => r.width < 24 || r.height < 24).length;
    const under44 = measured.filter((r) => r.width < 44 || r.height < 44).length;
    return visualResult(
      ctx,
      rows.length ? 'needs-review' : 'not-applicable',
      `${measured.length} alvos; ${under24} abaixo de 24×24, ${occurrences.length} sem exceção candidata; ${under44} abaixo de 44×44 (informativo). Medições para revisão humana, sem ativar alvos.`,
      occurrences.slice(0, 20),
      rows.length > 300,
      rows.length
        ? [
            {
              measurement: { name: 'alvos abaixo de 24×24 CSS px', value: under24 },
              threshold: '24×24 CSS px ou exceção',
              reproductionStep: 'Medir as caixas dos alvos no documento principal.',
            },
            {
              measurement: { name: 'alvos abaixo de 44×44 CSS px (informativo)', value: under44 },
              reproductionStep: 'Medida de usabilidade, sem status.',
            },
          ]
        : [],
    );
  },
};
