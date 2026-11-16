import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AuditRun } from '@validador/core';
import { pageLanguageCheck } from '@validador/checks';

/** Página do fixture → status esperado (igual nos dois viewports). */
const CASES = [
  ['', 'passed'],
  ['conteudo.html', 'passed'],
  ['formulario.html', 'passed'],
  ['modal.html', 'passed'],
  ['idioma/lang-ingles.html', 'passed'],
  ['idioma/lang-por-script.html', 'passed'],
  ['idioma/sem-lang.html', 'failed'],
  ['idioma/lang-vazio.html', 'failed'],
  ['idioma/lang-invalido.html', 'failed'],
  ['idioma/lang-espacos.html', 'failed'],
  ['idioma/lang-variante-repetida.html', 'failed'],
  ['idioma/lang-extensao-repetida.html', 'failed'],
  ['idioma/lang-nao-reconhecido.html', 'needs-review'],
  ['idioma/lang-regiao-nao-registrada.html', 'failed'],
  ['idioma/lang-variante.html', 'needs-review'],
] as const;

let server: FixtureServer;
let run: AuditRun;

const resultFor = (path: string, viewportId: string) => {
  const page = run.sampledPages.find((p) => p.requestedUrl === `${server.url}${path}`);
  return run.results.find((r) => r.pageId === page?.pageId && r.viewportId === viewportId);
};

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: CASES.map(([path]) => `${server.url}${path}`),
    checks: [pageLanguageCheck],
    // 14 páginas: acima do limite padrão de 10 URLs por execução.
    limits: { maxPages: CASES.length },
  });
});

afterAll(async () => {
  await server.close();
});

describe('content-page-language no site fixture', () => {
  it('gera execução válida pelo contrato', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(run.results).toHaveLength(CASES.length * 2);
  });

  it.each(CASES)('%s → %s (celular e desktop)', (path, expected) => {
    expect(resultFor(path, 'mobile')?.status).toBe(expected);
    expect(resultFor(path, 'desktop')?.status).toBe(expected);
  });

  it('aprovado registra evidência do valor lido, sem ocorrência', () => {
    const r = resultFor('', 'desktop');
    expect(r?.occurrences).toEqual([]);
    expect(r?.evidence[0]).toMatchObject({
      selector: 'html',
      htmlSnippet: '<html lang="pt-BR">',
      measurement: { name: 'atributo lang', value: 'pt-BR' },
      viewportId: 'desktop',
      stateId: 'loaded',
    });
  });

  it('reprovado registra ocorrência com evidência reproduzível e sugestão', () => {
    const r = resultFor('idioma/lang-invalido.html', 'mobile');
    expect(r?.reason).toBe(
      'O valor do atributo lang não é uma etiqueta de idioma BCP 47 bem-formada (sintaxe da RFC 5646, seção 2.1).',
    );
    const ev = r?.occurrences[0]?.evidence;
    expect(ev).toMatchObject({
      selector: 'html',
      htmlSnippet: '<html lang="pt_BR">',
      measurement: { value: 'pt_BR' },
      requestedUrl: `${server.url}idioma/lang-invalido.html`,
    });
    expect(ev?.reproduction).toContain('390×844');
    expect(ev?.suggestion).toContain('lang="pt-BR"');
  });

  it('repetição de variante ou extensão é reprovada com o motivo da RFC 5646', () => {
    expect(resultFor('idioma/lang-variante-repetida.html', 'desktop')?.reason).toBe(
      'A etiqueta repete a variante "1901". A RFC 5646 (seção 2.2.9) proíbe variantes repetidas: a etiqueta é inválida.',
    );
    expect(resultFor('idioma/lang-extensao-repetida.html', 'desktop')?.reason).toMatch(
      /^A etiqueta repete o identificador de extensão "a"\./,
    );
  });

  it('espaços nas extremidades são reprovados e preservados na evidência', () => {
    const r = resultFor('idioma/lang-espacos.html', 'mobile');
    expect(r?.occurrences[0]?.evidence.measurement?.value).toBe(' pt-BR ');
    expect(r?.occurrences[0]?.evidence.htmlSnippet).toBe('<html lang=" pt-BR ">');
  });

  it('variante não verificável fica em revisão, com a subtag no motivo', () => {
    expect(resultFor('idioma/lang-variante.html', 'mobile')?.reason).toContain('"abl1943"');
  });

  it('passed declara que aprova só a verificação automatizada', () => {
    expect(resultFor('', 'mobile')?.reason).toContain(
      'não comprova que o idioma declarado corresponde ao conteúdo nem o atendimento integral ao critério 3.1.1',
    );
  });

  it('lang definido por JavaScript é medido no DOM após o load', () => {
    expect(resultFor('idioma/lang-por-script.html', 'mobile')?.evidence[0]?.htmlSnippet).toBe(
      '<html lang="pt-BR">',
    );
  });

  it('cobertura conta unidades, não ocorrências; needs-review entra no denominador como parcial', () => {
    expect(run.coverage.conclusiveAutomatable).toMatchObject({
      passedComplete: 12,
      failedComplete: 14,
      needsReviewUnits: 4,
      partialUnits: 4,
      notVerifiedUnits: 0,
      numerator: 26,
      denominator: 30,
    });
  });
});
