/**
 * Análise de etiquetas de idioma (BCP 47 / RFC 5646), escrita a partir da
 * gramática ABNF da seção 2.1 da RFC 5646.
 *
 * Distingue três níveis:
 * 1. bem-formada: segue a sintaxe da RFC 5646 (verificação completa aqui);
 * 2. subtag primária reconhecida: o idioma consta nos dados CLDR/ICU do Node
 *    (Intl.DisplayNames). Os dados CLDR não cobrem todo o registro IANA, então
 *    "não reconhecida" não prova invalidade — vira revisão manual;
 * 3. valor especial: códigos registrados que não identificam um idioma único.
 */

const ALPHANUM = '[a-z0-9]';
const EXTLANG = '[a-z]{3}(?:-[a-z]{3}){0,2}';
const LANGUAGE = `(?:[a-z]{2,3}(?:-${EXTLANG})?|[a-z]{4}|[a-z]{5,8})`;
const SCRIPT = '[a-z]{4}';
const REGION = '(?:[a-z]{2}|[0-9]{3})';
const VARIANT = `(?:${ALPHANUM}{5,8}|[0-9]${ALPHANUM}{3})`;
const SINGLETON = '[0-9a-wy-z]';
const EXTENSION = `${SINGLETON}(?:-${ALPHANUM}{2,8})+`;
const PRIVATE_USE = `x(?:-${ALPHANUM}{1,8})+`;

const LANGTAG = new RegExp(
  `^(${LANGUAGE})(?:-${SCRIPT})?(?:-${REGION})?(?:-${VARIANT})*(?:-${EXTENSION})*(?:-${PRIVATE_USE})?$`,
  'i',
);
const PRIVATE_USE_TAG = new RegExp(`^${PRIVATE_USE}$`, 'i');

/** Etiquetas "grandfathered" listadas na RFC 5646 (irregulares e regulares). */
const GRANDFATHERED = new Set(
  [
    'en-GB-oed',
    'i-ami',
    'i-bnn',
    'i-default',
    'i-enochian',
    'i-hak',
    'i-klingon',
    'i-lux',
    'i-mingo',
    'i-navajo',
    'i-pwn',
    'i-tao',
    'i-tay',
    'i-tsu',
    'sgn-BE-FR',
    'sgn-BE-NL',
    'sgn-CH-DE',
    'art-lojban',
    'cel-gaulish',
    'no-bok',
    'no-nyn',
    'zh-guoyu',
    'zh-hakka',
    'zh-min',
    'zh-min-nan',
    'zh-xiang',
  ].map((t) => t.toLowerCase()),
);

/**
 * Códigos ISO 639 registrados que não identificam um idioma específico.
 * `und` (indeterminado) declara explicitamente que o idioma não é conhecido.
 */
const UNDETERMINED = 'und';
const NON_SPECIFIC = new Set(['mul', 'mis', 'zxx']);

export type LanguageTagVerdict =
  | 'missing'
  | 'empty'
  | 'malformed'
  | 'undetermined'
  | 'surrounding-whitespace'
  | 'grandfathered'
  | 'private-use'
  | 'non-specific'
  | 'unrecognized-primary'
  | 'valid';

export interface LanguageTagAnalysis {
  verdict: LanguageTagVerdict;
  /** Subtag primária em minúsculas, quando há etiqueta bem-formada. */
  primary?: string;
  /** Nome do idioma em português segundo o CLDR do ambiente, quando reconhecido. */
  languageName?: string;
}

export function isWellFormedLanguageTag(tag: string): boolean {
  return LANGTAG.test(tag) || PRIVATE_USE_TAG.test(tag) || GRANDFATHERED.has(tag.toLowerCase());
}

const displayNames = new Intl.DisplayNames(['pt-BR'], { type: 'language', fallback: 'none' });

function recognizedName(primary: string): string | undefined {
  try {
    return displayNames.of(primary);
  } catch {
    return undefined;
  }
}

/** Analisa o valor do atributo `lang` (null = atributo ausente). */
export function analyzeLanguageTag(value: string | null): LanguageTagAnalysis {
  if (value === null) return { verdict: 'missing' };
  if (value.trim() === '') return { verdict: 'empty' };

  const tag = value.trim();
  if (!isWellFormedLanguageTag(tag)) return { verdict: 'malformed' };
  if (tag !== value) return { verdict: 'surrounding-whitespace' };

  const lower = tag.toLowerCase();
  if (GRANDFATHERED.has(lower)) return { verdict: 'grandfathered' };
  if (PRIVATE_USE_TAG.test(tag)) return { verdict: 'private-use' };

  const primary = (LANGTAG.exec(tag)?.[1] ?? '').split('-')[0]?.toLowerCase() ?? '';
  if (primary === UNDETERMINED) return { verdict: 'undetermined', primary };
  if (NON_SPECIFIC.has(primary)) return { verdict: 'non-specific', primary };

  const languageName = recognizedName(primary);
  if (!languageName) return { verdict: 'unrecognized-primary', primary };
  return { verdict: 'valid', primary, languageName };
}
