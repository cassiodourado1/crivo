import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect as expectPW } from '@playwright/test';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compararAuditorias } from '@validador/core';
import {
  lerTexto,
  EXECUCOES,
  DADOS,
  parOpostoPorQuery,
} from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { serveDirectory } from '../lib/static-server.ts';
import { gravarPar } from './comparacao-par.ts';

/**
 * Comportamento real no Chromium: script de filtros permitido pela CSP, teclado, contadores em
 * texto e links para as evidências das duas execuções.
 */
let dir: string;
let browser: Browser;
let servidor: { url: string; close(): Promise<void> };
let pagina: Page;
const erros: string[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-comparativo-nav-'));
  const resultado = compararAuditorias({
    base: lerTexto(EXECUCOES.defeitoA),
    atual: lerTexto(EXECUCOES.corrigidoB),
  });
  if (!resultado.ok) throw new Error('par controlado recusado');
  const comparacao = join(dir, 'comparison.json');
  await writeFile(comparacao, `${JSON.stringify(resultado.comparacao, null, 2)}\n`);
  const saida = join(dir, 'relatorio');
  await gerarRelatorioComparacao({
    comparacao,
    base: join(DADOS, EXECUCOES.defeitoA),
    atual: join(DADOS, EXECUCOES.corrigidoB),
    saida,
  });
  servidor = await serveDirectory(saida);
  browser = await chromium.launch();
  pagina = await browser.newPage();
  pagina.on('console', (m) => {
    if (m.type() === 'error') erros.push(m.text());
  });
  pagina.on('pageerror', (e) => erros.push(e.message));
  await pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await servidor?.close();
  await rm(dir, { recursive: true, force: true });
});

const resultadoTexto = () => pagina.textContent('#filtro-resultado');
/** Ativa pelo DOM (ver comparacao-correcao-navegador.test.ts): clique do Playwright exige quadros. */
const ativar = (seletor: string) => pagina.$eval(seletor, (el) => (el as HTMLElement).click());
const linhasVisiveis = () =>
  pagina.$$eval(
    '#tabela-itens tbody tr[data-status]',
    (trs) => trs.filter((t) => !(t as HTMLElement).hidden).length,
  );

describe('comparativo no navegador', () => {
  it('carrega com o script de filtros e sem erros de CSP ou de página', async () => {
    expect(await resultadoTexto()).toBe('Mostrando 4 de 4 itens.');
    expect(erros).toEqual([]);
  });

  it('filtro por status, operado por seleção, oculta linhas e detalhes correspondentes', async () => {
    await pagina.selectOption('#filtro-status', 'resolved');
    expect(await resultadoTexto()).toBe('Mostrando 2 de 4 itens.');
    expect(await linhasVisiveis()).toBe(2);
    const detalhesVisiveis = await pagina.$$eval(
      'tr.detalhe',
      (trs) => trs.filter((t) => !(t as HTMLElement).hidden).length,
    );
    expect(detalhesVisiveis).toBe(2);
    await pagina.selectOption('#filtro-status', '');
    expect(await resultadoTexto()).toBe('Mostrando 4 de 4 itens.');
  });

  it('filtros combinados e mensagem de nenhum resultado', async () => {
    await pagina.selectOption('#filtro-status', 'resolved');
    await pagina.selectOption('#filtro-presenca', 'ambos');
    expect(await resultadoTexto()).toContain('Mostrando 0 de 4 itens.');
    expect(await resultadoTexto()).toContain('Nenhum item corresponde');
    await ativar('#filtro-limpar');
    expect(await resultadoTexto()).toBe('Mostrando 4 de 4 itens.');
    expect(await pagina.inputValue('#filtro-status')).toBe('');
  });

  it('teclado: o botão Limpar é alcançável por Tab e aciona-se com Enter', async () => {
    await pagina.selectOption('#filtro-regra', 'content-image-alternative');
    expect(await linhasVisiveis()).toBe(2);
    await pagina.focus('#filtro-limpar');
    await pagina.keyboard.press('Enter');
    expect(await resultadoTexto()).toBe('Mostrando 4 de 4 itens.');
  });

  it('o status de filtro é anunciado por região viva (role=status)', async () => {
    const papel = await pagina.getAttribute('#filtro-resultado', 'role');
    const viva = await pagina.getAttribute('#filtro-resultado', 'aria-live');
    expect(papel).toBe('status');
    expect(viva).toBe('polite');
  });

  it('link para a evidência da posterior abre a seção mesmo com o detalhe fechado', async () => {
    const alvo = pagina.locator('#c3-atual');
    await ativar('a[href="#c3-atual"]');
    expect(await pagina.evaluate(() => location.hash)).toBe('#c3-atual');
    await alvo.waitFor({ state: 'visible', timeout: 5_000 });
    expect(await alvo.isVisible()).toBe(true);
  });

  it('link para a evidência da anterior revela a seção correspondente', async () => {
    await ativar('a[href="#c3-base"]');
    const alvo = pagina.locator('#c3-base');
    await alvo.waitFor({ state: 'visible', timeout: 5_000 });
    expect(await alvo.isVisible()).toBe(true);
  });
});

