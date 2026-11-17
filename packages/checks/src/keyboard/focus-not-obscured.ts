import type { AssertionCheck, OccurrenceInput } from '@validador/core';
import { activeStop, MEASURED_STOPS, pageIntact } from './focus.js';
import { INTERACTION_NOTE, KEYBOARD_BASE, UNDERSTANDING } from './shared.js';

interface Obscuring {
  /** 'none' | 'partial' | 'contained-opaque' | 'full-unproven' | 'offscreen' */
  kind: 'none' | 'partial' | 'contained-opaque' | 'full-unproven' | 'offscreen';
  coverer: {
    selector: string;
    startTag: string;
    position: string;
    background: string;
    opacity: string;
  } | null;
  covered: number;
  total: number;
}

/** Mede, dentro da página, se o elemento focado está encoberto por conteúdo fixo/sticky. */
function measureObscuringInPage(): Obscuring {
  let el: Element | null = document.activeElement;
  while (el && (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot?.activeElement) {
    el = (el as Element & { shadowRoot: ShadowRoot }).shadowRoot.activeElement;
  }
  const none: Obscuring = { kind: 'none', coverer: null, covered: 0, total: 0 };
  if (!el || el === document.body) return none;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return none;
  if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) {
    return { ...none, kind: 'offscreen' };
  }
  const fixedAncestor = (node: Element | null): Element | null => {
    for (let cur = node; cur && cur !== document.documentElement; cur = cur.parentElement) {
      const pos = getComputedStyle(cur).position;
      if (pos === 'fixed' || pos === 'sticky') return cur;
    }
    return null;
  };
  const N = 5;
  let covered = 0;
  const coverers = new Set<Element>();
  for (let i = 0; i < N; i += 1) {
    for (let j = 0; j < N; j += 1) {
      const x = Math.min(innerWidth - 1, Math.max(0, r.left + 1 + ((r.width - 2) * i) / (N - 1)));
      const y = Math.min(innerHeight - 1, Math.max(0, r.top + 1 + ((r.height - 2) * j) / (N - 1)));
      const top = document.elementFromPoint(x, y);
      if (!top || top === el || el.contains(top) || top.contains(el)) continue;
      const fixed = fixedAncestor(top);
      if (fixed && !fixed.contains(el)) {
        covered += 1;
        coverers.add(fixed);
      }
    }
  }
  const total = N * N;
  if (covered === 0) return { ...none, total };
  const describe = (c: Element) => {
    const st = getComputedStyle(c);
    return {
      selector: c.id ? `#${CSS.escape(c.id)}` : c.localName,
      startTag: `<${c.localName}${Array.from(c.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`,
      position: st.position,
      background: st.backgroundColor,
      opacity: st.opacity,
    };
  };
  if (covered < total)
    return { kind: 'partial', coverer: describe([...coverers][0] as Element), covered, total };
  // Contenção geométrica num único elemento fixo/sticky opaco.
  for (const c of coverers) {
    const cr = c.getBoundingClientRect();
    const st = getComputedStyle(c);
    const contains =
      cr.left <= r.left && cr.top <= r.top && cr.right >= r.right && cr.bottom >= r.bottom;
    const alpha = (() => {
      const m = /rgba?\(([^)]+)\)/.exec(st.backgroundColor);
      if (!m) return 0;
      const parts = (m[1] as string).split(',').map((p) => Number(p.trim()));
      return parts.length === 4 ? (parts[3] as number) : 1;
    })();
    const opaque = (alpha === 1 || st.backgroundImage !== 'none') && Number(st.opacity) === 1;
    if (contains && opaque)
      return { kind: 'contained-opaque', coverer: describe(c), covered, total };
  }
  return { kind: 'full-unproven', coverer: describe([...coverers][0] as Element), covered, total };
}

