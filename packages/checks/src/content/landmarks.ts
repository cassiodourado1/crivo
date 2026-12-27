import type { AssertionCheck, AssertionOutcome, OccurrenceInput } from '@validador/core';
import { shortText, withAccessibility } from './shared.js';

const LANDMARK_ROLES = [
  'main',
  'navigation',
  'banner',
  'contentinfo',
  'complementary',
  'region',
  'search',
  'form',
] as const;

export const landmarksCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    id: 'content-landmarks',
    kind: 'assertion',
    title: 'Regiões (landmarks) e seus nomes (revisão)',
    description:
      'Mapeia as regiões expostas pelo navegador e aponta indícios (sem main, navegações sem nome quando há mais de uma, regiões duplicadas) para revisão humana.',
    method: [
      'Árvore de acessibilidade do Chromium no estado loaded: nós com papéis de região (main, navigation, banner, contentinfo, complementary, region, search, form).',
      '',
      '- **needs-review:** sempre, com o mapa de regiões (papel e nome) como evidência e cada indício como ocorrência: nenhum main; mais de uma navigation e alguma sem nome; região com nome só de símbolos/pontuação; duas regiões com o mesmo papel e o mesmo nome (inclusive vazio).',
      '- Não infere not-applicable (nem para páginas só com mídia). **not-verified:** falha de leitura. Nunca passed nem failed.',
    ].join('\n'),
    family: 'content',
    normative: 'wcag',
    wcag: [
      { criterion: '1.3.1', level: 'A' },
      { criterion: '2.4.1', level: 'A' },
    ],
    nbr: [],
    severity: 'moderate',
    confidence: 'medium',
    automationLevel: 'human-review-required',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 2.4.1 Ignorar blocos',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html',
      },
      {
        title: 'Técnica ARIA11: Usar landmarks ARIA para identificar regiões',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA11',
      },
    ],
    applicability: 'Toda página HTML carregada, no estado loaded.',
    // 1.1.0: região com nome só de símbolos entra em revisão.
    version: '1.1.0',
    exceptions: [
      'A WCAG não exige landmarks: 2.4.1 pode ser atendido por cabeçalhos ou link de salto, e 1.3.1 por outras estruturas.',
    ],
    manualReview: [
      'Se as regiões existentes correspondem às áreas visuais da página.',
      'Conteúdo relevante fora de qualquer região não é detectado por esta regra (ver region no axe-best-practice).',
    ],
  },

  async run(ctx): Promise<AssertionOutcome> {
    return withAccessibility(ctx, async (ax) => {
      // region e form só são landmarks quando têm nome acessível (WAI-ARIA 1.2).
      const regions = ax
        .exposed(...LANDMARK_ROLES)
        .filter((r) => !((r.role === 'region' || r.role === 'form') && r.name === ''));
      const occurrences: OccurrenceInput[] = [];
      const step = 'Listar as regiões (landmarks) da árvore de acessibilidade.';
      const described = await ax.describe(
        regions.map((r) => r.backendId).filter((id): id is number => id !== null),
      );
      const ev = (backendId: number | null) => {
        const info = backendId !== null ? described.get(backendId) : undefined;
        return {
          ...(info ? { selector: info.selector, html: info.startTag } : {}),
          reproductionStep: step,
        };
      };
      if (!regions.some((r) => r.role === 'main')) {
        occurrences.push({
          cause: 'landmark-no-main',
          message: 'A página não expõe região main.',
          evidence: ev(null),
        });
      }
      const navs = regions.filter((r) => r.role === 'navigation');
      if (navs.length > 1) {
        for (const nav of navs.filter((n) => n.name === '')) {
          occurrences.push({
            cause: 'landmark-unnamed-navigation',
            message: `Há ${navs.length} navegações e esta não tem nome que a distinga.`,
            evidence: ev(nav.backendId),
          });
        }
      }
      for (const r of regions) {
        if (r.name.trim() !== '' && !/[\p{L}\p{N}]/u.test(r.name)) {
          occurrences.push({
            cause: 'landmark-symbol-only-name',
            message: `A região ${r.role} tem nome só de símbolos ou pontuação ("${shortText(r.name, 60)}"), sem identificar a área.`,
            evidence: ev(r.backendId),
          });
        }
      }
      const seen = new Map<string, number>();
      for (const r of regions) {
        const key = `${r.role}|${r.name}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        if (seen.get(key) === 2 && !(r.role === 'navigation' && r.name === '')) {
          occurrences.push({
            cause: 'landmark-duplicate',
            message: `Mais de uma região ${r.role} com o mesmo nome (${r.name ? `"${shortText(r.name, 60)}"` : 'sem nome'}).`,
            evidence: ev(r.backendId),
          });
        }
      }
      const map = regions.map((r) => `${r.role}${r.name ? ` "${shortText(r.name, 40)}"` : ''}`);
      return {
        status: 'needs-review',
        reason:
          occurrences.length > 0
            ? `${regions.length} região(ões), ${occurrences.length} indício(s) para revisão. A adequação depende de julgamento humano.`
            : `${regions.length} região(ões), sem indícios automáticos. Ausência de indícios não é aprovação: a adequação depende de julgamento humano.`,
        occurrences,
        evidence: [
          {
            measurement: {
              name: 'mapa de regiões',
              value: shortText(map.join(' | ') || '(nenhuma)', 2000),
            },
            reproductionStep: step,
          },
        ],
      };
    });
  },
};
