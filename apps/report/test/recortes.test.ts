import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cropEvidence, type CropIssue } from '../lib/generate.ts';

/** Evidência elegível a recorte, nas dimensões da fixture da issue #101 (captura 320×256). */
function issue(id: string, src: string): CropIssue {
  return {
    id,
    screenshot: {
      src,
      width: 320,
      height: 256,
      highlight: { x: 16, y: 122.875, width: 288, height: 20 },
      crop: null,
      alt: 'captura',
      caption: 'captura',
      pageShort: '/m2/visual/ruim.html',
      condition: 'desktop',
      ocorrenciaId: `ocorrencia-${id}`,
    },
  };
}

interface ScreenshotCall {
  path?: string;
  clip?: { x: number; y: number; width: number; height: number };
  timeout?: number;
}

/**
 * Navegador falso: cada página nova consome o próximo comportamento da fila
 * ('falha' lança timeout no screenshot, número = demora em ms antes de gravar).
 */
function fakeBrowser(behaviors: ('falha' | number)[], aoScreenshot?: () => void) {
  const pages: { closed: boolean; screenshots: ScreenshotCall[] }[] = [];
  let next = 0;
  const browser = {
    async newPage() {
      const behavior = behaviors[next++] ?? 0;
      const page = {
        closed: false,
        screenshots: [] as ScreenshotCall[],
        async setViewportSize() {
          return undefined;
        },
        async setContent() {
          return undefined;
        },
        async screenshot(call: ScreenshotCall) {
          page.screenshots.push(call);
          aoScreenshot?.();
          if (behavior === 'falha') {
            // Mensagem bruta com caminho absoluto: não pode sobrar no aviso.
            // Screenshot é pedido em buffer (sem path): captura vencida não grava.
            const error = new Error(
              'page.screenshot: Timeout 30000ms exceeded. path=/home/alguem/segredo/recorte.png',
            );
            error.name = 'TimeoutError';
            throw error;
          }
          if (behavior > 0) await new Promise((resolve) => setTimeout(resolve, behavior));
          return Buffer.from('recorte');
        },
        async close() {
          page.closed = true;
        },
      };
      pages.push(page);
      return page;
    },
  };
  return { browser: browser as unknown as Browser, pages };
}

