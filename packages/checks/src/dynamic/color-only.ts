import type { AssertionCheck, AssertionOutcome, OccurrenceInput } from '@validador/core';
import { DYNAMIC_NOTE, dynamicMeta, understanding } from './shared.js';

/** Classes que indicam estado comunicado visualmente (erro, sucesso, aviso). */
export const STATE_CLASS =
  /(^|[-_\s])(erro|error|invalid|invalido|sucesso|success|valid|valido|aviso|warning|danger|perigo)([-_\s]|$)/i;

interface Candidate {
  cause: 'color-only-inline' | 'state-color-only';
  selector: string;
  startTag: string;
  text: string;
  color: string;
  neighborColor: string;
  compared: string;
}

/** Função serializável: compara estilos computados, sem alterar a página. */
export function colorCandidatesInPage(stateSource: string): {
  blocks: number;
  candidates: Candidate[];
} {
  const STATE = new RegExp(stateSource, 'i');
  const esc = (v: string) => CSS.escape(v);
  const pathOf = (node: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = node;
    while (cur && cur.nodeType === 1) {
      if (cur.id && document.querySelectorAll(`#${esc(cur.id)}`).length === 1) {
        parts.unshift(`#${esc(cur.id)}`);
        break;
      }
      const parent: Element | null = cur.parentElement;
      if (!parent) {
        parts.unshift(cur.localName);
        break;
      }
      const tag = cur.localName;
      const same = Array.from(parent.children).filter((c) => c.localName === tag);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
      cur = parent;
    }
    return parts.join(' > ');
  };
  const startTag = (el: Element) =>
    `<${el.localName}${Array.from(el.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
  const visible = (el: Element) => {
    const s = getComputedStyle(el);
    return el.getClientRects().length > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const transparent = (c: string) => c === 'transparent' || /rgba\(.*,\s*0\)$/.test(c);
  const decorated = (s: CSSStyleDeclaration) =>
    s.textDecorationLine !== 'none' ||
    !transparent(s.backgroundColor) ||
    ['Top', 'Right', 'Bottom', 'Left'].some(
      (side) =>
        parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
        s.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none',
    );
  const pseudo = (el: Element) =>
    ['::before', '::after'].some((p) => {
      const c = getComputedStyle(el, p).content;
      return c !== 'none' && c !== 'normal' && c !== '""';
    });
  const candidates: Candidate[] = [];
  const blocks = Array.from(document.querySelectorAll('p, li, td, dd, figcaption')).slice(0, 300);
  for (const block of blocks) {
    if (!visible(block) || candidates.length >= 50) continue;
    const bs = getComputedStyle(block);
    for (const el of Array.from(
      block.querySelectorAll('span, b, i, em, strong, mark, font, small'),
    )) {
      if (el.closest('a, button, label') || !visible(el)) continue;
      const text = el.textContent?.trim() ?? '';
      if (text.length === 0 || text === block.textContent?.trim()) continue;
      if (el.querySelector('img, svg, [role="img" i], [role="image" i]') || pseudo(el)) continue;
      const parent = el.parentElement ?? block;
      const ps = parent === block ? bs : getComputedStyle(parent);
      const s = getComputedStyle(el);
      if (s.color === ps.color) continue;
      const sameShape =
        s.fontWeight === ps.fontWeight &&
        s.fontStyle === ps.fontStyle &&
        s.fontFamily === ps.fontFamily &&
        Math.abs(parseFloat(s.fontSize) - parseFloat(ps.fontSize)) < 0.5 &&
        s.textTransform === ps.textTransform &&
        !decorated(s);
      if (!sameShape) continue;
      candidates.push({
        cause: 'color-only-inline',
        selector: pathOf(el),
        startTag: startTag(el),
        text: text.slice(0, 80),
        color: s.color,
        neighborColor: ps.color,
        compared:
          'peso, estilo, família, tamanho, caixa, sublinhado, fundo, borda, ícone e ::before/::after iguais ao texto vizinho',
      });
      if (candidates.length >= 50) break;
    }
  }
  // Estados (erro/sucesso/aviso) indicados por classe ou aria-invalid, sem texto associado.
  const hasState = (el: Element): boolean => {
    const cls = typeof el.className === 'string' ? el.className : '';
    // Classe negada ("sem-erro", "no-warning") declara ausência do estado,
    // não o estado: remove essas ocorrências antes de testar.
    const clsState = cls.replace(
      /(^|[-_\s])(nao|não|sem|no|not|non)[-_](erro|error|invalid|invalido|sucesso|success|valid|valido|aviso|warning|danger|perigo)(?=[-_\s]|$)/gi,
      ' ',
    );
    // Como o Chromium expõe na árvore: aria-invalid presente, não vazio e
    // diferente de "false" (sem distinção de caixa) é estado inválido,
    // incluindo "grammar"/"spelling".
    const ariaInvalid = el.getAttribute('aria-invalid');
    const invalid =
      ariaInvalid !== null && ariaInvalid !== '' && ariaInvalid.toLowerCase() !== 'false';
    return STATE.test(clsState) || invalid;
  };
  // Sem estado (ex.: aria-invalid="false") é filtrado antes do limite:
  // 2000 elementos inativos antes do ativo não podem escondê-lo.
  for (const el of Array.from(document.querySelectorAll('[class], [aria-invalid]'))
    .filter(hasState)
    .slice(0, 2000)) {
    if (candidates.length >= 50) break;
    if (!visible(el)) continue;
    const field = el.matches('input, select, textarea');
    let hasText: boolean;
    if (field) {
      const ids =
        `${el.getAttribute('aria-describedby') ?? ''} ${el.getAttribute('aria-errormessage') ?? ''}`
          .split(/\s+/)
          .filter(Boolean);
      hasText = ids.some((id) => (document.getElementById(id)?.textContent?.trim() ?? '') !== '');
    } else {
      hasText =
        (el.textContent?.trim() ?? '') !== '' ||
        el.querySelector('img, svg, [role="img" i], [role="image" i]') !== null ||
        pseudo(el);
    }
    if (hasText) continue;
    const s = getComputedStyle(el);
    const parent = el.parentElement;
    candidates.push({
      cause: 'state-color-only',
      selector: pathOf(el),
      startTag: startTag(el),
      text: '',
      color: `cor ${s.color}; borda ${s.borderTopColor}`,
      neighborColor: parent ? getComputedStyle(parent).color : '',
      compared: field
        ? 'campo com estado indicado por classe ou aria-invalid, sem texto em aria-describedby/aria-errormessage'
        : 'elemento de estado sem texto, ícone nem ::before/::after',
    });
  }
  return { blocks: blocks.length, candidates };
}

export const colorOnlyCheck: AssertionCheck = {
  readOnly: true,
  meta: dynamicMeta({
    id: 'dynamic-color-only',
    version: '1.1.0',
    title: 'Informação transmitida só por cor (revisão)',
    description:
      'Registra trechos de texto que diferem do texto vizinho apenas pela cor e indicadores de estado (erro, sucesso, aviso) sem texto nem ícone, para revisão humana.',
    method: [
      'No estado loaded, sem interação, compara estilos computados no documento principal:',
      '',
      '- Trechos inline (span, b, i, em, strong, mark, font, small) dentro de p, li, td, dd e figcaption cuja cor difere do pai e cujo peso, estilo, família, tamanho, caixa, sublinhado, fundo e borda são iguais, sem ícone nem conteúdo ::before/::after. Trechos dentro de links ficam com o axe (link-in-text-block), sem duplicar.',
      `- Elementos com classe de estado (${STATE_CLASS.source}) ou aria-invalid ativo (presente, não vazio e diferente de "false", incluindo "grammar"/"spelling") sem texto associado: campos sem texto em aria-describedby/aria-errormessage; demais elementos sem texto, ícone nem ::before/::after.`,
      '- **needs-review:** candidatos encontrados (no máximo 50). **not-verified:** nenhum candidato; o método não cobre gráficos, legendas, mapas nem imagens.',
      DYNAMIC_NOTE,
    ].join('\n'),
    wcag: [{ criterion: '1.4.1', level: 'A' }],
    severity: 'serious',
    references: [
      understanding('use-of-color', '1.4.1 Uso de cor'),
      {
        title: 'Falha F73: links que dependem só da cor (W3C)',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/failures/F73',
      },
    ],
    applicability: 'Textos e indicadores de estado no documento principal, no estado loaded.',
    exceptions: [
      'Cor que não transmite informação (ex.: identidade visual) não viola o critério.',
      'Informação repetida em texto, ícone ou forma não depende só da cor.',
    ],
    manualReview: [
      'Se a diferença de cor transmite informação, ação, resposta ou distingue um elemento, e se existe outro meio visual.',
      'Gráficos, legendas, mapas, imagens e estados aplicados depois de interação não são inspecionados.',
    ],
  }),

  async run(ctx): Promise<AssertionOutcome> {
    const { blocks, candidates } = await ctx.page.evaluate(
      colorCandidatesInPage,
      STATE_CLASS.source,
    );
    if (candidates.length === 0) {
      return {
        status: 'not-verified',
        reason: `Nenhum candidato em ${blocks} bloco(s) de texto nem indicador de estado sem texto. Ausência de candidato não é aprovação: gráficos, imagens e estados após interação não são cobertos.`,
      };
    }
    const occurrences: OccurrenceInput[] = candidates.map((c) => ({
      cause: c.cause,
      message:
        c.cause === 'color-only-inline'
          ? `Trecho "${c.text}" difere do texto vizinho só pela cor (${c.color} × ${c.neighborColor}).`
          : `Indicador de estado sem texto nem ícone: ${c.compared}.`,
      evidence: {
        selector: c.selector,
        html: c.startTag,
        measurement: { name: 'cores (trecho × vizinho)', value: `${c.color} × ${c.neighborColor}` },
        threshold: c.compared,
        reproductionStep: 'Comparar estilos computados do elemento e do pai, sem interagir.',
        suggestion:
          'Acrescentar outro meio visual (texto, ícone, sublinhado, peso) além da cor, se a cor transmitir informação.',
      },
    }));
    return {
      status: 'needs-review',
      reason: `${occurrences.length} candidato(s) a informação só por cor; conferir se a cor transmite informação.`,
      occurrences,
    };
  },
};
