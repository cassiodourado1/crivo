import type { AssertionCheck, AssertionOutcome, OccurrenceInput } from '@validador/core';
import { normalizeName, shortText, withAccessibility } from './shared.js';

const MAX_OUTLINE = 60;

/** Cabeçalhos placeholder/genéricos, quando são o nome inteiro. */
const GENERIC_HEADINGS = new Set([
  'titulo',
  'subtitulo',
  'cabecalho',
  'heading',
  'subheading',
  'lorem ipsum',
  'sem titulo',
  'untitled',
]);

const normalizeGeneric = (name: string) =>
  normalizeName(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export const headingStructureCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    id: 'content-heading-structure',
    kind: 'assertion',
    title: 'Cabeçalhos e hierarquia (revisão)',
    description:
      'Extrai o esboço de cabeçalhos calculado pelo navegador e aponta indícios (sem h1, mais de um h1, saltos de nível, cabeçalho sem nome) para revisão humana. Nenhuma contagem vira reprovação.',
    method: [
      'Árvore de acessibilidade do Chromium no estado loaded: nós com papel heading e o nível efetivo (h1–h6 e role="heading" com aria-level).',
      '',
      '- **needs-review:** sempre, com o esboço (até 60 cabeçalhos) como evidência e cada indício como ocorrência: nenhum cabeçalho; nenhum nível 1; mais de um nível 1; salto de nível ao descer (ex.: 2 → 4); cabeçalho sem nome; cabeçalho placeholder genérico isolado ("Título", "Lorem ipsum"…).',
      '- **needs-review:** sempre, com o esboço (até 60 cabeçalhos) como evidência e cada indício como ocorrência: nenhum cabeçalho; nenhum nível 1; mais de um nível 1; salto de nível ao descer (ex.: 2 → 4); cabeçalho sem nome; cabeçalho com nome só de símbolos.',
      '- Não infere not-applicable por ausência de texto ou de cabeçalhos. **not-verified:** falha de leitura. Nunca passed nem failed.',
    ].join('\n'),
    family: 'content',
    normative: 'wcag',
    wcag: [
      { criterion: '1.3.1', level: 'A' },
      { criterion: '2.4.6', level: 'AA' },
    ],
    nbr: [],
    severity: 'moderate',
    confidence: 'medium',
    automationLevel: 'human-review-required',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 1.3.1 Informações e relações',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html',
      },
      {
        title: 'WCAG 2.2 — Compreendendo o critério 2.4.6 Cabeçalhos e rótulos',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html',
      },
    ],
    applicability: 'Toda página HTML carregada, no estado loaded.',
    version: '1.0.0',
    exceptions: ['Múltiplos h1 e saltos de nível podem ser legítimos conforme o contexto.'],
    manualReview: [
      'Se os cabeçalhos descrevem o conteúdo e refletem a estrutura visual.',
      'Texto visualmente apresentado como título mas sem marcação de cabeçalho não é detectado.',
    ],
  },

  async run(ctx): Promise<AssertionOutcome> {
    return withAccessibility(ctx, async (ax) => {
      const headings = ax.exposed('heading');
      const described = await ax.describe(
        headings.map((h) => h.backendId).filter((id): id is number => id !== null),
      );
      const outline = headings.map(
        (h) => `h${h.level ?? '?'} ${shortText(h.name || '(sem nome)', 60)}`,
      );
      const occurrences: OccurrenceInput[] = [];
      const add = (cause: string, message: string, backendId: number | null) => {
        const info = backendId !== null ? described.get(backendId) : undefined;
        occurrences.push({
          cause,
          message,
          evidence: {
            ...(info ? { selector: info.selector, html: info.startTag } : {}),
            reproductionStep: 'Listar os cabeçalhos da árvore de acessibilidade com seus níveis.',
          },
        });
      };
      if (headings.length === 0) add('heading-none', 'A página não expõe nenhum cabeçalho.', null);
      const level1 = headings.filter((h) => h.level === 1);
      if (headings.length > 0 && level1.length === 0) {
        add('heading-no-level-1', 'Nenhum cabeçalho de nível 1.', headings[0]?.backendId ?? null);
      }
      if (level1.length > 1) {
        for (const h of level1.slice(1)) {
          add(
            'heading-multiple-level-1',
            `Mais de um cabeçalho de nível 1 (${level1.length} no total).`,
            h.backendId,
          );
        }
      }
      let previous = 0;
      for (const h of headings) {
        const level = h.level ?? 0;
        if (previous > 0 && level > previous + 1) {
          add(
            'heading-skipped-level',
            `Salto de nível: de ${previous} para ${level}.`,
            h.backendId,
          );
        }
        if (h.name === '') add('heading-empty-name', 'Cabeçalho sem nome acessível.', h.backendId);
        else if (GENERIC_HEADINGS.has(normalizeGeneric(h.name))) {
          add(
            'heading-generic-name',
            `Cabeçalho com nome placeholder genérico "${shortText(h.name, 60)}"; verifique se descreve a seção.`,
            h.backendId,
          );
        }
        else if (!/[\p{L}\p{N}]/u.test(h.name))
          add(
            'heading-symbol-only-name',
            `Cabeçalho com nome só de símbolos ("${shortText(h.name, 60)}"), sem descrever a seção.`,
            h.backendId,
          );
        if (level > 0) previous = level;
      }
      return {
        status: 'needs-review',
        reason:
          occurrences.length > 0
            ? `${headings.length} cabeçalho(s), ${occurrences.length} indício(s) para revisão. A adequação da estrutura depende de julgamento humano.`
            : `${headings.length} cabeçalho(s), sem indícios automáticos. Ausência de indícios não é aprovação: a adequação depende de julgamento humano.`,
        occurrences,
        evidence: [
          {
            measurement: {
              name: 'esboço de cabeçalhos',
              value: shortText(outline.slice(0, MAX_OUTLINE).join(' | ') || '(nenhum)', 2000),
            },
            reproductionStep: 'Listar os cabeçalhos da árvore de acessibilidade com seus níveis.',
          },
        ],
      };
    });
  },
};