describe('recortes de evidência (issue #101)', () => {
  let work: string;
  let sourceDir: string;
  let outDir: string;

  beforeEach(async () => {
    work = mkdtempSync(join(tmpdir(), 'recortes-'));
    sourceDir = join(work, 'auditoria');
    outDir = join(work, 'relatorio');
    await mkdir(join(sourceDir, 'capturas'), { recursive: true });
    await mkdir(join(outDir, 'capturas'), { recursive: true });
    await writeFile(join(sourceDir, 'capturas/original-1.png'), 'original-1');
    await writeFile(join(sourceDir, 'capturas/original-2.png'), 'original-2');
  });

  afterEach(() => {
    rmSync(work, { recursive: true, force: true });
  });

  it('timeout no primeiro recorte não derruba os próximos nem perde a captura original', async () => {
    const issues = [
      issue('i-1', 'capturas/original-1.png'),
      issue('i-2', 'capturas/original-2.png'),
    ];
    // Recorte de uma geração anterior na mesma pasta: não pode sobrar apontando para i-1.
    await writeFile(join(outDir, 'capturas/recorte-i-1.png'), 'antigo');
    const { browser, pages } = fakeBrowser(['falha', 0]);

    const warnings = await cropEvidence(issues, sourceDir, outDir, browser, {
      serveDirectory: async () => ({ url: 'http://127.0.0.1:1/', close: async () => undefined }),
    });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('i-1');
    expect(warnings[0]).toContain('screenshot');
    expect(warnings[0]).toContain('timeout');
    expect(warnings[0]).not.toContain('segredo');
    expect(warnings[0]).not.toContain('/home/');
    expect(warnings[0]).toContain('captura original preservada');
    // Primeiro recorte: sem crop, sem arquivo parcial/antigo, original intacta.
    expect(issues[0]!.screenshot?.crop).toBeNull();
    expect(existsSync(join(outDir, 'capturas/recorte-i-1.png'))).toBe(false);
    expect(await readFile(join(sourceDir, 'capturas/original-1.png'), 'utf8')).toBe('original-1');
    // Próximo recorte: gerado numa página nova, crop só depois da gravação.
    expect(issues[1]!.screenshot?.crop).toEqual({
      src: 'capturas/recorte-i-2.png',
      width: 320,
      height: 256,
      x: 0,
      y: 0,
    });
    expect(await readFile(join(outDir, 'capturas/recorte-i-2.png'), 'utf8')).toBe('recorte');
    expect(pages).toHaveLength(2);
    expect(pages[0]!.closed).toBe(true);
    expect(pages[1]!.closed).toBe(true);
    // Timeout explícito e limitado ao orçamento (nunca acima dos 30s por recorte).
    expect(pages[0]!.screenshots[0]!.timeout).toBeGreaterThan(0);
    expect(pages[0]!.screenshots[0]!.timeout).toBeLessThanOrEqual(30_000);
    expect(pages[1]!.screenshots[0]!.clip).toEqual({ x: 0, y: 0, width: 320, height: 256 });
    expect(pages[1]!.screenshots[0]!.path).toBeUndefined();
  });

  it('orçamento total esgotado pula os recortes restantes com aviso, sem travar', async () => {
    const issues = [
      issue('i-1', 'capturas/original-1.png'),
      issue('i-2', 'capturas/original-2.png'),
    ];
    // Relógio determinístico: o primeiro screenshot consome 80ms do orçamento de 50ms.
    let agora = 0;
    const { browser, pages } = fakeBrowser([0, 0], () => {
      agora += 80;
    });

    const warnings = await cropEvidence(issues, sourceDir, outDir, browser, {
      timeoutMs: 1_000,
      budgetMs: 50,
      now: () => agora,
      serveDirectory: async () => ({ url: 'http://127.0.0.1:1/', close: async () => undefined }),
    });

    // Screenshot consumiu o orçamento: a gravação nem começa vencida.
    expect(issues[0]!.screenshot?.crop).toBeNull();
    expect(issues[1]!.screenshot?.crop).toBeNull();
    expect(pages).toHaveLength(1);
    expect(pages[0]!.screenshots).toHaveLength(1);
    // Timeout do screenshot limitado ao saldo do orçamento, não ao teto por recorte.
    expect(pages[0]!.screenshots[0]!.timeout).toBe(50);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('i-1');
    expect(warnings[0]).toContain('gravar recorte');
    expect(warnings[0]).toContain('orçamento de tempo esgotado');
    expect(warnings[1]).toContain('orçamento de tempo dos recortes esgotado');
    expect(warnings[1]).toContain('i-2');
  });

  it('orçamento esgotando na escrita do temporário não renomeia para o destino final', async () => {
    const issues = [issue('i-1', 'capturas/original-1.png')];
    let agora = 0;
    const { browser } = fakeBrowser([0]);

    const warnings = await cropEvidence(issues, sourceDir, outDir, browser, {
      timeoutMs: 1_000,
      budgetMs: 50,
      now: () => agora,
      serveDirectory: async () => ({ url: 'http://127.0.0.1:1/', close: async () => undefined }),
      writeFile: async (path, data) => {
        await writeFile(path, data);
        agora += 80;
      },
    });

    expect(issues[0]!.screenshot?.crop).toBeNull();
    expect(existsSync(join(outDir, 'capturas/recorte-i-1.png'))).toBe(false);
    expect(existsSync(join(outDir, 'capturas/recorte-i-1.png.tmp'))).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('gravar recorte');
    expect(warnings[0]).toContain('orçamento de tempo esgotado');
  });

  it('falha ao abrir o servidor de capturas vira aviso e preserva a captura original', async () => {
    const issues = [issue('i-1', 'capturas/original-1.png')];
    const { browser, pages } = fakeBrowser([0]);

    const warnings = await cropEvidence(issues, sourceDir, outDir, browser, {
      serveDirectory: async () => {
        throw new Error('listen EACCES /home/alguem/segredo');
      },
    });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('servidor de capturas');
    expect(warnings[0]).not.toContain('segredo');
    expect(issues[0]!.screenshot?.crop).toBeNull();
    expect(pages).toHaveLength(0);
  });

  it('falha ao fechar o servidor de capturas não derruba o recorte já gerado', async () => {
    const issues = [issue('i-1', 'capturas/original-1.png')];
    const { browser } = fakeBrowser([0]);

    const warnings = await cropEvidence(issues, sourceDir, outDir, browser, {
      serveDirectory: async () => ({
        url: 'http://127.0.0.1:1/',
        close: async () => {
          throw new Error('close falhou em /home/alguem/segredo');
        },
      }),
    });

    expect(issues[0]!.screenshot?.crop).not.toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('servidor de capturas dos recortes não fechou');
    expect(warnings[0]).not.toContain('segredo');
  });

  it('sem evidência elegível, não abre página nem gera aviso', async () => {
    const semDestaque = issue('i-1', 'capturas/original-1.png');
    semDestaque.screenshot!.highlight = null;
    const { browser, pages } = fakeBrowser([]);

    const warnings = await cropEvidence([semDestaque], sourceDir, outDir, browser);

    expect(warnings).toEqual([]);
    expect(pages).toHaveLength(0);
    expect(semDestaque.screenshot?.crop).toBeNull();
  });
});
