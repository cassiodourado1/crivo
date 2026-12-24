import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  construirIdentidades,
  ErroRedacaoComparacao,
  parseComparacao,
  redigirUrlCompartilhavel,
  serializarComparacao,
} from '@validador/core';
import { cpfVisivelAposDecodificacao, estadosOpostos } from './comparacao-helpers.js';

/*
 * CPF formatado dentro de um segmento com extensão (ex.: `catalogo-2026-123.456.789-00.foo`) não
 * pode sair no comparison.json (parecer M11.2, revisão 3). O padrão de segmento inteiro não o pega
 * porque o `.foo` fica depois do CPF; a redação troca o CPF no trecho e mantém o resto do segmento.
 */

const ORIGEM = 'http://127.0.0.1:4187';
const CATALOGO = `${ORIGEM}/catalogo-2026-123.456.789-00.foo`;
const CATALOGO_PCT = `${ORIGEM}/catalogo-2026-123%2E456%2E789%2D00%2Efoo`;
const SEGREDO = `${ORIGEM}/redigido-segredo.foo`;

/** Qualquer forma do CPF bruto (com ponto, hífen, percent-encoded simples ou duplo). */
const CPF_BRUTO = /123(?:\.|%2E|%252E)456(?:\.|%2E|%252E)789(?:-|%2D|%252D)00/i;

describe('CPF formatado no caminho com extensão é redigido (política 1.5.0)', () => {
  it.each([
    // Par original do parecer.
    ['/catalogo-2026-123.456.789-00.foo', '/catalogo-2026-redigido-cpf.foo'],
    // Percent-encoded: separadores codificados, em um, dois ou misturados.
    ['/catalogo-2026-123%2E456%2E789%2D00%2Efoo', '/catalogo-2026-redigido-cpf%2Efoo'],
    ['/catalogo-2026-123%2E456%2E789-00.foo', '/catalogo-2026-redigido-cpf.foo'],
    ['/catalogo-2026-123.456.789%2D00.foo', '/catalogo-2026-redigido-cpf.foo'],
    ['/catalogo-2026-123%252E456%252E789%252D00.foo', '/catalogo-2026-redigido-cpf.foo'],
    // Sem extensão, o trecho também é trocado pela janela de blocos (comportamento anterior).
    ['/cpf-123.456.789-00', '/cpf-redigido-cpf'],
  ])('%s → %s', (caminho, esperado) => {
    expect(redigirUrlCompartilhavel(`${ORIGEM}${caminho}`)).toBe(`${ORIGEM}${esperado}`);
  });

  it.each([
    // Um dígito no fim: não tem a forma de CPF (dois dígitos finais), e nove dígitos não são telefone.
    '/codigo/123.456.789-0.foo',
    // Versão com separadores curtos: nem CPF nem telefone, permanece como está.
    '/versao/1.2.3-45.foo',
  ])('trecho que não é CPF permanece: %s', (caminho) => {
    const url = `${ORIGEM}${caminho}`;
    expect(redigirUrlCompartilhavel(url)).toBe(url);
  });

  it('redação é idempotente sobre a forma já redigida', () => {
    const uma = redigirUrlCompartilhavel(CATALOGO);
    expect(redigirUrlCompartilhavel(uma)).toBe(uma);
    const outra = redigirUrlCompartilhavel(CATALOGO_PCT);
    expect(redigirUrlCompartilhavel(outra)).toBe(outra);
  });

  it('par que só difere pela query recebe aliases distintos e sem CPF', () => {
    for (const base of [CATALOGO, CATALOGO_PCT]) {
      const mapa = construirIdentidades([`${base}?pagina=1`, `${base}?pagina=2`]);
      const publicos = [...mapa.values()].map((i) => i.url);
      expect(publicos).toHaveLength(2);
      expect(new Set(publicos).size).toBe(2);
      for (const url of publicos) {
        expect(url).toMatch(/\/~variante-[12]$/);
        expect(url).not.toMatch(CPF_BRUTO);
        expect(url).not.toContain('?');
      }
    }
  });

  it('par original: identificadores distintos e sem CPF', () => {
    const mapa = construirIdentidades([CATALOGO, SEGREDO]);
    const publicos = [...mapa.values()].map((i) => i.url);
    expect(new Set(publicos).size).toBe(2);
    for (const url of publicos) expect(url).not.toMatch(CPF_BRUTO);
    expect(publicos).toContain(`${ORIGEM}/catalogo-2026-redigido-cpf.foo`);
  });

  it.each([
    ['par original', { p1: CATALOGO, p9: SEGREDO }],
    ['só query, forma legível', { p1: `${CATALOGO}?pagina=1`, p9: `${CATALOGO}?pagina=2` }],
    [
      'só query, percent-encoded',
      { p1: `${CATALOGO_PCT}?pagina=1`, p9: `${CATALOGO_PCT}?pagina=2` },
    ],
  ])('serialização do par (%s): sem CPF, sem query e com as identidades do mapa', (_, urls) => {
    const { base, atual } = estadosOpostos(urls);
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    expect(r.ok, r.ok ? '' : JSON.stringify(r.diagnosticos)).toBe(true);
    if (!r.ok) return;
    const texto = serializarComparacao(r.comparacao, r.identidades);
    expect(texto).not.toMatch(CPF_BRUTO);
    expect(texto).not.toMatch(/\?|pagina=/);
    const publico = parseComparacao(JSON.parse(texto));
    const identidades = new Set([...r.identidades.values()].map((i) => i.url));
    for (const item of publico.itens) expect(identidades.has(item.pageUrl)).toBe(true);
    // Mesma entrada, mesmos bytes.
    expect(serializarComparacao(r.comparacao, r.identidades)).toBe(texto);
  });
});

