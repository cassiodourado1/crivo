import type { AssertionCheck, AssertionOutcome, OccurrenceInput } from '@validador/core';
import { GENERIC_LINK_TEXTS, isGenericLinkName, shortText, withAccessibility } from './shared.js';

export const linkPurposeCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    id: 'content-link-purpose',
    kind: 'assertion',
    title: 'Propósito de links (revisão)',
    description:
      'Lista links com nome acessível genérico ("clique aqui", "saiba mais"…) para revisão humana. O propósito pode estar no contexto, então a regra nunca aprova nem reprova.',
    method: [
      'Árvore de acessibilidade do Chromium no estado loaded: links expostos com nome não vazio cujo nome normalizado (minúsculas, sem acentos nem pontuação final) está na lista de textos genéricos ou é formado só por chamada e qualificador vazio ("saiba mais sobre o assunto", "ver mais detalhes", "mais informações"). Qualquer palavra descritiva preserva o nome.',
      '',
      `- Lista: ${GENERIC_LINK_TEXTS.join(', ')}.`,
      '- **needs-review:** sempre que houver links (com cada link genérico como ocorrência e o texto do bloco vizinho como contexto). Sem genéricos, continua needs-review: a adequação do propósito depende de julgamento humano.',
      '- **not-applicable:** nenhum link exposto. **not-verified:** falha de leitura. Nunca passed nem failed.',
    ].join('\n'),
    family: 'content',
    normative: 'wcag',
    wcag: [
      { criterion: '2.4.4', level: 'A' },
      { criterion: '4.1.2', level: 'A' },
    ],
    nbr: [],
    severity: 'moderate',
    confidence: 'medium',
    automationLevel: 'human-review-required',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 2.4.4 Propósito do link (em contexto)',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html',
      },
    ],
    applicability: 'Páginas com ao menos um link exposto, no estado loaded.',
    // 1.1.0: nome genérico com qualificador vazio entra em revisão.
    version: '1.1.0',
    exceptions: [
      '2.4.4 aceita o propósito determinado pelo contexto programático (frase, parágrafo, item de lista, célula, cabeçalho associado).',
      'Links sem nome são tratados por content-link-accessible-name.',
    ],
    manualReview: [
      'Se o propósito de cada link é claro pelo texto ou pelo contexto.',
      'Textos genéricos fora da lista não são detectados.',
    ],
  },

  async run(ctx): Promise<AssertionOutcome> {
    return withAccessibility(ctx, async (ax) => {
      const links = ax.exposed('link').filter((l) => l.name !== '');
      if (links.length === 0) {
        return { status: 'not-applicable', reason: 'Nenhum link exposto com nome foi encontrado.' };
      }
      const generic = links.filter((l) => isGenericLinkName(l.name) && l.backendId !== null);
      const described = await ax.describe(generic.map((l) => l.backendId as number));
      const occurrences: OccurrenceInput[] = generic.map((l) => {
        const info = described.get(l.backendId as number);
        return {
          cause: 'link-generic-name',
          message: `Link com nome genérico "${shortText(l.name, 60)}"; verifique se o contexto deixa o destino claro. Contexto: "${shortText(info?.contextText ?? '', 160)}"`,
          evidence: {
            ...(info ? { selector: info.selector, html: info.startTag } : {}),
            measurement: { name: 'nome acessível', value: shortText(l.name) },
            reproductionStep: 'Ler o nome calculado do link e o texto do bloco ao redor.',
            suggestion:
              'Prefira um texto de link que descreva o destino, ou associe o contexto programaticamente.',
          },
        };
      });
      return {
        status: 'needs-review',
        reason:
          generic.length > 0
            ? `${generic.length} de ${links.length} link(s) com nome genérico. A adequação do propósito depende de julgamento humano.`
            : `${links.length} link(s) sem nome genérico pela lista. Ausência de indícios não é aprovação: a adequação do propósito depende de julgamento humano.`,
        occurrences,
        evidence: [
          {
            measurement: { name: 'links com nome', value: links.length },
            reproductionStep: 'Contar os links expostos com nome na árvore de acessibilidade.',
          },
        ],
      };
    });
  },
};