/** Foco, abertura de detalhe e escrita no status no Chromium (M11.3). */
const focoAtivo = (p: Page) => p.evaluate(() => document.activeElement?.id ?? '');
const detalheAberto = (p: Page, id: string) =>
  p.evaluate(
    (det) => (document.getElementById(det) as HTMLDetailsElement | null)?.open ?? false,
    id,
  );
/** O foco do título chega depois da navegação por fragmento (um turno de evento): espera com limite. */
const esperarFoco = (p: Page, id: string) =>
  p.waitForFunction((alvo) => document.activeElement?.id === alvo, id, {
    polling: 50,
    timeout: 5_000,
  });
const aguardarObservador = (p: Page) =>
  p.evaluate(() => new Promise<void>((resolver) => setTimeout(resolver, 60)));
/**
 * Escolhe uma opção de select pelo teclado: foca o controle e desloca com setas para baixo. Cada seta
 * altera a seleção e dispara change, como uma pessoa faria. Não mexe no foco depois disso.
 */
async function escolherPeloTeclado(p: Page, seletor: string, valor: string): Promise<void> {
  await p.focus(seletor);
  const valores = await p.$$eval(`${seletor} option`, (opcoes) =>
    opcoes.map((o) => (o as HTMLOptionElement).value),
  );
  const passos = valores.indexOf(valor);
  expect(passos).toBeGreaterThan(0);
  for (let i = 0; i < passos; i += 1) await p.keyboard.press('ArrowDown');
  expect(await p.inputValue(seletor)).toBe(valor);
}
/**
 * Centro do primeiro retângulo de um link (um link em linha quebrada tem vários). Traz o link para a
 * área visível antes de medir, sem o clique do Playwright (que espera quadros de animação).
 */
