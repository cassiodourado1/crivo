import type {
  AssertionCheck,
  AssertionOutcome,
  ElementInfo,
  OccurrenceInput,
} from '@validador/core';
import {
  GENERIC_IMAGE_NAMES,
  isGenericImageName,
  looksLikeFileName,
  shortText,
  withAccessibility,
} from './shared.js';
export const IMAGE_NAME_MAX = 125;
// Tokens de role não distinguem caixa e "image" é sinônimo de "img" (ARIA 1.1):
// o Chromium expõe os dois como imagem na árvore de acessibilidade.
const SELECTOR =
  'img, input[type="image" i], [role="img" i]:not(svg):not(canvas), [role="image" i]:not(svg):not(canvas)';

type Verdict =
  | { kind: 'excluded'; why: string }
  | { kind: 'ok'; why: string }
  | { kind: 'failed'; cause: string; why: string }
  | { kind: 'review'; cause: string; why: string };

function classify(
  info: ElementInfo,
  ax: { role: string; name: string; ignored: boolean } | undefined,
): Verdict {
  if (!info.rendered) return { kind: 'excluded', why: 'imagem não renderizada' };
  if (info.ariaHidden)
    return {
      kind: 'excluded',
      why: 'aria-hidden no caminho: não exposta às tecnologias assistivas',
    };
  const role = (info.attrs.role ?? '').trim().toLowerCase();
  const declaredDecorative = info.attrs.alt === '' || role === 'none' || role === 'presentation';
  const exposed = ax !== undefined && !ax.ignored && !['none', 'presentation'].includes(ax.role);
  const name = exposed ? ax.name : '';

  if (!exposed) {
    if (declaredDecorative && !info.focusable && !info.insideLink) {
      return {
        kind: 'ok',
        why: 'decorativa: fora da árvore de acessibilidade, sem foco e sem nome',
      };
    }
    if (declaredDecorative) {
      return {
        kind: 'review',
        cause: 'image-decorative-in-context',
        why: info.insideLink
          ? 'marcada como decorativa dentro de um link: verifique se o link tem outro nome'
          : 'marcada como decorativa, mas pode receber foco',
      };
    }
    return {
      kind: 'review',
      cause: 'image-not-resolved',
      why: 'não foi possível relacionar a imagem com a árvore de acessibilidade',
    };
  }

  if (name === '') {
    if (declaredDecorative) {
      // Papel presentation ignorado pelo navegador (ex.: elemento focável) e sem nome.
      return {
        kind: 'review',
        cause: 'image-decorative-in-context',
        why: 'marcada como decorativa, mas exposta como imagem (ex.: focável)',
      };
    }
    const hasSource =
      info.attrs.alt !== null ||
      info.attrs['aria-label'] !== null ||
      info.attrs['aria-labelledby'] !== null;
    if (!hasSource) {
      return {
        kind: 'failed',
        cause: 'image-missing-name',
        why: 'imagem exposta sem alt, aria-label ou aria-labelledby e sem nome calculado',
      };
    }
    return {
      kind: 'review',
      cause: 'image-empty-computed-name',
      why: 'há atributo de nome, mas o nome calculado é vazio (ex.: aria-labelledby inválido)',
    };
  }
  if (declaredDecorative) {
    return {
      kind: 'review',
      cause: 'image-decorative-in-context',
      why: 'marcada como decorativa, mas tem nome calculado',
    };
  }
  if (!/[\p{L}\p{N}]/u.test(name))
    return {
      kind: 'review',
      cause: 'image-symbol-only-name',
      why: `nome só com símbolos "${shortText(name, 60)}", sem letra nem número`,
    };
  if (isGenericImageName(name))
    return {
      kind: 'review',
      cause: 'image-generic-name',
      why: `nome genérico "${shortText(name, 60)}"`,
    };
  if (looksLikeFileName(name))
    return {
      kind: 'review',
      cause: 'image-filename-name',
      why: `nome parece nome de arquivo "${shortText(name, 60)}"`,
    };
  if (name.length > IMAGE_NAME_MAX) {
    return {
      kind: 'review',
      cause: 'image-long-name',
      why: `nome com ${name.length} caracteres (acima de ${IMAGE_NAME_MAX})`,
    };
  }
  return { kind: 'ok', why: 'nome calculado não vazio e não genérico' };
}

