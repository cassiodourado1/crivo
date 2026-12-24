import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseComparacao, type AuditRun } from '@validador/core';
import { estadosOpostos } from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { montarBlocos } from '../lib/comparacao/correcao.ts';
import { conferirComparacaoContraInsumos, montarVisaoComparacao } from '../lib/comparacao/visao.ts';
import { gravarPar, linhasDaTabela, opcoesDoFiltro, ORIGEM } from './comparacao-par.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-apresentacao-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/**
 * Quatro páginas que só diferem pela query (dois caminhos, cada um com duas queries). O núcleo dá a cada
 * uma um identificador próprio (alias `/~variante-N`), e a apresentação mostra exatamente esse identificador.
 */
const COLIDEM = {
  p1: `${ORIGEM}/catalogo-premium-2026`,
  p9: `${ORIGEM}/catalogo-premium-2026?pagina=2`,
  p10: `${ORIGEM}/catalogo-premium-2027`,
  p11: `${ORIGEM}/catalogo-premium-2027?pagina=2`,
};

const EXIBIDAS = `${ORIGEM}/catalogo-premium-`;

/** Par com estados opostos em cada página: cada uma tem um item novo na posterior. */
async function parDe(
  urlsBase: Record<string, string>,
  urlsAtual: Record<string, string> = urlsBase,
) {
  return gravarPar(dir, estadosOpostos(urlsBase).base, estadosOpostos(urlsAtual).atual);
}

async function gerar(e: { comparacao: string; base: string; atual: string }) {
  const saida = join(dir, 'saida');
  await gerarRelatorioComparacao({ comparacao: e.comparacao, base: e.base, atual: e.atual, saida });
  return {
    html: await readFile(join(saida, 'index.html'), 'utf8'),
    publicado: await readFile(join(saida, 'comparison.json'), 'utf8'),
  };
}

describe('identificadores de página são únicos em toda a apresentação (parecer M11.2, item 1)', () => {
  it('tabela e filtro: quatro páginas que só diferem pela query têm quatro identificadores', async () => {
    const e = await parDe(COLIDEM, COLIDEM);
    const { html, publicado } = await gerar(e);
    const publicas = new Set(parseComparacao(JSON.parse(publicado)).itens.map((i) => i.pageUrl));
    const exibidasNaTabela = new Set(
      linhasDaTabela(html)
        .map((l) => l.pagina)
        .filter((p) => p.startsWith(EXIBIDAS)),
    );
    expect(exibidasNaTabela.size).toBe(4);
    // Cada página pública aparece com um identificador próprio, sem agrupar páginas distintas.
    const totalNaTabela = new Set(linhasDaTabela(html).map((l) => l.pagina));
    expect(totalNaTabela.size).toBe(publicas.size);
    const opcoes = opcoesDoFiltro(html, 'pagina');
    expect(new Set(opcoes).size).toBe(opcoes.length);
    expect(opcoes.length).toBe(publicas.size);
  });

  it('prompt: cada página que só difere pela query recebe um campo "pagina" próprio nos blocos de correção', async () => {
    const e = await parDe(COLIDEM, COLIDEM);
    const comparacao = parseComparacao(JSON.parse(await readFile(e.comparacao, 'utf8')));
    const conferida = conferirComparacaoContraInsumos(comparacao, {
      base: await readFile(e.base, 'utf8'),
      atual: await readFile(e.atual, 'utf8'),
    });
    const visao = montarVisaoComparacao(
      conferida.comparacao,
      {
        base: JSON.parse(await readFile(e.base, 'utf8')) as AuditRun,
        atual: JSON.parse(await readFile(e.atual, 'utf8')) as AuditRun,
      },
      conferida.identidades,
    );
    const blocos = montarBlocos(visao).map((b) => b.texto);
    const paginas = new Set<string>();
    for (const texto of blocos) {
      for (const m of texto.matchAll(/"pagina": "([^"]*)"/g)) paginas.add(m[1] ?? '');
    }
    expect([...paginas].filter((p) => p.startsWith(EXIBIDAS))).toHaveLength(4);
  });

  it('escopo: páginas exclusivas da base que colidem ganham identificadores distintos', async () => {
    const urlsBase = {
      ...COLIDEM,
      p12: `${ORIGEM}/catalogo-premium-2026?x=1`,
      p13: `${ORIGEM}/catalogo-premium-2027?x=1`,
    };
    const e = await parDe(urlsBase, COLIDEM);
    const comparacao = parseComparacao(JSON.parse(await readFile(e.comparacao, 'utf8')));
    expect(comparacao.escopo.paginas.somenteBase).toHaveLength(2);
    const conferida = conferirComparacaoContraInsumos(comparacao, {
      base: await readFile(e.base, 'utf8'),
      atual: await readFile(e.atual, 'utf8'),
    });
    const visao = montarVisaoComparacao(
      conferida.comparacao,
      {
        base: JSON.parse(await readFile(e.base, 'utf8')) as AuditRun,
        atual: JSON.parse(await readFile(e.atual, 'utf8')) as AuditRun,
      },
      conferida.identidades,
    );
    const exclusivas = visao.escopo.paginas.somenteBase;
    expect(exclusivas).toHaveLength(2);
    expect(new Set(exclusivas).size).toBe(2);
  });

  it('caminho legítimo igual à forma de alias é reservado: os aliases pulam esse ordinal', async () => {
    const legitima = `${ORIGEM}/catalogo-premium-2026/~variante-1`;
    const e = await parDe({ ...COLIDEM, p12: legitima }, { ...COLIDEM, p12: legitima });
    const { html } = await gerar(e);
    const exibidas = new Set(
      linhasDaTabela(html)
        .map((l) => l.pagina)
        .filter((p) => p.startsWith(EXIBIDAS)),
    );
    // Cinco páginas (quatro com alias e uma legítima), cinco identificadores distintos.
    expect(exibidas.size).toBe(5);
  });
});

describe('URL solicitada com esquema em maiúsculas não derruba a montagem da visão (parecer item 3)', () => {
  it('HTTP: em todas as páginas, base e posterior: relatório gerado e p1 presente', async () => {
    const maiusculo = `HTTP://127.0.0.1:4187/idioma/sem-lang.html`;
    const e = await parDe(
      { p1: maiusculo, p9: `${maiusculo}?pagina=2` },
      { p1: maiusculo, p9: `${maiusculo}?pagina=2` },
    );
    const { html } = await gerar(e);
    expect(linhasDaTabela(html).some((l) => l.regra === 'content-page-language')).toBe(true);
  });

  it('esquema em maiúsculas só na posterior: relatório gerado', async () => {
    const minusculo = `${ORIGEM}/idioma/sem-lang.html`;
    const e = await parDe({ p1: minusculo }, { p1: `HTTP://127.0.0.1:4187/idioma/sem-lang.html` });
    const { html } = await gerar(e);
    expect(linhasDaTabela(html).length).toBeGreaterThan(0);
  });
});