/*
 * Dígitos percent-encoded (parecer M11.2, revisão 4). O CPF pode ter todos os dígitos codificados
 * ou só alguns, com separadores codificados ou não. A redação reconhece o CPF nessas formas com o
 * caminho e a extensão preservados, e a fronteira numérica vale para dígito codificado também.
 */
const DIGITOS_TOTAL = '/catalogo-2026-%31%32%33%2E%34%35%36%2E%37%38%39%2D%30%30%2Efoo';
const DIGITOS_TOTAL_PONTOS = '/catalogo-2026-%31%32%33.456.789-00.foo';
const DIGITOS_PARCIAL = '/catalogo-2026-123.456.7%38%39-00.foo';
const DIGITOS_PARCIAL_FIM = '/catalogo-2026-123.456.789-%30%30.foo';
const DIGITOS_DUPLO = '/catalogo-2026-%2531%2532%2533.456.789-00.foo';

describe('CPF com dígitos percent-encoded é redigido (política 1.5.0, revisão 4)', () => {
  it.each([
    [DIGITOS_TOTAL, '/catalogo-2026-redigido-cpf%2Efoo'],
    [DIGITOS_TOTAL_PONTOS, '/catalogo-2026-redigido-cpf.foo'],
    [DIGITOS_PARCIAL, '/catalogo-2026-redigido-cpf.foo'],
    [DIGITOS_PARCIAL_FIM, '/catalogo-2026-redigido-cpf.foo'],
    [DIGITOS_DUPLO, '/catalogo-2026-redigido-cpf.foo'],
    // Sem extensão, a janela de blocos já cuidava disso: o comportamento não pode regredir.
    ['/catalogo-2026-%31%32%33%2E%34%35%36%2E%37%38%39%2D%30%30', '/catalogo-2026-redigido-cpf'],
  ])('%s → %s', (caminho, esperado) => {
    const redigida = redigirUrlCompartilhavel(`${ORIGEM}${caminho}`);
    expect(redigida).toBe(`${ORIGEM}${esperado}`);
    expect(cpfVisivelAposDecodificacao(redigida)).toBe(false);
  });

  it.each([
    // Um dígito codificado a mais na fronteira: não é CPF, o trecho permanece como veio.
    '/x%31234.456.789-00.foo',
    '/catalogo-2026-%31%32%33.456.789-00%31.foo',
  ])('fronteira numérica com dígito codificado permanece: %s', (caminho) => {
    const url = `${ORIGEM}${caminho}`;
    expect(redigirUrlCompartilhavel(url)).toBe(url);
  });

  it.each([
    ['total, só query, forma legível', DIGITOS_TOTAL_PONTOS, 'legível'],
    ['total, só query, separadores codificados', DIGITOS_TOTAL, 'codificada'],
    ['parcial, só query', DIGITOS_PARCIAL, 'parcial'],
    ['parcial no fim, só query', DIGITOS_PARCIAL_FIM, 'parcial-fim'],
    ['duplo, só query', DIGITOS_DUPLO, 'duplo'],
  ])(
    'par que só difere pela query (%s): aliases distintos e sem CPF decodificado',
    (_, caminho) => {
      const base = `${ORIGEM}${caminho}`;
      const mapa = construirIdentidades([`${base}?pagina=1`, `${base}?pagina=2`]);
      const publicos = [...mapa.values()].map((i) => i.url);
      expect(publicos).toHaveLength(2);
      expect(new Set(publicos).size).toBe(2);
      for (const url of publicos) {
        expect(url).toMatch(/\/~variante-[12]$/);
        expect(url).not.toContain('?');
        expect(cpfVisivelAposDecodificacao(url)).toBe(false);
      }
    },
  );

  it('par que só difere pela query, sem query no caminho: identificadores decodificados sem CPF', () => {
    const base = `${ORIGEM}${DIGITOS_PARCIAL}`;
    const mapa = construirIdentidades([base, `${base}?pagina=2`]);
    for (const { url } of mapa.values()) {
      expect(decodeURIComponent(url)).not.toMatch(/123\.?456\.?789-?00/);
    }
  });

  it.each([
    [
      'dígitos totais codificados',
      { p1: `${ORIGEM}${DIGITOS_TOTAL}?pagina=1`, p9: `${ORIGEM}${DIGITOS_TOTAL}?pagina=2` },
    ],
    [
      'dígitos parciais codificados',
      { p1: `${ORIGEM}${DIGITOS_PARCIAL}?pagina=1`, p9: `${ORIGEM}${DIGITOS_PARCIAL}?pagina=2` },
    ],
    [
      'dígitos parciais, par com a página sem query',
      { p1: `${ORIGEM}${DIGITOS_PARCIAL_FIM}`, p9: `${ORIGEM}${DIGITOS_PARCIAL_FIM}?pagina=2` },
    ],
  ])('serialização (%s): sem CPF nem após decodificação, e cópia igual à da CLI', (_, urls) => {
    const { base, atual } = estadosOpostos(urls);
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    expect(r.ok, r.ok ? '' : JSON.stringify(r.diagnosticos)).toBe(true);
    if (!r.ok) return;
    const texto = serializarComparacao(r.comparacao, r.identidades);
    expect(cpfVisivelAposDecodificacao(texto)).toBe(false);
    expect(texto).not.toMatch(/\?|pagina=/);
    for (const { url } of r.identidades.values()) {
      expect(cpfVisivelAposDecodificacao(url)).toBe(false);
    }
  });
});

