import { describe, expect, it } from 'vitest';
import { BrowserStartupFailureError } from '@validador/core';
import type { Browser } from 'playwright';
import { runDesempenho } from '../src/executar.js';

describe('inicialização do Chromium em desempenho', () => {
  it('limita a abertura da primeira página, fecha o navegador e classifica o travamento', async () => {
    let fechamentos = 0;
    const travado = {
      version: () => 'teste',
      newPage: () => new Promise(() => undefined),
      close: async () => {
        fechamentos += 1;
      },
    } as unknown as Browser;
    const inicio = Date.now();
    const erro = await runDesempenho({
      urls: ['https://exemplo.com.br/'],
      startupTimeoutMs: 50,
      launchBrowser: async () => travado,
    }).catch((e: unknown) => e);

    expect(Date.now() - inicio).toBeLessThan(3000);
    expect(erro).toBeInstanceOf(BrowserStartupFailureError);
    expect((erro as BrowserStartupFailureError).diagnosis.kind).toBe('tempo');
    expect(fechamentos).toBe(1);
  });
});

describe('navegador ausente em desempenho', () => {
  it('classifica como ausente, com instrução de instalação, sem executar medições', async () => {
    const erro = await runDesempenho({
      urls: ['https://exemplo.com.br/'],
      launchBrowser: () =>
        Promise.reject(new Error("browserType.launch: Executable doesn't exist at /cache/x")),
    }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(BrowserStartupFailureError);
    const diagnosis = (erro as BrowserStartupFailureError).diagnosis;
    expect(diagnosis.kind).toBe('ausente');
    expect(diagnosis.sugestao).toMatch(/playwright install chromium/);
  });
});
