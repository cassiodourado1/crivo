import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cpfVisivelAposDecodificacao,
  estadosOpostos,
} from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { gravarPar, linhasDaTabela, ORIGEM } from './comparacao-par.ts';

/*
 * Parecer M11.2, revisão 3: CPF formatado no caminho com extensão não pode sair no comparison.json
 * copiado nem no index.html. A cópia do relatório deve ser byte a byte a serialização da CLI.
 */

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-cpf-caminho-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const CATALOGO = `${ORIGEM}/catalogo-2026-123.456.789-00.foo`;
const CATALOGO_PCT = `${ORIGEM}/catalogo-2026-123%2E456%2E789%2D00%2Efoo`;
const CPF_BRUTO = /123(?:\.|%2E|%252E)456(?:\.|%2E|%252E)789(?:-|%2D|%252D)00/i;

async function gerar(urls: Record<string, string>) {
  const { base, atual } = estadosOpostos(urls);
  const par = await gravarPar(dir, base, atual);
  const saida = join(dir, 'saida');
  await gerarRelatorioComparacao({
    comparacao: par.comparacao,
    base: par.base,
    atual: par.atual,
    saida,
  });
  return {
    html: await readFile(join(saida, 'index.html'), 'utf8'),
    publicado: await readFile(join(saida, 'comparison.json'), 'utf8'),
    cli: par.texto,
  };
}

