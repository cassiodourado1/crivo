import type { Page } from 'playwright';

/** Orçamento de Tab por unidade (catálogo M2, D7). */
export const TAB_BUDGET = 150;
/** Paradas medidas nas regras visuais de foco (D7). */
export const MEASURED_STOPS = 40;

export interface FocusStop {
  selector: string;
  tag: string;
  role: string | null;
  tabindex: number | null;
  href: string | null;
  rect: { x: number; y: number; width: number; height: number };
  /** Elemento com área e sem visibility hidden. */
  visible: boolean;
  /** Retângulo dentro do viewport atual. */
  inViewport: boolean;
  /**
   * Por que o elemento focado não aparece, mesmo com área: ancestral com opacity 0, recortado
   * por ancestral com overflow, ou coberto por outro elemento no centro. null se aparece.
   */
  concealed: string | null;
  /** O foco está num iframe (conteúdo do frame não é inspecionado). */
  inFrame: boolean;
  isBody: boolean;
  /** Campo de edição de texto (input de texto, textarea, contenteditable). */
  editable: boolean;
  startTag: string;
}

/**
 * Descreve o elemento ativo, seguindo shadow roots abertos. Função autossuficiente
 * para `page.evaluate`.
 */
export function describeActiveInPage(): FocusStop {
  let el: Element | null = document.activeElement;
  while (el && (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot?.activeElement) {
    el = (el as Element & { shadowRoot: ShadowRoot }).shadowRoot.activeElement;
  }
  const node = el ?? document.body;
  const pathOf = (n: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = n;
    while (cur && cur.nodeType === 1) {
      if (cur.id && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
        parts.unshift(`#${CSS.escape(cur.id)}`);
        break;
      }
      if (cur.localName === 'html') {
        parts.unshift('html');
        break;
      }
      const parent: Element | null = cur.parentElement;
      if (!parent) {
        parts.unshift(cur.localName);
        break;
      }
      const tag = cur.localName;
      const same = Array.from(parent.children).filter((c) => c.localName === tag);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
      cur = parent;
    }
    return parts.join(' > ');
  };
  const r = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  const concealedBy = (): string | null => {
    if (!(r.width > 0 && r.height > 0)) return 'elemento sem área';
    if (style.visibility === 'hidden') return 'visibility: hidden';
    for (let a: Element | null = node; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (Number(s.opacity) === 0) return 'transparente (opacity 0, ex.: submenu fechado)';
      if (a !== node && s.overflow !== 'visible' && s.overflow !== '') {
        const b = a.getBoundingClientRect();
        const dentro =
          Math.max(0, Math.min(r.right, b.right) - Math.max(r.left, b.left)) *
          Math.max(0, Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top));
        if (dentro < 1) return 'recortado por um contêiner (overflow), ex.: submenu fechado';
      }
    }
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx >= 0 && cy >= 0 && cx < window.innerWidth && cy < window.innerHeight) {
      const topEl = document.elementFromPoint(cx, cy);
      if (topEl && topEl !== node && !node.contains(topEl) && !topEl.contains(node))
        return 'coberto por outro elemento';
    }
    return null;
  };
  const tabindexAttr = node.getAttribute('tabindex');
  // Inteiro HTML, como no navegador: "1abc" vale 1; sem dígito, inválido.
  const parsedTabindex = tabindexAttr === null ? null : /^\s*([+-]?\d+)/.exec(tabindexAttr);
  return {
    selector: pathOf(node),
    tag: node.localName,
    role: node.getAttribute('role'),
    tabindex: parsedTabindex === null ? null : Number(parsedTabindex[1]),
    href: node instanceof HTMLAnchorElement ? node.href : null,
    rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    visible: r.width > 0 && r.height > 0 && style.visibility !== 'hidden',
    inViewport:
      r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth,
    concealed: node === document.body || node === document.documentElement ? null : concealedBy(),
    inFrame: node.localName === 'iframe' || node.localName === 'frame',
    isBody: node === document.body || node === document.documentElement,
    editable:
      (node as HTMLElement).isContentEditable ||
      node.localName === 'textarea' ||
      (node.localName === 'input' &&
        ![
          'button',
          'submit',
          'reset',
          'checkbox',
          'radio',
          'range',
          'color',
          'file',
          'image',
        ].includes((node.getAttribute('type') ?? 'text').toLowerCase())),
    startTag: `<${node.localName}${Array.from(node.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`,
  };
}

/**
 * Espera a rolagem assentar depois de uma mudança de foco. Com `scroll-behavior: smooth`, o
 * navegador só começa a rolar no quadro seguinte ao Tab: medir na hora vê o elemento ainda fora
 * da tela e a página sem mudança. Observa só posições de rolagem (janela e contêineres ancestrais
 * do elemento focado), não a posição do elemento, para que animações contínuas (carrosséis) não
 * prendam a espera. Estável = 3 quadros seguidos iguais; limite de SCROLL_SETTLE_MAX_MS.
 */