/*
 * Dupla codificação mista (parecer M11.2, revisão 5). Depois de duas decodificações, `%25%33%31` é
 * `%31`, que é `1`: o `%` do segundo nível vem como %25 e cada dígito ou separador pode vir como
 * escape de primeiro ou de segundo nível, em qualquer mistura. São o mesmo CPF e precisam sair como
 * o CPF simples, com e sem query, sem mudar o resto do caminho.
 */
const MISTO_PARECER = '/catalogo-2026-%25%33%3123.456.789-00.foo';
const MISTO_TODOS_DIGITOS = '/catalogo-2026-%25%33%31%25%33%32%25%33%33.456.789-00.foo';
const MISTO_DIGITO_PARCIAL = '/catalogo-2026-%253%31%32%33.456.789-00.foo';
const MISTO_DIGITO_PARCIAL_2 = '/catalogo-2026-%25%331%32%33.456.789-00.foo';
const MISTO_SEPARADOR = '/catalogo-2026-123%25%32E456%25%32E789-00.foo';
const MISTO_SEPARADOR_HIFEN = '/catalogo-2026-123.456.789%25%32D00.foo';

describe('CPF com dupla codificação mista é redigido (política 1.5.0, revisão 5)', () => {
  it.each([
    [MISTO_PARECER, '/catalogo-2026-redigido-cpf.foo'],
    [MISTO_TODOS_DIGITOS, '/catalogo-2026-redigido-cpf.foo'],
    [MISTO_DIGITO_PARCIAL, '/catalogo-2026-redigido-cpf.foo'],
    [MISTO_DIGITO_PARCIAL_2, '/catalogo-2026-redigido-cpf.foo'],
    [MISTO_SEPARADOR, '/catalogo-2026-redigido-cpf.foo'],
    [MISTO_SEPARADOR_HIFEN, '/catalogo-2026-redigido-cpf.foo'],
  ])('%s → %s', (caminho, esperado) => {
    const redigida = redigirUrlCompartilhavel(`${ORIGEM}${caminho}`);
    expect(redigida).toBe(`${ORIGEM}${esperado}`);
    expect(cpfVisivelAposDecodificacao(redigida)).toBe(false);
  });

  it.each([
    // Um dígito codificado colado na fronteira, em qualquer das duas codificações: não é CPF.
    '/x%25%33%31234.456.789-00.foo',
    '/catalogo-2026-%25%33%31%25%33%32%25%33%33.456.789-00%25%33%31.foo',
  ])('fronteira numérica com dupla codificação permanece: %s', (caminho) => {
    const url = `${ORIGEM}${caminho}`;
    expect(redigirUrlCompartilhavel(url)).toBe(url);
  });

  it.each([
    ['misto, parecer, só query', MISTO_PARECER],
    ['misto, todos os dígitos, só query', MISTO_TODOS_DIGITOS],
    ['misto, dígito parcial, só query', MISTO_DIGITO_PARCIAL],
    ['misto, separador, só query', MISTO_SEPARADOR],
  ])('par que só difere pela query (%s): aliases exatos e sem CPF decodificado', (_, caminho) => {
    const base = `${ORIGEM}${caminho}`;
    const mapa = construirIdentidades([`${base}?pagina=1`, `${base}?pagina=2`]);
    const publicos = [...mapa.values()].map((i) => i.url).sort();
    expect(publicos).toEqual([
      `${ORIGEM}/catalogo-2026-redigido-cpf.foo/~variante-1`,
      `${ORIGEM}/catalogo-2026-redigido-cpf.foo/~variante-2`,
    ]);
    for (const url of publicos) expect(cpfVisivelAposDecodificacao(url)).toBe(false);
  });

  it('duas formas cruas do mesmo CPF sem query: colisão não elegível, recusada sem vazar', () => {
    // Mesma forma redigida, caminhos crus diferentes: não é alias (só a query pode diferir).
    const ate = (caminho: string) => `${ORIGEM}${caminho}`;
    expect(() => construirIdentidades([ate(MISTO_PARECER), ate(MISTO_DIGITO_PARCIAL)])).toThrow(
      ErroRedacaoComparacao,
    );
    try {
      construirIdentidades([ate(MISTO_PARECER), ate(MISTO_DIGITO_PARCIAL)]);
    } catch (erro) {
      expect(cpfVisivelAposDecodificacao(String((erro as Error).message))).toBe(false);
    }
  });

  it.each([
    ['misto, sem query', { p1: `${ORIGEM}${MISTO_PARECER}`, p9: `${ORIGEM}/redigido-segredo.foo` }],
    [
      'misto, só query',
      { p1: `${ORIGEM}${MISTO_PARECER}?pagina=1`, p9: `${ORIGEM}${MISTO_PARECER}?pagina=2` },
    ],
  ])('serialização (%s): sem CPF nem após decodificação, e identidades sem CPF', (_, urls) => {
    const { base, atual } = estadosOpostos(urls);
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    expect(r.ok, r.ok ? '' : JSON.stringify(r.diagnosticos)).toBe(true);
    if (!r.ok) return;
    const texto = serializarComparacao(r.comparacao, r.identidades);
    expect(cpfVisivelAposDecodificacao(texto)).toBe(false);
    expect(texto).not.toMatch(/\?|pagina=/);
    for (const { url } of r.identidades.values()) {
      expect(cpfVisivelAposDecodificacao(url)).toBe(false);
    }
  });
});

