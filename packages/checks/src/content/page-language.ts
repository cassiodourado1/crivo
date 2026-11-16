import {
  truncateText,
  type AssertionCheck,
  type AssertionOutcome,
  type CheckContext,
} from '@validador/core';
import { analyzeLanguageTag, type LanguageTagAnalysis } from './language-tag.js';

const SELECTOR = 'html';
const THRESHOLD =
  'Atributo lang presente no elemento html com etiqueta de idioma BCP 47 bem-formada (RFC 5646) cuja subtag primária identifique um idioma.';
const SUGGESTION_PT =
  'Declare o idioma principal no elemento raiz, por exemplo <html lang="pt-BR">, usando o código do idioma real do conteúdo.';

interface HtmlElementSnapshot {
  lang: string | null;
  startTag: string;
}

/** Lê o atributo e a tag de abertura do elemento html, tratando tudo como texto. */
async function readHtmlElement(ctx: CheckContext): Promise<HtmlElementSnapshot> {
  const root = ctx.page.locator(SELECTOR).first();
  const lang = await root.getAttribute('lang');
  const startTag = await root.evaluate((el) => {
    const attrs = Array.from(el.attributes, (a) => ` ${a.name}="${a.value}"`).join('');
    return `<${el.localName}${attrs}>`;
  });
  if (typeof startTag !== 'string' || (lang !== null && typeof lang !== 'string')) {
    throw new Error('Leitura do elemento html devolveu dados inesperados.');
  }
  return { lang, startTag };
}

/** Valor vindo do site: dado não confiável, limitado em tamanho e guardado como texto. */
function shownValue(lang: string | null): string | null {
  return lang === null ? null : truncateText(lang, 120).text;
}

const REASONS: Record<
  LanguageTagAnalysis['verdict'],
  { status: AssertionOutcome['status']; message: (a: LanguageTagAnalysis) => string }
> = {
  missing: {
    status: 'failed',
    message: () =>
      'O elemento html não possui atributo lang; o idioma principal da página não pode ser determinado programaticamente.',
  },
  empty: {
    status: 'failed',
    message: () =>
      'O atributo lang do elemento html está vazio, o que declara idioma desconhecido.',
  },
  malformed: {
    status: 'failed',
    message: () =>
      'O valor do atributo lang não é uma etiqueta de idioma BCP 47 bem-formada (RFC 5646).',
  },
  undetermined: {
    status: 'failed',
    message: () =>
      'O atributo lang usa "und" (idioma indeterminado), que não identifica o idioma principal.',
  },
  'surrounding-whitespace': {
    status: 'needs-review',
    message: () =>
      'O valor do atributo lang tem espaços nas extremidades. Sem eles a etiqueta seria bem-formada, mas o valor declarado não é uma etiqueta válida; verifique como as tecnologias assistivas o interpretam e remova os espaços.',
  },
  grandfathered: {
    status: 'needs-review',
    message: () =>
      'O atributo lang usa uma etiqueta legada ("grandfathered") da RFC 5646; verifique se há etiqueta moderna equivalente e se ela identifica o idioma do conteúdo.',
  },
  'private-use': {
    status: 'needs-review',
    message: () =>
      'O atributo lang usa apenas uma etiqueta de uso privado (x-…), que não identifica um idioma para tecnologias assistivas.',
  },
  'non-specific': {
    status: 'needs-review',
    message: (a) =>
      `O atributo lang usa o código "${a.primary ?? ''}", que não identifica um único idioma (mul, mis ou zxx). Verifique se é adequado ao conteúdo.`,
  },
  'unrecognized-primary': {
    status: 'needs-review',
    message: (a) =>
      `A etiqueta é bem-formada, mas a subtag primária "${a.primary ?? ''}" não foi reconhecida pelos dados de idioma (CLDR) do ambiente. Confirme no registro IANA de subtags se ela existe e corresponde ao idioma do conteúdo.`,
  },
  valid: {
    status: 'passed',
    message: (a) =>
      `O elemento html declara um idioma reconhecido (${a.languageName ?? a.primary ?? ''}).`,
  },
};

