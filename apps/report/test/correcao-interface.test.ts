import { mkdtempSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  computeAnalysis,
  computeSummary,
  groupFindings,
  parseFindingsJson,
  type AuditRun,
} from '@validador/core';
import { generateReport, type GenerateResult } from '../lib/generate.ts';
import { securityProblems } from '../lib/postprocess.ts';
import { montarPrompt, prepararPacote } from '../lib/prompt-correcao.ts';

/** Recalcula analysis, groupedFindings e summary depois de alterar os resultados. */
function revalidar(run: AuditRun): AuditRun {
  const executadas = run.executionPlan.units.filter((u) => u.executed).length;
  const grupos = groupFindings(run.results);
  return parseFindingsJson(
    JSON.stringify({
      ...run,
      analysis: computeAnalysis(run.results, run.checks),
      groupedFindings: grupos,
      summary: computeSummary(run.results, executadas, grupos.length),
    }),
  );
}

const FIXTURE = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url);
const work = mkdtempSync(join(tmpdir(), 'correcao-interface-'));

let browser: Browser;
let gerado: GenerateResult;
let html: string;
let fonte: string;
let pacote: ReturnType<typeof prepararPacote>;

async function gerarCom(fonteJson: string, nome: string): Promise<GenerateResult> {
  const findingsPath = join(work, `${nome}.json`);
  await writeFile(findingsPath, fonteJson);
  return generateReport({ findingsPath, outDir: join(work, nome), pdf: false });
}

async function abrir(context: BrowserContext, caminho: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(pathToFileURL(caminho).href, { waitUntil: 'load' });
  return page;
}

/** Texto montado pela Etapa 1 (montarPrompt) para a mesma seleção, na ordem do pacote. */
function esperadoPara(ids: string[]): string {
  const run = parseFindingsJson(fonte);
  const todos = prepararPacote(run).blocos.map((b) => b.issueId);
  const ordem = todos.filter((id) => ids.includes(id));
  const r = montarPrompt(prepararPacote(run), ordem);
  if (!r.ok) throw new Error(`montagem recusou a seleção: ${r.motivo}`);
  return r.texto;
}

beforeAll(async () => {
  fonte = await readFile(FIXTURE, 'utf8');
  pacote = prepararPacote(parseFindingsJson(fonte));
  gerado = await gerarCom(fonte, 'base');
  html = await readFile(join(work, 'base', 'index.html'), 'utf8');
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  rmSync(work, { recursive: true, force: true });
});