export const focusNotObscuredCheck: AssertionCheck = {
  interaction: true,
  meta: {
    ...KEYBOARD_BASE,
    id: 'keyboard-focus-not-obscured',
    title: 'Foco não encoberto por conteúdo fixo',
    description:
      'Verifica se o elemento que recebe foco por Tab fica inteiramente escondido por conteúdo fixo ou sticky do autor (cabeçalhos, rodapés, banners).',
    method: [
      `Para as primeiras ${MEASURED_STOPS} paradas de Tab, após o foco, compara o retângulo do elemento com elementos position: fixed/sticky que estão por cima, confirmando com uma grade de 5×5 pontos. ${INTERACTION_NOTE}`,
      '',
      '- **failed:** o retângulo do elemento focado está contido no de um elemento fixo/sticky opaco (fundo sem transparência e opacidade 1) que está por cima em todos os pontos da grade.',
      '- **needs-review:** todos os pontos encobertos, mas sem contenção num elemento opaco (translúcido ou vários elementos); elemento focado fora da tela; mais paradas que o orçamento.',
      '- **passed:** nenhuma parada medida totalmente encoberta (encobrimento parcial não reprova o 2.4.11 e é registrado).',
      '- **not-applicable:** nenhuma parada de foco.',
    ].join('\n'),
    wcag: [{ criterion: '2.4.11', level: 'AA' }],
    severity: 'serious',
    confidence: 'medium',
    automationLevel: 'conclusive-capable',
    references: [
      UNDERSTANDING('focus-not-obscured-minimum', '2.4.11 Foco não obscurecido (mínimo)'),
    ],
    applicability: 'Páginas com elementos focáveis por Tab, no estado loaded.',
    exceptions: [
      'Conteúdo aberto pelo usuário que ele pode fechar sem mover o foco.',
      'Pontos amostrados encobertos não demonstram, sozinhos, encobrimento total: exige contenção geométrica.',
    ],
    manualReview: [
      'Encobrimento por conteúdo translúcido ou por composição de vários elementos.',
      '2.4.12 (AAA) não é avaliado.',
    ],
  },

  async run(ctx) {
    const page = ctx.page;
    const occurrences: OccurrenceInput[] = [];
    const seen = new Set<string>();
    let measured = 0;
    let completed = false;
    let failed = 0;
    let review = 0;
    let partial = 0;
    for (let i = 0; i < MEASURED_STOPS + 1; i += 1) {
      await page.keyboard.press('Tab');
      const stop = await activeStop(page);
      if (stop.isBody || seen.has(stop.selector)) {
        completed = true;
        break;
      }
      if (i === MEASURED_STOPS) break;
      seen.add(stop.selector);
      measured += 1;
      const m = await page.evaluate(measureObscuringInPage);
      if (m.kind === 'none') continue;
      if (m.kind === 'partial') {
        partial += 1;
        continue;
      }
      const isFail = m.kind === 'contained-opaque';
      if (isFail) failed += 1;
      else review += 1;
      const clip = {
        x: Math.max(0, stop.rect.x),
        y: Math.max(0, stop.rect.y),
        width: Math.max(1, stop.rect.width),
        height: Math.max(1, stop.rect.height),
      };
      const shot = isFail ? await ctx.capture({ highlight: clip }) : null;
      occurrences.push({
        cause: `focus-obscured-${m.kind}`,
        message:
          m.kind === 'contained-opaque'
            ? `O elemento focado fica inteiramente escondido por ${m.coverer?.selector ?? 'conteúdo fixo'} (${m.coverer?.position}, opaco).`
            : m.kind === 'offscreen'
              ? 'O elemento focado está fora da área visível após receber foco.'
              : `Todos os pontos do elemento focado estão encobertos, mas sem contenção num elemento opaco (${m.coverer?.selector ?? '?'}, fundo ${m.coverer?.background ?? '?'}, opacidade ${m.coverer?.opacity ?? '?'}).`,
        evidence: {
          selector: stop.selector,
          html: stop.startTag,
          measurement: { name: 'pontos encobertos', value: `${m.covered}/${m.total}` },
          threshold: 'retângulo contido em conteúdo fixo/sticky opaco',
          reproductionStep: `Pressionar Tab ${i + 1} vez(es) e verificar o que está por cima do elemento focado.`,
          ...(isFail
            ? {
                suggestion:
                  'Reserve espaço para o conteúdo fixo (por exemplo, scroll-padding) para que o elemento focado não fique escondido.',
              }
            : {}),
          ...(shot ? { screenshot: shot } : {}),
        },
      });
    }
    if (!pageIntact(page, ctx.finalUrl))
      throw new Error('A página navegou durante a medição de foco.');
    if (measured === 0)
      return { status: 'not-applicable', reason: 'Nenhuma parada de foco por Tab.' };
    const summary = `${measured} parada(s): ${failed} totalmente escondida(s) por conteúdo fixo opaco, ${review} inconclusiva(s), ${partial} parcialmente encoberta(s).${completed ? '' : ` Há mais de ${MEASURED_STOPS} paradas.`}`;
    if (failed > 0)
      return {
        status: 'failed',
        completeness: review > 0 || !completed ? 'partial' : 'complete',
        reason: summary,
        occurrences,
      };
    if (review > 0 || !completed) {
      if (!completed) {
        occurrences.push({
          cause: 'focus-obscured-budget',
          message: `Mais de ${MEASURED_STOPS} paradas de foco: as demais não foram medidas.`,
          evidence: {
            measurement: { name: 'paradas medidas', value: measured },
            reproductionStep: 'Pressionar Tab repetidamente.',
          },
        });
      }
      return { status: 'needs-review', reason: summary, occurrences };
    }
    return {
      status: 'passed',
      reason: `${summary} Nenhuma parada fica inteiramente escondida.`,
      evidence: [
        {
          measurement: { name: 'paradas parcialmente encobertas', value: partial },
          reproductionStep: 'Pressionar Tab e verificar o que está por cima.',
        },
      ],
    };
  },
};
