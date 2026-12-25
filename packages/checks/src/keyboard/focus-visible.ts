import type { Page } from 'playwright';
import type { AssertionCheck, OccurrenceInput } from '@validador/core';
import { activeStop, MEASURED_STOPS, pageIntact, type FocusStop } from './focus.js';
import { INTERACTION_NOTE, KEYBOARD_BASE, UNDERSTANDING } from './shared.js';

const MARGIN = 8;

interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}

function clipFor(stop: FocusStop, viewport: { width: number; height: number }): Clip | null {
  const x = Math.max(0, Math.floor(stop.rect.x - MARGIN));
  const y = Math.max(0, Math.floor(stop.rect.y - MARGIN));
  const right = Math.min(viewport.width, Math.ceil(stop.rect.x + stop.rect.width + MARGIN));
  const bottom = Math.min(viewport.height, Math.ceil(stop.rect.y + stop.rect.height + MARGIN));
  return right - x >= 1 && bottom - y >= 1 ? { x, y, width: right - x, height: bottom - y } : null;
}

const blurActive = (page: Page) =>
  page.evaluate(() => {
    let el: Element | null = document.activeElement;
    while (el && (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot?.activeElement) {
      el = (el as Element & { shadowRoot: ShadowRoot }).shadowRoot.activeElement;
    }
    (window as unknown as { __validadorFoco?: Element | null }).__validadorFoco = el;
    (el as HTMLElement | null)?.blur();
  });
const refocus = (page: Page) =>
  page.evaluate(() => {
    const el = (window as unknown as { __validadorFoco?: HTMLElement | null }).__validadorFoco;
    el?.focus({ preventScroll: true });
  });

type Verdict = 'ok' | 'none' | 'unstable' | 'outside' | 'caret';

export const focusVisibleCheck: AssertionCheck = {
  interaction: true,
  meta: {
    ...KEYBOARD_BASE,
    id: 'keyboard-focus-visible',
    // 1.1.0: identifica foco em elemento escondido e evidência com o viewport destacado.
    version: '1.1.0',
    title: 'Indicador de foco visível',
    description:
      'Compara a página com e sem foco em cada parada de Tab para verificar se algo visível muda quando o elemento recebe foco. Só reprova quando nada visível muda em todo o viewport estável.',
    method: [
      `Para as primeiras ${MEASURED_STOPS} paradas de Tab: captura a área do elemento (margem de ${MARGIN} px) com foco, tira o foco com blur() sem rolar e captura de novo, duas vezes (estabilidade). Se a área mudou e está estável, a parada é aprovada. Caso contrário, repete com capturas do viewport inteiro. ${INTERACTION_NOTE}`,
      '',
      '- **failed:** numa parada, o viewport está estável e nenhum pixel do viewport muda entre com foco e sem foco. Se o elemento focado está escondido (opacity 0 num ancestral, recortado por overflow ou coberto), a ocorrência diz isso: o foco foi para algo que não aparece.',
      '- **needs-review:** viewport instável (animação); mudança só fora da área do elemento (diferença de pixel não comprova indicador); mais paradas que o orçamento; elemento em iframe.',
      '- **passed:** todas as paradas da página medidas, cada uma com mudança estável na área do elemento. Não avalia contraste do indicador (2.4.13, AAA).',
      '- **not-applicable:** nenhuma parada de foco.',
    ].join('\n'),
    wcag: [{ criterion: '2.4.7', level: 'AA' }],
    severity: 'serious',
    confidence: 'medium',
    automationLevel: 'conclusive-capable',
    references: [UNDERSTANDING('focus-visible', '2.4.7 Foco visível')],
    applicability: 'Páginas com elementos focáveis por Tab, no estado loaded.',
    exceptions: [
      'Diferença de pixel não comprova indicador; ausência de diferença num recorte não comprova ausência fora dele.',
      'Em campos de texto, o cursor de inserção pode ser a única mudança medida.',
    ],
    manualReview: [
      'Se a mudança medida é de fato percebida como indicador de foco.',
      'Contraste e tamanho do indicador (2.4.11/2.4.13) não são avaliados aqui.',
    ],
  },

  async run(ctx) {
    const page = ctx.page;
    const viewport = { width: ctx.viewport.width, height: ctx.viewport.height };
    const occurrences: OccurrenceInput[] = [];
    let measured = 0;
    let completed = false;
    let failed = 0;
    let review = 0;
    const first = new Set<string>();

    for (let i = 0; i < MEASURED_STOPS + 1; i += 1) {
      const pressTab = async () => {
        await page.keyboard.press('Tab');
        return activeStop(page);
      };
      if (i === MEASURED_STOPS) {
        const extra = await pressTab();
        completed = extra.isBody || first.has(extra.selector);
        break;
      }
      const { stop, verdict } = await measureStop(page, pressTab, viewport, ctx.timing);
      if (stop.isBody || first.has(stop.selector)) {
        completed = true;
        break;
      }
      first.add(stop.selector);
      measured += 1;
      if (verdict === 'ok') continue;
      // Evidência: o viewport inteiro com o lugar do elemento destacado (um recorte só da caixa
      // do elemento não mostra nada quando ele está escondido ou sem indicador).
      const area = clipFor(stop, viewport);
      const shot =
        verdict === 'none' && area && stop.inViewport
          ? await ctx.capture({ highlight: area })
          : null;
      const escondido = verdict === 'none' && stop.concealed;
      const messages: Record<Exclude<Verdict, 'ok'>, string> = {
        none: 'Nada visível muda no viewport quando o elemento recebe foco (viewport estável).',
        unstable: 'A página muda sozinha (animação): não foi possível isolar o efeito do foco.',
        outside:
          'A mudança ao receber foco ocorre fora da área do elemento: pode ser um indicador em outro lugar ou mudança não relacionada.',
        caret:
          'Campo de texto sem mudança visível além do cursor de inserção (oculto nas capturas): o cursor pode ser o único indicador.',
      };
      if (verdict === 'none') failed += 1;
      else review += 1;
      occurrences.push({
        cause: escondido ? 'focus-visible-hidden' : `focus-visible-${verdict}`,
        message: escondido
          ? `O foco do teclado vai para um elemento que não aparece na tela (${stop.concealed}): quem usa teclado não vê onde está.`
          : messages[verdict],
        evidence: {
          selector: stop.selector,
          html: stop.startTag,
          threshold: 'alguma mudança visível com o foco',
          reproductionStep: `Pressionar Tab ${i + 1} vez(es) e comparar a tela com e sem foco no elemento.`,
          ...(verdict === 'none'
            ? {
                suggestion: escondido
                  ? 'Tirar da ordem do Tab os itens de menus fechados (display: none, visibility: hidden ou inert enquanto fechado) ou abrir o submenu quando um item dele recebe foco.'
                  : 'Garanta um indicador de foco visível (por exemplo, outline ou box-shadow em :focus-visible).',
              }
            : {}),
          ...(shot ? { screenshot: shot } : {}),
        },
      });
    }
    if (!pageIntact(page, ctx.finalUrl))
      throw new Error('A página navegou durante a medição de foco.');
    if (measured === 0) {
      return { status: 'not-applicable', reason: 'Nenhuma parada de foco por Tab.' };
    }
    const budgetNote = completed
      ? ''
      : ` Há mais de ${MEASURED_STOPS} paradas: as demais não foram medidas.`;
    const summary = `${measured} parada(s) medida(s): ${failed} sem mudança visível, ${review} inconclusiva(s).${budgetNote}`;
    if (failed > 0) {
      return {
        status: 'failed',
        completeness: review > 0 || !completed ? 'partial' : 'complete',
        reason: summary,
        occurrences,
      };
    }
    if (review > 0 || !completed) {
      if (!completed) {
        occurrences.push({
          cause: 'focus-visible-budget',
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
      reason: `${summary} Todas as paradas mudam visualmente na área do elemento ao receber foco; a percepção do indicador não é avaliada.`,
      evidence: [
        {
          measurement: { name: 'paradas medidas', value: measured },
          reproductionStep: 'Pressionar Tab e comparar com e sem foco.',
        },
      ],
    };
  },
};

/**
 * Mede uma parada. Linha de base: tela com nada focado ANTES do Tab (não depende de o
 * indicador sumir com blur). Localização: área do elemento focado × a mesma área após blur.
 */
async function measureStop(
  page: Page,
  stopIndexPress: () => Promise<FocusStop>,
  viewport: { width: number; height: number },
  timing: (label: string, ms: number) => void,
): Promise<{ stop: FocusStop; verdict: Verdict }> {
  const shot = async (clip?: Clip) => {
    const t0 = performance.now();
    // Cursor de inserção oculto (padrão) para não gerar instabilidade por piscar.
    const buf = await page.screenshot(
      clip ? { clip, animations: 'allow' } : { animations: 'allow' },
    );
    timing(clip ? 'captura de área' : 'captura de viewport', performance.now() - t0);
    return buf;
  };
  await blurActive(page);
  const before = await shot();
  const before2 = await shot();
  const stop = await stopIndexPress();
  if (stop.isBody) return { stop, verdict: 'ok' };
  if (stop.inFrame) return { stop, verdict: 'outside' };
  const focused = await shot();
  if (!before.equals(before2)) return { stop, verdict: 'unstable' };
  if (focused.equals(before)) return { stop, verdict: stop.editable ? 'caret' : 'none' };
  const clip = clipFor(stop, viewport);
  if (!clip) return { stop, verdict: 'outside' };
  const focusedClip = await shot(clip);
  await blurActive(page);
  const blurredClip = await shot(clip);
  await refocus(page);
  return { stop, verdict: focusedClip.equals(blurredClip) ? 'outside' : 'ok' };
}
