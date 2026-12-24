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
