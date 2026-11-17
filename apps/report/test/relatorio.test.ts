import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { runAudit, writeAuditOutput, type AuditRun } from '@validador/core';
import {
  axeWcagCheck,
  formAccessibleNameCheck,
  imageAlternativeCheck,
  linkAccessibleNameCheck,
  pageTitleCheck,
  productionChecks,
  reflowCheck,
} from '@validador/checks';
import { generateReport, type GenerateResult } from '../lib/generate.ts';
import { REPORT_CSP, securityProblems } from '../lib/postprocess.ts';
import { serveDirectory } from '../lib/static-server.ts';

let fixture: FixtureServer;
let report: { url: string; close(): Promise<void> };
let browser: Browser;
let generated: GenerateResult;
let html: string;
let selfAudit: AuditRun;
const work = mkdtempSync(join(tmpdir(), 'relatorio-'));
const outDir = join(work, 'relatorio');

beforeAll(async () => {
  fixture = await startFixtureServer();
  const run = await runAudit({
    urls: [`${fixture.url}m4/xss.html`, `${fixture.url}m2/visual/ruim.html`],
    checks: [
      axeWcagCheck,
      pageTitleCheck,
      linkAccessibleNameCheck,
      imageAlternativeCheck,
      formAccessibleNameCheck,
      reflowCheck,
    ],
    artifactsDir: join(work, 'auditoria'),
  });
  const findings = await writeAuditOutput(run, join(work, 'auditoria'));
  generated = await generateReport({ findingsPath: findings, outDir });
  html = await readFile(generated.html, 'utf8');
  report = await serveDirectory(outDir);
  browser = await chromium.launch();
  // Auditoria do próprio relatório com o catálogo de produção (estado loaded, 2 viewports).
  selfAudit = await runAudit({ urls: [report.url], checks: productionChecks });
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await report?.close();
  await fixture?.close();
  rmSync(work, { recursive: true, force: true });
});

describe('relatório M4: geração, segurança e acessibilidade', () => {
  it('gera HTML e PDF a partir do findings.json validado, com capturas referenciadas', async () => {
    expect(generated.view.totals.issues).toBeGreaterThan(0);
    expect(generated.capturesCopied).toBeGreaterThan(0);
    const pdf = await readFile(generated.pdf!);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const raw = pdf.toString('latin1');
    expect(raw).toContain('/StructTreeRoot'); // PDF com marcação (tagged)
    expect(raw).toContain('/Outlines'); // sumário a partir dos títulos
  });

  it('dados hostis do site aparecem só como texto: sem script, evento ou URL javascript: ativos', () => {
    expect(securityProblems(html)).toEqual([]);
    expect(html).toContain(`content="${REPORT_CSP}"`);
    expect(html).not.toMatch(/<script>alert/i);
    expect(html).not.toMatch(/<img[^>]*onerror/i);
    expect(html).not.toMatch(/href="javascript:/i);
    // Os mesmos dados estão presentes, escapados, como evidência legível.
    expect(html).toContain('&lt;script&gt;alert(');
    expect(html).toContain('onerror=alert(');
    expect(html).not.toMatch(/v-html/);
  });

  it('no navegador: nenhum diálogo, erro de script nem violação de CSP', async () => {
    const page = await browser.newPage();
    const dialogs: string[] = [];
    const errors: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(report.url);
    const violations = await page.evaluate(
      () =>
        new Promise<number>((ok) => {
          let n = 0;
          document.addEventListener('securitypolicyviolation', () => (n += 1));
          setTimeout(() => ok(n), 500);
        }),
    );
    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
    expect(violations).toBe(0);
    // Sem JavaScript do Nuxt; o filtro é o único script e foi carregado.
    expect(await page.locator('#filtros').isVisible()).toBe(true);
    await page.close();
  });

  it('filtros: contadores consistentes e itens filtrados removidos da árvore de acessibilidade', async () => {
    const page = await browser.newPage();
    await page.goto(report.url);
    const total = await page.locator('article.problema').count();
    expect(await page.locator('#filtro-status').textContent()).toContain(`${total} de ${total}`);
    const alta = generated.view.filters.priority.find((p) => p.value === 'alta')!.count;
    await page.selectOption('#f-prioridade', 'alta');
    expect(await page.locator('article.problema:visible').count()).toBe(alta);
    expect(await page.locator('#filtro-status').textContent()).toBe(
      `Mostrando ${alta} de ${total} problemas.`,
    );
    await page.click('button[type=reset]');
    await page.waitForFunction(
      (t) => document.getElementById('filtro-status')?.textContent?.includes(`${t} de ${t}`),
      total,
    );
    await page.close();
  });

  it('teclado: link de salto leva ao conteúdo; filtros e detalhes alcançáveis e operáveis', async () => {
    const page = await browser.newPage();
    await page.goto(report.url);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe(
      'Pular para o conteúdo',
    );
    expect(await page.locator('a.pular').isVisible()).toBe(true);
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => location.hash)).toBe('#conteudo');
    const reached = new Set<string>();
    for (let i = 0; i < 160; i += 1) {
      await page.keyboard.press('Tab');
      const id = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return '';
        // summary dentro de um item dos detalhes técnicos (não o "Dados da captura").
        if (el.localName === 'summary' && el.closest('article.problema')) return 'summary-item';
        return `${el.localName}${el.id ? `#${el.id}` : ''}`;
      });
      reached.add(id);
      if (id === 'summary-item') break;
    }
    expect(reached).toContain('select#f-prioridade');
    expect(reached).toContain('select#f-familia');
    expect(reached).toContain('summary-item');
    // Enter no summary abre os dados técnicos.
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement?.closest('details')?.open)).toBe(true);
    await page.close();
  });

  it('auditoria do próprio relatório: nenhuma reprovação no catálogo de produção', () => {
    const failed = selfAudit.results.filter((r) => r.status === 'failed');
    expect(
      failed.map(
        (r) => `${r.checkId}/${r.viewportId}: ${r.occurrences.map((o) => o.cause).join(', ')}`,
      ),
    ).toEqual([]);
    // Reflow em 320 px sem rolagem horizontal (dados longos do site quebram linha). A regra
    // fica em revisão quando há mais de 300 blocos de texto (limite de amostragem da regra).
    const reflow = selfAudit.results.find((r) => r.checkId === 'layout-reflow')!;
    expect(reflow.reason).toMatch(/^Documento 320×/);
    const loads = selfAudit.sampledPages[0]!.loads;
    expect(loads.map((l) => l.readiness?.status)).toEqual(['ready', 'ready']);
  });
});
