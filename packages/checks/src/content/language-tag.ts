import { IANA_DEPRECATED_REGIONS, IANA_REGISTERED_REGIONS } from './iana-regions.js';

/**
 * Análise de etiquetas de idioma (BCP 47 / RFC 5646), escrita a partir da
 * gramática da seção 2.1 e das condições de validade da seção 2.2.9 da RFC 5646.
 *
 * O que é verificado:
 * - sintaxe completa da RFC 5646 (parser linear por subtags);
 * - condições de validade que não dependem do registro: variantes repetidas e
 *   singletons de extensão repetidos tornam a etiqueta inválida (2.2.9);
 * - reconhecimento de idioma e script pelos dados CLDR do Node (Intl.DisplayNames);
 * - validade da região pelo registro IANA de subtags (snapshot em
 *   iana-regions.ts), fonte autoritativa para regiões.
 *
 * O que NÃO é verificado: o registro IANA não é consultado para idioma, script,
 * extlang e variantes. Para esses, o CLDR não coincide com o registro (desconhece
 * idiomas raros registrados). Por isso "não reconhecida"
 * vira revisão manual, e extlang, variantes, extensões e sufixos de uso privado
 * — que o CLDR não permite verificar — também. Não há suporte completo a BCP 47.
 */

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

/** `und` (indeterminado) declara explicitamente que o idioma não é conhecido. */
const UNDETERMINED = 'und';
/** Códigos registrados que não identificam um único idioma. */
const NON_SPECIFIC = new Set(['mul', 'mis', 'zxx']);
/**
 * Códigos que o CLDR nomeia, mas que significam "desconhecido": não podem
 * contar como reconhecimento.
 */
const UNKNOWN_SCRIPT = new Set(['zzzz']);
const UNKNOWN_REGION = new Set(['zz']);

const ALPHA = /^[a-z]+$/;
const DIGIT = /^[0-9]+$/;
const ALPHANUM = /^[a-z0-9]+$/;

export interface ParsedLanguageTag {
  kind: 'langtag' | 'privateuse' | 'grandfathered';
  language?: string;
  extlang: string[];
  script?: string;
  region?: string;
  variants: string[];
  /** Singletons de extensão, na ordem em que aparecem. */
  extensions: string[];
  /** Há seção de uso privado (x-…) ao final. */
  privateUse: boolean;
}

const isAlpha = (s: string, min: number, max: number) =>
  s.length >= min && s.length <= max && ALPHA.test(s);
const isAlnum = (s: string, min: number, max: number) =>
  s.length >= min && s.length <= max && ALPHANUM.test(s);
const isVariant = (s: string) =>
  isAlnum(s, 5, 8) || (s.length === 4 && DIGIT.test(s[0] ?? '') && ALPHANUM.test(s));
const isRegion = (s: string) => isAlpha(s, 2, 2) || (s.length === 3 && DIGIT.test(s));

/**
 * Faz o parse sintático (RFC 5646, seção 2.1). Devolve null se a etiqueta não
 * for bem-formada. Tempo linear no tamanho da entrada.
 */
export function parseLanguageTag(tag: string): ParsedLanguageTag | null {
  const lower = tag.toLowerCase();
  const empty = { extlang: [], variants: [], extensions: [], privateUse: false };
  if (GRANDFATHERED.has(lower)) return { kind: 'grandfathered', ...empty };

  const parts = lower.split('-');
  if (parts.some((p) => !isAlnum(p, 1, 8))) return null;

  let i = 0;
  const next = () => parts[i];

  if (next() === 'x') {
    return parts.length > 1 ? { kind: 'privateuse', ...empty, privateUse: true } : null;
  }

  const language = parts[i++] ?? '';
  if (!isAlpha(language, 2, 8)) return null;
  const parsed: ParsedLanguageTag = { kind: 'langtag', language, ...empty, extlang: [] };

  if (language.length <= 3) {
    while (parsed.extlang.length < 3 && isAlpha(next() ?? '', 3, 3)) {
      parsed.extlang.push(parts[i++] as string);
    }
  }
  if (isAlpha(next() ?? '', 4, 4)) parsed.script = parts[i++] as string;
  if (isRegion(next() ?? '')) parsed.region = parts[i++] as string;
  while (i < parts.length && isVariant(next() as string))
    parsed.variants.push(parts[i++] as string);

  while (i < parts.length && (next() as string).length === 1 && next() !== 'x') {
    const singleton = parts[i++] as string;
    let count = 0;
    while (i < parts.length && isAlnum(next() as string, 2, 8)) {
      i++;
      count++;
    }
    if (count === 0) return null;
    parsed.extensions.push(singleton);
  }

  if (next() === 'x') {
    i++;
    if (i >= parts.length) return null;
    i = parts.length; // subtags de uso privado: 1 a 8 alfanuméricos, já validados acima
    parsed.privateUse = true;
  }

  return i === parts.length ? parsed : null;
}

export function isWellFormedLanguageTag(tag: string): boolean {
  return parseLanguageTag(tag) !== null;
}

