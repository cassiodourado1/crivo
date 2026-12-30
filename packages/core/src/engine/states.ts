import type { Page } from 'playwright';
import { comPrazo, OPERATION_TIMEOUT_MS } from './prazo.js';

/** Estados que o M1 tenta alcançar, nesta ordem. */
export const INTERACTIVE_STATES = ['menu-open', 'modal-open', 'form-empty-validated'] as const;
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
  timeoutMs: number = OPERATION_TIMEOUT_MS,
): Promise<Partial<Record<InteractiveState, StateTrigger>>> {
  // Leitura única do DOM com prazo: renderer que não responde vira falha de
  // detecção registrada (limitação), não auditoria pendurada.
  const leitura = page.evaluate(() => {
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
    // role e aria-modal são tokens ARIA sem distinção de caixa; o Chromium
    // expõe modal para qualquer aria-modal presente, não vazio e != "false".
    const isDialog = (el: Element) => {
      const ariaModal = el.getAttribute('aria-modal');
      return (
        el.localName === 'dialog' ||
        ['dialog', 'alertdialog'].includes((el.getAttribute('role') ?? '').toLowerCase()) ||
        (ariaModal !== null && ariaModal !== '' && ariaModal.toLowerCase() !== 'false')
      );
    };

    const candidates = Array.from(document.querySelectorAll('button, [role="button" i]')).filter(
      (el) => visible(el) && safe(el),
    );
    const out: Partial<
      Record<
        'menu-open' | 'modal-open' | 'form-empty-validated',
        { selector: string; label: string }
      >
    > = {};
    for (const el of candidates) {
      const targets = controlled(el);
      if (
        !out['modal-open'] &&
        ((el.getAttribute('aria-haspopup') ?? '').toLowerCase() === 'dialog' ||
          targets.some(isDialog))
      ) {
        out['modal-open'] = { selector: pathOf(el), label: label(el) };
        continue;
      }
      if (!out['menu-open'] && el.getAttribute('aria-expanded')?.toLowerCase() === 'false') {
        const controlsNav = targets.some(
          (t) =>
            t.localName === 'nav' ||
            ['navigation', 'menu', 'menubar'].includes(
              (t.getAttribute('role') ?? '').toLowerCase(),
            ) ||
            t.querySelectorAll('a[href]').length >= 2,
        );
        if (controlsNav || el.closest('header, nav, [role="navigation" i], [role="banner" i]')) {
          out['menu-open'] = { selector: pathOf(el), label: label(el) };
        }
      }
    }
    // Formulário: primeiro form visível com algum campo sujeito à validação nativa.
    for (const form of Array.from(document.forms)) {
      if (!visible(form)) continue;
      // Só campos de dados (botões também têm willValidate, mas não são campos).
      const validatable = Array.from(
        form.querySelectorAll(
          'input:not([type="hidden" i]):not([type="button" i]):not([type="submit" i]):not([type="reset" i]):not([type="image" i]), select, textarea',
        ),
      ).some((e) => (e as HTMLInputElement).willValidate === true);
      if (!validatable) continue;
      out['form-empty-validated'] = {
        selector: pathOf(form),
        label: (
          form.getAttribute('aria-label') ??
          form.getAttribute('name') ??
          form.id ??
          ''
        ).slice(0, 80),
      };
      break;
    }
    return out;
  });
  return comPrazo('detecção de gatilhos', timeoutMs, leitura);
}

/**
 * Aciona o gatilho e confirma que o estado foi alcançado. O chamador deve ter
 * armado o bloqueio de navegação do contexto descartável antes desta chamada.
 */
export async function enterState(
  page: Page,
  state: InteractiveState,
  trigger: StateTrigger,
  timeoutMs: number = OPERATION_TIMEOUT_MS,
): Promise<{ reached: boolean; detail: string }> {
  // Teto da transição inteira (contagem, bringToFront, cliques, avaliações e
  // validação): qualquer passo pendurado vira estado não alcançado com motivo,
  // e as unidades do estado ficam not-verified sem travar as demais.
  return comPrazo(`entrada no estado ${state}`, timeoutMs, () =>
    enterStateInterno(page, state, trigger),
  );
}

