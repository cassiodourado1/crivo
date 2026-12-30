import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  abrirServidorComPrazo,
  etapaComPrazo,
  executarComPrazo,
  fecharComGraca,
  generateReport,
  gracaLimpezaMs,
  lancarComPrazo,
  PrazoRelatorioError,
  printPdf,
  printSlides,
  reservaLimpezaMs,
} from '../lib/generate.ts';
import { withLock } from '../lib/trava.ts';

/**
 * Regressões do caso 03 na finalização: launch, subprocesso (Nuxt), PDF e
 * fechamentos têm prazo efetivo; a espera pela trava é limitada pelo
 * orçamento passado a generateReport (ver trava.test.ts para a trava em si).
 * Parecer Codex 2026-12-29 (PR #104): prazo absoluto compartilhado com
 * reserva explícita de limpeza cobrindo mkdir/writeFile/leitura do HTML
 * dentro da trava, graças de página/servidor/navegador e liberação da trava
 * dividindo o restante, e servidor tardio de serveDirectory fechado.
 */

const pendente = <T>() => new Promise<T>(() => undefined);
const work = mkdtempSync(join(tmpdir(), 'caso03-relatorio-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe('prazos da finalização do relatório (caso 03)', () => {
  it('etapa pendurada rejeita no prazo; fechamento pendurado não segura', async () => {
    await expect(etapaComPrazo('etapa', 50, pendente())).rejects.toBeInstanceOf(
      PrazoRelatorioError,
    );
    const t0 = Date.now();
    await expect(fecharComGraca(() => pendente(), 50)).resolves.toBe(false);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });

  it('launch pendurado rejeita; navegador tardio é fechado e nunca usado', async () => {
    let liberar!: (b: Browser) => void;
    const fechar = vi.fn(async () => undefined);
    const abertura = new Promise<Browser>((ok) => {
      liberar = ok;
    });
    await expect(lancarComPrazo(() => abertura, 50)).rejects.toBeInstanceOf(PrazoRelatorioError);
    liberar({ close: fechar } as unknown as Browser);
    await new Promise((r) => setTimeout(r, 20));
    expect(fechar).toHaveBeenCalled();
  });

  it('subprocesso pendurado é morto no prazo (execFile do Nuxt)', async () => {
    const t0 = Date.now();
    await expect(
      executarComPrazo(
        process.execPath,
        ['-e', 'setTimeout(() => {}, 30000)'],
        { cwd: work, env: process.env, maxBuffer: 1024 * 1024 },
        200,
      ),
    ).rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(5_000);
  });

  it('PDF pendurado rejeita no prazo e fecha a página com graça', async () => {
    const fecharPagina = vi.fn(async () => undefined);
    const browser = {
      newPage: async () => ({
        goto: async () => undefined,
        evaluate: async () => undefined,
        emulateMedia: async () => undefined,
        pdf: () => pendente(),
        close: fecharPagina,
      }),
    } as unknown as Browser;
    const t0 = Date.now();
    await expect(
      printPdf(browser, 'http://127.0.0.1/', 'executivo', join(work, 'x.pdf'), 200),
    ).rejects.toBeInstanceOf(PrazoRelatorioError);
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(fecharPagina).toHaveBeenCalled();
  });

  it('carga da página dos slides pendurada rejeita no prazo', async () => {
    const browser = {
      newPage: async () => ({
        goto: () => pendente(),
        emulateMedia: async () => undefined,
        pdf: async () => undefined,
        close: async () => undefined,
      }),
    } as unknown as Browser;
    await expect(
      printSlides(browser, 'http://127.0.0.1/', join(work, 'y.pdf'), 200),
    ).rejects.toBeInstanceOf(PrazoRelatorioError);
  });

  it('generateReport com orçamento vencido falha explícito antes de gerar', async () => {
    const findings = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url)
      .pathname;
    await expect(
      generateReport({ findingsPath: findings, outDir: join(work, 'sem-prazo'), prazoMs: 0 }),
    ).rejects.toBeInstanceOf(PrazoRelatorioError);
  });

  it('reserva de limpeza é explícita e as graças dividem o restante do prazo absoluto', () => {
    expect(reservaLimpezaMs(10 * 60_000)).toBe(15_000);
    expect(reservaLimpezaMs(3_000)).toBe(750);
    expect(reservaLimpezaMs(0)).toBe(0);
    // Dois fechamentos restantes dividem o que sobra; nenhum soma graça além do prazo.
    expect(gracaLimpezaMs(1_000, 2)).toBe(500);
    expect(gracaLimpezaMs(60_000, 2)).toBe(5_000);
    expect(gracaLimpezaMs(0, 1)).toBe(0);
    expect(gracaLimpezaMs(-100, 1)).toBe(0);
  });

  it('servidor local tardio tem o fechamento registrado e nunca é usado', async () => {
    let liberar!: (s: { url: string; close(): Promise<void> }) => void;
    const fechar = vi.fn(async () => undefined);
    const abertura = new Promise<{ url: string; close(): Promise<void> }>((ok) => {
      liberar = ok;
    });
    await expect(abrirServidorComPrazo(() => abertura, 50, 50)).rejects.toBeInstanceOf(
      PrazoRelatorioError,
    );
    liberar({ url: 'http://127.0.0.1/', close: fechar });
    await new Promise((r) => setTimeout(r, 20));
    expect(fechar).toHaveBeenCalledTimes(1);
  });

  it('fechamento da página pendurado consome só a reserva dentro do prazo do PDF', async () => {
    const fecharPagina = vi.fn(() => pendente<undefined>());
    const browser = {
      newPage: async () => ({
        goto: async () => undefined,
        emulateMedia: async () => undefined,
        pdf: async () => undefined,
        close: fecharPagina,
      }),
    } as unknown as Browser;
    const t0 = Date.now();
    await printSlides(browser, 'http://127.0.0.1/', join(work, 'slides.pdf'), 400);
    // Sem reserva compartilhada, a graça fixa de 5 s estouraria o prazo de 400 ms.
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(fecharPagina).toHaveBeenCalledTimes(1);
  });

  it('liberação da trava usa a graça calculada ao liberar (fatia do prazo absoluto)', async () => {
    const graca = vi.fn(() => 50);
    await expect(
      withLock(join(work, 'trava-graca'), async () => 42, { releaseGraceMs: graca }),
    ).resolves.toBe(42);
    expect(graca).toHaveBeenCalledTimes(1);
  });

  it('generateReport ponta a ponta: writeFile pendurado dentro da trava respeita o orçamento curto', async () => {
    const findings = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url)
      .pathname;
    const appDir = join(work, 'app-e2e');
    mkdirSync(appDir, { recursive: true });
    const fecharNavegador = vi.fn(async () => undefined);
    const browser = {
      newPage: async () => {
        throw new Error('sem recorte neste teste');
      },
      close: fecharNavegador,
    } as unknown as Browser;
    let gravacoes = 0;
    const t0 = Date.now();
    await expect(
      generateReport({
        findingsPath: findings,
        outDir: join(work, 'e2e-pendurado'),
        prazoMs: 3_000,
        dependencias: {
          appDir,
          lancarNavegador: async () => browser,
          // Primeira gravação é relatorio.json dentro da trava: pendurada,
          // a finalização falha explícita no fim do orçamento de trabalho
          // (prazo absoluto menos a reserva), fecha o navegador e libera a
          // trava, em vez de pendurar até o kill externo.
          writeFile: async () => {
            gravacoes += 1;
            return pendente<undefined>();
          },
        },
      }),
    ).rejects.toThrow(/gravação dos dados da geração/);
    const decorrido = Date.now() - t0;
    expect(gravacoes).toBeGreaterThan(0);
    expect(decorrido).toBeLessThan(6_000);
    expect(fecharNavegador).toHaveBeenCalledTimes(1);
    // Trava liberada: outra aquisição no mesmo appDir não espera o prazo.
    await expect(
      withLock(join(appDir, '.gerando'), async () => 'livre', { maxWaitMs: 500 }),
    ).resolves.toBe('livre');
  });
});
