import {
  truncateText,
  type AssertionCheck,
  type AssertionOutcome,
  type CheckContext,
} from '@validador/core';
import { IANA_REGISTRY_FILE_DATE } from './iana-regions.js';
import { analyzeLanguageTag, type LanguageTagAnalysis } from './language-tag.js';

const SELECTOR = 'html';
const THRESHOLD =
  'Atributo lang no elemento html com etiqueta BCP 47 bem-formada (RFC 5646), sem variantes nem extensões repetidas, cujas subtags de idioma e script sejam reconhecidas pelo CLDR e cuja região esteja registrada no IANA.';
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

/** Lista de subtags vinda do site, limitada em tamanho. */
function subtagList(a: LanguageTagAnalysis): string {
  return truncateText((a.subtags ?? []).map((t) => `"${t}"`).join(', '), 120).text;
}

const PASSED_SCOPE =
  'Isso aprova apenas a verificação automatizada descrita no método: não comprova que o idioma declarado corresponde ao conteúdo nem o atendimento integral ao critério 3.1.1.';

const REASONS: Record<
  LanguageTagAnalysis['verdict'],
  { status: AssertionOutcome['status']; message: (a: LanguageTagAnalysis) => string }
> = {
  // --- Comprovadamente inválido → failed ---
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
  'surrounding-whitespace': {
    status: 'failed',
    message: () =>
      'O valor do atributo lang tem espaços nas extremidades e, por isso, não é uma etiqueta BCP 47 válida, como exige a especificação HTML. No Chromium, um elemento com esse valor não corresponde ao seletor :lang() do idioma pretendido. Remova os espaços.',
  },
  malformed: {
    status: 'failed',
    message: () =>
      'O valor do atributo lang não é uma etiqueta de idioma BCP 47 bem-formada (sintaxe da RFC 5646, seção 2.1).',
  },
  'duplicate-variant': {
    status: 'failed',
    message: (a) =>
      `A etiqueta repete a variante ${subtagList(a)}. A RFC 5646 (seção 2.2.9) proíbe variantes repetidas: a etiqueta é inválida.`,
  },
  'duplicate-extension': {
    status: 'failed',
    message: (a) =>
      `A etiqueta repete o identificador de extensão ${subtagList(a)}. A RFC 5646 (seção 2.2.9) proíbe extensões com o mesmo singleton: a etiqueta é inválida.`,
  },
  undetermined: {
    status: 'failed',
    message: () =>
      'O atributo lang usa "und" (idioma indeterminado), que não identifica o idioma principal.',
  },
  'unregistered-region': {
    status: 'failed',
    message: (a) =>
      `A região ${subtagList(a)} não consta do registro IANA de subtags de idioma (snapshot de ${IANA_REGISTRY_FILE_DATE}). A etiqueta é inválida.`,
  },
  // --- Validade não determinável com os dados disponíveis → needs-review ---
  'unrecognized-subtag': {
    status: 'needs-review',
    message: (a) =>
      `A etiqueta é bem-formada, mas ${subtagList(a)} não foi reconhecido pelos dados CLDR do ambiente (o registro IANA não é consultado). Não foi possível determinar se a etiqueta é válida: confirme no registro IANA de subtags.`,
  },
  'unverifiable-subtag': {
    status: 'needs-review',
    message: (a) =>
      `O idioma${a.languageName ? ` (${a.languageName})` : ''} foi reconhecido, mas a etiqueta contém subtags que esta regra não consegue verificar contra registro (${subtagList(a)}: extlang, variante, extensão ou uso privado). Confirme a validade da etiqueta inteira.`,
  },
  grandfathered: {
    status: 'needs-review',
    message: () =>
      'O atributo lang usa uma etiqueta legada ("grandfathered") da RFC 5646. Ela consta do registro, mas a maioria está obsoleta; esta regra não mapeia o valor preferido. Verifique se há etiqueta moderna equivalente.',
  },
  // --- Etiqueta válida que não identifica um único idioma → needs-review ---
  'private-use': {
    status: 'needs-review',
    message: () =>
      'O atributo lang usa apenas uma etiqueta de uso privado (x-…). Ela é sintaticamente válida, mas seu significado é definido por acordo privado e não identifica um idioma para navegadores e tecnologias assistivas.',
  },
  'non-specific': {
    status: 'needs-review',
    message: (a) =>
      `O atributo lang usa o código registrado "${a.primary ?? ''}", que não identifica um único idioma (mul = vários, mis = sem código, zxx = sem conteúdo linguístico). Verifique se é adequado ao conteúdo.`,
  },
  // --- Todas as subtags presentes reconhecidas → passed ---
  verified: {
    status: 'passed',
    message: (a) =>
      `O elemento html declara uma etiqueta de idioma bem-formada cujas subtags de idioma, script e região foram reconhecidas (${a.languageName ?? a.primary ?? ''}). ${PASSED_SCOPE}`,
  },
};