describe('botão e diálogo "Preparar correção com IA"', () => {
  it('mantém a política de segurança: único script é o filtros.js', () => {
    expect(securityProblems(html)).toEqual([]);
    expect(gerado.warnings).toEqual([]);
  });

  it('renderiza uma caixa por bloco do pacote, na mesma ordem', () => {
    const ids = [...html.matchAll(/name="correcao-achado" value="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(pacote.blocos.map((b) => b.issueId));
    expect(ids.length).toBeGreaterThan(1);
  });

  it('sem JavaScript: o botão fica oculto e o diálogo não aparece', async () => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await abrir(context, join(work, 'base', 'index.html'));
      expect(await page.locator('#preparar-correcao').isHidden()).toBe(true);
      expect(await page.locator('#dialogo-correcao').isHidden()).toBe(true);
      expect(await page.locator('#filtros').isHidden()).toBe(true);
    } finally {
      await context.close();
    }
  });

  it('a prévia é idêntica ao texto de montarPrompt para cada seleção', async () => {
    const context = await browser.newContext();
    try {
      const page = await abrir(context, join(work, 'base', 'index.html'));
      await page.locator('#preparar-correcao').click();
      const todos = pacote.blocos.map((b) => b.issueId);
      const primeiro = todos[0] ?? '';
      const ultimo = todos.at(-1) ?? '';
      const terceiro = todos[2] ?? '';
      const casos = [[primeiro], [ultimo], [primeiro, terceiro], todos];
      for (const ids of casos) {
        await page.locator('#dialogo-correcao [data-correcao="limpar"]').click();
        // Marca na ordem inversa: a prévia precisa seguir a ordem do relatório, não a da seleção.
        for (const id of [...ids].reverse()) {
          await page.locator(`input[value="${id}"]`).check();
        }
        expect(await page.locator('#correcao-texto').inputValue()).toBe(esperadoPara(ids));
      }
    } finally {
      await context.close();
    }
  });

  it('sem seleção: a prévia fica vazia e Copiar fica desabilitado', async () => {
    const context = await browser.newContext();
    try {
      const page = await abrir(context, join(work, 'base', 'index.html'));
      await page.locator('#preparar-correcao').click();
      expect(await page.locator('#correcao-copiar').isDisabled()).toBe(true);
      expect(await page.locator('#correcao-texto').inputValue()).toBe('');
      await page.locator('#dialogo-correcao [data-correcao="todos"]').click();
      expect(await page.locator('#correcao-copiar').isEnabled()).toBe(true);
      expect(await page.locator('#correcao-texto').inputValue()).toBe(
        esperadoPara(pacote.blocos.map((b) => b.issueId)),
      );
    } finally {
      await context.close();
    }
  });

  it('Cancelar e Esc fecham o diálogo sem alterar o relatório e devolvem o foco ao botão', async () => {
    const context = await browser.newContext();
    try {
      const page = await abrir(context, join(work, 'base', 'index.html'));
      const antes = await page.locator('#filtros').evaluate((el) => (el as HTMLElement).hidden);
      await page.locator('#preparar-correcao').click();
      await page.locator('#correcao-cancelar').click();
      expect(await page.locator('#dialogo-correcao').isHidden()).toBe(true);
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('preparar-correcao');

      await page.locator('#preparar-correcao').click();
      await page.keyboard.press('Escape');
      expect(await page.locator('#dialogo-correcao').isHidden()).toBe(true);
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('preparar-correcao');
      expect(await page.locator('#filtros').evaluate((el) => (el as HTMLElement).hidden)).toBe(
        antes,
      );
    } finally {
      await context.close();
    }
  });

  it('teclado: o diálogo abre com foco em uma caixa e Tab fica dentro dele', async () => {
    const context = await browser.newContext();
    try {
      const page = await abrir(context, join(work, 'base', 'index.html'));
      await page.locator('#preparar-correcao').focus();
      await page.keyboard.press('Enter');
      const dentro = await page.evaluate(() =>
        document.getElementById('dialogo-correcao')?.contains(document.activeElement),
      );
      expect(dentro).toBe(true);
      await page.keyboard.press('Space');
      expect(await page.locator('#correcao-copiar').isEnabled()).toBe(true);
    } finally {
      await context.close();
    }
  });

  it('falha de cópia orienta a seleção manual e não some com o texto', async () => {
    const context = await browser.newContext();
    try {
      const page = await abrir(context, join(work, 'base', 'index.html'));
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: () => Promise.reject(new Error('negado')) },
          configurable: true,
        });
      });
      await page.locator('#preparar-correcao').click();
      await page.locator('#dialogo-correcao [data-correcao="todos"]').click();
      await page.locator('#correcao-copiar').click();
      expect(await page.locator('#correcao-status').textContent()).toContain(
        'Não foi possível copiar',
      );
      expect(await page.locator('#correcao-texto').inputValue()).not.toBe('');
    } finally {
      await context.close();
    }
  });
});

