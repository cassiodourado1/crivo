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
import { profilesFor, runDesempenho, writeDesempenho } from '@validador/desempenho';
import { generateReport, type GenerateResult } from '../lib/generate.ts';
import { REPORT_CSP, securityProblems } from '../lib/postprocess.ts';
import { serveDirectory } from '../lib/static-server.ts';

let fixture: FixtureServer;
let report: { url: string; close(): Promise<void> };
let browser: Browser;
let generated: GenerateResult;
let semDesempenho: GenerateResult;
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
  const perf = await runDesempenho({
    urls: [`${fixture.url}m4/xss.html`, `${fixture.url}m2/visual/ruim.html`],
    runs: 1,
    profiles: profilesFor(['desktop']),
  });
  const perfFile = await writeDesempenho(perf, join(work, 'desempenho'));
  semDesempenho = await generateReport({
    findingsPath: findings,
    outDir: join(work, 'sem-desempenho'),
    pdf: false,
  });
  generated = await generateReport({
    findingsPath: findings,
    outDir,
    pdfTecnico: true,
    desempenhoPath: perfFile,
  });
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
  it('seção de desempenho independente: aparece no HTML e não altera cobertura, barreiras nem plano', () => {
    expect(generated.view.desempenho?.paginas).toHaveLength(2);
    expect(html).toContain('id="desempenho"');
    expect(html).toContain('Core Web Vitals não são requisitos da WCAG');
    expect(generated.view.coverage).toEqual(semDesempenho.view.coverage);
    expect(generated.view.barriers).toEqual(semDesempenho.view.barriers);
    expect(generated.view.verificacaoManual).toEqual(semDesempenho.view.verificacaoManual);
    expect(semDesempenho.view.desempenho).toBeNull();
  });

  it('gera HTML, PDF executivo e PDF técnico separado, a partir do findings.json validado', async () => {
    expect(generated.view.totals.issues).toBeGreaterThan(0);
    expect(generated.capturesCopied).toBeGreaterThan(0);
    expect(generated.pdf).toMatch(/relatorio-executivo\.pdf$/);
    expect(generated.pdfTecnico).toMatch(/relatorio-tecnico\.pdf$/);
    const pages = (raw: string) => (raw.match(/\/Type\s*\/Page\b/g) ?? []).length;
    const exec = (await readFile(generated.pdf!)).toString('latin1');
    const tech = (await readFile(generated.pdfTecnico!)).toString('latin1');
    for (const raw of [exec, tech]) {
      expect(raw.startsWith('%PDF-')).toBe(true);
      expect(raw).toContain('/StructTreeRoot'); // PDF com marcação (tagged)
      expect(raw).toContain('/Outlines'); // sumário a partir dos títulos
    }
    expect(pages(exec)).toBeLessThan(pages(tech));
    // Nenhum link para o servidor temporário usado na impressão.
    // (links de páginas do site auditado são legítimos; links de captura viram caminho em texto).
    for (const raw of [exec, tech]) expect(raw).not.toMatch(/\/URI\s*\([^)]*\/capturas\//);
  });

  it('PDF executivo: omite o anexo por elemento e diz onde ele está; o HTML continua completo', async () => {
    const page = await browser.newPage();
    await page.goto(report.url);
    const cartoes = generated.view.issues.reduce((n, i) => n + i.ocorrencias.length, 0);
    expect(await page.locator('article.ocorrencia').count()).toBe(cartoes);
    await page.evaluate(() => (document.documentElement.dataset.pdf = 'executivo'));
    await page.emulateMedia({ media: 'print' });
    expect(await page.locator('#detalhes').isVisible()).toBe(false);
    expect(await page.locator('.metodologia-completa').isVisible()).toBe(false);
    for (const sel of ['#resumo', '#barreiras', '.limites', '.anexo']) {
      expect(await page.locator(sel).first().isVisible(), sel).toBe(true);
    }
    expect(await page.locator('.anexo').textContent()).toMatch(
      /Anexo completo: os \d+ itens .*relatorio-tecnico\.pdf/s,
    );
    await page.close();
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
    const total = await page.locator('article.ocorrencia').count();
    expect(await page.locator('#filtro-status').textContent()).toContain(`${total} de ${total}`);
    const alta = generated.view.filters.priority.find((p) => p.value === 'alta')!.count;
    await page.selectOption('#f-prioridade', 'alta');
    expect(await page.locator('article.ocorrencia:visible').count()).toBe(alta);
    expect(await page.locator('#filtro-status').textContent()).toBe(
      `Mostrando ${alta} de ${total} ocorrências.`,
    );
    // Busca por texto e critério WCAG (Lote 3.3): mesmo critério que a contagem do filtro.
    await page.click('button[type=reset]');
    const criterio = generated.view.filters.criterio[0]!;
    await page.selectOption('#f-criterio', criterio.value);
    expect(await page.locator('article.ocorrencia:visible').count()).toBe(criterio.count);
    await page.click('button[type=reset]');
    await page.fill('#f-busca', 'onerror');
    expect(await page.locator('article.ocorrencia:visible').count()).toBeGreaterThan(0);
    expect(await page.locator('article.ocorrencia:visible').count()).toBeLessThan(total);
    await page.fill('#f-busca', '');
    // M9.2: evidências recolhidas por padrão, um details por cartão.
    expect(await page.locator('article.ocorrencia details.ocorrencia-evidencias').count()).toBe(
      total,
    );
    expect(await page.locator('article.ocorrencia details[open]').count()).toBe(0);
    // Expandir e recolher tudo (Lote 3.3).
    await page.click('button[data-acao=expandir]');
    expect(await page.locator('article.ocorrencia details[open]').count()).toBe(total);
    await page.click('button[data-acao=recolher]');
    expect(await page.locator('article.ocorrencia details[open]').count()).toBe(0);
    // M9.2: imprimir abre as evidências recolhidas e restaura depois.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    expect(await page.locator('article.ocorrencia details[open]').count()).toBe(total);
    expect(
      await page.locator('article.ocorrencia details.ocorrencia-evidencias').first().textContent(),
    ).toContain('Como reproduzir');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    expect(await page.locator('article.ocorrencia details[open]').count()).toBe(0);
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
        if (el.localName === 'summary' && el.closest('article.ocorrencia')) return 'summary-item';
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

  it('Lote 4: filtros na URL recriam o filtro; celular mostra 4 âncoras sem rolagem horizontal em 320 px', async () => {
    const alta = generated.view.filters.priority.find((p) => p.value === 'alta')!.count;
    const page = await browser.newPage();
    await page.goto(`${report.url}#detalhes?prioridade=alta`);
    expect(await page.locator('article.ocorrencia:visible').count()).toBe(alta);
    expect(await page.locator('#f-prioridade').inputValue()).toBe('alta');
    await page.selectOption('#f-tipo', 'falha');
    expect(await page.evaluate(() => location.hash)).toBe('#detalhes?prioridade=alta&tipo=falha');
    await page.close();

    const movel = await browser.newPage({ viewport: { width: 320, height: 800 } });
    await movel.goto(report.url);
    expect(
      await movel.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    expect(await movel.locator('.barra nav > ul > li:visible > a').count()).toBe(4);
    expect(await movel.locator('.barra nav details summary').isVisible()).toBe(true);
    await movel.close();

    const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await desktop.goto(report.url);
    const extras = (generated.view.desempenho ? 1 : 0) + (generated.view.diagnostico ? 1 : 0);
    expect(await desktop.locator('.barra nav > ul > li:visible > a').count()).toBe(4 + extras);
    await desktop.close();
  });

  it('investigação guiada: a seção aparece só com lacunas, com tabela legível (caption e cabeçalhos)', () => {
    const { total } = generated.view.investigacaoGuiada;
    expect(html.includes('class="investigacao-guiada"')).toBe(total > 0);
    if (total > 0) {
      expect(html).toContain(`Investigação guiada das lacunas (${total})`);
      expect(html).toContain('<th scope="col">Próximo passo</th>');
      expect(html).toContain('<th scope="row">');
    }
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
