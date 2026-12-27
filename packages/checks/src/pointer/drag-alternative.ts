import type { AssertionCheck } from '@validador/core';
import { visualMeta, visualResult } from '../layout/shared.js';
export const dragAlternativeCheck: AssertionCheck = {
  readOnly: true,
  // 1.1.0: cursor herdado não multiplica candidatos.
  meta: {
    ...visualMeta(
      'pointer-drag-alternative',
      'Alternativas ao arrastar (revisão)',
      '2.5.7',
      'AA',
      'dragging-movements',
      'Procura draggable, papéis slider/scrollbar, cursor grab/move e listeners drag/dragstart/dragend via CDP. Candidatos exigem revisão da alternativa de ponteiro único; ausência não demonstra inaplicabilidade, retorna not-verified. Não executa arraste.',
      true,
    ),
    version: '1.1.0',
  },
  async run(ctx) {
    const candidates = await ctx.page.locator('*').evaluateAll((els) =>
      els
        .filter((e) => {
          const s = getComputedStyle(e),
            r = e.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.height > 0 &&
            ((e.getAttribute('draggable') ?? '').toLowerCase() === 'true' ||
              e.matches('[role=slider i],[role=scrollbar i]') ||
              // cursor é herdado: só conta o elemento onde ele começa, não cada descendente.
              (['grab', 'grabbing', 'move'].includes(s.cursor) &&
                !(
                  e.parentElement &&
                  ['grab', 'grabbing', 'move'].includes(getComputedStyle(e.parentElement).cursor)
                )))
          );
        })
        .slice(0, 100)
        .map((e) => ({
          html: e.outerHTML.slice(0, 300),
          selector: e.id ? `#${CSS.escape(e.id)}` : null,
        })),
    );
    const client = await ctx.page.context().newCDPSession(ctx.page);
    let listeners = 0;
    let scanLimited: boolean;
    try {
      const objects = await client.send('Runtime.evaluate', {
        expression: '[document,window,...Array.from(document.querySelectorAll("*")).slice(0,100)]',
        objectGroup: 'crivo-drag',
      });
      if (objects.result.objectId) {
        const props = await client.send('Runtime.getProperties', {
          objectId: objects.result.objectId,
          ownProperties: true,
        });
        for (const p of props.result) {
          if (!/^\d+$/.test(p.name) || !p.value?.objectId) continue;
          const data = await client.send('DOMDebugger.getEventListeners', {
            objectId: p.value.objectId,
          });
          listeners += data.listeners.filter((l) =>
            /^(drag|dragstart|dragend|dragenter|dragleave|dragover|drop)$/.test(l.type),
          ).length;
        }
      }
      scanLimited = (await ctx.page.locator('*').count()) > 100;
    } finally {
      await client
        .send('Runtime.releaseObjectGroup', { objectGroup: 'crivo-drag' })
        .catch(() => undefined);
      await client.detach();
    }
    if (!candidates.length && !listeners)
      return {
        status: 'not-verified',
        reason:
          'Nenhum candidato detectado; listeners delegados, shadow DOM ou conteúdo tardio impedem demonstrar inaplicabilidade.',
      };
    return visualResult(
      ctx,
      'needs-review',
      `${candidates.length} candidatos DOM e ${listeners} listeners candidatos. Listener não comprova função de arraste.`,
      [
        ...candidates.map((c) => ({
          cause: 'drag-candidate',
          message: 'Candidato a arrastar; conferir alternativa sem arraste.',
          evidence: {
            ...(c.selector ? { selector: c.selector } : {}),
            html: c.html,
            reproductionStep: 'Verificar alternativa operável com ponteiro único sem arrastar.',
          },
        })),
        ...(listeners
          ? [
              {
                cause: 'drag-listener-candidate',
                message: 'Listeners de ponteiro/arraste exigem análise; não provam funcionalidade.',
                evidence: {
                  measurement: { name: 'listeners candidatos', value: listeners },
                  reproductionStep: 'Inspecionar ouvintes e alternativa de ponteiro único.',
                },
              },
            ]
          : []),
      ],
      scanLimited,
    );
  },
};
