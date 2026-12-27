import {
  truncateText,
  type AggregateOverride,
  type AssertionCheck,
  type AssertionOutcome,
} from '@validador/core';

const SUGGESTION =
  'Defina em <title> um texto que descreva o tema ou a finalidade desta página, distinto das demais páginas do site.';

const normalize = (t: string) => t.replace(/\s+/g, ' ').trim();

const normalizeGeneric = (t: string) =>
  normalize(t)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.:;,!?…]+$/u, '');

/** Títulos placeholder de editor/navegador, quando são o título inteiro. */
const GENERIC_TITLES = new Set([
  'untitled',
  'untitled document',
  'document',
  'new tab',
  'sem titulo',
  'pagina sem titulo',
]);

export const pageTitleCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    id: 'content-page-title',
    kind: 'assertion',
    title: 'Título da página presente',
    description:
      'Verifica se a página tem título (elemento title) não vazio, que tecnologias assistivas anunciam ao abrir a página e que identifica a aba.',
    method: [
      'Após o evento load, lê document.title e a presença de <title>. Depois de todas as páginas, compara os títulos da mesma execução (mesmo viewport e estado).',
      '',
      '- **failed:** sem elemento title ou título vazio/só espaços.',
      '- **needs-review:** título placeholder genérico isolado ("Untitled", "Document", "Sem título"…), título só de símbolos/pontuação, sem letra nem número, que não identifica a página, ou título idêntico (após normalizar espaços) ao de outra página da execução (pode ser intencional). Título genérico ou só de símbolos repetido acumula as duas causas.',
      '- **passed:** título presente, não vazio e não repetido na amostra. Aprova só esta verificação: se o título descreve o tema da página é revisão manual.',
      '- **not-verified:** falha de leitura.',
    ].join('\n'),
    family: 'content',
    normative: 'wcag',
    wcag: [{ criterion: '2.4.2', level: 'A' }],
    nbr: [],
    severity: 'serious',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 2.4.2 Página com título (W3C)',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html',
      },
      {
        title: 'Técnica H25: Fornecer um título usando o elemento title',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/html/H25',
      },
    ],
    applicability: 'Toda página HTML carregada, no estado loaded.',
    // 1.1.0: título placeholder genérico ou só de símbolos entra em revisão, inclusive repetido.
    version: '1.1.0',
    exceptions: [
      'Título repetido entre páginas pode ser intencional (ex.: páginas de um mesmo aplicativo).',
    ],
    manualReview: [
      'Se o título descreve o tema ou a finalidade da página.',
      'Títulos repetidos só são comparados dentro das páginas amostradas desta execução.',
    ],
  },

  async run(ctx): Promise<AssertionOutcome> {
    const data = await ctx.page.evaluate(() => {
      const el = document.querySelector('title');
      return { exists: el !== null, title: document.title, html: el ? el.outerHTML : '' };
    });
    if (typeof data.title !== 'string' || typeof data.exists !== 'boolean') {
      throw new Error('Leitura do título devolveu dados inesperados.');
    }
    const shown = truncateText(data.title, 120).text;
    const evidence = {
      selector: 'title',
      html: data.html,
      measurement: { name: 'document.title', value: data.exists ? shown : null },
      threshold: 'Elemento title presente com texto não vazio.',
      reproductionStep: `Ler document.title (valor observado: ${data.exists ? JSON.stringify(shown) : 'sem elemento title'}).`,
    };
    if (!data.exists || normalize(data.title) === '') {
      const reason = data.exists
        ? 'O elemento title está vazio: a página não tem título.'
        : 'A página não tem elemento title.';
      return {
        status: 'failed',
        reason,
        occurrences: [
          {
            cause: data.exists ? 'title-empty' : 'title-missing',
            message: reason,
            evidence: { ...evidence, suggestion: SUGGESTION },
          },
        ],
      };
    }
    if (GENERIC_TITLES.has(normalizeGeneric(data.title))) {
      const reason = `O título "${shown}" é um placeholder genérico e não descreve a página.`;
      return {
        status: 'needs-review',
        reason,
        occurrences: [
          {
            cause: 'title-generic',
            message: reason,
            evidence: { ...evidence, suggestion: SUGGESTION },
          },
        ],
      };
    }
    if (!/[\p{L}\p{N}]/u.test(data.title)) {
      const reason =
        'O título é só de símbolos ou pontuação, sem letra nem número: não identifica o tema nem a finalidade da página.';
      return {
        status: 'needs-review',
        reason,
        occurrences: [
          {
            cause: 'title-symbol-only',
            message: reason,
            evidence: { ...evidence, suggestion: SUGGESTION },
          },
        ],
      };
    }
    return {
      status: 'passed',
      reason:
        'A página tem título não vazio. Isso aprova apenas a presença do título; se ele descreve a página é revisão manual.',
      evidence: [evidence],
    };
  },

  aggregate(entries): AggregateOverride[] {
    const groups = new Map<string, typeof entries>();
    for (const entry of entries) {
      const r = entry.result;
      // Título genérico ou só de símbolos já é needs-review, mas continua
      // comparável: repetido entre páginas, acumula title-duplicate sem
      // perder a causa original. Título ausente/vazio (failed) não entra.
      if (r.status !== 'passed' && r.status !== 'needs-review') continue;
      const title =
        r.evidence[0]?.measurement?.value ?? r.occurrences[0]?.evidence.measurement?.value;
      if (typeof title !== 'string' || normalize(title) === '') continue;
      const key = JSON.stringify([r.viewportId, r.stateId, normalize(title)]);
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const overrides: AggregateOverride[] = [];
    for (const group of groups.values()) {
      const pages = new Set(group.map((e) => e.result.pageId));
      if (pages.size < 2) continue;
      for (const entry of group) {
        const others = group
          .filter((e) => e.result.pageId !== entry.result.pageId)
          .map((e) => e.requestedUrl);
        const first = entry.result.evidence[0] ?? entry.result.occurrences[0]?.evidence;
        const duplicate = `O título é idêntico ao de ${others.length} outra(s) página(s) desta execução; verifique se ele distingue a página.`;
        const preserved = entry.result.occurrences.map((o) => ({
          cause: o.cause,
          message: o.message,
          evidence: {
            ...(o.evidence.selector ? { selector: o.evidence.selector } : {}),
            ...(o.evidence.htmlSnippet ? { html: o.evidence.htmlSnippet } : {}),
            ...(o.evidence.measurement ? { measurement: o.evidence.measurement } : {}),
            ...(o.evidence.threshold ? { threshold: o.evidence.threshold } : {}),
            reproductionStep: 'Ler document.title.',
            ...(o.evidence.suggestion ? { suggestion: o.evidence.suggestion } : {}),
          },
        }));
        overrides.push({
          unitId: entry.result.unitId,
          status: 'needs-review',
          completeness: 'partial',
          reason: preserved.length > 0 ? `${entry.result.reason} ${duplicate}` : duplicate,
          occurrences: [
            ...preserved,
            {
              cause: 'title-duplicate',
              message: `${duplicate} Páginas com o mesmo título: ${truncateText(others.join(', '), 200).text}`,
              evidence: {
                selector: 'title',
                ...(first?.htmlSnippet ? { html: first.htmlSnippet } : {}),
                ...(first?.measurement ? { measurement: first.measurement } : {}),
                reproductionStep: 'Comparar document.title com o das outras páginas listadas.',
                suggestion: SUGGESTION,
              },
            },
          ],
        });
      }
    }
    return overrides;
  },
};