export type LanguageTagVerdict =
  // Comprovadamente inválido → failed
  | 'missing'
  | 'empty'
  | 'surrounding-whitespace'
  | 'malformed'
  | 'duplicate-variant'
  | 'duplicate-extension'
  | 'undetermined'
  | 'unregistered-region'
  // Validade não determinável com os dados disponíveis → needs-review
  | 'unrecognized-subtag'
  | 'unverifiable-subtag'
  | 'grandfathered'
  // Etiqueta válida que não identifica um único idioma → needs-review
  | 'private-use'
  | 'non-specific'
  // Todas as subtags presentes reconhecidas → passed
  | 'verified';

export type LanguageTagCategory = 'invalid' | 'indeterminate' | 'non-specific' | 'verified';

export const VERDICT_CATEGORY: Record<LanguageTagVerdict, LanguageTagCategory> = {
  missing: 'invalid',
  empty: 'invalid',
  'surrounding-whitespace': 'invalid',
  malformed: 'invalid',
  'duplicate-variant': 'invalid',
  'duplicate-extension': 'invalid',
  undetermined: 'invalid',
  'unregistered-region': 'invalid',
  'unrecognized-subtag': 'indeterminate',
  'unverifiable-subtag': 'indeterminate',
  grandfathered: 'indeterminate',
  'private-use': 'non-specific',
  'non-specific': 'non-specific',
  verified: 'verified',
};

export interface LanguageTagAnalysis {
  verdict: LanguageTagVerdict;
  category: LanguageTagCategory;
  /** Subtag primária em minúsculas, quando há etiqueta bem-formada. */
  primary?: string;
  /** Nome do idioma em português segundo o CLDR do ambiente, quando reconhecido. */
  languageName?: string;
  /** Subtag(s) que motivaram o veredito, quando aplicável. */
  subtags?: string[];
}

const names = (type: 'language' | 'script' | 'region') =>
  new Intl.DisplayNames(['pt-BR'], { type, fallback: 'none' });
const languageNames = names('language');
const scriptNames = names('script');
const regionNames = names('region');

function cldrName(dn: Intl.DisplayNames, code: string): string | undefined {
  try {
    return dn.of(code);
  } catch {
    return undefined;
  }
}

function firstDuplicate(values: readonly string[]): string | undefined {
  const seen = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) return v;
    seen.add(v);
  }
  return undefined;
}

function result(
  verdict: LanguageTagVerdict,
  extra: Omit<LanguageTagAnalysis, 'verdict' | 'category'> = {},
): LanguageTagAnalysis {
  return { verdict, category: VERDICT_CATEGORY[verdict], ...extra };
}

/** Analisa o valor do atributo `lang` (null = atributo ausente). */
export function analyzeLanguageTag(value: string | null): LanguageTagAnalysis {
  if (value === null) return result('missing');
  if (value.trim() === '') return result('empty');
  if (value.trim() !== value) return result('surrounding-whitespace');

  const parsed = parseLanguageTag(value);
  if (!parsed) return result('malformed');
  if (parsed.kind === 'grandfathered') return result('grandfathered');
  if (parsed.kind === 'privateuse') return result('private-use');

  const primary = parsed.language as string;
  const duplicateVariant = firstDuplicate(parsed.variants);
  if (duplicateVariant)
    return result('duplicate-variant', { primary, subtags: [duplicateVariant] });
  const duplicateExtension = firstDuplicate(parsed.extensions);
  if (duplicateExtension) {
    return result('duplicate-extension', { primary, subtags: [duplicateExtension] });
  }
  if (primary === UNDETERMINED) return result('undetermined', { primary });
  if (NON_SPECIFIC.has(primary)) return result('non-specific', { primary });

  const languageName = cldrName(languageNames, primary);
  const unrecognized: string[] = [];
  if (!languageName) unrecognized.push(primary);
  if (parsed.script) {
    // Intl.DisplayNames exige a forma canônica: script em "Title case", região em maiúsculas.
    const script = parsed.script[0]?.toUpperCase() + parsed.script.slice(1);
    if (UNKNOWN_SCRIPT.has(parsed.script) || !cldrName(scriptNames, script)) {
      unrecognized.push(parsed.script);
    }
  }
  const named = languageName ? { languageName } : {};
  if (parsed.region) {
    const region = parsed.region.toUpperCase();
    if (!IANA_REGISTERED_REGIONS.has(region)) {
      return result('unregistered-region', { primary, ...named, subtags: [parsed.region] });
    }
    if (
      IANA_DEPRECATED_REGIONS.has(region) ||
      UNKNOWN_REGION.has(parsed.region) ||
      !cldrName(regionNames, region)
    ) {
      unrecognized.push(parsed.region);
    }
  }
  if (unrecognized.length > 0) {
    return result('unrecognized-subtag', { primary, ...named, subtags: unrecognized });
  }

  const unverifiable = [
    ...parsed.extlang,
    ...parsed.variants,
    ...parsed.extensions.map((s) => `${s}-…`),
    ...(parsed.privateUse ? ['x-…'] : []),
  ];
  if (unverifiable.length > 0) {
    return result('unverifiable-subtag', { primary, ...named, subtags: unverifiable });
  }
  return result('verified', { primary, ...named });
}