async function centroDoLink(p: Page, seletor: string): Promise<{ x: number; y: number }> {
  const ponto = await p.$eval(seletor, (el) => {
    el.scrollIntoView({ block: 'center' });
    const r = el.getClientRects()[0];
    if (!r) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (!ponto) throw new Error(`link ${seletor} sem caixa visível`);
  return ponto;
}

describe('leitura e foco no comparativo (M11.3)', () => {
  const irAoTopo = () => pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });

  it('salto: o primeiro Tab alcança o link, Enter foca o main e o Tab seguinte entra no conteúdo', async () => {
    await irAoTopo();
    await pagina.keyboard.press('Tab');
    expect(await pagina.evaluate(() => document.activeElement?.className)).toBe('pular');
    await pagina.keyboard.press('Enter');
    expect(await focoAtivo(pagina)).toBe('conteudo');
    // O resumo para copiar fica na visão executiva, antes dos filtros da visão técnica.
    await pagina.keyboard.press('Tab');
    expect(await focoAtivo(pagina)).toBe('resumo-texto');
    await pagina.keyboard.press('Tab');
    expect(await focoAtivo(pagina)).toBe('resumo-copiar');
    // As regiões de rolagem das tabelas (escopo e lacunas; pendências sem linhas neste par) entram no Tab, na ordem do documento.
    for (const nome of [
      'Tabela de catálogo, cobertura e unidades não verificadas por execução, com rolagem horizontal',
      'Tabela de lacunas por execução e motivo, com rolagem horizontal',
    ]) {
      await pagina.keyboard.press('Tab');
      expect(await pagina.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe(
        nome,
      );
    }
    await pagina.keyboard.press('Tab');
    expect(await focoAtivo(pagina)).toBe('filtro-status');
    expect(erros).toEqual([]);
  });

  it('filtros pelo teclado: a seleção muda com setas e o foco fica no select; Tab percorre até Limpar; Enter limpa', async () => {
    await irAoTopo();
    await escolherPeloTeclado(pagina, '#filtro-status', 'resolved');
    // Foco e contagem logo depois da mudança, sem recolocar o foco.
    expect(await focoAtivo(pagina)).toBe('filtro-status');
    expect(await resultadoTexto()).toBe('Mostrando 2 de 4 itens.');
    expect(await linhasVisiveis()).toBe(2);
    const percorridos: string[] = [];
    for (let i = 0; i < 8 && (await focoAtivo(pagina)) !== 'filtro-limpar'; i += 1) {
      await pagina.keyboard.press('Tab');
      percorridos.push(await focoAtivo(pagina));
    }
    expect(percorridos).toEqual([
      'filtro-pagina',
      'filtro-regra',
      'filtro-gravidade',
      'filtro-presenca',
      'filtro-limpar',
    ]);
    expect(await linhasVisiveis()).toBe(2);
    await pagina.keyboard.press('Enter');
    expect(await focoAtivo(pagina)).toBe('filtro-limpar');
    expect(await resultadoTexto()).toBe('Mostrando 4 de 4 itens.');
    expect(await pagina.inputValue('#filtro-status')).toBe('');
  });

  it('filtro sem resultado: o foco fica no controle alterado e o vazio aparece no status', async () => {
    await irAoTopo();
    await escolherPeloTeclado(pagina, '#filtro-status', 'resolved');
    await escolherPeloTeclado(pagina, '#filtro-presenca', 'ambos');
    // Foco no controle logo após a mudança: nenhuma chamada recoloca o foco depois da ação.
    expect(await focoAtivo(pagina)).toBe('filtro-presenca');
    expect(await resultadoTexto()).toContain('Nenhum item corresponde aos filtros escolhidos.');
    // Resumo e detalhe saem juntos: nenhum detalhe visível com a linha oculta.
    expect(
      await pagina.$$eval(
        'tr.detalhe',
        (trs) => trs.filter((t) => !(t as HTMLElement).hidden).length,
      ),
    ).toBe(0);
    await ativar('#filtro-limpar');
  });

  it('evidência pelo teclado: Enter no lado posterior abre o detalhe, foca o título e mantém o fragmento', async () => {
    await irAoTopo();
    await pagina.focus('a[href="#c3-atual"]');
    await pagina.keyboard.press('Enter');
    expect(await pagina.evaluate(() => location.hash)).toBe('#c3-atual');
    await esperarFoco(pagina, 'c3-atual-titulo');
    expect(await focoAtivo(pagina)).toBe('c3-atual-titulo');
    expect(await detalheAberto(pagina, 'det-c3')).toBe(true);
    // Tab seguinte a partir do destino: o próximo controle é a evidência do item seguinte.
    await pagina.keyboard.press('Tab');
    expect(
      await pagina.evaluate(() =>
        (document.activeElement as HTMLAnchorElement | null)?.getAttribute('href'),
      ),
    ).toBe('#c4-base');
  });

  it('evidência da anterior por clique: abre o detalhe e foca o título do lado anterior', async () => {
    await irAoTopo();
    await ativar('a[href="#c2-base"]');
    await esperarFoco(pagina, 'c2-base-titulo');
    expect(await focoAtivo(pagina)).toBe('c2-base-titulo');
    expect(await detalheAberto(pagina, 'det-c2')).toBe(true);
  });

  it('evidência da anterior pelo teclado com detalhe fechado: Enter mantém o fragmento, abre e foca o título', async () => {
    await irAoTopo();
    expect(await detalheAberto(pagina, 'det-c2')).toBe(false);
    await pagina.focus('a[href="#c2-base"]');
    await pagina.keyboard.press('Enter');
    expect(await pagina.evaluate(() => location.hash)).toBe('#c2-base');
    await esperarFoco(pagina, 'c2-base-titulo');
    expect(await focoAtivo(pagina)).toBe('c2-base-titulo');
    expect(await detalheAberto(pagina, 'det-c2')).toBe(true);
  });

  it('clique com modificador (nova aba) não abre o detalhe nem desloca o foco na origem', async () => {
    await irAoTopo();
    const novas: Page[] = [];
    const contexto = pagina.context();
    const ao = (p: Page) => novas.push(p);
    contexto.on('page', ao);
    // Prova de que o clique chegou ao link: contador no documento de origem.
    await pagina.evaluate(() => {
      const w = window as unknown as { cliquesNoLink: number };
      w.cliquesNoLink = 0;
      document.addEventListener(
        'click',
        (e) => {
          if ((e.target as Element | null)?.closest?.('a[href="#c2-base"]')) w.cliquesNoLink += 1;
        },
        true,
      );
    });
    try {
      const { x, y } = await centroDoLink(pagina, 'a[href="#c2-base"]');
      await pagina.keyboard.down('Control');
      await pagina.mouse.click(x, y);
      await pagina.keyboard.up('Control');
      await aguardarObservador(pagina);
    } finally {
      contexto.off('page', ao);
      for (const p of novas) await p.close().catch(() => undefined);
    }
    expect(
      await pagina.evaluate(() => (window as unknown as { cliquesNoLink: number }).cliquesNoLink),
    ).toBe(1);
    expect(await pagina.evaluate(() => location.hash)).toBe('');
    expect(await detalheAberto(pagina, 'det-c2')).toBe(false);
    expect(await focoAtivo(pagina)).not.toBe('c2-base-titulo');
    expect(erros).toEqual([]);
  });

  it('histórico entre dois lados: Voltar e Avançar levam aos destinos e ao foco de cada lado', async () => {
    await irAoTopo();
    await ativar('a[href="#c2-atual"]');
    await esperarFoco(pagina, 'c2-atual-titulo');
    await ativar('a[href="#c3-base"]');
    await esperarFoco(pagina, 'c3-base-titulo');
    expect(await pagina.evaluate(() => location.hash)).toBe('#c3-base');
    await pagina.goBack({ waitUntil: 'load' });
    expect(await pagina.evaluate(() => location.hash)).toBe('#c2-atual');
    await esperarFoco(pagina, 'c2-atual-titulo');
    expect(await focoAtivo(pagina)).toBe('c2-atual-titulo');
    expect(await detalheAberto(pagina, 'det-c2')).toBe(true);
    await pagina.goForward({ waitUntil: 'load' });
    expect(await pagina.evaluate(() => location.hash)).toBe('#c3-base');
    await esperarFoco(pagina, 'c3-base-titulo');
    expect(await focoAtivo(pagina)).toBe('c3-base-titulo');
    expect(await detalheAberto(pagina, 'det-c3')).toBe(true);
  });

  it('histórico com filtro: voltar para evidência oculta limpa os filtros, anuncia e foca', async () => {
    await irAoTopo();
    await ativar('a[href="#c2-atual"]');
    await esperarFoco(pagina, 'c2-atual-titulo');
    // c2 é not-comparable: o filtro resolved oculta c2 e mantém c3.
    await pagina.selectOption('#filtro-status', 'resolved');
    expect(await resultadoTexto()).toBe('Mostrando 2 de 4 itens.');
    expect(await pagina.$eval('#c2', (el) => (el as HTMLElement).hidden)).toBe(true);
    await ativar('a[href="#c3-base"]');
    await esperarFoco(pagina, 'c3-base-titulo');
    await pagina.goBack({ waitUntil: 'load' });
    expect(await pagina.evaluate(() => location.hash)).toBe('#c2-atual');
    await esperarFoco(pagina, 'c2-atual-titulo');
    expect(await focoAtivo(pagina)).toBe('c2-atual-titulo');
    expect(await detalheAberto(pagina, 'det-c2')).toBe(true);
    expect(await pagina.locator('#c2-atual').isVisible()).toBe(true);
    expect(await pagina.inputValue('#filtro-status')).toBe('');
    expect(await resultadoTexto()).toBe(
      'Filtros limpos para mostrar a evidência escolhida. Mostrando 4 de 4 itens.',
    );
    await pagina.goForward({ waitUntil: 'load' });
    expect(await pagina.evaluate(() => location.hash)).toBe('#c3-base');
    await esperarFoco(pagina, 'c3-base-titulo');
    expect(await detalheAberto(pagina, 'det-c3')).toBe(true);
  });

  it('histórico com filtro: destino já visível preserva os filtros', async () => {
    await irAoTopo();
    await pagina.selectOption('#filtro-status', 'resolved');
    expect(await resultadoTexto()).toBe('Mostrando 2 de 4 itens.');
    await ativar('a[href="#c3-base"]');
    await esperarFoco(pagina, 'c3-base-titulo');
    await ativar('a[href="#c4-base"]');
    await esperarFoco(pagina, 'c4-base-titulo');
    await pagina.goBack({ waitUntil: 'load' });
    expect(await pagina.evaluate(() => location.hash)).toBe('#c3-base');
    await esperarFoco(pagina, 'c3-base-titulo');
    expect(await pagina.inputValue('#filtro-status')).toBe('resolved');
    expect(await resultadoTexto()).toBe('Mostrando 2 de 4 itens.');
    await ativar('#filtro-limpar');
  });

  it('histórico: o fragmento entra no histórico e voltar desfaz a navegação', async () => {
    await irAoTopo();
    await ativar('a[href="#c2-atual"]');
    expect(await pagina.evaluate(() => location.hash)).toBe('#c2-atual');
    await pagina.goBack({ waitUntil: 'load' });
    expect(await pagina.evaluate(() => location.hash)).toBe('');
  });

  it('deep link: abrir com fragmento em página nova abre o lado certo e foca o título dele', async () => {
    const nova = await browser.newPage();
    try {
      await nova.goto(`${servidor.url}index.html#c4-base`, { waitUntil: 'load' });
      await esperarFoco(nova, 'c4-base-titulo');
      expect(await focoAtivo(nova)).toBe('c4-base-titulo');
      expect(await detalheAberto(nova, 'det-c4')).toBe(true);
    } finally {
      await nova.close();
    }
  });

  it('fragmento com o documento aberto (hashchange): foca o lado indicado sem recarregar', async () => {
    await irAoTopo();
    await pagina.evaluate(() => {
      location.hash = '#c2-atual';
    });
    await esperarFoco(pagina, 'c2-atual-titulo');
    expect(await detalheAberto(pagina, 'det-c2')).toBe(true);
  });

  it('status: escreve só quando a mensagem muda; reaplicar a mesma seleção não reescreve', async () => {
    await irAoTopo();
    await pagina.evaluate(() => {
      const contador = window as unknown as { escritas: number };
      contador.escritas = 0;
      const alvo = document.getElementById('filtro-resultado') as Node;
      new MutationObserver((r) => {
        contador.escritas += r.length;
      }).observe(alvo, { childList: true, characterData: true, subtree: true, attributes: true });
    });
    const escritas = async () => {
      await aguardarObservador(pagina);
      return pagina.evaluate(() => (window as unknown as { escritas: number }).escritas);
    };
    await pagina.selectOption('#filtro-status', '');
    await ativar('#filtro-limpar');
    expect(await escritas()).toBe(0);
    await pagina.selectOption('#filtro-status', 'resolved');
    expect(await escritas()).toBe(1);
    await pagina.selectOption('#filtro-status', 'resolved');
    await pagina.$eval('#filtro-status', (el) =>
      el.dispatchEvent(new Event('change', { bubbles: true })),
    );
    expect(await escritas()).toBe(1);
    await ativar('#filtro-limpar');
    expect(await escritas()).toBe(2);
    expect(erros).toEqual([]);
  });

  it('sem JavaScript: a tabela inteira aparece e o link abre o lado por fragmento nativo', async () => {
    const contexto = await browser.newContext({ javaScriptEnabled: false });
    const sem = await contexto.newPage();
    try {
      await sem.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
      await expectPW(sem.locator('#tabela-itens tbody tr[data-status]:visible')).toHaveCount(4);
      expect(await sem.$$eval('details', (ds) => ds.filter((d) => d.open).length)).toBe(0);
      await sem.$eval('a[href="#c3-atual"]', (el) => (el as HTMLElement).click());
      expect(await sem.evaluate(() => location.hash)).toBe('#c3-atual');
      const visivel = await sem.evaluate(() => {
        const alvo = document.getElementById('c3-atual');
        return alvo !== null && alvo.offsetParent !== null;
      });
      expect(visivel).toBe(true);
    } finally {
      await contexto.close();
    }
  });
});

describe('referência ausente e variantes no navegador (M11.3)', () => {
  let pag: Page;
  let srv: { url: string; close(): Promise<void> };
  let d: string;
  const errosPag: string[] = [];

  beforeAll(async () => {
    d = await mkdtemp(join(tmpdir(), 'crivo-comparativo-nav2-'));
    // Par A→F: todos os itens sem referência posterior.
    const r = compararAuditorias({
      base: lerTexto(EXECUCOES.defeitoA),
      atual: lerTexto(EXECUCOES.amostraReduzidaF),
    });
    if (!r.ok) throw new Error('par F recusado');
    const comparacao = join(d, 'comparison-f.json');
    await writeFile(comparacao, `${JSON.stringify(r.comparacao, null, 2)}\n`);
    const saida = join(d, 'relatorio-f');
    await gerarRelatorioComparacao({
      comparacao,
      base: join(DADOS, EXECUCOES.defeitoA),
      atual: join(DADOS, EXECUCOES.amostraReduzidaF),
      saida,
    });
    srv = await serveDirectory(saida);
    pag = await browser.newPage();
    pag.on('pageerror', (e) => errosPag.push(e.message));
  }, 120_000);

  afterAll(async () => {
    await pag?.close();
    await srv?.close();
  });

  it('lado sem referência: Enter abre o motivo e foca o título desse lado', async () => {
    await pag.goto(`${srv.url}index.html`, { waitUntil: 'load' });
    await pag.focus('a[href="#c1-atual"]');
    await pag.keyboard.press('Enter');
    await esperarFoco(pag, 'c1-atual-titulo');
    expect(await focoAtivo(pag)).toBe('c1-atual-titulo');
    expect(await pag.textContent('#c1-atual')).toContain('Sem referência nesta execução');
    expect(await detalheAberto(pag, 'det-c1')).toBe(true);
    expect(errosPag).toEqual([]);
  });

  it('variantes com resultados opostos: cada variante e cada lado levam ao próprio item, com foco no título certo', async () => {
    const { base, atual } = parOpostoPorQuery('?pagina=2');
    await mkdir(join(d, 'variantes'), { recursive: true });
    const e = await gravarPar(join(d, 'variantes'), base, atual);
    const saida = join(d, 'variantes-relatorio');
    await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: e.base,
      atual: e.atual,
      saida,
    });
    const srvV = await serveDirectory(saida);
    const pv = await browser.newPage();
    const errosV: string[] = [];
    pv.on('pageerror', (e) => errosV.push(e.message));
    try {
      // Linhas da tabela: o ID do item vem do cabeçalho da própria linha e a variante, da nota dela.
      // O href não entra na derivação do ID esperado; só é conferido depois.
      await pv.goto(`${srvV.url}index.html`, { waitUntil: 'load' });
      const linhas = await pv.$$eval('#tabela-itens tbody tr[data-status]', (trs) =>
        trs.map((tr) => ({
          id: tr.id,
          cabecalho: tr.querySelector('th')?.textContent ?? '',
          notas: Array.from(tr.querySelectorAll('td .nota')).map((n) => n.textContent ?? ''),
          hrefs: Array.from(tr.querySelectorAll('a[data-evidencia]')).map(
            (a) => a.getAttribute('href') ?? '',
          ),
        })),
      );
      const lados = [
        { indice: 0, lado: 'base', rotulo: 'anterior' },
        { indice: 1, lado: 'atual', rotulo: 'posterior' },
      ] as const;
      for (const variante of [1, 2]) {
        const doVariante = linhas.filter((l) =>
          l.notas.some((n) => n.startsWith(`variante ${variante}:`)),
        );
        expect(doVariante.length).toBeGreaterThan(0);
        const linha = doVariante[0];
        if (!linha) throw new Error(`sem linha para a variante ${variante}`);
        // O ID esperado vem da linha; a conferência do href é só uma comparação posterior.
        expect(linha.id).toBe(linha.cabecalho);
        for (const { indice, lado, rotulo } of lados) {
          const esperado = `#${linha.cabecalho}-${lado}`;
          expect(linha.hrefs[indice]).toBe(esperado);
          await pv.goto(`${srvV.url}index.html`, { waitUntil: 'load' });
          await pv.focus(`a[href="${esperado}"]`);
          await pv.keyboard.press('Enter');
          await esperarFoco(pv, `${linha.cabecalho}-${lado}-titulo`);
          expect(await focoAtivo(pv)).toBe(`${linha.cabecalho}-${lado}-titulo`);
          const titulo = (await pv.textContent(`#${linha.cabecalho}-${lado}-titulo`)) ?? '';
          expect(titulo).toContain(`item ${linha.cabecalho}`);
          expect(titulo).toContain(`variante ${variante}`);
          expect(titulo.toLowerCase()).toContain(rotulo);
          expect(await detalheAberto(pv, `det-${linha.cabecalho}`)).toBe(true);
        }
      }
      expect(errosV).toEqual([]);
    } finally {
      await pv.close();
      await srvV.close();
    }
  });
});

