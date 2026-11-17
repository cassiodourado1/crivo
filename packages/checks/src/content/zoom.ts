import type { AssertionCheck, AssertionOutcome, OccurrenceInput } from '@validador/core';

/** Escala mínima considerada "200%" ao medir amostras de texto. */
export const TARGET_SCALE = 2;
const SCALE_TOLERANCE = 0.1;
const MAX_FINDINGS = 20;

interface ZoomMeasure {
  hasText: boolean;
  meta: string | null;
  metaRestricts: boolean;
  scaleSamples: number;
  medianScale: number | null;
  minScale: number | null;
  overflowBefore: boolean;
  overflowAfter: boolean;
  pageWidthAfter: number;
  clipped: { selector: string; html: string; detail: string }[];
  hiddenControls: { selector: string; html: string }[];
}

export const zoomCheck: AssertionCheck = {
  isolation: 'context',
  meta: {
    id: 'content-zoom',
    kind: 'assertion',
    title: 'Ampliação e redimensionamento de texto (revisão)',
    description:
      'Aponta indícios de barreira ao redimensionamento de texto: restrição de zoom na meta viewport e perda de conteúdo numa simulação de texto a 200%. É uma aproximação: nunca aprova nem reprova.',
    method: [
      'Em contexto descartável próprio, nos viewports 390×844 e 1366×768, no estado loaded:',
      '',
      '- **Medida A:** meta viewport com user-scalable=no (ou 0) ou maximum-scale < 2. Indício de barreira; não prova falha de 1.4.4.',
      '- **Medida B:** define o font-size do elemento html como 200% do valor calculado e mede: texto cortado (scrollWidth/scrollHeight acima da área em contêiner com overflow hidden/clip); rolagem horizontal da página que não existia antes; controles visíveis antes e ocultos depois. Registra a escala efetivamente obtida em amostras de texto (texto em px não escala).',
      '- Depois restaura o estilo; o contexto é descartado de qualquer forma.',
      '- **needs-review:** sempre que houver texto visível, com as medidas como evidência e os indícios como ocorrências. Completude partial quando a escala obtida não chega a 200% em parte das amostras.',
      '- **not-applicable:** sem texto visível. **not-verified:** não foi possível aplicar a escala. Nunca passed nem failed.',
    ].join('\n'),
    family: 'content',
    normative: 'wcag',
    wcag: [{ criterion: '1.4.4', level: 'AA' }],
    nbr: [],
    severity: 'serious',
    confidence: 'low',
    automationLevel: 'human-review-required',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 1.4.4 Redimensionar texto',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html',
      },
    ],
    applicability: 'Páginas com texto visível, no estado loaded.',
    version: '1.0.0',
    exceptions: [
      'Legendas e imagens de texto são exceções do critério e não são distinguidas aqui.',
      'O zoom do navegador pode ser um mecanismo válido de redimensionamento, mas não é validado por este método.',
      'Rolagem horizontal isolada não prova falha de 1.4.4.',
    ],
    manualReview: [
      'Se há perda de conteúdo ou funcionalidade com texto a 200% (zoom real do navegador ou configuração de fonte).',
      'A simulação não equivale ao zoom do navegador e pode não ampliar textos definidos em px.',
    ],
  },

  async run(ctx): Promise<AssertionOutcome> {
    const m: ZoomMeasure = await ctx.page.evaluate((target) => {
      const visible = (e: Element) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
      };
      const pathOf = (node: Element): string => {
        const parts: string[] = [];
        let cur: Element | null = node;
        while (cur && cur.localName !== 'html') {
          if (cur.id && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
            parts.unshift(`#${CSS.escape(cur.id)}`);
            break;
          }
          const parent: Element | null = cur.parentElement;
          if (!parent) break;
          const same = Array.from(parent.children).filter((c) => c.localName === cur?.localName);
          parts.unshift(
            same.length > 1
              ? `${cur.localName}:nth-of-type(${same.indexOf(cur) + 1})`
              : cur.localName,
          );
          cur = parent;
        }
        return parts.length ? parts.join(' > ') : 'html';
      };
      const startTag = (e: Element) =>
        `<${e.localName}${Array.from(e.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
      const meta =
        document.querySelector('meta[name="viewport" i]')?.getAttribute('content') ?? null;
      const metaRestricts =
        meta !== null &&
        (/user-scalable\s*=\s*(no|0)\b/i.test(meta) ||
          (() => {
            const mx = /maximum-scale\s*=\s*([\d.]+)/i.exec(meta);
            return mx ? Number(mx[1]) < 2 : false;
          })());

      const textEls = Array.from(document.body?.querySelectorAll('*') ?? []).filter(
        (e) =>
          visible(e) &&
          Array.from(e.childNodes).some(
            (n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0,
          ),
      );
      const hasText = textEls.length > 0;
      const samples = textEls.slice(0, 50);
      const before = samples.map((e) => parseFloat(getComputedStyle(e).fontSize));
      const controls = Array.from(
        document.querySelectorAll('a[href], button, input, select, textarea'),
      ).filter(visible);
      const overflowBefore = document.documentElement.scrollWidth > window.innerWidth + 1;

      const root = document.documentElement;
      const original = root.style.fontSize;
      const base = parseFloat(getComputedStyle(root).fontSize);
      root.style.fontSize = `${base * target}px`;
      void root.offsetHeight; // força o layout

      const ratios = samples.map(
        (e, i) => parseFloat(getComputedStyle(e).fontSize) / (before[i] || 1),
      );
      const sorted = [...ratios].sort((a, b) => a - b);
      const clipped: { selector: string; html: string; detail: string }[] = [];
      for (const e of textEls) {
        let cur: Element | null = e;
        while (cur && cur !== document.body) {
          const st = getComputedStyle(cur);
          const hidesX = st.overflowX === 'hidden' || st.overflowX === 'clip';
          const hidesY = st.overflowY === 'hidden' || st.overflowY === 'clip';
          const el = cur as HTMLElement;
          if (
            (hidesX && el.scrollWidth > el.clientWidth + 1) ||
            (hidesY && el.scrollHeight > el.clientHeight + 1)
          ) {
            if (!clipped.some((c) => c.selector === pathOf(cur as Element))) {
              clipped.push({
                selector: pathOf(cur),
                html: startTag(cur),
                detail: `scroll ${el.scrollWidth}×${el.scrollHeight} > área ${el.clientWidth}×${el.clientHeight}`,
              });
            }
            break;
          }
          cur = cur.parentElement;
        }
        if (clipped.length >= 20) break;
      }
      const hiddenControls = controls
        .filter((c) => !visible(c))
        .slice(0, 20)
        .map((c) => ({ selector: pathOf(c), html: startTag(c) }));
      const result = {
        hasText,
        meta,
        metaRestricts,
        scaleSamples: samples.length,
        medianScale: sorted.length ? (sorted[Math.floor(sorted.length / 2)] as number) : null,
        minScale: sorted.length ? (sorted[0] as number) : null,
        overflowBefore,
        overflowAfter: document.documentElement.scrollWidth > window.innerWidth + 1,
        pageWidthAfter: document.documentElement.scrollWidth,
        clipped,
        hiddenControls,
      };
      root.style.fontSize = original;
      return result;
    }, TARGET_SCALE);

    if (!m.hasText) {
      return {
        status: 'not-applicable',
        reason: 'Nenhum texto visível encontrado no documento principal.',
      };
    }
    const step = 'Definir font-size do elemento html como 200% do valor calculado e medir.';
    const occurrences: OccurrenceInput[] = [];
    if (m.metaRestricts) {
      occurrences.push({
        cause: 'zoom-meta-restricts',
        message: `A meta viewport restringe a ampliação ("${m.meta ?? ''}"). Indício de barreira no celular; não prova falha de 1.4.4.`,
        evidence: {
          selector: 'meta[name="viewport"]',
          html: `<meta name="viewport" content="${m.meta ?? ''}">`,
          measurement: { name: 'meta viewport', value: m.meta },
          threshold: 'user-scalable diferente de no/0 e maximum-scale ≥ 2',
          reproductionStep: 'Ler o conteúdo de meta[name="viewport"].',
        },
      });
    }
    for (const c of m.clipped.slice(0, MAX_FINDINGS)) {
      occurrences.push({
        cause: 'zoom-text-clipped',
        message: `Texto cortado após a simulação de 200%: ${c.detail}.`,
        evidence: { selector: c.selector, html: c.html, reproductionStep: step },
      });
    }
    if (m.overflowAfter && !m.overflowBefore) {
      occurrences.push({
        cause: 'zoom-horizontal-scroll',
        message: `Rolagem horizontal surgiu após a simulação (largura do documento ${m.pageWidthAfter}px > viewport ${ctx.viewport.width}px). Isolada, não prova falha de 1.4.4.`,
        evidence: {
          measurement: { name: 'largura do documento', value: m.pageWidthAfter, unit: 'px' },
          reproductionStep: step,
        },
      });
    }
    for (const c of m.hiddenControls.slice(0, MAX_FINDINGS)) {
      occurrences.push({
        cause: 'zoom-control-hidden',
        message: 'Controle visível antes da simulação ficou oculto ou sem área depois dela.',
        evidence: { selector: c.selector, html: c.html, reproductionStep: step },
      });
    }
    const reachedTarget = (m.minScale ?? 0) >= TARGET_SCALE - SCALE_TOLERANCE;
    const scaleText =
      m.medianScale === null
        ? 'sem amostras de texto'
        : `escala obtida: mediana ${m.medianScale.toFixed(2)}×, mínima ${(m.minScale ?? 0).toFixed(2)}× em ${m.scaleSamples} amostra(s)`;
    return {
      status: 'needs-review',
      completeness: reachedTarget ? 'complete' : 'partial',
      reason: `${occurrences.length} indício(s); ${scaleText}${reachedTarget ? '' : ' — parte do texto não chegou a 200% (provavelmente definido em px); limitação registrada'}. A aproximação não prova ausência nem presença de perda de conteúdo.`,
      occurrences,
      evidence: [
        {
          measurement: {
            name: 'escala mínima obtida',
            value: m.minScale === null ? null : Number(m.minScale.toFixed(2)),
            unit: '×',
          },
          threshold: `${TARGET_SCALE}× (200%)`,
          reproductionStep: step,
        },
      ],
    };
  },
};
