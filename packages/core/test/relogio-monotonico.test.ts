import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';
import { READINESS_INTERVAL_MS, waitForReadiness } from '../src/engine/readiness.js';

/** Página falsa que nunca fica pronta: obriga a prontidão a esgotar o prazo. */
function paginaCarregando(): Page {
  return {
    evaluate: async () => ({
      textLength: 0,
      elements: 0,
      semantic: 0,
      signals: ['carregando'],
      excerpt: '',
      fingerprint: '',
    }),
    waitForTimeout: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  } as unknown as Page;
}

describe('relógio monotônico nos intervalos', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('o prazo da prontidão não depende do relógio do sistema: recuos de Date.now não travam nem geram negativos', async () => {
    // Date.now recua a cada chamada. Com Date no prazo, o laço nunca acabaria.
    let agora = 1_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => (agora -= 60_000));
    const readiness = await waitForReadiness(paginaCarregando(), {
      timeoutMs: READINESS_INTERVAL_MS * 3,
      requireStability: true,
    });
    expect(readiness.status).toBe('not-ready');
    expect(Number.isInteger(readiness.elapsedMs)).toBe(true);
    expect(readiness.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(readiness.samples).toBeGreaterThanOrEqual(2);
  }, 20_000);
});
