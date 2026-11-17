import type {
  AssertionCheckMeta,
  AssertionOutcome,
  CheckContext,
  EvidenceInput,
  OccurrenceInput,
} from '@validador/core';

/**
 * Captura de um par antes/depois da mesma unidade (arquivos `<unitId>-antes.png` e
 * `<unitId>-depois.png`). Cada imagem registra as condições efetivas em que foi tirada.
 * Sem pasta de saída ou com o limite de capturas atingido, devolve a evidência sem imagem.
 */
export async function pairShot(
  ctx: CheckContext,
  label: 'antes' | 'depois',
  conditions: string,
): Promise<EvidenceInput> {
  const shot = await ctx.capture({ name: label });
  return {
    measurement: { name: `captura ${label}`, value: conditions },
    reproductionStep: `Captura "${label}" do viewport: ${conditions}.`,
    ...(shot ? { screenshot: shot } : {}),
  };
}

/** Aguarda dois quadros para o layout refletir uma mudança de viewport ou estilo. */
export const settle = (ctx: CheckContext) =>
  ctx.page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

export function visualMeta(
  id: string,
  title: string,
  criterion: string,
  level: 'A' | 'AA' | 'AAA',
  slug: string,
  method: string,
  human = false,
): AssertionCheckMeta {
  return {
    id,
    title,
    description: title,
    kind: 'assertion',
    family: id.startsWith('pointer') ? 'pointer' : 'layout',
    normative: 'wcag',
    wcag: [{ criterion, level }],
    nbr: [],
    severity: 'serious',
    confidence: human ? 'low' : 'medium',
    automationLevel: human ? 'human-review-required' : 'conclusive-capable',
    aggregator: false,
    version: '1.0.0',
    method,
    applicability:
      'Documento principal no estado loaded; condições efetivas registradas na reprodução.',
    references: [
      {
        title: `WCAG 2.2 — ${criterion}`,
        url: `https://www.w3.org/WAI/WCAG22/Understanding/${slug}.html`,
      },
    ],
    exceptions: [
      'Frames e shadow DOM não são inspecionados por este método. Casos ambíguos exigem revisão.',
    ],
    manualReview: [
      'Aprovação limitada ao procedimento e à amostra observados; não declara conformidade integral.',
    ],
  };
}

/** Função serializável: apenas inventário geométrico no documento principal. */
export function inspectVisualPage() {
  // Texto só para leitor de tela (padrão "visually hidden": recorte nulo ou caixa de até
  // 1×1 px com overflow oculto) não é texto visual e não entra nas medições de layout.
  const visuallyHidden = (el: Element) => {
    for (let cur: Element | null = el; cur && cur !== document.body; cur = cur.parentElement) {
      const s = getComputedStyle(cur);
      const r = cur.getBoundingClientRect();
      const clipped =
        /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(s.clip) ||
        /inset\((50|100)%/.test(s.clipPath);
      const tiny =
        r.width <= 1 &&
        r.height <= 1 &&
        (['hidden', 'clip'].includes(s.overflowX) || ['hidden', 'clip'].includes(s.overflowY));
      if (clipped || tiny) return true;
    }
    return false;
  };
  const visible = (el: Element) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      s.display !== 'none' &&
      s.visibility === 'visible' &&
      Number(s.opacity) > 0 &&
      !visuallyHidden(el)
    );
  };
  const selector = (el: Element): string => {
    if (el.id && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1)
      return `#${CSS.escape(el.id)}`;
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && cur !== document.documentElement) {
      const parent: Element | null = cur.parentElement;
      if (!parent) break;
      parts.unshift(`${cur.localName}:nth-child(${Array.from(parent.children).indexOf(cur) + 1})`);
      cur = parent;
    }
    return parts.join(' > ') || 'html';
  };
  const all = Array.from(document.querySelectorAll('*'));
  const texts = all.filter(
    (el) =>
      visible(el) &&
      Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()),
  );
  const rows = texts.slice(0, 300).map((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    let clipped = false;
    let clipper = '';
    let uncertain = false;
    // Retângulos do texto do elemento, sem os de descendentes visualmente ocultos.
    const rects: DOMRect[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim() || (n.parentElement && visuallyHidden(n.parentElement))) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      rects.push(...Array.from(range.getClientRects()));
    }
    for (
      let parent: Element | null = el;
      parent && parent !== document.documentElement;
      parent = parent.parentElement
    ) {
      const ps = getComputedStyle(parent);
      const pr = parent.getBoundingClientRect();
      if (
        parent.matches('button,input,select,textarea') ||
        ps.textOverflow === 'ellipsis' ||
        ps.transform !== 'none'
      )
        uncertain = true;
      const x = ['hidden', 'clip'].includes(ps.overflowX);
      const y = ['hidden', 'clip'].includes(ps.overflowY);
      if (
        rects.some(
          (rr) =>
            (x && (rr.right > pr.right + 2 || rr.left < pr.left - 2)) ||
            (y && (rr.bottom > pr.bottom + 2 || rr.top < pr.top - 2)),
        )
      ) {
        clipped = true;
        clipper = selector(parent);
      }
    }
    const exceptional = !!el.closest('table,pre,code,svg,canvas,[role="grid"],[role="toolbar"]');
    return {
      selector: selector(el),
      html: el.outerHTML.slice(0, 300),
      text: (el.textContent ?? '').trim().slice(0, 120),
      font: parseFloat(s.fontSize),
      width: r.width,
      height: r.height,
      x: r.x,
      y: r.y,
      clipped,
      clipper,
      uncertain,
      exceptional,
      overflow: rects.some((rr) => rr.right > innerWidth + 2 || rr.left < -2),
      nowrap: s.whiteSpace === 'nowrap' || s.whiteSpace === 'pre',
      writingMode: s.writingMode,
    };
  });
  return {
    rows,
    total: texts.length,
    width: innerWidth,
    height: innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    unsupported:
      all.some((el) => el.shadowRoot !== null) || document.querySelector('iframe,frame') !== null,
  };
}
export type VisualRow = ReturnType<typeof inspectVisualPage>['rows'][number];
export function occurrence(
  row: Pick<VisualRow, 'selector' | 'html'>,
  cause: string,
  message: string,
  step: string,
): OccurrenceInput {
  return {
    cause,
    message,
    evidence: { selector: row.selector, html: row.html, reproductionStep: step },
  };
}
export async function visualResult(
  ctx: CheckContext,
  status: AssertionOutcome['status'],
  reason: string,
  occurrences: OccurrenceInput[] = [],
  partial = false,
  extraEvidence: EvidenceInput[] = [],
): Promise<AssertionOutcome> {
  if (status === 'failed' || status === 'needs-review') {
    for (const o of occurrences.slice(0, 20)) {
      const el = ctx.page.locator(o.evidence.selector ?? 'html').first();
      const box = await el.boundingBox().catch(() => null);
      const shot = await ctx.capture(box ? { highlight: box } : undefined);
      if (shot) o.evidence.screenshot = shot;
    }
  }
  return {
    status,
    reason,
    occurrences,
    ...(partial ? { completeness: 'partial' as const } : {}),
    evidence: [
      {
        reproductionStep: 'Repetir a medição no documento principal nas condições indicadas.',
        measurement: { name: 'ocorrências observadas', value: occurrences.length },
      },
      ...extraEvidence,
    ],
  };
}
