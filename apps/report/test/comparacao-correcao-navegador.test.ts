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
import { parOpostoPorQuery } from '../../../packages/core/test/comparacao-helpers.ts';
import { gravarPar } from './comparacao-par.ts';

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
    expect(await estado()).toBe('Selecione ao menos um item elegível para correção.');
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

  it('item indeterminado com ocorrência confirmada: selecionável e texto igual ao de montarInstrucoes', async () => {
    const indeterminado = visao.itens.find(
      (i) =>
        i.status === 'not-comparable' &&
        i.atual?.ocorrencias.some((o) => o.classificacao === 'confirmada'),
    );
    if (!indeterminado) throw new Error('fixture sem item indeterminado confirmado');
    await definir('input[name="correcao-item"][value="c3"]', false);
    await definir(`input[name="correcao-item"][value="${indeterminado.id}"]`, true);
    expect(await copiarHabilitado()).toBe(true);
    const esperado = montarInstrucoes(
      visao,
      { anterior: visao.execucoes.base.runId, posterior: visao.execucoes.atual.runId },
      [indeterminado.id],
    );
    expect(esperado.ok).toBe(true);
    if (!esperado.ok) return;
    expect(await texto()).toBe(esperado.texto);
    expect(await texto()).toContain('evolução deste item é indeterminada');
    await definir(`input[name="correcao-item"][value="${indeterminado.id}"]`, false);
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
  const irAoTopo = () => pagina.goto(`${servidor.url}index.html`, { waitUntil: 'load' });
  const radio = (nome: string, valor: string) => `input[name="${nome}"][value="${valor}"]`;
  /** Identidade do elemento focado: grupo e valor para rádio e caixa; id para os demais. */
  const descreverFoco = () =>
    pagina.evaluate(() => {
      const el = document.activeElement as HTMLInputElement | null;
      if (!el) return '';
      if (el.tagName === 'INPUT' && (el.type === 'radio' || el.type === 'checkbox')) {
        return `${el.type}|${el.name}|${el.value}`;
      }
      return `${el.tagName.toLowerCase()}|${el.id}`;
    });
  /** Estado do gate: par marcado, itens marcados, texto montado, mensagem e habilitação do botão. */
  const estadoDoGate = () =>
    pagina.evaluate(() => ({
      par: Array.from(document.querySelectorAll('input[name^="par-"]:checked')).map(
        (c) => `${(c as HTMLInputElement).name}=${(c as HTMLInputElement).value}`,
      ),
      itens: Array.from(document.querySelectorAll('input[name="correcao-item"]:checked')).map(
        (c) => (c as HTMLInputElement).value,
      ),
      texto: (document.getElementById('correcao-texto') as HTMLTextAreaElement).value,
      estado: document.getElementById('correcao-estado')?.textContent ?? '',
      copiar: !(document.getElementById('correcao-copiar') as HTMLButtonElement).disabled,
    }));
  const selecao = () =>
    pagina.evaluate(() => {
      const t = document.getElementById('correcao-texto') as HTMLTextAreaElement;
      return { inicio: t.selectionStart, fim: t.selectionEnd, tamanho: t.value.length };
    });
  /**
   * Simula a API de área de transferência: `comportamento` decide o resultado de writeText. Cada
   * chamada fica registrada em window.copiados, com o argumento recebido.
   */
  const simularClipboard = (comportamento: 'ok' | 'recusa' | 'ausente') =>
    pagina.evaluate((modo) => {
      const w = window as unknown as { copiados: string[] };
      w.copiados = [];
      if (modo === 'ausente') {
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
        return;
      }
      const escrita = (recebido: string) => {
        w.copiados.push(recebido);
        return modo === 'ok' ? Promise.resolve() : Promise.reject(new Error('negado'));
      };
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: escrita },
        configurable: true,
      });
    }, comportamento);
  const copiados = () =>
    pagina.evaluate(() => (window as unknown as { copiados: string[] }).copiados);
  /** Texto que o gate deveria copiar para a seleção atual, calculado pelo núcleo (montarInstrucoes). */
  const textoEsperado = async (): Promise<string> => {
    const marcados = await pagina.$$eval('input[name="correcao-item"]:checked', (cs) =>
      cs.map((c) => (c as HTMLInputElement).value),
    );
    const esperado = montarInstrucoes(
      visao,
      { anterior: visao.execucoes.base.runId, posterior: visao.execucoes.atual.runId },
      marcados,
    );
    if (!esperado.ok) throw new Error(`seleção sem texto: ${esperado.motivo}`);
    return esperado.texto;
  };
  const restaurarClipboard = () =>
    pagina.evaluate(() => {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    });

  it('teclado: Tab percorre par de referência, par corrigido, item e texto até Copiar; setas e Espaço decidem', async () => {
    await irAoTopo();
    // Entrada pelo último resumo da tabela: o próximo Tab cai no primeiro controle de correção.
    await pagina.evaluate(() => {
      const resumos = Array.from(document.querySelectorAll('#tabela-itens details > summary'));
      (resumos[resumos.length - 1] as HTMLElement | undefined)?.focus();
    });
    const tab = async () => {
      await pagina.keyboard.press('Tab');
      return descreverFoco();
    };
    const base = visao.execucoes.base.runId;
    const atual = visao.execucoes.atual.runId;
    // Todos os itens, na ordem do Tab. Só o primeiro é marcado (os testes seguintes contam com isso).
    const itens = await pagina.$$eval('input[name="correcao-item"]', (cs) =>
      cs.map((c) => (c as HTMLInputElement).value),
    );
    expect(itens.length).toBeGreaterThanOrEqual(2);
    expect(await tab()).toBe(`radio|par-referencia|${base}`);
    await pagina.keyboard.press('Space');
    expect(await pagina.isChecked(radio('par-referencia', base))).toBe(true);
    // Sair do grupo leva ao primeiro rádio do par corrigido (nenhum marcado ainda).
    expect(await tab()).toBe(`radio|par-corrigida|${base}`);
    await pagina.keyboard.press('ArrowDown');
    expect(await descreverFoco()).toBe(`radio|par-corrigida|${atual}`);
    expect(await pagina.isChecked(radio('par-corrigida', atual))).toBe(true);
    await pagina.keyboard.press('Space');
    expect(await pagina.isChecked(radio('par-corrigida', atual))).toBe(true);
    for (const [indice, item] of itens.entries()) {
      expect(await tab()).toBe(`checkbox|correcao-item|${item}`);
      if (indice === 0) await pagina.keyboard.press('Space');
    }
    expect(await pagina.isChecked(`input[name="correcao-item"][value="${itens[0]}"]`)).toBe(true);
    expect(await estado()).toBe('Instruções prontas com 1 item(ns) do par escolhido.');
    expect(await tab()).toBe('textarea|correcao-texto');
    expect(await tab()).toBe('button|correcao-copiar');
    expect(await copiarHabilitado()).toBe(true);
    expect(await texto()).toBe(await textoEsperado());
    expect(erros).toEqual([]);
  });

  it('filtrar e limpar pelo teclado preservam par, item, texto montado e gate', async () => {
    const antes = await estadoDoGate();
    expect(antes.copiar).toBe(true);
    expect(antes.itens).toHaveLength(1);
    await pagina.focus('#filtro-status');
    await pagina.keyboard.press('ArrowDown');
    expect(await pagina.inputValue('#filtro-status')).not.toBe('');
    expect(await descreverFoco()).toBe('select|filtro-status');
    expect(await estadoDoGate()).toEqual(antes);
    await pagina.focus('#filtro-limpar');
    await pagina.keyboard.press('Enter');
    expect(await pagina.inputValue('#filtro-status')).toBe('');
    expect(await descreverFoco()).toBe('button|filtro-limpar');
    expect(await estadoDoGate()).toEqual(antes);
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
    // O argumento de writeText é o texto montado, idêntico ao do núcleo.
    const enviados = await copiados();
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toBe(await texto());
    expect(enviados[0]).toBe(await textoEsperado());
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
    const enviados = await copiados();
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toBe(await texto());
    await restaurarClipboard();
  });

  it('sem API de área de transferência: o texto é selecionado para cópia manual', async () => {
    await simularClipboard('ausente');
    await pagina.focus('#correcao-copiar');
    await pagina.keyboard.press('Enter');
    expect(await estado()).toBe('O texto está selecionado para cópia manual.');
    expect(await focoAtivo()).toBe('correcao-texto');
    // Sem API, nada é enviado; a seleção cobre o texto inteiro para a cópia manual.
    expect(await copiados()).toEqual([]);
    const s = await selecao();
    expect(s.inicio).toBe(0);
    expect(s.fim).toBe(s.tamanho);
    expect(s.tamanho).toBeGreaterThan(0);
    await restaurarClipboard();
    expect(erros).toEqual([]);
  });
});