export const pageLanguageCheck: AssertionCheck = {
  readOnly: true,
  loadWait: 'readiness',
  meta: {
    id: 'content-page-language',
    kind: 'assertion',
    title: 'Idioma primário da página declarado',
    description:
      'Verifica se o elemento html declara, no atributo lang, uma etiqueta de idioma válida para que tecnologias assistivas e navegadores apliquem pronúncia, hifenização e tradução corretas.',
    method: [
      'Após o evento load, lê no DOM o atributo lang do elemento html (inclusive valores definidos por JavaScript até esse momento) e analisa o valor em Node, com parser próprio da sintaxe da RFC 5646 e os dados CLDR do Node (Intl.DisplayNames). O registro IANA de subtags é consultado somente para regiões (snapshot de 2026-09-17); idioma, script e subtags extras seguem o CLDR. Não há suporte completo a BCP 47.',
      '',
      '- **failed — comprovadamente inválido:** atributo ausente; valor vazio; espaços nas extremidades; sintaxe fora da RFC 5646 (seção 2.1); variante repetida ou singleton de extensão repetido (proibidos pela seção 2.2.9); "und".',
      '- **failed — região não registrada:** região que não consta do registro IANA de subtags (ex.: UK; o código registrado é GB).',
      '- **needs-review — validade indeterminada:** idioma ou script não reconhecidos pelo CLDR; região obsoleta no registro IANA ou sem nome no CLDR (inclusive ZZ e Zzzz, que significam "desconhecido"); presença de extlang, variante, extensão ou sufixo x-…, que o CLDR não permite verificar; etiqueta legada ("grandfathered").',
      '- **needs-review — válida, mas não identifica um único idioma:** só uso privado (x-…); mul, mis ou zxx.',
      '- **passed:** etiqueta bem-formada, sem repetições, com idioma e script reconhecidos pelo CLDR e região registrada no IANA e não obsoleta. Aprova somente esta verificação automatizada; não comprova que o idioma corresponde ao conteúdo nem o atendimento integral ao critério 3.1.1.',
      '- **not-verified:** falha de leitura ou de carregamento, atribuída pelo motor. A regra não produz not-applicable.',
    ].join('\n'),
    family: 'content',
    normative: 'wcag',
    wcag: [{ criterion: '3.1.1', level: 'A' }],
    nbr: [],
    severity: 'serious',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    aggregator: false,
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
    version: '1.2.0',
    exceptions: [
      'Nenhuma exceção normativa: o critério 3.1.1 se aplica a toda página web.',
      'O cabeçalho HTTP Content-Language e meta http-equiv="content-language" não são considerados. A especificação HTML os prevê como fallback (o meta é marcado como não conforme), mas a técnica suficiente documentada pelo W3C é o atributo lang (H57) e o suporte desses mecanismos em tecnologias assistivas não foi verificado neste projeto.',
      'xml:lang é ignorado: em documentos text/html ele não define o idioma sem o atributo lang.',
    ],
    manualReview: [
      'Se o idioma declarado corresponde ao idioma real predominante do conteúdo (ex.: lang="en" num site em português passa nesta regra, mas não atende ao critério).',
      'Partes da página em outro idioma (critério 3.1.2 Idioma das partes), não avaliado aqui.',
      'Etiquetas com idioma ou script não reconhecido pelo CLDR, ou subtag não verificável (extlang, variante, extensão, uso privado): confirmar no registro IANA. O CLDR desconhece idiomas raros registrados, que viram needs-review. A região é validada pelo registro IANA: região não registrada (ex.: UK) é failed; região obsoleta é needs-review.',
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
      occurrences: [
        {
          cause: `lang-${analysis.verdict}`,
          message: reason,
          evidence: { ...evidence, suggestion: SUGGESTION_PT },
        },
      ],
    };
  },
};