export const imageAlternativeCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    id: 'content-image-alternative',
    kind: 'assertion',
    title: 'Alternativa textual de imagens',
    description:
      'Verifica, pelo papel efetivo e pelo nome calculado pelo navegador, se imagens expostas têm alternativa textual ou estão corretamente marcadas como decorativas. A qualidade do texto não é avaliada.',
    method: [
      'Para cada img, input type="image" e [role="img"] (exceto svg e canvas) no estado loaded, cruza o DOM com a árvore de acessibilidade do Chromium (papel efetivo e nome calculado):',
      '',
      '1. Não renderizada ou com aria-hidden no caminho → excluída (não exposta).',
      '2. Exposta como imagem, nome calculado vazio e sem alt, aria-label ou aria-labelledby → **failed**.',
      '3. Nome não vazio, não genérico e que não parece nome de arquivo → aprovada.',
      `4. Nome genérico (${GENERIC_IMAGE_NAMES.join(', ')}, isolado ou seguido só de qualificador genérico como "principal" ou "promocional"), nome de arquivo ou mais de ${IMAGE_NAME_MAX} caracteres → **needs-review**.`,
      `4. Nome genérico (${GENERIC_IMAGE_NAMES.join(', ')}), nome só com símbolos, nome de arquivo ou mais de ${IMAGE_NAME_MAX} caracteres → **needs-review**.`,
      '5. Decorativa (alt="" ou papel none/presentation) fora da árvore, sem foco e sem nome → aprovada.',
      '6. Decorativa com foco, dentro de link ou com nome → **needs-review**.',
      '7. Falha de leitura → **not-verified**.',
      '',
      'Unidade: failed se alguma imagem cair no passo 2 (completude partial se houver também itens para revisão); needs-review se houver itens para revisão; passed se todas as imagens avaliadas forem aprovadas; not-applicable se nenhuma imagem for exposta. passed aprova só esta verificação: a adequação do texto alternativo é revisão manual.',
    ].join('\n'),
    family: 'content',
    normative: 'wcag',
    wcag: [{ criterion: '1.1.1', level: 'A' }],
    nbr: [],
    severity: 'critical',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 1.1.1 Conteúdo não textual',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html',
      },
      {
        title: 'Técnica H37: Usar atributos alt em elementos img',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/html/H37',
      },
      {
        title: 'Falha F65: ausência de alt, aria-label ou aria-labelledby em img',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/failures/F65',
      },
    ],
    applicability: 'Páginas com imagens expostas à árvore de acessibilidade, no estado loaded.',
    version: '1.0.0',
    exceptions: [
      'Imagens decorativas com alt="" (ou papel none/presentation) fora da árvore e sem foco.',
      'SVG e canvas ficam fora do M1 (avaliados pelo axe: svg-img-alt, object-alt). Imagens de fundo CSS e de iframes também.',
      'Imagem de texto (1.4.5) não é avaliada aqui (adiada).',
    ],
    manualReview: [
      'Se o texto alternativo transmite o conteúdo ou a função da imagem.',
      'Se uma imagem marcada como decorativa é de fato decorativa.',
    ],
  },

  async run(ctx): Promise<AssertionOutcome> {
    return withAccessibility(ctx, async (ax) => {
      const images = await ax.query(SELECTOR);
      const byBackend = ax.byBackendId();
      const occurrences: OccurrenceInput[] = [];
      let evaluated = 0;
      let failed = 0;
      let review = 0;
      for (const { backendId, info } of images) {
        const verdict = classify(info, byBackend.get(backendId));
        if (verdict.kind === 'excluded') continue;
        evaluated += 1;
        if (verdict.kind === 'ok') continue;
        if (verdict.kind === 'failed') failed += 1;
        else review += 1;
        occurrences.push({
          cause: verdict.cause,
          message: `Imagem: ${verdict.why}.`,
          evidence: {
            selector: info.selector,
            html: info.startTag,
            measurement: {
              name: 'nome acessível',
              value: shortText(byBackend.get(backendId)?.name ?? ''),
            },
            reproductionStep:
              'Comparar o elemento com o nó correspondente na árvore de acessibilidade (papel e nome).',
            ...(verdict.kind === 'failed'
              ? {
                  suggestion:
                    'Adicione alt que descreva o conteúdo ou a função da imagem, ou alt="" se for decorativa.',
                }
              : {}),
          },
        });
      }
      const summary = `${evaluated} imagem(ns) exposta(s): ${failed} sem alternativa, ${review} para revisão.`;
      if (evaluated === 0) {
        return {
          status: 'not-applicable',
          reason:
            'Nenhuma imagem exposta à árvore de acessibilidade (svg e canvas fora do escopo).',
        };
      }
      if (failed > 0) {
        return {
          status: 'failed',
          completeness: review > 0 ? 'partial' : 'complete',
          reason: summary,
          occurrences,
        };
      }
      if (review > 0) return { status: 'needs-review', reason: summary, occurrences };
      return {
        status: 'passed',
        reason: `${summary} Todas têm nome não genérico ou estão marcadas como decorativas; a adequação do texto não é avaliada.`,
        evidence: [
          {
            measurement: { name: 'imagens avaliadas', value: evaluated },
            reproductionStep: 'Cruzar as imagens do DOM com a árvore de acessibilidade.',
          },
        ],
      };
    });
  },
};
