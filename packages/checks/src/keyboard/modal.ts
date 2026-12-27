import type { Page } from 'playwright';
import {
  AccessibilitySnapshot,
  describeElementInPage,
  type AssertionCheck,
  type OccurrenceInput,
} from '@validador/core';
import { activeStop, pageIntact, TAB_BUDGET, tabTo } from './focus.js';
import { INTERACTION_NOTE, KEYBOARD_BASE, UNDERSTANDING } from './shared.js';

// role e aria-modal são tokens ARIA sem distinção de caixa; o Chromium expõe
// modal para qualquer aria-modal presente, não vazio e diferente de "false".
const DIALOG =
  'dialog[open], [role="dialog" i], [role="alertdialog" i], [aria-modal]:not([aria-modal=""]):not([aria-modal="false" i])';
// Controle de fechar: termo em qualquer posição do nome ("Salvar e fechar",
// "Clique para fechar", "Fechar janela"). A negação invalida só o termo
// correspondente, na mesma oração: "Não fechar" não é controle de fechar,
// mas em "Fechar sem cancelar" o "fechar" não está negado e conta. Por isso
// o padrão procura um termo cuja oração (desde o início ou do último ,/;
// ou pontuação final de frase: ponto, exclamação ou interrogação) não tenha
// negação antes dele: em "Não salvar. Fechar janela", "Não salvar! Fechar
// janela" e "Não salvar? Fechar janela" a negação é da frase anterior e não
// esconde o fechar.
// O "no" inglês nega colado no termo ("No fechar", "No close") e nas locuções "No need to close" / "No way
// to close", em que o termo vem depois de need/way + to; já em "Clique
// no botão para fechar" e "Clique no X para fechar" ele é a contração
// portuguesa em+o, seguida do objeto clicado, e não pode esconder o
// controle de fechar.
export const CLOSE_NAME =
  /(?:^|[,;.!?])(?:(?!\b(?:não|nao|sem|nunca|jamais|not|never|don't|do not|no\s+(?:(?:need|way)\s+to\s+)?(?:fechar|close|cancelar|cancel|sair))\b)[^,;.!?])*\b(?:fechar|close|cancelar|cancel|sair)\b|^×$|^x$/i;

async function openDialog(
  page: Page,
): Promise<{ selector: string; modal: boolean; focusables: number } | null> {
  const handle = await page.evaluateHandle((sel) => {
    const visible = (e: Element) =>
      e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    return Array.from(document.querySelectorAll(sel)).find(visible) ?? null;
  }, DIALOG);
  const el = handle.asElement();
  if (!el) {
    await handle.dispose();
    return null;
  }
  try {
    const info = await el.evaluate(describeElementInPage);
    const extra = await el.evaluate((d) => {
      const ariaModal = d.getAttribute('aria-modal');
      return {
        modal:
          d.matches(':modal') ||
          (ariaModal !== null && ariaModal !== '' && ariaModal.toLowerCase() !== 'false'),
        focusables: d.querySelectorAll(
          'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ).length,
      };
    });
    return { selector: info.selector, ...extra };
  } finally {
    await handle.dispose();
  }
}

const activeIn = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const d = document.querySelector(sel);
    const a = document.activeElement;
    return d !== null && a !== null && d.contains(a);
  }, selector);

export const keyboardModalCheck: AssertionCheck = {
  interaction: true,
  meta: {
    ...KEYBOARD_BASE,
    id: 'keyboard-modal',
    version: '1.1.0',
    title: 'Diálogo operável por teclado',
    description:
      'Abre por teclado o diálogo detectado no M1 (gatilho de modal-open) e verifica nome, entrada do foco, contenção, saída por teclado e retorno do foco.',
    method: [
      `Tab até o gatilho (até ${TAB_BUDGET} vezes), Enter (e Espaço). Com o diálogo aberto: nome acessível; foco dentro do diálogo; Tab repetido (contenção se modal); Escape ou controle de fechar focado com Enter; foco de volta ao gatilho. ${INTERACTION_NOTE}`,
      '',
      '- **needs-review:** não abre por teclado; diálogo sem nome; foco não entra; foco escapa de diálogo modal; sem saída por Escape nem controle de fechar (indício de armadilha: saída não padrão informada não é descartável); foco não volta ao gatilho.',
      '- **passed:** abre por teclado, tem nome, o foco entra, há saída por teclado e o foco volta ao gatilho.',
      '- **not-applicable:** nenhum gatilho de diálogo detectado.',
      '- **failed:** não usado nesta versão.',
    ].join('\n'),
    wcag: [
      { criterion: '2.1.2', level: 'A' },
      { criterion: '2.4.3', level: 'A' },
      { criterion: '4.1.2', level: 'A' },
    ],
    severity: 'serious',
    confidence: 'medium',
    automationLevel: 'conclusive-capable',
    references: [
      UNDERSTANDING('no-keyboard-trap', '2.1.2 Sem bloqueio do teclado'),
      {
        title: 'WAI-ARIA APG — Dialog (Modal)',
        url: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/',
      },
    ],
    applicability: 'Páginas com gatilho de diálogo detectado pelo M1.',
    exceptions: [
      'Diálogo não modal não precisa conter o foco.',
      'Nome do diálogo: o axe trata aria-dialog-name como boa prática.',
    ],
    manualReview: [
      'Se o conteúdo do diálogo é operável por teclado e se a ordem dentro dele faz sentido.',
    ],
  },

  async run(ctx) {
    const trigger = ctx.triggers['modal-open'];
    if (!trigger)
      return {
        status: 'not-applicable',
        reason: 'Nenhum gatilho de diálogo detectado nesta página e viewport (M1).',
      };
    const page = ctx.page;
    const step =
      'Pressionar Tab até o gatilho, Enter, e testar Tab, Escape e o controle de fechar.';
    const indications: OccurrenceInput[] = [];
    const flag = (cause: string, message: string, selector = trigger.selector) =>
      indications.push({ cause, message, evidence: { selector, reproductionStep: step } });

    const reach = await tabTo(page, trigger.selector);
    if (!reach.reached) {
      flag(
        'modal-trigger-not-focusable',
        reach.sequence.exhausted
          ? `O gatilho não recebeu foco em ${TAB_BUDGET} Tabs.`
          : 'O gatilho do diálogo não está na sequência de Tab.',
      );
      return {
        status: 'needs-review',
        reason: 'Não foi possível abrir o diálogo por teclado.',
        occurrences: indications,
      };
    }
    let dialog = null;
    for (const key of ['Enter', ' '] as const) {
      await page.keyboard.press(key);
      await page.waitForTimeout(200);
      if (!pageIntact(page, ctx.finalUrl))
        throw new Error('A interação com o diálogo navegou para outra página.');
      dialog = await openDialog(page);
      if (dialog) break;
    }
    if (!dialog) {
      flag(
        'modal-not-opened-by-keyboard',
        'O diálogo não abre com Enter nem com Espaço no gatilho focado.',
      );
      return {
        status: 'needs-review',
        reason: 'O diálogo não abriu por teclado.',
        occurrences: indications,
      };
    }
    const ax = await AccessibilitySnapshot.capture(page);
    const named = ax.exposed('dialog', 'alertdialog').some((n) => n.name !== '');
    await ax.dispose();
    if (!named) flag('dialog-no-name', 'O diálogo não tem nome acessível.', dialog.selector);
    if (!(await activeIn(page, dialog.selector)))
      flag('modal-focus-not-moved', 'O foco não entrou no diálogo ao abrir.', dialog.selector);
    if (dialog.modal) {
      for (let i = 0; i < dialog.focusables + 2; i += 1) {
        await page.keyboard.press('Tab');
        // Ir para o corpo do documento corresponde à interface do navegador (comportamento
        // padrão de dialog modal no Chromium); só conta como escape outro elemento da página.
        const now = await activeStop(page);
        if (!now.isBody && !(await activeIn(page, dialog.selector))) {
          flag(
            'modal-focus-escapes',
            `O foco sai do diálogo modal para ${now.selector} com Tab.`,
            dialog.selector,
          );
          break;
        }
      }
    }
    const closed = () =>
      page.evaluate((sel) => {
        const d = document.querySelector(sel);
        return (
          !d ||
          d.getClientRects().length === 0 ||
          (d.localName === 'dialog' && !(d as HTMLDialogElement).open)
        );
      }, dialog.selector);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    let exit = (await closed()) ? 'Escape' : '';
    if (!exit) {
      const closeCtl = await page.evaluate(
        ({ sel, pattern }) => {
          const re = new RegExp(pattern, 'i');
          const d = document.querySelector(sel);
          const ctl = d
            ? Array.from(d.querySelectorAll('button, [role="button" i], a[href]')).find((b) =>
                re.test((b.getAttribute('aria-label') ?? b.textContent ?? '').trim()),
              )
            : undefined;
          if (!ctl) return false;
          (ctl as HTMLElement).focus();
          return true;
        },
        { sel: dialog.selector, pattern: CLOSE_NAME.source },
      );
      if (closeCtl) {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        if (await closed()) exit = 'controle de fechar';
      }
    }
    if (!exit)
      flag(
        'modal-no-keyboard-exit',
        'Sem saída por Escape nem por controle de fechar: indício de armadilha.',
        dialog.selector,
      );
    else {
      const now = await activeStop(page);
      const back = await page.evaluate(
        (sel) => document.activeElement === document.querySelector(sel),
        trigger.selector,
      );
      if (!back)
        flag(
          'modal-focus-not-returned',
          `Após fechar, o foco foi para ${now.selector}, não para o gatilho.`,
        );
    }
    if (!pageIntact(page, ctx.finalUrl))
      throw new Error('A interação com o diálogo navegou para outra página.');
    if (indications.length > 0) {
      return {
        status: 'needs-review',
        reason: `${indications.length} indício(s) no diálogo operado por teclado.`,
        occurrences: indications,
      };
    }
    return {
      status: 'passed',
      reason: `O diálogo abre por teclado, tem nome, recebe o foco, fecha por ${exit} e devolve o foco ao gatilho.`,
      evidence: [{ selector: dialog.selector, reproductionStep: step }],
    };
  },
};
