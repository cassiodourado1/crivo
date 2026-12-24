import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseComparacao, type AuditRun } from '@validador/core';
import { estadosOpostos } from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { montarBlocos } from '../lib/comparacao/correcao.ts';
import { urlApresentada } from '../lib/comparacao/apresentacao.ts';
import { conferirComparacaoContraInsumos, montarVisaoComparacao } from '../lib/comparacao/visao.ts';
import { gravarPar, linhasDaTabela, opcoesDoFiltro, ORIGEM } from './comparacao-par.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-par-redigido-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/**
 * Par sintético de parecer (M11.2, revisão 2): duas páginas com identidades distintas que a redação
 * em duas passagens fazia coincidir. A primeira vira `catalogo-2026-redigido-cpf.foo` (CPF no
 * segmento), a segunda, `redigido-segredo.foo`. Nenhuma das duas deve aparecer como a outra.
 */
const CATALOGO = `${ORIGEM}/catalogo-2026-123.456.789-00.foo`;
const SEGREDO = `${ORIGEM}/redigido-segredo.foo`;
const PAR = { p1: CATALOGO, p9: SEGREDO };
const ID_CATALOGO = `${ORIGEM}/catalogo-2026-redigido-cpf.foo`;
const ID_SEGREDO = `${ORIGEM}/redigido-segredo.foo`;

async function gerar() {
  const { base, atual } = estadosOpostos(PAR);
  const e = await gravarPar(dir, base, atual);
  const saida = join(dir, 'saida');
  await gerarRelatorioComparacao({ comparacao: e.comparacao, base: e.base, atual: e.atual, saida });
  return {
    html: await readFile(join(saida, 'index.html'), 'utf8'),
    publicado: await readFile(join(saida, 'comparison.json'), 'utf8'),
    e,
  };
}

async function visaoDoPar(e: { comparacao: string; base: string; atual: string }) {
  const comparacao = parseComparacao(JSON.parse(await readFile(e.comparacao, 'utf8')));
  const base = await readFile(e.base, 'utf8');
  const atual = await readFile(e.atual, 'utf8');
  const conferida = conferirComparacaoContraInsumos(comparacao, { base, atual });
  return montarVisaoComparacao(
    conferida.comparacao,
    { base: JSON.parse(base) as AuditRun, atual: JSON.parse(atual) as AuditRun },
    conferida.identidades,
  );
}

/** Texto de uma linha da tabela: a URL solicitada da evidência, por lado. */
function urlSolicitadaDaLinha(texto: string): string[] {
  return [...texto.matchAll(/<dt>URL solicitada<\/dt><dd>([^<]*)<\/dd>/g)].map((m) => m[1] ?? '');
}

describe('par de parecer M11.2 revisão 2: duas identidades distintas em todas as saídas', () => {
  // O run sintético traz as demais páginas da fixture; as asserções olham só o par.
  const PARES = [ID_CATALOGO, ID_SEGREDO];
  const doPar = <T extends { pagina?: string; pageUrl?: string }>(xs: T[]) =>
    xs.filter((x) => PARES.includes((x.pagina ?? x.pageUrl) as string));

  it('a visão entrega os dois identificadores finais, distintos e iguais ao mapa', async () => {
    const { e } = await gerar();
    const visao = await visaoDoPar(e);
    const exibidos = doPar(visao.itens).map((i) => i.pageUrl);
    expect(new Set(exibidos)).toEqual(new Set(PARES));
  });

  it('tabela: cada página do par tem data-pagina e célula próprios', async () => {
    const { html } = await gerar();
    const linhas = doPar(linhasDaTabela(html));
    expect(new Set(linhas.map((l) => l.pagina))).toEqual(new Set(PARES));
    for (const linha of linhas) {
      expect(linha.texto).toContain(`<span class="url">${linha.pagina}</span>`);
    }
  });

  it('filtro: a opção de página é uma por identidade, com os dois identificadores', async () => {
    const { html } = await gerar();
    const opcoes = opcoesDoFiltro(html, 'pagina');
    expect(new Set(opcoes).size).toBe(opcoes.length);
    expect(opcoes).toEqual(expect.arrayContaining(PARES));
  });

  it('URL solicitada da evidência mostra a identidade da própria página, em cada linha do par', async () => {
    const { html } = await gerar();
    const linhas = doPar(linhasDaTabela(html));
    expect(new Set(linhas.map((l) => l.pagina))).toEqual(new Set(PARES));
    for (const linha of linhas) {
      const solicitadas = urlSolicitadaDaLinha(linha.texto);
      expect(solicitadas.length).toBeGreaterThan(0);
      for (const url of solicitadas) expect(url).toBe(linha.pagina);
    }
  });

  it('blocos de correção: o campo "pagina" de cada item do par é a identidade dele', async () => {
    const { e } = await gerar();
    const visao = await visaoDoPar(e);
    const porItem = new Map<string, string>();
    for (const bloco of montarBlocos(visao)) {
      const pagina = /"pagina": "([^"]*)"/.exec(bloco.texto)?.[1] ?? '';
      if (PARES.includes(pagina)) porItem.set(bloco.itemId, pagina);
    }
    expect(new Set(porItem.values())).toEqual(new Set(PARES));
    for (const item of doPar(visao.itens)) expect(porItem.get(item.id)).toBe(item.pageUrl);
  });

  it('a apresentação (tela e blocos) não mostra o CPF bruto nem marcador sintético dentro de URL', async () => {
    const { html, e } = await gerar();
    const blocos = montarBlocos(await visaoDoPar(e)).map((b) => b.texto);
    for (const saida of [html, ...blocos]) {
      expect(saida).not.toContain('123.456.789-00');
      expect(saida).not.toMatch(/\[[^\]]*omitido\]\.foo/);
      expect(saida).not.toMatch(/\/\[[^\]]*omitido\]/);
    }
  });

  it('regressão: telefone corrido de 10 dígitos segue como telefone, com ou sem query', () => {
    expect(urlApresentada(`${ORIGEM}/contato/1134567890?origem=site#topo`)).toBe(
      `${ORIGEM}/contato/redigido-telefone`,
    );
  });
});
