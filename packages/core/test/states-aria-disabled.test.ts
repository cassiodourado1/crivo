import { describe, expect, it } from 'vitest';
import { chromium } from 'playwright';
import { enterState } from '@validador/core';

/**
 * Fallback de clique forçado do enterState: o gatilho animado nunca fica
 * estável para o clique normal do Playwright (estoura o prazo), e o clique
 * forçado não pode acionar controle com aria-disabled, nele ou num ancestral.
 */
describe('enterState: clique forçado não aciona aria-disabled', () => {
  it.each([
    ['no próprio gatilho', '<button type="button" id="gatilho" aria-disabled="TRUE">Menu</button>'],
    [
      'num ancestral do gatilho',
      '<div aria-disabled="true"><button type="button" id="gatilho">Menu</button></div>',
    ],
  ])(
    'aria-disabled %s bloqueia o fallback',
    async (_caso, botao) => {
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await page.setContent(`<style>
        @keyframes balanco { from { transform: translateX(0); } to { transform: translateX(3px); } }
        #gatilho { width: 160px; height: 40px; animation: balanco 0.1s linear infinite alternate; }
      </style>
      <main><h1>Página de teste</h1>${botao}</main>
      <script>
        document.querySelector('#gatilho').addEventListener('click', () => {
          window.__clicado = true;
        });
      </script>`);
        await expect(
          enterState(page, 'menu-open', { selector: '#gatilho', label: 'Menu' }),
        ).rejects.toThrow();
        const clicado = await page.evaluate(
          () => (window as unknown as { __clicado?: boolean }).__clicado ?? null,
        );
        expect(clicado).toBeNull();
      } finally {
        await browser.close();
      }
    },
    60_000,
  );
});
