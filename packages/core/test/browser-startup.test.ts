import { describe, expect, it } from 'vitest';
import type { Browser } from 'playwright';
import {
  BrowserStartupTimeoutError,
  diagnoseBrowserStartupError,
  startBrowserWithDeadline,
} from '../src/browser/startup.js';

/** Mensagens reais observadas nas reproduções (Playwright 1.65.1), exceto onde indicado. */
const REAL = {
  // macOS, Chromium ausente (reproduzido com PLAYWRIGHT_BROWSERS_PATH vazio).
  ausenteMac:
    "browserType.launch: Executable doesn't exist at /pasta/vazia/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell\n╔═══",
  // executablePath inexistente (reproduzido com chromium.launch direto).
  ausenteExecutavel:
    "browserType.launch: Failed to launch chromium because executable doesn't exist at /nao/existe/chromium",
  // Linux em contêiner com raiz somente leitura (reproduzido em docker run --read-only).
  somenteLeitura:
    "browserType.launch: EROFS: read-only file system, mkdtemp '/tmp/playwright-artifacts-MBSIW1'",
  // macOS em sandbox com a restrição que bloqueia o Mach (registrada em docs/estado.md, não reproduzida aqui).
  machBloqueado: 'MachPortRendezvousServer: Permission denied',
};

describe('diagnoseBrowserStartupError', () => {
  it('Chromium ausente: reconhece a instalação ausente, nos dois formatos do Playwright', () => {
    expect(diagnoseBrowserStartupError(new Error(REAL.ausenteMac))).toMatchObject({
      kind: 'ausente',
      motivo: 'o Chromium do Playwright não está instalado neste ambiente.',
    });
    expect(diagnoseBrowserStartupError(new Error(REAL.ausenteExecutavel)).kind).toBe('ausente');
    expect(diagnoseBrowserStartupError(new Error(REAL.ausenteMac)).sugestao).toMatch(
      /playwright install chromium/,
    );
  });

  it('ambiente restrito com raiz somente leitura: sem permissão de gravação, sugere tmpfs', () => {
    const d = diagnoseBrowserStartupError(new Error(REAL.somenteLeitura));
    expect(d.kind).toBe('sem-permissao');
    expect(d.motivo).toMatch(/somente leitura/);
    expect(d.sugestao).toMatch(/tmpfs/);
  });

  it('sistema que bloqueia o Chromium: diz que o bloqueio é do ambiente, sem sugerir desativar proteções', () => {
    const d = diagnoseBrowserStartupError(new Error(REAL.machBloqueado));
    expect(d.kind).toBe('bloqueado');
    expect(d.sugestao).toMatch(/não desativa as proteções do Chromium/);
    expect(d.sugestao).not.toMatch(/no-sandbox|--disable/);
  });

  it('bibliotecas do sistema ausentes (Linux): sugere --with-deps', () => {
    // Texto do Playwright para dependências ausentes em Linux; não reproduzido nesta máquina.
    const msg =
      'browserType.launch: Host system is missing dependencies to run browsers.\nMissing libraries:\n  libnss3.so';
    const d = diagnoseBrowserStartupError(new Error(msg));
    expect(d.kind).toBe('dependencias');
    expect(d.sugestao).toMatch(/--with-deps/);
    expect(
      diagnoseBrowserStartupError(new Error('error while loading shared libraries: libnss3.so'))
        .kind,
    ).toBe('dependencias');
  });

  it('permissão negada genérica: classifica como sem-permissao', () => {
    expect(
      diagnoseBrowserStartupError(new Error("EACCES: permission denied, open '/x'")).kind,
    ).toBe('sem-permissao');
  });

  it('tempo esgotado: classifica pelo tipo do erro', () => {
    const d = diagnoseBrowserStartupError(new BrowserStartupTimeoutError(60_000));
    expect(d).toMatchObject({ kind: 'tempo', motivo: 'o navegador não respondeu em 60 s.' });
  });

  it('causa não reconhecida: mantém a primeira linha da mensagem, sem inventar causa', () => {
    const d = diagnoseBrowserStartupError(new Error('algo novo\ndetalhes longos'));
    expect(d).toMatchObject({ kind: 'desconhecido', motivo: 'algo novo' });
    expect(d.sugestao).toMatch(/não foi reconhecida/);
  });
});

/** Navegador falso: `newContext` nunca responde (o caso travado visto no macOS em sandbox). */
function browserQueTrava(closed: { count: number }): Browser {
  return {
    version: () => '1.0',
    newContext: () => new Promise(() => undefined),
    close: async () => {
      closed.count += 1;
    },
  } as unknown as Browser;
}

describe('startBrowserWithDeadline', () => {
  it('retorna o valor quando a inicialização termina no prazo', async () => {
    await expect(startBrowserWithDeadline(1000, async () => 42)).resolves.toBe(42);
  });

  it('sequência travada: rejeita com erro de tempo no prazo e fecha o navegador já aberto', async () => {
    const closed = { count: 0 };
    const t0 = Date.now();
    const error = await startBrowserWithDeadline(150, async (track) => {
      const browser = browserQueTrava(closed);
      track(browser);
      await browser.newContext(); // trava para sempre
      return 'nunca';
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BrowserStartupTimeoutError);
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(closed.count).toBe(1);
  });

  it('falha depois de o navegador existir: fecha o navegador e repassa o erro original', async () => {
    const closed = { count: 0 };
    const boom = new Error('falha depois do lançamento');
    await expect(
      startBrowserWithDeadline(1000, async (track) => {
        track(browserQueTrava(closed));
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(closed.count).toBe(1);
  });

  it('navegador que aparece depois do prazo é fechado assim que chega', async () => {
    const closed = { count: 0 };
    let release: (() => void) | undefined;
    const late = new Promise<void>((resolve) => {
      release = resolve;
    });
    const result = await startBrowserWithDeadline(50, async (track) => {
      await late;
      track(browserQueTrava(closed));
      return 'tarde';
    }).catch((e: unknown) => e);
    expect(result).toBeInstanceOf(BrowserStartupTimeoutError);
    release?.();
    await new Promise((r) => setTimeout(r, 50));
    expect(closed.count).toBe(1);
  });
});