export const SCROLL_SETTLE_MAX_MS = 1500;

export function settleScroll(page: Page): Promise<void> {
  return page.evaluate(
    (maxMs) =>
      new Promise<void>((resolve) => {
        const positions = () => {
          const out = [window.scrollX, window.scrollY];
          let el: Element | null = document.activeElement;
          while (el && el !== document.documentElement) {
            if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
              out.push(el.scrollLeft, el.scrollTop);
            el = el.parentElement;
          }
          return out.join(',');
        };
        const start = performance.now();
        let last = positions();
        let same = 0;
        const tick = () => {
          const now = positions();
          same = now === last ? same + 1 : 0;
          last = now;
          if (same >= 3 || performance.now() - start > maxMs) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    SCROLL_SETTLE_MAX_MS,
  );
}

export async function activeStop(page: Page): Promise<FocusStop> {
  await settleScroll(page);
  return page.evaluate(describeActiveInPage);
}

export interface TabSequence {
  stops: FocusStop[];
  /** A sequência voltou ao início do documento (ou ao primeiro elemento) no orçamento. */
  completed: boolean;
  /** Ciclo que não inclui o início do documento: índice onde o ciclo começa. */
  cycleStart: number | null;
  /** Orçamento esgotado sem completar nem fechar ciclo. */
  exhausted: boolean;
  presses: number;
}

/**
 * Pressiona Tab a partir do estado atual (página recém-carregada: início do documento)
 * até voltar ao início, fechar um ciclo interno ou esgotar o orçamento.
 */
export async function tabSequence(page: Page, budget = TAB_BUDGET): Promise<TabSequence> {
  const stops: FocusStop[] = [];
  const seen = new Map<string, number>();
  for (let presses = 1; presses <= budget; presses += 1) {
    await page.keyboard.press('Tab');
    const stop = await activeStop(page);
    if (stop.isBody) {
      // Volta ao corpo do documento: fim do ciclo. Sem paradas após 3 Tabs: nada focável.
      if (stops.length > 0 || presses >= 3) {
        return { stops, completed: true, cycleStart: null, exhausted: false, presses };
      }
      continue;
    }
    if (stops.length > 0 && stop.selector === stops[0]?.selector) {
      return { stops, completed: true, cycleStart: null, exhausted: false, presses };
    }
    const earlier = seen.get(stop.selector);
    if (earlier !== undefined) {
      return { stops, completed: false, cycleStart: earlier, exhausted: false, presses };
    }
    seen.set(stop.selector, stops.length);
    stops.push(stop);
  }
  return { stops, completed: false, cycleStart: null, exhausted: true, presses: budget };
}

/** O elemento ativo é (ou está dentro de) o elemento do seletor. */
export function activeWithin(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((sel) => {
    const target = document.querySelector(sel);
    let el: Element | null = document.activeElement;
    while (el && (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot?.activeElement) {
      el = (el as Element & { shadowRoot: ShadowRoot }).shadowRoot.activeElement;
    }
    return target !== null && el !== null && (target === el || target.contains(el));
  }, selector);
}

/** Tab até o elemento do seletor receber foco, dentro do orçamento. */
export async function tabTo(
  page: Page,
  selector: string,
  budget = TAB_BUDGET,
): Promise<{ reached: boolean; sequence: TabSequence }> {
  const stops: FocusStop[] = [];
  for (let presses = 1; presses <= budget; presses += 1) {
    await page.keyboard.press('Tab');
    if (await activeWithin(page, selector)) {
      return {
        reached: true,
        sequence: { stops, completed: false, cycleStart: null, exhausted: false, presses },
      };
    }
    const stop = await activeStop(page);
    // Volta ao corpo: ciclo completo. Sem paradas após 3 Tabs: nada focável.
    if (stop.isBody && (stops.length > 0 || presses >= 3)) {
      return {
        reached: false,
        sequence: { stops, completed: true, cycleStart: null, exhausted: false, presses },
      };
    }
    if (!stop.isBody) {
      if (stops.length > 0 && stop.selector === stops[0]?.selector) {
        return {
          reached: false,
          sequence: { stops, completed: true, cycleStart: null, exhausted: false, presses },
        };
      }
      stops.push(stop);
    }
  }
  return {
    reached: false,
    sequence: { stops, completed: false, cycleStart: null, exhausted: true, presses: budget },
  };
}

/** A página ainda é o documento auditado (uma navegação bloqueada a troca por página de erro). */
export function pageIntact(page: Page, finalUrl: string): boolean {
  const strip = (u: string) => u.split('#')[0];
  return strip(page.url()) === strip(finalUrl);
}

export const sequenceText = (stops: readonly FocusStop[], max = 30) =>
  stops
    .slice(0, max)
    .map((s) => s.selector)
    .join(' → ')
    .slice(0, 1500);
