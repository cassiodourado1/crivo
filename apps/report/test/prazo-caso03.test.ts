import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  etapaComPrazo,
  executarComPrazo,
  fecharComGraca,
  generateReport,
  lancarComPrazo,
  PrazoRelatorioError,
  printPdf,
  printSlides,
} from '../lib/generate.ts';

/**
 * Regressões do caso 03 na finalização: launch, subprocesso (Nuxt), PDF e
 * fechamentos têm prazo efetivo; a espera pela trava é limitada pelo
 * orçamento passado a generateReport (ver trava.test.ts para a trava em si).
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
});