/*
 * Prefixo UTF-8 adjacente (parecer M11.2, revisão 6). Um escape de byte não ASCII (%C3%A9 = é,
 * %F0%9F%98%80 = emoji) não pode deixar o último byte, que é um dígito ASCII, colado ao CPF. A
 * fronteira vale para o caractere decodificado: é e emoji não são dígitos, então o CPF é trocado e
 * o prefixo permanece como veio. Um dígito realmente adjacente (cru ou codificado) impede a troca.
 */
const PREFIXO_UTF8 = {
  simples: '/%C3%A9123.456.789-00.foo',
  duplo: '/%25C3%25A9123.456.789-00.foo',
  emoji: '/%F0%9F%98%80123.456.789-00.foo',
  misto: '/%C3%A9%25%33%3123.456.789-00.foo',
  mistoDuplo: '/%25C3%25A9%25%33%3123.456.789-00.foo',
  separadorCodificado: '/%C3%A9123%2E456%2E789%2D00.foo',
} as const;

describe('CPF colado a prefixo UTF-8 é redigido (política 1.5.0, revisão 6)', () => {
  it.each([
    [PREFIXO_UTF8.simples, '/%C3%A9redigido-cpf.foo'],
    [PREFIXO_UTF8.duplo, '/%25C3%25A9redigido-cpf.foo'],
    [PREFIXO_UTF8.emoji, '/%F0%9F%98%80redigido-cpf.foo'],
    [PREFIXO_UTF8.misto, '/%C3%A9redigido-cpf.foo'],
    [PREFIXO_UTF8.mistoDuplo, '/%25C3%25A9redigido-cpf.foo'],
    [PREFIXO_UTF8.separadorCodificado, '/%C3%A9redigido-cpf.foo'],
  ])('%s → %s', (caminho, esperado) => {
    const redigida = redigirUrlCompartilhavel(`${ORIGEM}${caminho}`);
    expect(redigida).toBe(`${ORIGEM}${esperado}`);
    expect(cpfVisivelAposDecodificacao(redigida)).toBe(false);
  });

  it.each([
    // Dígito realmente adjacente, cru ou codificado: não é CPF, o trecho permanece como veio.
    '/%C3%A91123.456.789-00.foo',
    '/%25C3%25A91123.456.789-00.foo',
    '/%C3%A9%30123.456.789-00.foo',
    '/%C3%A9%25%33%31123.456.789-00.foo',
  ])('dígito adjacente após prefixo UTF-8 permanece: %s', (caminho) => {
    const url = `${ORIGEM}${caminho}`;
    expect(redigirUrlCompartilhavel(url)).toBe(url);
  });

  it.each([
    ['simples, só query', PREFIXO_UTF8.simples],
    ['duplo, só query', PREFIXO_UTF8.duplo],
    ['emoji, só query', PREFIXO_UTF8.emoji],
    ['misto, só query', PREFIXO_UTF8.misto],
  ])('par que só difere pela query (%s): aliases exatos e sem CPF decodificado', (_, caminho) => {
    const base = `${ORIGEM}${caminho}`;
    const mapa = construirIdentidades([`${base}?pagina=1`, `${base}?pagina=2`]);
    const publicos = [...mapa.values()].map((i) => i.url).sort();
    expect(publicos).toHaveLength(2);
    for (const url of publicos) {
      expect(url).toMatch(/\/~variante-[12]$/);
      expect(url).not.toContain('?');
      expect(cpfVisivelAposDecodificacao(url)).toBe(false);
      expect(cpfVisivelAposDecodificacao(decodeURIComponent(url))).toBe(false);
    }
  });

  it.each([
    [
      'misto, par original',
      { p1: `${ORIGEM}${PREFIXO_UTF8.misto}`, p9: `${ORIGEM}/redigido-segredo.foo` },
    ],
    [
      'misto, só query',
      {
        p1: `${ORIGEM}${PREFIXO_UTF8.misto}?pagina=1`,
        p9: `${ORIGEM}${PREFIXO_UTF8.misto}?pagina=2`,
      },
    ],
    [
      'duplo, só query',
      {
        p1: `${ORIGEM}${PREFIXO_UTF8.duplo}?pagina=1`,
        p9: `${ORIGEM}${PREFIXO_UTF8.duplo}?pagina=2`,
      },
    ],
  ])('serialização (%s): sem CPF nem após decodificação, sem query', (_, urls) => {
    const { base, atual } = estadosOpostos(urls);
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    expect(r.ok, r.ok ? '' : JSON.stringify(r.diagnosticos)).toBe(true);
    if (!r.ok) return;
    const texto = serializarComparacao(r.comparacao, r.identidades);
    expect(cpfVisivelAposDecodificacao(texto)).toBe(false);
    expect(texto).not.toMatch(/\?|pagina=/);
    for (const { url } of r.identidades.values()) {
      expect(cpfVisivelAposDecodificacao(decodeURIComponent(url))).toBe(false);
    }
  });
});

