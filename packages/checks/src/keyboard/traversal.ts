import type { Page } from 'playwright';
import {
  AccessibilitySnapshot,
  describeElementInPage,
  truncateText,
  type AssertionCheck,
  type OccurrenceInput,
} from '@validador/core';
import { activeStop, pageIntact, sequenceText, TAB_BUDGET, tabSequence } from './focus.js';
import { INTERACTION_NOTE, KEYBOARD_BASE, UNDERSTANDING } from './shared.js';

const INTERACTIVE_ROLES = [
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'slider',
  'textbox',
  'combobox',
  'spinbutton',
  'searchbox',
];
// Tokens de role não distinguem caixa: role="TOOLBAR" é toolbar no Chromium.
const COMPOSITE =
  '[role="menu" i], [role="menubar" i], [role="listbox" i], [role="tablist" i], [role="toolbar" i], [role="grid" i], [role="treegrid" i], [role="tree" i], [role="radiogroup" i], [aria-activedescendant]';
const EXIT_KEYS = ['Shift+Tab', 'Escape', 'ArrowDown', 'ArrowRight'] as const;

export const traversalCheck: AssertionCheck = {
  interaction: true,
  meta: {
    ...KEYBOARD_BASE,
    id: 'keyboard-traversal',
    title: 'Navegação por Tab e indícios de armadilha',
    description:
      'Percorre a página com Tab e registra a sequência de foco, indícios de armadilha e elementos interativos que não recebem foco. Não reprova nesta versão: barreiras e alternativas não são descartáveis automaticamente.',
    method: [
      `Tab até ${TAB_BUDGET} vezes a partir do início do documento. ${INTERACTION_NOTE}`,
      '',
      '- **needs-review:** ciclo de foco que não inclui o início nem o fim do documento e do qual Shift+Tab, Escape e setas não saem (indício de armadilha; o critério 2.1.2 admite saída não padrão informada ao usuário, que o método não descarta); orçamento esgotado (não demonstra inacessibilidade); candidatos a 2.1.1 — papel interativo sem foco fora de widget composto, ou elemento com ouvinte de clique e cursor de ponteiro sem foco (ouvintes são candidatos, não prova).',
      '- **passed:** a sequência volta ao início dentro do orçamento, sem indícios. Não prova que todo o conteúdo é operável por teclado.',
      '- **not-applicable:** nenhum elemento focável.',
      '- **failed:** não usado nesta versão.',
    ].join('\n'),
    wcag: [
      { criterion: '2.1.1', level: 'A' },
      { criterion: '2.1.2', level: 'A' },
    ],
    severity: 'critical',
    confidence: 'medium',
    automationLevel: 'conclusive-capable',
    references: [
      UNDERSTANDING('keyboard', '2.1.1 Teclado'),
      UNDERSTANDING('no-keyboard-trap', '2.1.2 Sem bloqueio do teclado'),
    ],
    applicability: 'Toda página HTML carregada, no estado loaded.',
    exceptions: [
      'Contenção de foco em diálogo modal com saída por teclado não é armadilha.',
      'Itens de widgets compostos (menu, listbox, toolbar, grid, tablist, tree, radiogroup) usam foco por setas ou aria-activedescendant e não precisam receber Tab.',
      'Funções que dependem do caminho do movimento (2.1.1, exceção) não são distinguidas.',
    ],
    manualReview: [
      'Se todas as funções estão disponíveis por teclado (o método só vê o que recebe foco).',
      'Se um ciclo de foco é armadilha ou contenção legítima, e se há instrução para sair.',
    ],
  },

  async run(ctx) {
    const seq = await tabSequence(ctx.page);
    if (!pageIntact(ctx.page, ctx.finalUrl))
      throw new Error('A página navegou durante a navegação por teclado.');
    const occurrences: OccurrenceInput[] = [];
    const step = 'Pressionar Tab a partir do início do documento e registrar o elemento focado.';

    if (seq.cycleStart !== null) {
      const cycle = seq.stops.slice(seq.cycleStart);
      const cycleSet = new Set(cycle.map((s) => s.selector));
      const exits: string[] = [];
      for (const key of EXIT_KEYS) {
        const presses = key === 'Shift+Tab' ? cycle.length + 1 : 1;
        for (let i = 0; i < presses; i += 1) await ctx.page.keyboard.press(key);
        const now = await activeStop(ctx.page);
        if (now.isBody || !cycleSet.has(now.selector)) {
          exits.push(key);
          break;
        }
      }
      occurrences.push({
        cause: exits.length > 0 ? 'keyboard-focus-cycle' : 'keyboard-trap-indicator',
        message:
          exits.length > 0
            ? `Ciclo de foco interno (${cycle.length} elemento(s)) de que Tab não sai; saída por ${exits.join(', ')}.`
            : `Ciclo de foco interno (${cycle.length} elemento(s)) sem saída por Tab, Shift+Tab, Escape nem setas: indício de armadilha. Verifique se há instrução de saída.`,
        evidence: {
          selector: cycle[0]?.selector ?? 'body',
          html: cycle[0]?.startTag ?? '',
          measurement: { name: 'ciclo', value: sequenceText(cycle, 10) },
          reproductionStep: `${step} O foco repete o ciclo; testar Shift+Tab, Escape e setas.`,
        },
      });
    }
    if (seq.exhausted) {
      occurrences.push({
        cause: 'keyboard-budget-exhausted',
        message: `Orçamento de ${TAB_BUDGET} Tabs esgotado sem voltar ao início: não demonstra inacessibilidade.`,
        evidence: {
          measurement: { name: 'paradas registradas', value: seq.stops.length },
          threshold: `${TAB_BUDGET} Tabs`,
          reproductionStep: step,
        },
      });
    }

    // Candidatos a 2.1.1: papel interativo sem foco, fora de widget composto.
    const ax = await AccessibilitySnapshot.capture(ctx.page);
    try {
      const nodes = ax.exposed(...INTERACTIVE_ROLES).filter((n) => n.backendId !== null);
      const described = await ax.describe(nodes.map((n) => n.backendId as number));
      for (const n of nodes) {
        const info = described.get(n.backendId as number);
        if (!info || info.focusable || !info.rendered) continue;
        const composite = await ctx.page
          .locator(info.selector)
          .first()
          .evaluate((el, sel) => {
            if (el.closest(sel) !== null) return true;
            for (let n: Element | null = el; n; n = n.parentElement) {
              const v = (n.getAttribute('aria-disabled') ?? '').trim().toLowerCase();
              if (v !== '' && v !== 'false') return true;
            }
            return false;
          }, COMPOSITE)
          .catch(() => true);
        if (composite) continue;
        occurrences.push({
          cause: 'keyboard-role-not-focusable',
          message: `Elemento com papel ${n.role} não recebe foco por teclado (candidato; pode haver alternativa).`,
          evidence: { selector: info.selector, html: info.startTag, reproductionStep: step },
        });
        if (occurrences.length >= 40) break;
      }
    } finally {
      await ax.dispose();
    }
    // Candidatos por ouvinte de clique (D8): somente candidatos.
    for (const candidate of await clickCandidates(ctx.page)) {
      occurrences.push({
        cause: 'keyboard-click-without-focus',
        message:
          'Elemento com ouvinte de clique e cursor de ponteiro, sem foco por teclado (candidato; ouvinte não prova função nem ausência de alternativa).',
        evidence: {
          selector: candidate.selector,
          html: candidate.startTag,
          reproductionStep: step,
        },
      });
    }

    if (seq.stops.length === 0 && occurrences.length === 0) {
      return {
        status: 'not-applicable',
        reason: 'Nenhum elemento recebeu foco por Tab: a página não tem elementos focáveis.',
      };
    }
    const evidence = [
      {
        measurement: {
          name: 'sequência de foco',
          value: truncateText(sequenceText(seq.stops), 1500).text,
        },
        reproductionStep: step,
      },
    ];
    if (occurrences.length > 0) {
      return {
        status: 'needs-review',
        reason: `${seq.stops.length} parada(s) de foco; ${occurrences.length} indício(s) para revisão. Ciclos, orçamento e candidatos não demonstram barreira.`,
        occurrences,
        evidence,
      };
    }
    return {
      status: 'passed',
      reason: `A sequência de Tab percorreu ${seq.stops.length} parada(s) e voltou ao início, sem indícios. Não prova que todo o conteúdo é operável por teclado.`,
      evidence,
    };
  },
};

