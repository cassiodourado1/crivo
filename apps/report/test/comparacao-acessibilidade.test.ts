import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect as expectPW } from '@playwright/test';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compararAuditorias, serializarComparacao } from '@validador/core';
import { lerTexto, EXECUCOES, DADOS } from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { serveDirectory } from '../lib/static-server.ts';

/*
 * Acessibilidade do próprio relatório comparativo (M10.4): axe-core (mesma versão fixada em
 * packages/checks) nas tags WCAG 2.0/2.1/2.2 e boas práticas, mais checagens de estrutura para
 * leitor de tela e de teclado no Chromium. Não substitui teste com leitor de tela real.
 */
const AXE = fileURLToPath(
  new URL('../../../packages/checks/node_modules/axe-core/axe.min.js', import.meta.url),
);

let dir: string;
let browser: Browser;
let servidor: { url: string; close(): Promise<void> };
let pagina: Page;
let axeFonte = '';
const erros: string[] = [];

beforeAll(async () => {
  const axeSource = await readFile(AXE, 'utf8');
  dir = await mkdtemp(join(tmpdir(), 'crivo-comparativo-a11y-'));
  const resultado = compararAuditorias({
    base: lerTexto(EXECUCOES.defeitoC),
    atual: lerTexto(EXECUCOES.defeitoD),
  });
  if (!resultado.ok) throw new Error('par controlado recusado');
  const comparacao = join(dir, 'comparison.json');
  await writeFile(
    comparacao,
    serializarComparacao(resultado.comparacao, resultado.identidades),
    'utf8',
  );
  const saida = join(dir, 'relatorio');
  await gerarRelatorioComparacao({
    comparacao,
    base: join(DADOS, EXECUCOES.defeitoC),
    atual: join(DADOS, EXECUCOES.defeitoD),
    saida,
  });
  servidor = await serveDirectory(saida);
  axeFonte = axeSource;
  browser = await chromium.launch();
  // bypassCSP: o axe é injetado pelo teste; a CSP do relatório continua valendo para o documento.
  const contexto = await browser.newContext({ bypassCSP: true });
  pagina = await contexto.newPage();
  pagina.on('pageerror', (e) => erros.push(e.message));
  await pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await servidor?.close();
  await rm(dir, { recursive: true, force: true });
});

describe('acessibilidade do relatório comparativo (axe-core)', () => {
  it('nenhuma violação nas tags WCAG 2.0/2.1/2.2 A e AA nem em boas práticas', async () => {
    await pagina.addScriptTag({ content: axeFonte });
    const resultado = await pagina.evaluate(async () => {
      const axe = (
        window as unknown as {
          axe: { run: (c: unknown, o: unknown) => Promise<{ violations: unknown[] }> };
        }
      ).axe;
      const r = await axe.run(document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
        },
      });
      return r.violations.map((v) => {
        const item = v as { id: string; impact: string | null; nodes: { target: unknown[] }[] };
        return { id: item.id, impacto: item.impact, nos: item.nodes.length };
      });
    });
    expect(resultado).toEqual([]);
    expect(erros).toEqual([]);
  }, 120_000);

  it('estrutura para leitor de tela: um h1, títulos sem salto e tabela com cabeçalhos', async () => {
    const estrutura = await pagina.evaluate(() => {
      const titulos = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'));
      const niveis = titulos.map((t) => Number(t.tagName.slice(1)));
      const saltos = niveis.some((n, i) => i > 0 && n - (niveis[i - 1] ?? 0) > 1);
      const tabela = document.querySelector('#tabela-itens');
      return {
        h1: document.querySelectorAll('h1').length,
        saltos,
        idioma: document.documentElement.lang,
        tabelaTemCabecalho: tabela ? tabela.querySelectorAll('th[scope="col"]').length > 0 : false,
        tabelaTemLegenda: tabela ? tabela.querySelector('caption') !== null : false,
      };
    });
    expect(estrutura.h1).toBe(1);
    expect(estrutura.saltos).toBe(false);
    expect(estrutura.idioma).toBe('pt-BR');
    expect(estrutura.tabelaTemCabecalho).toBe(true);
    expect(estrutura.tabelaTemLegenda).toBe(true);
  });

  it('teclado: controles interativos têm nome acessível e Tab alcança o filtro Status', async () => {
    // Recarrega para o percurso começar no topo do documento, independentemente de testes anteriores.
    await pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
    const interativos = pagina.locator(
      'select:visible, button:visible, input:visible, a[href]:visible',
    );
    const total = await interativos.count();
    expect(total).toBeGreaterThan(0);
    for (let i = 0; i < total; i += 1) {
      await expectPW(interativos.nth(i)).toHaveAccessibleName(/\S/);
    }

    // Percurso real por Tab a partir do início: links de navegação e o skip link vêm antes do filtro.
    const filtro = pagina.locator('#filtro-status');
    const percorridos: string[] = [];
    for (let i = 0; i < 200; i += 1) {
      await pagina.keyboard.press('Tab');
      const id = await pagina.evaluate(() => document.activeElement?.id ?? '');
      percorridos.push(id);
      if (id === 'filtro-status') break;
    }
    expect(percorridos.at(-1), 'Tab não chegou ao filtro Status').toBe('filtro-status');
    await expectPW(filtro).toBeFocused();
    await expectPW(filtro).toHaveAccessibleName('Status');
    await expectPW(filtro).toBeEnabled();
    expect(erros).toEqual([]);
  });
});