/*
 * U+FEFF codificado antes do CPF (parecer M11.2, revisão 7). O decodificador UTF-8 padrão descarta o
 * BOM de uma sequência EF BB BF; sem ele, o dígito anterior fica colado ao CPF e a fronteira deixa de
 * valer. U+FEFF não é dígito: o CPF sai redigido e o prefixo permanece como veio. Um dígito realmente
 * adjacente (cru ou codificado) depois do BOM impede a troca.
 */
const BOM_SIMPLES = '/x0%EF%BB%BF%25%33%3123.456.789-00.foo';
const BOM_DUPLO = '/x0%25EF%25BB%25BF%25%33%3123.456.789-00.foo';

describe('CPF depois de U+FEFF codificado é redigido (política 1.5.0, revisão 7)', () => {
  it.each([
    [BOM_SIMPLES, '/x0%EF%BB%BFredigido-cpf.foo'],
    [BOM_DUPLO, '/x0%25EF%25BB%25BFredigido-cpf.foo'],
  ])('%s → %s', (caminho, esperado) => {
    const redigida = redigirUrlCompartilhavel(`${ORIGEM}${caminho}`);
    expect(redigida).toBe(`${ORIGEM}${esperado}`);
    expect(cpfVisivelAposDecodificacao(redigida)).toBe(false);
  });

  it.each([
    '/x0%EF%BB%BF1123.456.789-00.foo',
    '/x0%EF%BB%BF%25%33%30123.456.789-00.foo',
    '/x0%25EF%25BB%25BF%25%33%30123.456.789-00.foo',
  ])('dígito realmente adjacente após o BOM permanece: %s', (caminho) => {
    const url = `${ORIGEM}${caminho}`;
    expect(redigirUrlCompartilhavel(url)).toBe(url);
  });

  it.each([
    ['simples, só query', BOM_SIMPLES],
    ['duplo, só query', BOM_DUPLO],
  ])('par que só difere pela query (%s): aliases exatos e sem CPF decodificado', (_, caminho) => {
    const base = `${ORIGEM}${caminho}`;
    const mapa = construirIdentidades([`${base}?pagina=1`, `${base}?pagina=2`]);
    const publicos = [...mapa.values()].map((i) => i.url).sort();
    expect(publicos).toHaveLength(2);
    for (const url of publicos) {
      expect(url).toMatch(/\/~variante-[12]$/);
      expect(url).not.toContain('?');
      expect(cpfVisivelAposDecodificacao(url)).toBe(false);
    }
  });

  it.each([
    [
      'simples, só query',
      { p1: `${ORIGEM}${BOM_SIMPLES}?pagina=1`, p9: `${ORIGEM}${BOM_SIMPLES}?pagina=2` },
    ],
    [
      'duplo, só query',
      { p1: `${ORIGEM}${BOM_DUPLO}?pagina=1`, p9: `${ORIGEM}${BOM_DUPLO}?pagina=2` },
    ],
  ])('serialização (%s): sem CPF nem após decodificação, e identidades sem CPF', (_, urls) => {
    const { base, atual } = estadosOpostos(urls);
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    expect(r.ok, r.ok ? '' : JSON.stringify(r.diagnosticos)).toBe(true);
    if (!r.ok) return;
    const texto = serializarComparacao(r.comparacao, r.identidades);
    expect(cpfVisivelAposDecodificacao(texto)).toBe(false);
    expect(texto).not.toMatch(/\?|pagina=/);
    for (const { url } of r.identidades.values()) {
      expect(cpfVisivelAposDecodificacao(url)).toBe(false);
    }
  });
});
