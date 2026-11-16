import { describe, expect, it } from 'vitest';
import { analyzeLanguageTag, isWellFormedLanguageTag, parseLanguageTag } from '@validador/checks';

describe('sintaxe BCP 47 (RFC 5646, seção 2.1)', () => {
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
    // Repetições são bem-formadas pela sintaxe; a invalidade vem da seção 2.2.9.
    'en-1901-1901',
    'en-a-foo-a-bar',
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
    'en-a-x-foo',
    '123',
    'pt-BR;q=0.9',
    'pt-BR-BR',
    'pt-Latn-Latn',
    'x',
  ])('malformada: %s', (tag) => {
    expect(isWellFormedLanguageTag(tag)).toBe(false);
  });

  it('decompõe as subtags', () => {
    expect(parseLanguageTag('zh-yue-Hant-HK-1901-u-ca-x-priv')).toEqual({
      kind: 'langtag',
      language: 'zh',
      extlang: ['yue'],
      script: 'hant',
      region: 'hk',
      variants: ['1901'],
      extensions: ['u'],
      privateUse: true,
    });
  });
});

describe('análise do atributo lang', () => {
  it.each([
    // comprovadamente inválido → failed
    [null, 'missing', 'invalid'],
    ['', 'empty', 'invalid'],
    ['   ', 'empty', 'invalid'],
    [' pt-BR ', 'surrounding-whitespace', 'invalid'],
    ['pt-BR ', 'surrounding-whitespace', 'invalid'],
    ['\tpt-BR', 'surrounding-whitespace', 'invalid'],
    ['pt_BR', 'malformed', 'invalid'],
    ['português', 'malformed', 'invalid'],
    ['en-1901-1901', 'duplicate-variant', 'invalid'],
    ['de-CH-1901-1901', 'duplicate-variant', 'invalid'],
    ['en-ROZAJ-rozaj', 'duplicate-variant', 'invalid'],
    ['en-a-foo-a-bar', 'duplicate-extension', 'invalid'],
    ['en-A-foo-a-bar', 'duplicate-extension', 'invalid'],
    ['und', 'undetermined', 'invalid'],
    ['UND-BR', 'undetermined', 'invalid'],
    // validade indeterminada → needs-review
    ['xx', 'unrecognized-subtag', 'indeterminate'],
    ['qaa', 'unrecognized-subtag', 'indeterminate'],
    ['pt-Abcd', 'unrecognized-subtag', 'indeterminate'],
    ['pt-AA', 'unrecognized-subtag', 'indeterminate'],
    ['pt-ZZ', 'unrecognized-subtag', 'indeterminate'],
    ['pt-Zzzz', 'unrecognized-subtag', 'indeterminate'],
    ['pt-BR-abl1943', 'unverifiable-subtag', 'indeterminate'],
    ['zh-yue', 'unverifiable-subtag', 'indeterminate'],
    ['en-US-u-ca-gregory', 'unverifiable-subtag', 'indeterminate'],
    ['en-US-x-twain', 'unverifiable-subtag', 'indeterminate'],
    ['i-klingon', 'grandfathered', 'indeterminate'],
    // válida, mas não identifica um único idioma → needs-review
    ['x-meu-idioma', 'private-use', 'non-specific'],
    ['mul', 'non-specific', 'non-specific'],
    ['zxx', 'non-specific', 'non-specific'],
    // todas as subtags presentes reconhecidas → passed
    ['pt-BR', 'verified', 'verified'],
    ['en', 'verified', 'verified'],
    ['es-419', 'verified', 'verified'],
    ['zh-Hant-TW', 'verified', 'verified'],
  ] as const)('%j → %s (%s)', (value, verdict, category) => {
    const a = analyzeLanguageTag(value);
    expect(a.verdict).toBe(verdict);
    expect(a.category).toBe(category);
  });

  it('informa as subtags que motivaram o veredito', () => {
    expect(analyzeLanguageTag('en-1901-1901').subtags).toEqual(['1901']);
    expect(analyzeLanguageTag('en-a-foo-a-bar').subtags).toEqual(['a']);
    expect(analyzeLanguageTag('xx-Abcd-AA').subtags).toEqual(['xx', 'abcd', 'aa']);
    expect(analyzeLanguageTag('pt-BR')).toEqual({
      verdict: 'verified',
      category: 'verified',
      primary: 'pt',
      languageName: 'português',
    });
  });

  it('região não registrada no IANA é inválida, mesmo que o CLDR a reconheça', () => {
    // Registro IANA (File-Date 2026-09-17): GB registrado, UK ausente.
    expect(analyzeLanguageTag('pt-UK')).toEqual({
      verdict: 'unregistered-region',
      category: 'invalid',
      primary: 'pt',
      languageName: 'português',
      subtags: ['uk'],
    });
  });

  it('região registrada e reconhecida pelo CLDR é verificada', () => {
    expect(analyzeLanguageTag('pt-GB').verdict).toBe('verified');
    expect(analyzeLanguageTag('es-419').verdict).toBe('verified');
  });

  it('região obsoleta no IANA é revisão manual, não aprovação', () => {
    expect(analyzeLanguageTag('pt-YU')).toMatchObject({
      verdict: 'unrecognized-subtag',
      category: 'indeterminate',
      subtags: ['yu'],
    });
  });

  it('região ZZ (desconhecida) continua em revisão manual', () => {
    expect(analyzeLanguageTag('pt-ZZ').verdict).toBe('unrecognized-subtag');
  });

  it('região inexistente no IANA é inválida mesmo com idioma desconhecido ao CLDR', () => {
    expect(analyzeLanguageTag('xx-QQ').verdict).toBe('unregistered-region');
  });
});

describe('robustez com valores longos', () => {
  const cases: [string, string, string][] = [
    ['100 mil caracteres sem hífen', 'x'.repeat(100_000), 'malformed'],
    ['milhares de variantes repetidas', `en${'-abcde'.repeat(5_000)}`, 'duplicate-variant'],
    ['milhares de extensões e lixo final', `en${'-a-bb'.repeat(5_000)}!`, 'malformed'],
    ['subtags alternadas longas', `en${'-12345-a-bb'.repeat(5_000)}-`, 'malformed'],
  ];
  it.each(cases)('%s: termina rápido e classifica', (_label, value, verdict) => {
    const started = performance.now();
    expect(analyzeLanguageTag(value).verdict).toBe(verdict);
    expect(performance.now() - started).toBeLessThan(250);
  });
});