describe('acessibilidade nos estados do comparativo (M11.3)', () => {
  /** Troca o valor e dispara change, como a escolha do usuário. selectOption espera rAF, indisponível aqui. */
  const escolher = (seletor: string, valor: string) =>
    pagina.$eval(
      seletor,
      (el, v) => {
        const campo = el as HTMLSelectElement;
        campo.value = v;
        campo.dispatchEvent(new Event('change', { bubbles: true }));
      },
      valor,
    );

  /** axe nas mesmas tags da suíte principal, no estado atual da página. */
  const rodarAxe = async () => {
    if (!(await pagina.evaluate(() => 'axe' in window))) {
      await pagina.addScriptTag({ content: axeFonte });
    }
    return pagina.evaluate(async () => {
      const axe = (
        window as unknown as {
          axe: { run: (c: unknown, o: unknown) => Promise<{ violations: unknown[] }> };
        }
      ).axe;
      const r = await axe.run(document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
        },
      });
      return r.violations.map((v) => {
        const item = v as { id: string; impact: string | null; nodes: { target: unknown[] }[] };
        return { id: item.id, impacto: item.impact, nos: item.nodes.length };
      });
    });
  };

  it('axe no filtro sem resultado e com o detalhe aberto (lado com correção)', async () => {
    await pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
    // No par C→D nenhum item está resolvido: o filtro Status = Resolvido não tem resultado.
    // No par C→D os itens são persistentes, com ocorrência nas duas execuções: "Só na execução anterior" não tem resultado.
    await escolher('#filtro-status', 'persistent');
    await escolher('#filtro-presenca', 'so-base');
    expect(await pagina.textContent('#filtro-resultado')).toContain('Mostrando 0 de 4 itens.');
    expect(await rodarAxe()).toEqual([]);
    await pagina.$eval('#filtro-limpar', (el) => (el as HTMLElement).click());
    await pagina.$eval('#det-c3', (el) => {
      (el as HTMLDetailsElement).open = true;
    });
    expect(await rodarAxe()).toEqual([]);
    expect(erros).toEqual([]);
  }, 120_000);

  it('semântica no Chromium: landmarks, nomes calculados e linhas ocultas fora da árvore', async () => {
    await pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
    await expectPW(pagina.getByRole('main')).toHaveAttribute('tabindex', '-1');
    await expectPW(pagina.getByRole('navigation', { name: 'Seções do comparativo' })).toBeVisible();
    await expectPW(
      pagina.getByRole('link', {
        name: 'Ver evidência da anterior: item c3, regra content-page-language',
        exact: true,
      }),
    ).toHaveCount(1);
    await expectPW(pagina.getByRole('link', { name: /^Ver evidência/ })).toHaveCount(8);
    // Com o filtro Persistente, só os dois itens visíveis (quatro links) entram na árvore de acessibilidade.
    await escolher('#filtro-status', 'persistent');
    await expectPW(pagina.getByRole('link', { name: /^Ver evidência/ })).toHaveCount(4);
    await escolher('#filtro-status', '');
    await expectPW(pagina.getByRole('link', { name: /^Ver evidência/ })).toHaveCount(8);
  });

  it('célula de detalhes aponta, por headers, para o cabeçalho de linha do próprio item', async () => {
    await pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
    const resolvidos = await pagina.evaluate(() =>
      ['c1', 'c2', 'c3', 'c4'].map((id) => {
        const td = document.querySelector(`#tabela-itens td[headers="cab-${id}"]`);
        const th = td ? document.getElementById(td.getAttribute('headers') ?? '') : null;
        return { id, cabecalho: th?.textContent ?? null, scope: th?.getAttribute('scope') ?? null };
      }),
    );
    expect(resolvidos).toEqual([
      { id: 'c1', cabecalho: 'c1', scope: 'row' },
      { id: 'c2', cabecalho: 'c2', scope: 'row' },
      { id: 'c3', cabecalho: 'c3', scope: 'row' },
      { id: 'c4', cabecalho: 'c4', scope: 'row' },
    ]);
  });

  it('descrição calculada explica o que o filtro Ocorrência mede', async () => {
    await pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
    await expectPW(pagina.locator('#filtro-presenca')).toHaveAccessibleName('Ocorrência');
    await expectPW(pagina.locator('#filtro-presenca')).toHaveAccessibleDescription(
      /Não é a quantidade de ocorrências/,
    );
    await expectPW(pagina.locator('#filtro-periodo')).toHaveAccessibleDescription(/.+/);
  });

  it('teclado em 320 px: a região da tabela de itens é alcançada pelo Tab e rola com as setas; a página não rola na horizontal', async () => {
    const contexto = await browser.newContext({ viewport: { width: 320, height: 800 } });
    const page = await contexto.newPage();
    await page.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
    const regiao = page.locator('#tecnica .tabela-rolagem');
    expect(await regiao.getAttribute('tabindex')).toBe('0');
    expect(await regiao.getAttribute('role')).toBe('region');
    // Nome próprio da região: não repete o nome da seção (evita landmark-unique).
    expect(await regiao.getAttribute('aria-labelledby')).toBeNull();
    expect(await regiao.getAttribute('aria-label')).toBe(
      'Tabela de itens comparados, com rolagem horizontal',
    );

    let alcancada = false;
    for (let i = 0; i < 400 && !alcancada; i += 1) {
      await page.keyboard.press('Tab');
      alcancada = await page.evaluate(
        () => document.activeElement === document.querySelector('#tecnica .tabela-rolagem'),
      );
    }
    expect(alcancada).toBe(true);

    // A tabela é mais larga que a região (ela rola sozinha) e a página inteira não rola.
    expect(await regiao.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    // A coluna final ("Evidências") começa escondida pela largura da região.
    const regiaoBox = await regiao.boundingBox();
    const ultima = regiao.locator('thead th', { hasText: 'Evidências' });
    const antesBox = await ultima.boundingBox();
    if (!regiaoBox || !antesBox) throw new Error('caixa ausente');
    expect(antesBox.x + antesBox.width).toBeGreaterThan(regiaoBox.x + regiaoBox.width);
    // Com a região focada pelo Tab, a seta para a direita rola a tabela (não a página).
    const rolagemAntes = await regiao.evaluate((el) => el.scrollLeft);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(
      (antes) => document.querySelector('#tecnica .tabela-rolagem')!.scrollLeft > antes,
      rolagemAntes,
      { timeout: 5000 },
    );
    expect(await regiao.evaluate((el) => el.scrollLeft)).toBeGreaterThan(rolagemAntes);
    // Ao rolar até o fim, a coluna final cabe na região.
    await regiao.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    const depoisBox = await ultima.boundingBox();
    if (!depoisBox) throw new Error('caixa ausente');
    expect(depoisBox.x + depoisBox.width).toBeLessThanOrEqual(regiaoBox.x + regiaoBox.width + 1);
    await contexto.close();
  }, 120_000);
});