export const pageLanguageCheck: AssertionCheck = {
  meta: {
    id: 'content-page-language',
    kind: 'assertion',
    title: 'Idioma primário da página declarado',
    description:
      'Verifica se o elemento html declara, no atributo lang, uma etiqueta de idioma válida para que tecnologias assistivas e navegadores apliquem pronúncia, hifenização e tradução corretas.',
    method:
      'Após o evento load, lê no DOM o atributo lang do elemento html (inclusive valores definidos por JavaScript até esse momento). O valor é analisado em Node: (1) ausente, vazio, "und" ou fora da sintaxe BCP 47 da RFC 5646 → failed; (2) etiqueta bem-formada cuja subtag primária é reconhecida pelos dados CLDR do ambiente (Intl.DisplayNames) → passed; (3) casos que a sintaxe não decide sozinha — espaços nas extremidades, etiquetas legadas, uso privado, códigos mul/mis/zxx e subtag primária não reconhecida pelo CLDR → needs-review. Falhas de leitura viram not-verified pelo motor; a regra não produz not-applicable.',
    family: 'content',
    wcag: ['3.1.1'],
    nbr: [],
    level: 'A',
    severity: 'serious',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 3.1.1 Idioma da página (W3C)',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html',
      },
      {
        title: 'Técnica H57: Usar o atributo lang do elemento html (W3C)',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/html/H57',
      },
      {
        title: 'RFC 5646 — Tags for Identifying Languages (BCP 47)',
        url: 'https://www.rfc-editor.org/rfc/rfc5646',
      },
      {
        title: 'HTML Living Standard — atributos lang e xml:lang',
        url: 'https://html.spec.whatwg.org/multipage/dom.html#the-lang-and-xml:lang-attributes',
      },
      {
        title: 'Registro IANA de subtags de idioma',
        url: 'https://www.iana.org/assignments/language-subtag-registry/language-subtag-registry',
      },
    ],
    applicability:
      'Toda página HTML carregada com sucesso (Content-Type text/html ou application/xhtml+xml), em todos os viewports e estados.',
    version: '1.0.0',
    exceptions: [
      'Nenhuma exceção normativa: o critério 3.1.1 se aplica a toda página web.',
      'O cabeçalho HTTP Content-Language e meta http-equiv="content-language" não são considerados. A especificação HTML os prevê como fallback (o meta é marcado como não conforme), mas a técnica suficiente documentada pelo W3C é o atributo lang (H57) e o suporte desses mecanismos em tecnologias assistivas não foi verificado neste projeto.',
      'xml:lang é ignorado: em documentos text/html ele não define o idioma sem o atributo lang.',
    ],
    manualReview: [
      'Se o idioma declarado corresponde ao idioma real predominante do conteúdo (ex.: lang="en" num site em português passa nesta regra, mas não atende ao critério).',
      'Partes da página em outro idioma (critério 3.1.2 Idioma das partes), não avaliado aqui.',
      'Etiquetas bem-formadas cuja subtag primária não é reconhecida pelo CLDR: confirmar no registro IANA.',
      'Página sem lang que declara o idioma só por Content-Language ou meta http-equiv é reportada como failed; avaliar caso a caso se a tecnologia assistiva usada determina o idioma corretamente.',
      'Documentos em iframes têm idioma próprio e não são avaliados por esta regra.',
    ],
  },

  async run(ctx: CheckContext): Promise<AssertionOutcome> {
    const { lang, startTag } = await readHtmlElement(ctx);
    const analysis = analyzeLanguageTag(lang);
    const { status, message } = REASONS[analysis.verdict];
    const reason = message(analysis);

    const evidence = {
      selector: SELECTOR,
      html: startTag,
      measurement: { name: 'atributo lang', value: shownValue(lang) },
      threshold: THRESHOLD,
      reproductionStep: `Inspecionar o atributo lang do elemento html (valor observado: ${lang === null ? 'ausente' : JSON.stringify(shownValue(lang))}).`,
    };

    if (status === 'passed') {
      return { status, reason, evidence: [evidence] };
    }
    return {
      status,
      reason,
      occurrences: [{ message: reason, evidence: { ...evidence, suggestion: SUGGESTION_PT } }],
    };
  },
};
