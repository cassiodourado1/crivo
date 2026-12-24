import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  construirIdentidades,
  parseComparacao,
  redigirUrlCompartilhavel,
  serializarComparacao,
} from '@validador/core';
import { estadosOpostos } from './comparacao-helpers.js';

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
