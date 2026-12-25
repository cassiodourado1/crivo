import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { LEITURA_INTERROMPIDA_SINAL, waitForReadiness } from '../src/engine/readiness.js';

/** Página cujo evaluate nunca volta (laço síncrono no navegador): o prazo precisa agir. */
function paginaTravada(): Page {
  return {
    evaluate: () => new Promise(() => undefined),
    waitForTimeout: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  } as unknown as Page;
}

/** Página que responde a primeira leitura e depois trava: o prazo vale para cada leitura. */
function paginaQueTravaDepois(): Page {
  const leitura = {
    textLength: 40,
    elements: 6,
    semantic: 3,
    signals: [],
    excerpt: 'Texto visível',
    fingerprint: 'abc-def-40',
  };
  let n = 0;
  return {
    evaluate: () => {
      n += 1;
      return n === 1 ? Promise.resolve(leitura) : new Promise(() => undefined);
    },
    waitForTimeout: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  } as unknown as Page;
}

describe('prazo monotônico inclui cada leitura do DOM', () => {
  it('evaluate que nunca volta: devolve o controle no orçamento, não aprovado e marcado como interrompido', async () => {
    const t0 = performance.now();
    const r = await waitForReadiness(paginaTravada(), { timeoutMs: 1_000 });
    const decorrido = performance.now() - t0;
    expect(decorrido).toBeLessThan(1_000 + 250);
    expect(r.status).toBe('not-ready');
    expect(r.interrompida).toBe(true);
    expect(r.signals).toContain(LEITURA_INTERROMPIDA_SINAL);
    expect(r.elapsedMs).toBeLessThanOrEqual(1_000 + 5);
  }, 10_000);

  it('travamento depois de uma leitura limpa: a leitura anterior não basta para aprovar', async () => {
    const r = await waitForReadiness(paginaQueTravaDepois(), { timeoutMs: 800 });
    expect(r.status).toBe('not-ready');
    expect(r.interrompida).toBe(true);
    expect(r.signals).toContain(LEITURA_INTERROMPIDA_SINAL);
    expect(r.textLength).toBe(40);
  }, 10_000);
});
