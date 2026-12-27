import type { Page } from 'playwright';
import type { AssertionCheck } from '@validador/core';
import {
  activeWithin,
  pageIntact,
  TAB_BUDGET,
  tabSequence,
  tabTo,
  type TabSequence,
} from './focus.js';
import { INTERACTION_NOTE, KEYBOARD_BASE, UNDERSTANDING } from './shared.js';

interface MenuInfo {
  regionSelector: string | null;
  hrefs: string[];
}

/** Região controlada pelo gatilho e os destinos dos links nela (mesmo ocultos). */
function menuInfo(page: Page, trigger: string): Promise<MenuInfo> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const id = (el?.getAttribute('aria-controls') ?? '')
      .split(/\s+/)
      .find((x) => x && document.getElementById(x));
    const region = id ? document.getElementById(id) : null;
    return {
      regionSelector: id ? `#${CSS.escape(id)}` : null,
      hrefs: region
        ? Array.from(region.querySelectorAll('a[href]'), (a) => (a as HTMLAnchorElement).href)
        : [],
    };
  }, trigger);
}

function isOpen(page: Page, trigger: string, region: string | null): Promise<boolean> {
  return page.evaluate(
    ({ sel, reg }) => {
      const el = document.querySelector(sel);
      const expanded = el?.getAttribute('aria-expanded');
      if (expanded != null && expanded !== '' && expanded.toLowerCase() !== 'false') return true;
      const r = reg ? document.querySelector(reg) : null;
      return (
        r !== null && r.getClientRects().length > 0 && getComputedStyle(r).visibility !== 'hidden'
      );
    },
    { sel: trigger, reg: region },
  );
}

export const keyboardMenuCheck: AssertionCheck = {
  interaction: true,
  meta: {
    ...KEYBOARD_BASE,
    id: 'keyboard-menu',
    title: 'Menu operável por teclado',
    description:
      'Abre por teclado o menu detectado no M1 (gatilho de menu-open) e verifica se um item recebe foco por Tab ou por setas (foco composto).',
    method: [
      `Tab até o gatilho (até ${TAB_BUDGET} vezes); Enter e, se preciso, Espaço; confirma a abertura (aria-expanded="true" ou região controlada visível); procura um item da região por Tab, seta para baixo ou seta para a direita. ${INTERACTION_NOTE}`,
      '',
      '- **failed:** o menu não abre por teclado ou nenhum item é alcançável, **e** num ciclo completo de Tab nenhum destino do menu é alcançável por outro caminho.',
      '- **needs-review:** barreira com alternativa possível (destinos alcançáveis em outro lugar, ou ciclo incompleto); abertura ambígua.',
      '- **passed:** abre por teclado e um item recebe foco por Tab ou setas.',
      '- **not-applicable:** nenhum gatilho de menu detectado.',
    ].join('\n'),
    wcag: [{ criterion: '2.1.1', level: 'A' }],
    severity: 'critical',
    confidence: 'medium',
    automationLevel: 'conclusive-capable',
    references: [
      UNDERSTANDING('keyboard', '2.1.1 Teclado'),
      {
        title: 'WAI-ARIA APG — Menu Button',
        url: 'https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/',
      },
    ],
    applicability:
      'Páginas com gatilho de menu detectado pelo M1 (botão com aria-expanded que controla navegação).',
    exceptions: [
      'Itens de menu com foco por setas (roving tabindex, aria-activedescendant) não precisam receber Tab.',
    ],
    manualReview: [
      'Se as demais teclas do padrão (Escape, Home/End) funcionam; não são exigidas pelo 2.1.1.',
    ],
  },

  async run(ctx) {
    const trigger = ctx.triggers['menu-open'];
    if (!trigger) {
      return {
        status: 'not-applicable',
        reason: 'Nenhum gatilho de menu detectado nesta página e viewport (M1).',
      };
    }
    const page = ctx.page;
    const info = await menuInfo(page, trigger.selector);
    const step =
      'Pressionar Tab até o gatilho do menu, Enter/Espaço e procurar um item por Tab ou setas.';
    // Ciclo completo antes de qualquer ativação: base para avaliar alternativas sem recarregar
    // (recarregar seria uma navegação, bloqueada pela trava).
    const full: TabSequence = await tabSequence(page);
    const reach = await tabTo(page, trigger.selector);
    let barrier: string | null = null;
    let opened = false;
    let via = '';
    if (!reach.reached) {
      barrier = reach.sequence.exhausted
        ? `O gatilho não recebeu foco em ${TAB_BUDGET} Tabs (orçamento esgotado).`
        : 'O gatilho do menu não está na sequência de Tab.';
    } else {
      for (const key of ['Enter', ' '] as const) {
        await page.keyboard.press(key);
        await page.waitForTimeout(200);
        if (!pageIntact(page, ctx.finalUrl))
          throw new Error('A interação com o menu navegou para outra página.');
        if (await isOpen(page, trigger.selector, info.regionSelector)) {
          opened = true;
          break;
        }
      }
      if (!opened) barrier = 'O menu não abre com Enter nem com Espaço.';
      else if (info.regionSelector) {
        // Setas primeiro (foco composto, padrão menu button), sempre a partir do gatilho.
        for (const key of ['ArrowDown', 'ArrowRight', 'Tab'] as const) {
          await page.evaluate(
            (sel) => (document.querySelector(sel) as HTMLElement | null)?.focus(),
            trigger.selector,
          );
          await page.keyboard.press(key);
          if (await activeWithin(page, info.regionSelector)) {
            via = key;
            break;
          }
        }
        if (!via) barrier = 'Com o menu aberto, nenhum item recebe foco por Tab nem por setas.';
      } else {
        via = 'Tab';
      }
    }
    const evidence = {
      selector: trigger.selector,
      measurement: { name: 'destinos do menu', value: info.hrefs.length },
      reproductionStep: step,
    };
    if (!barrier) {
      return {
        status: 'passed',
        reason: `O menu abre por teclado e um item recebe foco por ${via === 'Tab' ? 'Tab' : `seta (${via})`}.`,
        evidence: [evidence],
      };
    }
    // Alternativa: os destinos do menu são alcançáveis por Tab em outro lugar?
    const alternative = full.stops.some(
      (s) =>
        s.href !== null &&
        info.hrefs.includes(s.href) &&
        !(info.regionSelector && s.selector.startsWith(info.regionSelector)),
    );
    const cause = 'menu-not-keyboard-operable';
    if (alternative || !full.completed || info.hrefs.length === 0) {
      return {
        status: 'needs-review',
        reason: `${barrier} ${alternative ? 'Os destinos do menu são alcançáveis por Tab em outro lugar da página.' : info.hrefs.length === 0 ? 'Não foi possível identificar os destinos do menu.' : 'O ciclo de Tab não se completou, então uma alternativa não pôde ser descartada.'}`,
        occurrences: [{ cause, message: barrier, evidence }],
      };
    }
    return {
      status: 'failed',
      reason: `${barrier} Num ciclo completo de Tab, nenhum dos ${info.hrefs.length} destino(s) do menu é alcançável por outro caminho.`,
      occurrences: [
        {
          cause,
          message: barrier,
          evidence: {
            ...evidence,
            suggestion:
              'Use um botão focável que abra o menu com Enter/Espaço e permita alcançar os itens por Tab ou setas.',
          },
        },
      ],
    };
  },
};