async function enterStateInterno(
  page: Page,
  state: InteractiveState,
  trigger: StateTrigger,
): Promise<{ reached: boolean; detail: string }> {
  const target = page.locator(trigger.selector).first();
  if ((await target.count()) === 0) return { reached: false, detail: 'gatilho não encontrado' };
  // Uma navegação bloqueada substitui a página por uma página de erro: o estado
  // deixa de ser observável. Registra a tentativa e não avalia a página de erro.
  const navigations: string[] = [];
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) navigations.push(r.url());
  });
  const blockedNavigation = () =>
    navigations.length > 0
      ? {
          reached: false,
          detail: `a interação tentou navegar para ${(navigations[0] ?? '').slice(0, 200)} (navegação bloqueada); o estado não pode ser observado`,
        }
      : null;
  if (state === 'form-empty-validated') {
    // A navegação disparada pelo JavaScript da página pode destruir o contexto de execução no
    // meio da validação ("Execution context was destroyed"): quando houve tentativa de navegar,
    // o motivo registrado é a navegação, não o erro do avaliador.
    try {
      const result = await validateEmptyForm(page, trigger);
      return blockedNavigation() ?? result;
    } catch (error) {
      const navegou = blockedNavigation();
      if (navegou) return navegou;
      throw error;
    }
  }
  // Página em contexto descartável pode nascer em segundo plano, sem quadros
  // de animação: o clique do Playwright espera estabilidade (2 rAF) e estoura
  // o prazo mesmo com o gatilho visível. Trazer para a frente retoma os quadros;
  // se ainda assim estourar, o clique forçado só entra com o gatilho visível,
  // habilitado (sem disabled nem aria-disabled nele ou num ancestral) e
  // recebendo o ponto central (hit-test), nunca coberto.
  await page.bringToFront().catch(() => undefined);
  try {
    await target.click({ timeout: 5_000, noWaitAfter: true });
  } catch (error) {
    const acionavel = await target
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (r.width === 0 || r.height === 0 || s.visibility === 'hidden' || s.display === 'none')
          return false;
        if ((el as HTMLButtonElement).disabled) return false;
        // aria-disabled (valor não vazio e != "false", como nas regras) nele
        // ou num ancestral: forçar o clique acionaria controle desativado.
        for (let n: Element | null = el; n; n = n.parentElement) {
          const v = (n.getAttribute('aria-disabled') ?? '').trim().toLowerCase();
          if (v !== '' && v !== 'false') return false;
        }
        const noPonto = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return noPonto !== null && (noPonto === el || el.contains(noPonto));
      })
      .catch(() => false);
    if (!acionavel) throw error;
    await target.click({ timeout: 5_000, noWaitAfter: true, force: true });
  }
  await new Promise((ok) => setTimeout(ok, 300));
  const navigated = blockedNavigation();
  if (navigated) return navigated;
  const reached = await target.evaluate((el, which) => {
    const visible = (e: Element) =>
      e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    if (which === 'menu-open') {
      const expanded = el.getAttribute('aria-expanded');
      if (expanded !== null && expanded !== '' && expanded.toLowerCase() !== 'false') return true;
      return (el.getAttribute('aria-controls') ?? '').split(/\s+/).some((id) => {
        const t = id ? document.getElementById(id) : null;
        return t !== null && visible(t);
      });
    }
    return Array.from(
      document.querySelectorAll(
        'dialog[open], [role="dialog" i], [role="alertdialog" i], [aria-modal]:not([aria-modal=""]):not([aria-modal="false" i])',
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

/**
 * Validação nativa do formulário no estado em que foi carregado, sem envio:
 * somente `form.reportValidity()`. Nunca submit(), requestSubmit() nem clique em
 * botão de envio. Os eventos `invalid` disparados podem executar JavaScript da
 * página; as proteções do contexto (bloqueio de mutações, navegações e janelas)
 * continuam ativas.
 */
async function validateEmptyForm(
  page: Page,
  trigger: StateTrigger,
): Promise<{ reached: boolean; detail: string }> {
  const invalid = await page
    .locator(trigger.selector)
    .first()
    .evaluate((form) => {
      if (!(form instanceof HTMLFormElement)) return -1;
      form.reportValidity();
      return form.querySelectorAll(':invalid').length;
    });
  await new Promise((ok) => setTimeout(ok, 300));
  if (invalid < 0) return { reached: false, detail: `${trigger.selector} não é um formulário` };
  if (invalid === 0) {
    return {
      reached: false,
      detail: `reportValidity() em ${trigger.selector} não produziu campo inválido (sem restrição nativa violada no estado carregado); validação não observável sem preencher ou enviar`,
    };
  }
  return {
    reached: true,
    detail: `reportValidity() em ${trigger.selector}: ${invalid} campo(s) inválido(s), sem envio`,
  };
}
