import type { AssertionCheck } from '@validador/core';
import { visualMeta, visualResult } from './shared.js';
export function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]) =>
    c
      .map((v) => {
        const n = v / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      })
      .reduce((n, v, i) => n + v * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export const nontextContrastCheck: AssertionCheck = {
  readOnly: true,
  meta: visualMeta(
    'layout-nontext-contrast',
    'Contraste dos limites de campos',
    '1.4.11',
    'AA',
    'non-text-contrast',
    'Mede borda/fundo de campos e fundo adjacente com cores sólidas opacas (até 100 controles). Revisão humana nesta versão: sempre needs-review quando há controles, com as razões medidas como evidência; contraste baixo, gradientes, transparência, sombra, imagens, botões e aparência do navegador são apontados como indícios. Razão ≥ 3:1 no modelo simples não é aprovação.',
    true,
  ),
  async run(ctx) {
    const rows = await ctx.page
      .locator('input:not([type=hidden]),select,textarea,button,[role="button" i]')
      .evaluateAll((els) =>
        els
          .filter((e) => {
            const r = e.getBoundingClientRect(),
              ariaDisabled = (e.getAttribute('aria-disabled') ?? '').trim().toLowerCase();
            return (
              r.width > 0 &&
              r.height > 0 &&
              getComputedStyle(e).visibility === 'visible' &&
              !e.matches(':disabled') &&
              !(ariaDisabled !== '' && ariaDisabled !== 'false')
            );
          })
          .slice(0, 101)
          .map((e) => {
            const s = getComputedStyle(e);
            const p = e.parentElement;
            const ps = p ? getComputedStyle(p) : s;
            return {
              selector: e.id
                ? `#${CSS.escape(e.id)}`
                : `${e.localName}:nth-of-type(${
                    Array.from(e.parentElement?.children ?? [])
                      .filter((x) => x.localName === e.localName)
                      .indexOf(e) + 1
                  })`,
              html: e.outerHTML.slice(0, 300),
              bg: s.backgroundColor,
              adjacent: ps.backgroundColor,
              border: s.borderTopColor,
              borderWidth: parseFloat(s.borderTopWidth),
              simple:
                s.backgroundImage === 'none' &&
                ps.backgroundImage === 'none' &&
                s.boxShadow === 'none' &&
                s.outlineStyle === 'none' &&
                s.opacity === '1' &&
                ps.opacity === '1' &&
                s.transform === 'none' &&
                !e.matches('button,[role="button" i]'),
              appearance: s.appearance,
            };
          }),
      );
    const rgb = (s: string) => {
      const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(s);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    };
    const occurrences = rows.slice(0, 100).flatMap((r) => {
      const a = rgb(r.adjacent),
        b = rgb(r.bg),
        c = rgb(r.border);
      const ratio =
        a && b && c ? Math.max(contrast(a, b), r.borderWidth > 0 ? contrast(a, c) : 1) : null;
      return !r.simple || ratio === null || ratio < 3
        ? [
            {
              cause: 'nontext-contrast-review',
              message: `Contraste de limite ${ratio === null ? 'não determinável' : ratio.toFixed(2) + ':1'}; confirmar pistas alternativas e exceções.`,
              evidence: {
                html: r.html,
                measurement: { name: 'razão de contraste', value: ratio },
                threshold: '3:1',
                reproductionStep:
                  'Comparar cores sólidas do controle e entorno; revisar aparência nativa e pistas alternativas.',
              },
            },
          ]
        : [];
    });
    const measured = Math.min(rows.length, 100);
    return visualResult(
      ctx,
      rows.length ? 'needs-review' : 'not-applicable',
      `${measured} controle(s) medidos; ${occurrences.length} com indício (abaixo de 3:1, não determinável ou fora do modelo simples). Medições para revisão humana; nenhuma aprova nem reprova.`,
      occurrences.slice(0, 20),
      rows.length > 100,
      rows.length
        ? [
            {
              measurement: {
                name: 'controles sem indício no modelo simples (≥ 3:1)',
                value: measured - occurrences.length,
              },
              threshold: '3:1',
              reproductionStep:
                'Comparar borda e fundo de cada controle com o fundo adjacente; conferir estados e pistas alternativas.',
            },
          ]
        : [],
    );
  },
};