describe('conteúdo do site não vira marcação nem script', () => {
  it('uma mensagem com marcação hostil aparece como texto escapado', async () => {
    const run = parseFindingsJson(fonte);
    const unidade = run.results.find((u) => u.occurrences.length > 0);
    if (!unidade || unidade.kind !== 'assertion') throw new Error('fixture sem ocorrência');
    const ocorrencia = unidade.occurrences[0];
    if (!ocorrencia) throw new Error('fixture sem ocorrência');
    ocorrencia.message = '</textarea><img src=x onerror="alert(1)"> <script>alert(2)</script>';
    // Revalida analysis, groupedFindings e summary: o contrato Zod recusa dados divergentes.
    const hostil = await gerarCom(JSON.stringify(revalidar(run)), 'hostil');
    const htmlHostil = await readFile(join(work, 'hostil', 'index.html'), 'utf8');
    expect(hostil.warnings).toEqual([]);
    expect(securityProblems(htmlHostil)).toEqual([]);
    expect(htmlHostil).not.toContain('<img src=x');
    expect(htmlHostil).not.toMatch(/<script>alert/);

    const context = await browser.newContext();
    try {
      const page = await abrir(context, join(work, 'hostil', 'index.html'));
      await page.locator('#preparar-correcao').click();
      await page.locator('#dialogo-correcao [data-correcao="todos"]').click();
      const previa = await page.locator('#correcao-texto').inputValue();
      // Texto da prévia: a Etapa 1 já redigiu o atributo; o texto restante é só texto.
      expect(previa).toContain('</textarea><img src=[valor omitido]');
      expect(previa).not.toContain('alert(1)');
      // Nenhum elemento injetado no relatório: a marcação do site não virou DOM.
      expect(await page.locator('img[src="x"]').count()).toBe(0);
      expect(await page.locator('#dialogo-correcao script').count()).toBe(0);
    } finally {
      await context.close();
    }
  });
});

describe('feedback da cópia visível mesmo com o corpo rolado', () => {
  /** Mensagem de status: deve estar no rodapé, dentro da janela e com role="status". */
  async function estadoDoStatus(page: Page) {
    return page.evaluate(() => {
      const status = document.getElementById('correcao-status');
      const rodape = document.querySelector('.correcao-rodape');
      const corpo = document.querySelector('.correcao-conteudo');
      if (!status || !rodape || !corpo) return null;
      const s = status.getBoundingClientRect();
      const r = rodape.getBoundingClientRect();
      return {
        role: status.getAttribute('role'),
        texto: status.textContent ?? '',
        noRodape: !corpo.contains(status) && rodape.contains(status),
        dentroDoRodape: s.top >= r.top - 1 && s.bottom <= r.bottom + 1,
        naJanela: s.top >= 0 && s.bottom <= window.innerHeight,
        corpoRolado: corpo.scrollTop > 0,
      };
    });
  }

  it('sucesso: a confirmação aparece no rodapé com o corpo rolado até o fim', async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    try {
      const page = await abrir(context, join(work, 'base', 'index.html'));
      await page.locator('#preparar-correcao').click();
      await page.locator('#dialogo-correcao [data-correcao="todos"]').click();
      await page.evaluate(() => {
        const corpo = document.querySelector('.correcao-conteudo');
        if (corpo) corpo.scrollTop = corpo.scrollHeight;
      });
      await page.locator('#correcao-copiar').click();
      await expect
        .poll(async () => (await estadoDoStatus(page))?.texto ?? '')
        .toContain('copiadas');
      const estado = await estadoDoStatus(page);
      expect(estado?.corpoRolado).toBe(true);
      expect(estado?.role).toBe('status');
      expect(estado?.noRodape).toBe(true);
      expect(estado?.dentroDoRodape).toBe(true);
      expect(estado?.naJanela).toBe(true);
    } finally {
      await context.close();
    }
  });

  it('falha: a mensagem de falha também aparece no rodapé com o corpo rolado', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const page = await abrir(context, join(work, 'base', 'index.html'));
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: () => Promise.reject(new Error('negado')) },
          configurable: true,
        });
      });
      await page.locator('#preparar-correcao').click();
      await page.locator('#dialogo-correcao [data-correcao="todos"]').click();
      await page.evaluate(() => {
        const corpo = document.querySelector('.correcao-conteudo');
        if (corpo) corpo.scrollTop = corpo.scrollHeight;
      });
      await page.locator('#correcao-copiar').click();
      await expect
        .poll(async () => (await estadoDoStatus(page))?.texto ?? '')
        .toContain('Não foi possível copiar');
      const estado = await estadoDoStatus(page);
      expect(estado?.corpoRolado).toBe(true);
      expect(estado?.role).toBe('status');
      expect(estado?.noRodape).toBe(true);
      expect(estado?.dentroDoRodape).toBe(true);
      expect(estado?.naJanela).toBe(true);
    } finally {
      await context.close();
    }
  });
});
