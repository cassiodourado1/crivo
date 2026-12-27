import type { AssertionCheck, AssertionOutcome, OccurrenceInput } from '@validador/core';
import { elementEvidence, shortText, withAccessibility } from './shared.js';

/** Nome só com símbolos/pontuação (ex.: ">>>", "★") não anuncia destino. */
const SYMBOL_ONLY_NAME = /^[^\p{L}\p{N}]+$/u;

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
      '- **needs-review:** nome só com símbolos/pontuação, sem letra nem número (ex.: ">>>"); pode não anunciar o destino.',
      '- **passed:** todos os links expostos têm nome com letra ou número (o propósito não é avaliado).',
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
    // 1.1.0: link com nome só de símbolos entra em revisão.
    version: '1.1.0',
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
      const symbolOnly = links.filter(
        (l) => l.name.trim() !== '' && SYMBOL_ONLY_NAME.test(l.name.trim()) && l.backendId !== null,
      );
      const flagged = [...empty, ...symbolOnly];
      const described = await ax.describe(flagged.map((l) => l.backendId as number));
      const occurrences: OccurrenceInput[] = flagged.map((l) => {
        const info = described.get(l.backendId as number);
        const isEmpty = l.name === '';
        const message = isEmpty
          ? 'Link exposto sem nome acessível: leitores de tela não anunciam o destino.'
          : `Link com nome só de símbolos "${shortText(l.name, 60)}": leitores de tela podem não anunciar o destino.`;
        return {
          cause: isEmpty ? 'link-empty-name' : 'link-symbol-only-name',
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
            measurement: { name: 'nome acessível', value: shortText(l.name, 60) },
            suggestion:
              'Dê ao link um texto visível, ou um alt na imagem que ele contém, ou aria-label que descreva o destino.',
          },
        };
      });
      if (empty.length > 0) {
        return {
          status: 'failed',
          completeness: symbolOnly.length > 0 ? 'partial' : 'complete',
          reason: `${empty.length} de ${links.length} link(s) expostos sem nome acessível${symbolOnly.length > 0 ? ` e ${symbolOnly.length} com nome só de símbolos para revisão` : ''}.`,
          occurrences,
        };
      }
      if (symbolOnly.length > 0) {
        return {
          status: 'needs-review',
          reason: `${symbolOnly.length} de ${links.length} link(s) com nome só de símbolos, sem letra nem número.`,
          occurrences,
        };
      }
      return {
        status: 'passed',
        reason: `Todos os ${links.length} links expostos têm nome acessível com letra ou número. O propósito dos links não é avaliado aqui.`,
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