/**
 * Resumo para copiar no Chromium: teclado até o botão, feedback em região viva e seleção manual
 * quando o clipboard recusa ou não existe. O clipboard é simulado como no fluxo de correção; a
 * verificação é de foco, seleção e texto do status, não da área de transferência real.
 */
describe('resumo para copiar no navegador', () => {
  const irAoTopo = () => pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
  const estadoResumo = () => pagina.textContent('#resumo-estado');
  const selecaoResumo = () =>
    pagina.evaluate(() => {
      const t = document.getElementById('resumo-texto') as HTMLTextAreaElement;
      return { inicio: t.selectionStart, fim: t.selectionEnd, tamanho: t.value.length };
    });
  const simularClipboard = (comportamento: 'ok' | 'recusa' | 'ausente' | 'lanca') =>
    pagina.evaluate((modo) => {
      const w = window as unknown as { copiadosResumo: string[] };
      w.copiadosResumo = [];
      if (modo === 'ausente') {
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
        return;
      }
      const escrita = (recebido: string) => {
        w.copiadosResumo.push(recebido);
        if (modo === 'lanca') throw new Error('negado');
        return modo === 'ok' ? Promise.resolve() : Promise.reject(new Error('negado'));
      };
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: escrita },
        configurable: true,
      });
    }, comportamento);
  const copiadosResumo = () =>
    pagina.evaluate(() => (window as unknown as { copiadosResumo: string[] }).copiadosResumo);
  const restaurarClipboard = () =>
    pagina.evaluate(() => {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    });

  it('teclado: Tab do campo ao botão, Enter copia e o feedback fica na região viva', async () => {
    await irAoTopo();
    // Com JavaScript o script revela o botão (ele nasce oculto no HTML) ao registrar o clique.
    expect(await pagina.getAttribute('#resumo-copiar', 'hidden')).toBeNull();
    expect(await pagina.locator('#resumo-copiar').isVisible()).toBe(true);
    await simularClipboard('ok');
    await pagina.focus('#resumo-texto');
    await pagina.keyboard.press('Tab');
    expect(await focoAtivo(pagina)).toBe('resumo-copiar');
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(
      () => document.getElementById('resumo-estado')?.textContent === 'Resumo copiado.',
      undefined,
      { polling: 50, timeout: 5_000 },
    );
    expect(await focoAtivo(pagina)).toBe('resumo-copiar');
    expect(await pagina.getAttribute('#resumo-estado', 'role')).toBe('status');
    expect(await pagina.getAttribute('#resumo-estado', 'aria-live')).toBe('polite');
    const enviados = await copiadosResumo();
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toBe(await pagina.inputValue('#resumo-texto'));
    expect(enviados[0]).toContain('Transições confirmadas: 2.');
    expect(enviados[0]).toContain('8 de 20 unidades cruzadas');
    expect(enviados[0]).not.toContain('127.0.0.1');
    await restaurarClipboard();
    expect(erros).toEqual([]);
  });

  it('sem JavaScript: o botão fica oculto e fora do Tab, e o texto continua selecionável', async () => {
    const contexto = await browser.newContext({ javaScriptEnabled: false });
    try {
      const semJs = await contexto.newPage();
      await semJs.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
      // Visibilidade real no navegador, não só o atributo: o CSS respeita hidden.
      expect(await semJs.getAttribute('#resumo-copiar', 'hidden')).not.toBeNull();
      expect(await semJs.locator('#resumo-copiar').isVisible()).toBe(false);
      expect(await semJs.locator('#resumo-copiar').boundingBox()).toBeNull();
      // Tab real: salto, Enter para o main, campo do resumo, regiões das tabelas e primeiro filtro.
      await semJs.keyboard.press('Tab');
      await semJs.keyboard.press('Enter');
      await semJs.keyboard.press('Tab');
      expect(await focoAtivo(semJs)).toBe('resumo-texto');
      // Texto selecionável para cópia manual, inteiro.
      await semJs.keyboard.press('Control+a');
      const selecao = await semJs.evaluate(() => {
        const t = document.getElementById('resumo-texto') as HTMLTextAreaElement;
        return { inicio: t.selectionStart, fim: t.selectionEnd, tamanho: t.value.length };
      });
      expect(selecao.inicio).toBe(0);
      expect(selecao.fim).toBe(selecao.tamanho);
      expect(selecao.tamanho).toBeGreaterThan(0);
      // Sem JS o botão some; o Tab passa pelas regiões de rolagem das tabelas até o primeiro filtro.
      for (const nome of [
        'Tabela de catálogo, cobertura e unidades não verificadas por execução, com rolagem horizontal',
        'Tabela de lacunas por execução e motivo, com rolagem horizontal',
      ]) {
        await semJs.keyboard.press('Tab');
        expect(await semJs.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe(
          nome,
        );
      }
      await semJs.keyboard.press('Tab');
      expect(await focoAtivo(semJs)).toBe('filtro-status');
    } finally {
      await contexto.close();
    }
  });

  it('cópia recusada: o foco e a seleção vão ao texto para cópia manual', async () => {
    await irAoTopo();
    await simularClipboard('recusa');
    await pagina.focus('#resumo-copiar');
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(
      () =>
        /Não foi possível copiar/.test(document.getElementById('resumo-estado')?.textContent ?? ''),
      undefined,
      { polling: 50, timeout: 5_000 },
    );
    expect(await estadoResumo()).toBe(
      'Não foi possível copiar. O texto está selecionado para cópia manual.',
    );
    expect(await focoAtivo(pagina)).toBe('resumo-texto');
    const sel = await selecaoResumo();
    expect(sel.inicio).toBe(0);
    expect(sel.fim).toBe(sel.tamanho);
    expect(sel.tamanho).toBeGreaterThan(0);
    await restaurarClipboard();
  });

  it('cópia que lança erro na hora: o foco e a seleção vão ao texto para cópia manual', async () => {
    await irAoTopo();
    await simularClipboard('lanca');
    await pagina.focus('#resumo-copiar');
    await pagina.keyboard.press('Enter');
    expect(await estadoResumo()).toBe(
      'Não foi possível copiar. O texto está selecionado para cópia manual.',
    );
    expect(await focoAtivo(pagina)).toBe('resumo-texto');
    const sel = await selecaoResumo();
    expect(sel.inicio).toBe(0);
    expect(sel.fim).toBe(sel.tamanho);
    await restaurarClipboard();
    expect(erros).toEqual([]);
  });

  it('sem API de área de transferência: o texto é selecionado para cópia manual', async () => {
    await irAoTopo();
    await simularClipboard('ausente');
    await pagina.focus('#resumo-copiar');
    await pagina.keyboard.press('Enter');
    expect(await estadoResumo()).toBe('O texto está selecionado para cópia manual.');
    expect(await focoAtivo(pagina)).toBe('resumo-texto');
    expect(await copiadosResumo()).toEqual([]);
    const sel = await selecaoResumo();
    expect(sel.inicio).toBe(0);
    expect(sel.fim).toBe(sel.tamanho);
    expect(sel.tamanho).toBeGreaterThan(0);
    await restaurarClipboard();
    expect(erros).toEqual([]);
  });
});
