import type { Page } from 'playwright';

/** Estados que o M1 tenta alcançar, nesta ordem. */
export const INTERACTIVE_STATES = ['menu-open', 'modal-open'] as const;
export type InteractiveState = (typeof INTERACTIVE_STATES)[number];

export interface StateTrigger {
  selector: string;
  label: string;
}

/**
 * Procura, sem interagir, gatilhos genéricos de menu e de diálogo. Critérios
 * baseados apenas em semântica ARIA/HTML, sem classes ou marcas de plataforma.
 */
export async function detectTriggers(
  page: Page,
): Promise<Partial<Record<InteractiveState, StateTrigger>>> {
  return page.evaluate(() => {
    const cssEscape = (v: string) => CSS.escape(v);
    const pathOf = (node: Element): string => {
      if (node.id && document.querySelectorAll(`#${cssEscape(node.id)}`).length === 1) {
        return `#${cssEscape(node.id)}`;
      }
      const parts: string[] = [];
      let cur: Element | null = node;
      while (cur && cur.localName !== 'html') {
        const parent: Element | null = cur.parentElement;
        if (!parent) break;
        const tag = cur.localName;
        const same = Array.from(parent.children).filter((c) => c.localName === tag);
        parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
        if (parent.id && document.querySelectorAll(`#${cssEscape(parent.id)}`).length === 1) {
          parts.unshift(`#${cssEscape(parent.id)}`);
          break;
        }
        cur = parent;
      }
      return parts.join(' > ');
    };
    const visible = (el: Element) =>
      el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const safe = (el: Element) => {
      if (el.closest('a[href]')) return false;
      if ((el as HTMLButtonElement).disabled) return false;
      if (el.localName === 'button') {
        const type = (el.getAttribute('type') ?? '').toLowerCase();
        if (type === 'submit' || type === 'reset') return false;
        if (el.closest('form') && type !== 'button') return false;
      }
      if (el.localName === 'input') return false;
      return true;
    };
    const controlled = (el: Element) =>
      (el.getAttribute('aria-controls') ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => document.getElementById(id))
        .filter((x): x is HTMLElement => x !== null);
    const label = (el: Element) =>
      (el.getAttribute('aria-label') ?? el.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
    const isDialog = (el: Element) =>
      el.localName === 'dialog' ||
      ['dialog', 'alertdialog'].includes(el.getAttribute('role') ?? '') ||
      el.getAttribute('aria-modal') === 'true';

    const candidates = Array.from(document.querySelectorAll('button, [role="button"]')).filter(
      (el) => visible(el) && safe(el),
    );
    const out: Partial<Record<'menu-open' | 'modal-open', { selector: string; label: string }>> =
      {};
    for (const el of candidates) {
      const targets = controlled(el);
      if (
        !out['modal-open'] &&
        (el.getAttribute('aria-haspopup') === 'dialog' || targets.some(isDialog))
      ) {
        out['modal-open'] = { selector: pathOf(el), label: label(el) };
        continue;
      }
      if (!out['menu-open'] && el.getAttribute('aria-expanded') === 'false') {
        const controlsNav = targets.some(
          (t) =>
            t.localName === 'nav' ||
            ['navigation', 'menu', 'menubar'].includes(t.getAttribute('role') ?? '') ||
            t.querySelectorAll('a[href]').length >= 2,
        );
        if (controlsNav || el.closest('header, nav, [role="navigation"], [role="banner"]')) {
          out['menu-open'] = { selector: pathOf(el), label: label(el) };
        }
      }
    }
    return out;
  });
}

/**
 * Bloqueia, nesta página, qualquer navegação do quadro principal após o
 * carregamento (inclusive de mesma origem) e fecha janelas novas. As demais
 * requisições seguem para as regras do contexto.
 */
export async function lockNavigation(page: Page): Promise<void> {
  await page.route('**/*', (route) => {
    const request = route.request();
    let mainFrameNavigation: boolean;
    try {
      mainFrameNavigation = request.isNavigationRequest() && request.frame().parentFrame() === null;
    } catch {
      // Requisições sem quadro associado (ex.: workers) não são navegações.
      mainFrameNavigation = false;
    }
    return mainFrameNavigation ? route.abort('blockedbyclient') : route.fallback();
  });
  page.on('popup', (popup) => void popup.close().catch(() => undefined));
}

/** Aciona o gatilho e confirma que o estado foi alcançado. */
export async function enterState(
  page: Page,
  state: InteractiveState,
  trigger: StateTrigger,
): Promise<{ reached: boolean; detail: string }> {
  await lockNavigation(page);
  const target = page.locator(trigger.selector).first();
  if ((await target.count()) === 0) return { reached: false, detail: 'gatilho não encontrado' };
  await target.click({ timeout: 5_000 });
  await page.waitForTimeout(300);
  const reached = await target.evaluate((el, which) => {
    const visible = (e: Element) =>
      e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    if (which === 'menu-open') {
      if (el.getAttribute('aria-expanded') === 'true') return true;
      return (el.getAttribute('aria-controls') ?? '').split(/\s+/).some((id) => {
        const t = id ? document.getElementById(id) : null;
        return t !== null && visible(t);
      });
    }
    return Array.from(
      document.querySelectorAll(
        'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]',
      ),
    ).some(visible);
  }, state);
  return {
    reached,
    detail: reached
      ? `estado alcançado após clique em ${trigger.selector}`
      : `clique em ${trigger.selector} não produziu o estado esperado`,
  };
}
