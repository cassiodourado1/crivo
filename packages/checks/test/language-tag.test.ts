import { describe, expect, it } from 'vitest';
import { analyzeLanguageTag, isWellFormedLanguageTag } from '@validador/checks';

describe('sintaxe BCP 47 (RFC 5646)', () => {
  it.each([
    'pt',
    'pt-BR',
    'PT-br',
    'en',
    'es-419',
    'zh-Hant-TW',
    'sr-Latn-RS',
    'de-CH-1901',
    'sl-rozaj-biske',
    'en-US-u-ca-gregory',
    'en-US-x-twain',
    'zh-yue-HK',
    'x-whatever',
    'i-klingon',
    'en-GB-oed',
  ])('bem-formada: %s', (tag) => {
    expect(isWellFormedLanguageTag(tag)).toBe(true);
  });

  it.each([
    'pt_BR',
    'português',
    'pt BR',
    'p',
    'pt-',
    '-pt',
    'pt--BR',
    'pt-BR-',
    'abcdefghi',
    'en-US-x',
    'en-a',
    '123',
    'pt-BR;q=0.9',
  ])('malformada: %s', (tag) => {
    expect(isWellFormedLanguageTag(tag)).toBe(false);
  });
});

describe('análise do atributo lang', () => {
  it.each([
    [null, 'missing'],
    ['', 'empty'],
    ['   ', 'empty'],
    ['pt_BR', 'malformed'],
    ['português', 'malformed'],
    ['und', 'undetermined'],
    ['UND-BR', 'undetermined'],
    [' pt-BR ', 'surrounding-whitespace'],
    ['i-klingon', 'grandfathered'],
    ['x-meu-idioma', 'private-use'],
    ['mul', 'non-specific'],
    ['zxx', 'non-specific'],
    ['xx', 'unrecognized-primary'],
    ['qaa', 'unrecognized-primary'],
    ['pt-BR', 'valid'],
    ['en', 'valid'],
    ['zh-Hant-TW', 'valid'],
  ] as const)('%j → %s', (value, verdict) => {
    expect(analyzeLanguageTag(value).verdict).toBe(verdict);
  });

  it('informa a subtag primária e o nome do idioma reconhecido', () => {
    expect(analyzeLanguageTag('pt-BR')).toEqual({
      verdict: 'valid',
      primary: 'pt',
      languageName: 'português',
    });
  });
});