/**
 * Cópia com variantes (M11.3): o par tem itens elegíveis só na variante 2. O texto copiado é o do
 * núcleo para o item escolhido e não traz nada da variante 1.
 */
describe('correção com variantes no navegador (M11.3)', () => {
  let pv: Page;
  let srvV: { url: string; close(): Promise<void> };
  let dv: string;
  let visaoV: VisaoComparacao;
  const errosV: string[] = [];

  beforeAll(async () => {
    dv = await mkdtemp(join(tmpdir(), 'crivo-correcao-variantes-'));
    const { base, atual } = parOpostoPorQuery('?pagina=2');
    const e = await gravarPar(dv, base, atual);
    const r = compararAuditorias({ base: JSON.stringify(base), atual: JSON.stringify(atual) });
    if (!r.ok) throw new Error('par de variantes recusado');
    visaoV = montarVisaoComparacao(r.comparacao, { base, atual }, r.identidades);
    const saida = join(dv, 'relatorio');
    await gerarRelatorioComparacao({
      comparacao: e.comparacao,
      base: e.base,
      atual: e.atual,
      saida,
    });
    srvV = await serveDirectory(saida);
    pv = await browser.newPage();
    pv.on('pageerror', (er) => errosV.push(er.message));
  }, 120_000);

  afterAll(async () => {
    await pv?.close();
    await srvV?.close();
    await rm(dv, { recursive: true, force: true });
  });

  it('item da variante 2 copiado: o argumento de writeText é o texto do núcleo, sem a variante 1', async () => {
    await pv.goto(`${srvV.url}index.html`, { waitUntil: 'load' });
    await pv.evaluate(() => {
      const w = window as unknown as { copiados: string[] };
      w.copiados = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: (recebido: string) => {
            w.copiados.push(recebido);
            return Promise.resolve();
          },
        },
        configurable: true,
      });
    });
    const base = visaoV.execucoes.base.runId;
    const atual = visaoV.execucoes.atual.runId;
    await pv.$eval(`input[name="par-referencia"][value="${base}"]`, (el) =>
      (el as HTMLElement).click(),
    );
    await pv.$eval(`input[name="par-corrigida"][value="${atual}"]`, (el) =>
      (el as HTMLElement).click(),
    );
    await pv.$eval('input[name="correcao-item"][value="c5"]', (el) => (el as HTMLElement).click());
    expect(await pv.isEnabled('#correcao-copiar')).toBe(true);
    await pv.$eval('#correcao-copiar', (el) => (el as HTMLElement).click());
    await pv.waitForFunction(
      () => document.getElementById('correcao-estado')?.textContent === 'Instruções copiadas.',
      undefined,
      { polling: 50, timeout: 5_000 },
    );
    const enviados = await pv.evaluate(
      () => (window as unknown as { copiados: string[] }).copiados,
    );
    const esperado = montarInstrucoes(visaoV, { anterior: base, posterior: atual }, ['c5']);
    expect(esperado.ok).toBe(true);
    if (!esperado.ok) return;
    expect(enviados).toEqual([esperado.texto]);
    expect(await pv.inputValue('#correcao-texto')).toBe(esperado.texto);
    expect(esperado.texto).toContain('~variante-2');
    expect(esperado.texto).not.toContain('~variante-1');
    expect(errosV).toEqual([]);
  });
});
