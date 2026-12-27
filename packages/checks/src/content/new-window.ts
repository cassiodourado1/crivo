import type { InformationalCheck, InformationalOutcome, OccurrenceInput } from '@validador/core';
import { shortText, withAccessibility } from './shared.js';

/** Padrões de aviso reconhecidos no nome ou na descrição acessível (pt-BR e en). */
export const NEW_WINDOW_WARNINGS =
  /(nova|outra) (aba|janela|guia|página)|abre em (nova|outra)|new (tab|window)|opens? in (a )?new|external link|link externo/i;

/** Negação na mesma oração antes do padrão: "não abre em nova janela" não é aviso. */
const NEGATION =
  /\b(não|nao|sem|nunca|jamais|not|never|no longer|doesn'?t|does not|don'?t|do not|isn'?t|is not)\b(?!\s+(só|so|apenas|only)\b)/i;

/** Conjunção adversativa abre oração nova mesmo sem vírgula antes dela. */
const ADVERSATIVE = /\b(mas|porém|porem|contudo|entretanto|todavia|but|however)\b/gi;

/** Aviso válido: padrão presente sem negação na oração que o antecede. */
export function hasNewWindowWarning(text: string): boolean {
  const global = new RegExp(NEW_WINDOW_WARNINGS.source, 'gi');
  for (const match of text.matchAll(global)) {
    const before = text.slice(0, match.index);
    // "Não abre em nova janela por padrão mas abre em nova aba": a negação
    // da primeira oração não invalida o aviso positivo depois do "mas".
    let clauseStart = Math.max(
      ...['.', ';', ',', '(', '—', '-'].map((s) => before.lastIndexOf(s) + 1),
    );
    for (const adversative of before.matchAll(ADVERSATIVE))
      clauseStart = Math.max(clauseStart, adversative.index + adversative[0].length);
    const clause = before.slice(clauseStart);
    if (!NEGATION.test(clause)) return true;
  }
  return false;
}

export const newWindowCheck: InformationalCheck = {
  readOnly: true,
  meta: {
    id: 'content-new-window',
    kind: 'informational',
    normative: 'best-practice',
    wcag: [],
    title: 'Links que abrem nova janela sem aviso',
    description:
      'Informa links com target="_blank" sem aviso reconhecido no nome ou na descrição acessível. É informação de boa prática: não é aprovação nem violação.',
    method: [
      'Inspeciona a[target="_blank"] expostos à árvore de acessibilidade no estado loaded, sem clicar, e procura aviso no nome ou na descrição acessível calculados pelo Chromium (inclui ícones nomeados).',
      '',
      `- Padrões reconhecidos: ${NEW_WINDOW_WARNINGS.source}.`,
      '- **observed:** há link target="_blank" sem aviso reconhecido. **not-observed:** não há candidatos ou todos têm aviso. **not-verified:** coleta incompleta.',
      '- Não executa nem interpreta window.open; outros targets e aberturas por script ficam fora.',
    ].join('\n'),
    family: 'content',
    nbr: [],
    confidence: 'medium',
    references: [
      {
        title: 'Técnica G201: Avisar o usuário quando um link abre nova janela (W3C)',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/general/G201',
      },
    ],
    applicability: 'Páginas com links target="_blank", no estado loaded.',
    version: '1.1.0',
    exceptions: ['observed não é violação WCAG; é informação descritiva.'],
    manualReview: [
      'Avisos em outros idiomas ou com outras palavras não são reconhecidos e exigem interpretação humana.',
      'window.open disparado por script não é detectado.',
    ],
  },

  async run(ctx): Promise<InformationalOutcome> {
    return withAccessibility(ctx, async (ax) => {
      const candidates = await ax.query('a[href][target]');
      const byBackend = ax.byBackendId();
      const occurrences: OccurrenceInput[] = [];
      let inspected = 0;
      for (const { backendId, info } of candidates) {
        if ((info.attrs.target ?? '').toLowerCase() !== '_blank') continue;
        const node = byBackend.get(backendId);
        if (!node || node.ignored) continue;
        inspected += 1;
        // Nome e descrição separados: negação no nome não invalida aviso na
        // descrição (concatenar misturaria as orações dos dois textos).
        if (hasNewWindowWarning(node.name) || hasNewWindowWarning(node.description)) continue;
        occurrences.push({
          cause: 'new-window-without-warning',
          message: `Link abre nova janela sem aviso reconhecido no nome acessível ("${shortText(node.name, 80)}").`,
          evidence: {
            selector: info.selector,
            html: info.startTag,
            measurement: { name: 'href', value: shortText(info.attrs.href ?? '', 200) },
            reproductionStep: 'Ler target, nome e descrição acessível do link, sem clicar.',
          },
        });
      }
      if (occurrences.length > 0) {
        return {
          status: 'observed',
          reason: `${occurrences.length} de ${inspected} link(s) com target="_blank" sem aviso reconhecido. Informação descritiva, não violação.`,
          occurrences,
        };
      }
      return {
        status: 'not-observed',
        reason:
          inspected === 0
            ? 'Nenhum link com target="_blank" exposto.'
            : `Os ${inspected} link(s) com target="_blank" têm aviso reconhecido.`,
      };
    });
  },
};
