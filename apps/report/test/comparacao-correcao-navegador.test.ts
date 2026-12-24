import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compararAuditorias, parseComparacao, type AuditRun } from '@validador/core';
import {
  lerRun,
  lerTexto,
  EXECUCOES,
  DADOS,
} from '../../../packages/core/test/comparacao-helpers.ts';
import { gerarRelatorioComparacao } from '../lib/comparacao/gerar.ts';
import { montarInstrucoes, validarSelecaoPar } from '../lib/comparacao/correcao.ts';
import { montarVisaoComparacao, type VisaoComparacao } from '../lib/comparacao/visao.ts';
import { serveDirectory } from '../lib/static-server.ts';

/**
 * Gate "Preparar correção com IA" no Chromium, com o par C→D (dois persistentes). Verifica que
 * nada vem pré-selecionado, que o par trocado é recusado com a mesma mensagem do TypeScript e que
 * o texto montado no navegador é igual ao de montarInstrucoes.
 */
let dir: string;
let browser: Browser;
let servidor: { url: string; close(): Promise<void> };
let pagina: Page;
let visao: VisaoComparacao;
let erros: string[];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-correcao-nav-'));
  const resultado = compararAuditorias({
    base: lerTexto(EXECUCOES.defeitoC),
    atual: lerTexto(EXECUCOES.defeitoD),
  });
  if (!resultado.ok) throw new Error('par controlado recusado');
  const comparacao = join(dir, 'comparison.json');
  await writeFile(comparacao, `${JSON.stringify(resultado.comparacao, null, 2)}\n`);
  const runs: Record<'base' | 'atual', AuditRun> = {
    base: lerRun(EXECUCOES.defeitoC),
    atual: lerRun(EXECUCOES.defeitoD),
  };
  visao = montarVisaoComparacao(
    parseComparacao(JSON.parse(JSON.stringify(resultado.comparacao))),
    runs,
    resultado.identidades,
  );
  const saida = join(dir, 'relatorio');
  await gerarRelatorioComparacao({
    comparacao,
    base: join(DADOS, EXECUCOES.defeitoC),
    atual: join(DADOS, EXECUCOES.defeitoD),
    saida,
  });
  servidor = await serveDirectory(saida);
  browser = await chromium.launch();
  pagina = await browser.newPage();
  erros = [];
  pagina.on('pageerror', (e) => erros.push(e.message));
  pagina.on('console', (m) => {
    if (m.type() === 'error') erros.push(m.text());
  });
  await pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await servidor?.close();
  await rm(dir, { recursive: true, force: true });
});

const estado = () => pagina.textContent('#correcao-estado');
/**
 * Ativa o controle pelo DOM (el.click(), o mesmo evento de um clique do usuário em rádio, caixa e
 * botão). O clique do Playwright espera quadros de animação (requestAnimationFrame), que não
 * chegam neste WSL em páginas headless; o teclado continua usando key presses reais.
 */
const ativar = (seletor: string) => pagina.$eval(seletor, (el) => (el as HTMLElement).click());
const definir = (seletor: string, marcado: boolean) =>
  pagina.$eval(
    seletor,
    (el, valor) => {
      const campo = el as HTMLInputElement;
      if (campo.checked !== valor) campo.click();
    },
    marcado,
  );

const copiarHabilitado = () => pagina.isEnabled('#correcao-copiar');
const texto = () => pagina.inputValue('#correcao-texto');

describe('Preparar correção com IA no navegador', () => {
  it('nasce sem par escolhido: o botão está desabilitado e a mensagem explica o gate', async () => {
    expect(await copiarHabilitado()).toBe(false);
    expect(await estado()).toBe(
      'Escolha a execução de referência e a execução corrigida antes de preparar as instruções.',
    );
    expect(await texto()).toBe('');
    expect(erros).toEqual([]);
  });

  it('par trocado: a mensagem é a mesma de validarSelecaoPar e nada é montado', async () => {
    await definir(`input[name="par-referencia"][value="${visao.execucoes.atual.runId}"]`, true);
    await definir(`input[name="par-corrigida"][value="${visao.execucoes.base.runId}"]`, true);
    await definir('input[name="correcao-item"][value="c3"]', true);
    const esperado = validarSelecaoPar(visao, {
      anterior: visao.execucoes.atual.runId,
      posterior: visao.execucoes.base.runId,
    });
    expect(esperado).not.toBeNull();
    expect(await estado()).toBe(esperado);
    expect(await copiarHabilitado()).toBe(false);
    expect(await texto()).toBe('');
  });

  it('par correto sem item: segue desabilitado e pede um item', async () => {
    await definir('input[name="correcao-item"][value="c3"]', false);
    await definir(`input[name="par-referencia"][value="${visao.execucoes.base.runId}"]`, true);
    await definir(`input[name="par-corrigida"][value="${visao.execucoes.atual.runId}"]`, true);
    expect(await estado()).toBe('Selecione ao menos um item novo ou persistente.');
    expect(await copiarHabilitado()).toBe(false);
  });

  it('par correto com item: habilita e o texto é igual ao de montarInstrucoes', async () => {
    await definir('input[name="correcao-item"][value="c3"]', true);
    expect(await copiarHabilitado()).toBe(true);
    const esperado = montarInstrucoes(
      visao,
      { anterior: visao.execucoes.base.runId, posterior: visao.execucoes.atual.runId },
      ['c3'],
    );
    expect(esperado.ok).toBe(true);
    if (!esperado.ok) return;
    expect(await texto()).toBe(esperado.texto);
    expect(await estado()).toBe('Instruções prontas com 1 item(ns) do par escolhido.');
  });

  it('teclado: o item pode ser marcado com a barra de espaço', async () => {
    await definir('input[name="correcao-item"][value="c3"]', false);
    await pagina.focus('input[name="correcao-item"][value="c4"]');
    await pagina.keyboard.press('Space');
    expect(await pagina.isChecked('input[name="correcao-item"][value="c4"]')).toBe(true);
    expect(await copiarHabilitado()).toBe(true);
  });

  it('o botão de copiar informa o resultado em texto, sem depender de permissão', async () => {
    await ativar('#correcao-copiar');
    // Sondagem por intervalo: a padrão depende de requestAnimationFrame, indisponível aqui.
    await pagina.waitForFunction(
      () => {
        const el = document.getElementById('correcao-estado');
        return !!el && /copiad|manual/.test(el.textContent ?? '');
      },
      undefined,
      { polling: 100, timeout: 10_000 },
    );
    expect(await estado()).toMatch(/copiad|manual/);
  });
});
