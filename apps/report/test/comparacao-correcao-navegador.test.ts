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

/**
 * Correção pelo teclado e retorno da cópia (M11.3). O clipboard é simulado (sucesso, recusa e ausência
 * da API); a verificação é de foco, seleção e texto do status, não da área de transferência real.
 */
describe('correção: teclado, retorno de cópia e feedback (M11.3)', () => {
  const focoAtivo = () => pagina.evaluate(() => document.activeElement?.id ?? '');
  const valorAtivo = () =>
    pagina.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value ?? '');
  const irAoTopo = () => pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
  const radio = (nome: string, valor: string) => `input[name="${nome}"][value="${valor}"]`;
  const selecao = () =>
    pagina.evaluate(() => {
      const t = document.getElementById('correcao-texto') as HTMLTextAreaElement;
      return { inicio: t.selectionStart, fim: t.selectionEnd, tamanho: t.value.length };
    });
  /** Simula a API de área de transferência: `comportamento` decide o resultado de writeText. */
  const simularClipboard = (comportamento: 'ok' | 'recusa' | 'ausente') =>
    pagina.evaluate((modo) => {
      if (modo === 'ausente') {
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
        return;
      }
      const escrita =
        modo === 'ok' ? () => Promise.resolve() : () => Promise.reject(new Error('negado'));
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: escrita },
        configurable: true,
      });
    }, comportamento);
  const restaurarClipboard = () =>
    pagina.evaluate(() => {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    });

  it('teclado: Espaço marca o par, as setas trocam o rádio e o item se marca com Espaço', async () => {
    await irAoTopo();
    await pagina.focus(radio('par-referencia', visao.execucoes.base.runId));
    await pagina.keyboard.press('Space');
    expect(await pagina.isChecked(radio('par-referencia', visao.execucoes.base.runId))).toBe(true);
    await pagina.keyboard.press('ArrowDown');
    expect(await valorAtivo()).toBe(visao.execucoes.atual.runId);
    expect(await pagina.isChecked(radio('par-referencia', visao.execucoes.atual.runId))).toBe(true);
    await pagina.keyboard.press('ArrowUp');
    expect(await pagina.isChecked(radio('par-referencia', visao.execucoes.base.runId))).toBe(true);
    // Par correto com a posterior pelo teclado; depois o item.
    await pagina.focus(radio('par-corrigida', visao.execucoes.atual.runId));
    await pagina.keyboard.press('Space');
    await pagina.focus('input[name="correcao-item"][value="c3"]');
    await pagina.keyboard.press('Space');
    expect(await estado()).toBe('Instruções prontas com 1 item(ns) do par escolhido.');
    expect(await copiarHabilitado()).toBe(true);
    expect(erros).toEqual([]);
  });

  it('feedback: uma escrita por mudança efetiva; evento sem mudança não reescreve o status', async () => {
    await pagina.evaluate(() => {
      const contador = window as unknown as { escritas: number };
      contador.escritas = 0;
      new MutationObserver((r) => {
        contador.escritas += r.length;
      }).observe(document.getElementById('correcao-estado') as Node, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    const escritas = async () => {
      await pagina.waitForTimeout(60);
      return pagina.evaluate(() => (window as unknown as { escritas: number }).escritas);
    };
    await pagina.evaluate(() =>
      document.getElementById('correcao')?.dispatchEvent(new Event('change', { bubbles: true })),
    );
    expect(await escritas()).toBe(0);
    await pagina.focus('input[name="correcao-item"][value="c4"]');
    await pagina.keyboard.press('Space');
    expect(await escritas()).toBe(1);
    expect(await estado()).toBe('Instruções prontas com 2 item(ns) do par escolhido.');
    await pagina.keyboard.press('Space');
    expect(await escritas()).toBe(2);
    expect(await estado()).toBe('Instruções prontas com 1 item(ns) do par escolhido.');
  });

  it('cópia bem-sucedida: o foco fica no botão e a seleção não vai para o texto', async () => {
    await simularClipboard('ok');
    await pagina.evaluate(() => {
      (document.getElementById('correcao-texto') as HTMLTextAreaElement).setSelectionRange(0, 0);
    });
    await pagina.focus('#correcao-copiar');
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(
      () => document.getElementById('correcao-estado')?.textContent === 'Instruções copiadas.',
      undefined,
      { polling: 50, timeout: 5_000 },
    );
    expect(await focoAtivo()).toBe('correcao-copiar');
    const s = await selecao();
    expect(s.inicio).toBe(s.fim);
    await restaurarClipboard();
  });

  it('cópia recusada: o foco e a seleção vão ao texto e o resultado é dito em texto', async () => {
    await simularClipboard('recusa');
    await pagina.focus('#correcao-copiar');
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(
      () =>
        /Não foi possível copiar/.test(
          document.getElementById('correcao-estado')?.textContent ?? '',
        ),
      undefined,
      { polling: 50, timeout: 5_000 },
    );
    expect(await focoAtivo()).toBe('correcao-texto');
    const s = await selecao();
    expect(s.inicio).toBe(0);
    expect(s.fim).toBe(s.tamanho);
    expect(s.tamanho).toBeGreaterThan(0);
    await restaurarClipboard();
  });

  it('sem API de área de transferência: o texto é selecionado para cópia manual', async () => {
    await simularClipboard('ausente');
    await pagina.focus('#correcao-copiar');
    await pagina.keyboard.press('Enter');
    expect(await estado()).toBe('O texto está selecionado para cópia manual.');
    expect(await focoAtivo()).toBe('correcao-texto');
    await restaurarClipboard();
    expect(erros).toEqual([]);
  });
});