interface Candidate {
  selector: string;
  startTag: string;
}

/**
 * Elementos com cursor de ponteiro, sem foco nem ancestral/descendente interativo, que têm
 * ouvinte de clique ou ponteiro (CDP, sem alterar o documento). Só candidatos (D8).
 */
async function clickCandidates(page: Page): Promise<Candidate[]> {
  const cdp = await page.context().newCDPSession(page);
  const out: Candidate[] = [];
  try {
    const { result } = (await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const out = [];
        for (const el of document.body ? document.body.querySelectorAll('*') : []) {
          if (out.length >= 60) break;
          if (getComputedStyle(el).cursor !== 'pointer') continue;
          if (el.closest('a[href], button, input, select, textarea, summary, label, [tabindex], [contenteditable=""], [contenteditable="true" i], [contenteditable="plaintext-only" i]')) continue;
          if (el.querySelector('a[href], button, input, select, textarea, [tabindex]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          out.push(el);
        }
        return out;
      })()`,
    })) as { result: { objectId?: string } };
    if (!result.objectId) return out;
    const { result: props } = (await cdp.send('Runtime.getProperties', {
      objectId: result.objectId,
      ownProperties: true,
    })) as { result: { name: string; value?: { objectId?: string } }[] };
    for (const prop of props) {
      const objectId = prop.value?.objectId;
      if (!/^\d+$/.test(prop.name) || !objectId) continue;
      const { listeners } = (await cdp.send('DOMDebugger.getEventListeners', { objectId })) as {
        listeners: { type: string }[];
      };
      if (
        !listeners.some((l) =>
          ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'].includes(l.type),
        )
      ) {
        continue;
      }
      const { result: info } = (await cdp.send('Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: describeElementInPage.toString(),
        returnByValue: true,
      })) as { result: { value?: { selector: string; startTag: string } } };
      if (info.value) out.push({ selector: info.value.selector, startTag: info.value.startTag });
      if (out.length >= 20) break;
    }
  } finally {
    await cdp.detach().catch(() => undefined);
  }
  return out;
}