describe('CPF formatado no caminho não sai no relatório nem na cópia do comparison.json', () => {
  it.each([
    ['par original', { p1: CATALOGO, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['só query, forma legível', { p1: `${CATALOGO}?pagina=1`, p9: `${CATALOGO}?pagina=2` }],
    [
      'só query, percent-encoded',
      { p1: `${CATALOGO_PCT}?pagina=1`, p9: `${CATALOGO_PCT}?pagina=2` },
    ],
  ])('%s: sem CPF bruto na tela nem na cópia, e cópia igual à da CLI', async (_, urls) => {
    const { html, publicado, cli } = await gerar(urls);
    expect(publicado).not.toMatch(CPF_BRUTO);
    expect(html).not.toMatch(CPF_BRUTO);
    expect(publicado).not.toMatch(/\?|pagina=/);
    // Mesma serialização que a CLI grava para o mesmo comparativo.
    expect(publicado).toBe(cli);
  });

  it('só query: as duas páginas aparecem com aliases distintos na tabela e no comparison.json', async () => {
    const { html, publicado } = await gerar({
      p1: `${CATALOGO}?pagina=1`,
      p9: `${CATALOGO}?pagina=2`,
    });
    const esperados = [
      `${ORIGEM}/catalogo-2026-redigido-cpf.foo/~variante-1`,
      `${ORIGEM}/catalogo-2026-redigido-cpf.foo/~variante-2`,
    ];
    for (const alias of esperados) {
      expect(publicado).toContain(`"${alias}"`);
    }
    const paginas = new Set(linhasDaTabela(html).map((l) => l.pagina));
    for (const alias of esperados) expect(paginas.has(alias)).toBe(true);
  });
});

/*
 * Parecer M11.2, revisão 4: CPF com dígitos percent-encoded (total ou parcial), com e sem query. A
 * cópia, a tabela e o HTML não podem mostrar o CPF nem depois de decodificar, e os identificadores
 * públicos decodificados também não.
 */
const DIGITOS_TOTAL = `${ORIGEM}/catalogo-2026-%31%32%33%2E%34%35%36%2E%37%38%39%2D%30%30%2Efoo`;
const DIGITOS_PARCIAL = `${ORIGEM}/catalogo-2026-123.456.7%38%39-00.foo`;
const MISTO = `${ORIGEM}/catalogo-2026-%25%33%3123.456.789-00.foo`;

describe('CPF com dígitos percent-encoded não sai no relatório (revisão 4)', () => {
  it.each([
    ['total, sem query', { p1: DIGITOS_TOTAL, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['parcial, sem query', { p1: DIGITOS_PARCIAL, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['total, só query', { p1: `${DIGITOS_TOTAL}?pagina=1`, p9: `${DIGITOS_TOTAL}?pagina=2` }],
    ['parcial, só query', { p1: `${DIGITOS_PARCIAL}?pagina=1`, p9: `${DIGITOS_PARCIAL}?pagina=2` }],
    ['misto, sem query', { p1: MISTO, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['misto, só query', { p1: `${MISTO}?pagina=1`, p9: `${MISTO}?pagina=2` }],
  ])(
    '%s: sem CPF depois de decodificar na tela nem na cópia, e cópia igual à da CLI',
    async (_, urls) => {
      const { html, publicado, cli } = await gerar(urls);
      expect(cpfVisivelAposDecodificacao(publicado)).toBe(false);
      expect(cpfVisivelAposDecodificacao(html)).toBe(false);
      expect(publicado).not.toMatch(/\?|pagina=/);
      expect(publicado).toBe(cli);
    },
  );

  it('parcial, só query: as duas páginas aparecem com aliases distintos e sem CPF na tabela', async () => {
    const { html, publicado } = await gerar({
      p1: `${DIGITOS_PARCIAL}?pagina=1`,
      p9: `${DIGITOS_PARCIAL}?pagina=2`,
    });
    const esperados = [
      `${ORIGEM}/catalogo-2026-redigido-cpf.foo/~variante-1`,
      `${ORIGEM}/catalogo-2026-redigido-cpf.foo/~variante-2`,
    ];
    for (const alias of esperados) expect(publicado).toContain(`"${alias}"`);
    const paginas = new Set(linhasDaTabela(html).map((l) => l.pagina));
    for (const alias of esperados) expect(paginas.has(alias)).toBe(true);
    for (const pagina of paginas) expect(cpfVisivelAposDecodificacao(pagina)).toBe(false);
  });
});

/*
 * Parecer M11.2, revisão 6: CPF colado a prefixo UTF-8 (é, emoji), simples, duplo ou misto. A cópia,
 * a tabela e o HTML não podem mostrar o CPF depois de decodificar, e a cópia é a da CLI.
 */
const PREFIXO_SIMPLES = `${ORIGEM}/%C3%A9123.456.789-00.foo`;
const PREFIXO_DUPLO = `${ORIGEM}/%25C3%25A9123.456.789-00.foo`;
const PREFIXO_EMOJI = `${ORIGEM}/%F0%9F%98%80123.456.789-00.foo`;
const PREFIXO_MISTO = `${ORIGEM}/%C3%A9%25%33%3123.456.789-00.foo`;

describe('CPF colado a prefixo UTF-8 não sai no relatório (revisão 6)', () => {
  it.each([
    ['simples, sem query', { p1: PREFIXO_SIMPLES, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['duplo, sem query', { p1: PREFIXO_DUPLO, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['emoji, sem query', { p1: PREFIXO_EMOJI, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['misto, sem query', { p1: PREFIXO_MISTO, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['simples, só query', { p1: `${PREFIXO_SIMPLES}?pagina=1`, p9: `${PREFIXO_SIMPLES}?pagina=2` }],
    ['duplo, só query', { p1: `${PREFIXO_DUPLO}?pagina=1`, p9: `${PREFIXO_DUPLO}?pagina=2` }],
  ])(
    '%s: sem CPF depois de decodificar na tela nem na cópia, e cópia igual à da CLI',
    async (_, urls) => {
      const { html, publicado, cli } = await gerar(urls);
      expect(cpfVisivelAposDecodificacao(publicado)).toBe(false);
      expect(cpfVisivelAposDecodificacao(html)).toBe(false);
      expect(publicado).toBe(cli);
    },
  );
});

/*
 * Parecer M11.2, revisão 7: CPF depois de U+FEFF codificado (simples ou duplo). A cópia, a tabela e o
 * HTML não podem mostrar o CPF depois de decodificar, e a cópia é a da CLI.
 */
const BOM_SIMPLES = `${ORIGEM}/x0%EF%BB%BF%25%33%3123.456.789-00.foo`;
const BOM_DUPLO = `${ORIGEM}/x0%25EF%25BB%25BF%25%33%3123.456.789-00.foo`;

describe('CPF depois de U+FEFF codificado não sai no relatório (revisão 7)', () => {
  it.each([
    ['simples, sem query', { p1: BOM_SIMPLES, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['duplo, sem query', { p1: BOM_DUPLO, p9: `${ORIGEM}/redigido-segredo.foo` }],
    ['simples, só query', { p1: `${BOM_SIMPLES}?pagina=1`, p9: `${BOM_SIMPLES}?pagina=2` }],
    ['duplo, só query', { p1: `${BOM_DUPLO}?pagina=1`, p9: `${BOM_DUPLO}?pagina=2` }],
  ])(
    '%s: sem CPF depois de decodificar na tela nem na cópia, e cópia igual à da CLI',
    async (_, urls) => {
      const { html, publicado, cli } = await gerar(urls);
      expect(cpfVisivelAposDecodificacao(publicado)).toBe(false);
      expect(cpfVisivelAposDecodificacao(html)).toBe(false);
      expect(publicado).toBe(cli);
    },
  );
});
