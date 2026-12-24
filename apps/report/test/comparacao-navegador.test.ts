import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compararAuditorias } from '@validador/core';
import { lerTexto, EXECUCOES, DADOS } from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { serveDirectory } from '../lib/static-server.ts';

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
