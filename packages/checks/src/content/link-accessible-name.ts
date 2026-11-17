import type { AssertionCheck, AssertionOutcome, OccurrenceInput } from '@validador/core';
import { elementEvidence, withAccessibility } from './shared.js';

export const linkAccessibleNameCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    id: 'content-link-accessible-name',
    kind: 'assertion',
    title: 'Links com nome acessível',
    description:
      'Verifica se cada link exposto às tecnologias assistivas tem nome acessível não vazio. Não avalia se o nome descreve o propósito (ver content-link-purpose).',
    method: [
      'Lê a árvore de acessibilidade calculada pelo Chromium (CDP Accessibility.getFullAXTree) no estado loaded: nós com papel link não ignorados, com o nome calculado pelo próprio navegador.',
      '',
      '- **failed:** algum link exposto com nome calculado vazio.',
      '- **passed:** todos os links expostos têm nome não vazio (o propósito não é avaliado).',
      '- **not-applicable:** nenhum link exposto (links com aria-hidden ou fora da árvore não contam).',
      '- **not-verified:** falha de leitura.',
    ].join('\n'),
    family: 'content',
    normative: 'wcag',
    wcag: [
      { criterion: '2.4.4', level: 'A' },
      { criterion: '4.1.2', level: 'A' },
    ],
    nbr: [],
    severity: 'serious',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 4.1.2 Nome, função, valor',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html',
      },
      {
        title: 'Accessible Name and Description Computation 1.2 (W3C)',
        url: 'https://www.w3.org/TR/accname-1.2/',
      },
    ],
    applicability:
      'Páginas com ao menos um link exposto à árvore de acessibilidade, no estado loaded.',
    version: '1.0.0',
    exceptions: [
      'Links com aria-hidden ou fora da árvore de acessibilidade não são avaliados.',
      'Somente o documento principal; links em iframes ficam fora.',
    ],
    manualReview: ['Se o nome descreve o destino ou a função do link.'],
  },

  async run(ctx): Promise<AssertionOutcome> {
    return withAccessibility(ctx, async (ax) => {
      const links = ax.exposed('link');
      if (links.length === 0) {
        return {
          status: 'not-applicable',
          reason: 'Nenhum link exposto à árvore de acessibilidade foi encontrado.',
        };
      }
      const empty = links.filter((l) => l.name === '' && l.backendId !== null);
      const described = await ax.describe(empty.map((l) => l.backendId as number));
      const occurrences: OccurrenceInput[] = empty.map((l) => {
        const info = described.get(l.backendId as number);
        const message = 'Link exposto sem nome acessível: leitores de tela não anunciam o destino.';
        return {
          cause: 'link-empty-name',
          message,
          evidence: {
            ...(info
              ? elementEvidence(info, {
                  reproductionStep:
                    'Inspecionar o nome calculado do link na árvore de acessibilidade.',
                })
              : {
                  reproductionStep:
                    'Inspecionar o nome calculado do link na árvore de acessibilidade.',
                }),
            measurement: { name: 'nome acessível', value: '' },
            suggestion:
              'Dê ao link um texto visível, ou um alt na imagem que ele contém, ou aria-label que descreva o destino.',
          },
        };
      });
      if (occurrences.length > 0) {
        return {
          status: 'failed',
          reason: `${occurrences.length} de ${links.length} link(s) expostos sem nome acessível.`,
          occurrences,
        };
      }
      return {
        status: 'passed',
        reason: `Todos os ${links.length} links expostos têm nome acessível não vazio. O propósito dos links não é avaliado aqui.`,
        evidence: [
          {
            measurement: { name: 'links expostos', value: links.length },
            reproductionStep: 'Contar os nós com papel link na árvore de acessibilidade.',
          },
        ],
      };
    });
  },
};
