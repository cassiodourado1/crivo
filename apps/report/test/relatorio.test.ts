import { mkdtempSync, rmSync } from 'node:fs';
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { AuditRunSchema, runAudit, writeAuditOutput, type AuditRun } from '@validador/core';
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
let findingsPath: string;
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
  findingsPath = findings;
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

  it('regenerar na mesma pasta troca a captura pela da execução atual', async () => {
    const issue = generated.view.issues.find((i) => i.screenshot);
    expect(issue?.screenshot).toBeTruthy();
    const src = issue!.screenshot!.src;
    const bytesA = await readFile(join(outDir, src));
    const outra = generated.view.issues.find((i) => i.screenshot && i.screenshot.src !== src);
    const bytesB = outra
      ? await readFile(join(outDir, outra.screenshot!.src))
      : Buffer.concat([bytesA, Buffer.from([0])]);
    expect(bytesB.equals(bytesA)).toBe(false);
    const montar = async (nome: string, bytes: Buffer) => {
      const dir = join(work, nome);
      await cp(join(work, 'auditoria', 'capturas'), join(dir, 'capturas'), { recursive: true });
      await copyFile(findingsPath, join(dir, 'findings.json'));
      await writeFile(join(dir, src), bytes);
      return join(dir, 'findings.json');
    };
    const destino = join(work, 'regenerado');
    await generateReport({
      findingsPath: await montar('cap-a', bytesA),
      outDir: destino,
      pdf: false,
    });
    expect((await readFile(join(destino, src))).equals(bytesA)).toBe(true);
    const segunda = await generateReport({
      findingsPath: await montar('cap-b', bytesB),
      outDir: destino,
      pdf: false,
    });
    expect(segunda.capturesCopied).toBeGreaterThan(0);
    expect((await readFile(join(destino, src))).equals(bytesB)).toBe(true);
    // Captura já no próprio destino: não copia sobre si mesma nem apaga.
    await copyFile(findingsPath, join(destino, 'findings.json'));
    await generateReport({
      findingsPath: join(destino, 'findings.json'),
      outDir: destino,
      pdf: false,
    });
    expect((await readFile(join(destino, src))).equals(bytesB)).toBe(true);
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

describe('investigação guiada no HTML: casos controlados com e sem lacunas', () => {
  // Com lacunas: o fixture (sem capturas, então o recorte de evidências não roda), com o motivo de
  // uma verificação não concluída trocado por um texto sensível. Sem lacunas: uma auditoria real de
  // uma página, com uma regra que não deixa lacunas. Nenhum dos dois depende de captura de tela.
  type Resultado = AuditRun['results'][number];
  const UNIDADE_SENSIVEL = 'axe-wcag::p5::menu-open::mobile';
  // Motivo com dado que não pode chegar ao HTML (URL com token, CPF, e-mail) e um trecho longo
  // sem espaço, que faz a tabela ficar mais larga que a região em 320 px.
  const MOTIVO_SENSIVEL =
    'Falha ao abrir https://site.exemplo.test/contato?token=abc123 com CPF 123.456.789-09 e contato ana.silva@exemplo.test ' +
    'x'.repeat(200);
  const SEGREDOS = ['abc123', '123.456.789-09', 'ana.silva@exemplo.test'];

  let original: AuditRun;
  let com: GenerateResult;
  let sem: GenerateResult;
  let navegador: Browser;
  let servidorFixture: FixtureServer;
  let servidorCom: { url: string; close(): Promise<void> };
  let servidorSem: { url: string; close(): Promise<void> };
  const pasta = join(work, 'investigacao');

  beforeAll(async () => {
    original = AuditRunSchema.parse(
      JSON.parse(
        await readFile(
          new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
          'utf8',
        ),
      ),
    );
    const comLacunas: AuditRun = {
      ...original,
      results: original.results.map((r): Resultado =>
        r.unitId === UNIDADE_SENSIVEL ? { ...r, reason: MOTIVO_SENSIVEL } : r,
      ),
    };
    await mkdir(join(pasta, 'com'), { recursive: true });
    await writeFile(join(pasta, 'com', 'findings.json'), JSON.stringify(comLacunas));
    com = await generateReport({
      findingsPath: join(pasta, 'com', 'findings.json'),
      outDir: join(pasta, 'com', 'relatorio'),
      pdf: false,
    });

    // Auditoria real de uma página com título: a regra passa e nada fica não verificado.
    servidorFixture = await startFixtureServer();
    const run = await runAudit({
      urls: [`${servidorFixture.url}m4/xss.html`],
      checks: [pageTitleCheck],
      artifactsDir: join(pasta, 'sem', 'auditoria'),
    });
    const findingsSem = await writeAuditOutput(run, join(pasta, 'sem', 'auditoria'));
    sem = await generateReport({
      findingsPath: findingsSem,
      outDir: join(pasta, 'sem', 'relatorio'),
      pdf: false,
    });

    servidorCom = await serveDirectory(join(pasta, 'com', 'relatorio'));
    servidorSem = await serveDirectory(join(pasta, 'sem', 'relatorio'));
    navegador = await chromium.launch();
  }, 300_000);

  afterAll(async () => {
    await navegador?.close();
    await servidorCom?.close();
    await servidorSem?.close();
    await servidorFixture?.close();
  });

  it('com lacunas: a seção tem caption, cabeçalhos e uma linha por lacuna, todos dentro da seção', async () => {
    const total = com.view.investigacaoGuiada.total;
    expect(total).toBeGreaterThan(1);
    const page = await navegador.newPage();
    await page.goto(servidorCom.url);
    const secao = page.locator('section.investigacao-guiada');
    expect(await secao.count()).toBe(1);
    expect(((await secao.locator('h3').textContent()) ?? '').trim()).toBe(
      `Investigação guiada das lacunas (${total})`,
    );
    const tabela = secao.locator('table');
    expect(await tabela.locator(':scope > caption').textContent()).toContain(
      'Lacunas por unidade: regra, página, estado, viewport, status, completude',
    );
    expect(await tabela.locator('thead th[scope="col"]').allTextContents()).toEqual([
      'Regra',
      'Página',
      'Estado',
      'Viewport',
      'Status e completude',
      'Motivo registrado',
      'Próximo passo',
    ]);
    expect(await tabela.locator('tbody tr').count()).toBe(total);
    expect(await tabela.locator('tbody th[scope="row"]').count()).toBe(total);

    // A linha sensível mostra o motivo publicado (saneado) e a ligação com regra, página e viewport.
    const item = com.view.investigacaoGuiada.itens.find((i) => i.unitId === UNIDADE_SENSIVEL)!;
    const linha = tabela.locator('tbody tr', { hasText: 'Falha ao abrir' });
    expect(await linha.count()).toBe(1);
    expect(((await linha.locator('th').textContent()) ?? '').trim()).toBe(
      `${item.ruleTitle} (${item.checkId})`,
    );
    const celulas = linha.locator('td');
    expect((await celulas.nth(0).textContent()) ?? '').toContain(item.pageId);
    expect(((await celulas.nth(1).textContent()) ?? '').trim()).toBe(item.state);
    expect(((await celulas.nth(2).textContent()) ?? '').trim()).toBe(item.viewport);
    expect(((await celulas.nth(4).textContent()) ?? '').trim()).toBe(item.motivoPublico);
    await page.close();
  });

  it('com lacunas: nenhum landmark repete o nome acessível na árvore do Chromium (landmark-unique)', async () => {
    const page = await navegador.newPage();
    await page.goto(servidorCom.url);
    // Árvore de acessibilidade real: os nomes são os calculados pelo navegador, não os atributos.
    const arvore = await page.locator('body').ariaSnapshot();
    const marcos = [
      ...arvore.matchAll(/^\s*- (region|navigation|form|complementary) "([^"]*)"/gm),
    ].map((m) => `${m[1]}: ${m[2]}`);
    expect(marcos.filter((nome, i) => marcos.indexOf(nome) !== i)).toEqual([]);
    const total = com.view.investigacaoGuiada.total;
    expect(marcos).toContain(`region: Investigação guiada das lacunas (${total})`);
    expect(marcos.some((m) => m.startsWith('region: Tabela de lacunas por unidade'))).toBe(true);
    await page.close();
  });

  it('com lacunas: nenhum dado sensível do motivo chega ao HTML, e o sentido do motivo permanece', async () => {
    const publicado = await readFile(com.html, 'utf8');
    for (const segredo of SEGREDOS) expect(publicado, segredo).not.toContain(segredo);
    // O motivo continua legível: o início da frase e o caminho da página ficam.
    expect(publicado).toContain('Falha ao abrir');
    expect(publicado).toContain('/contato');
    // O original segue no findings.json (não foi alterado pela publicação).
    const findings = JSON.parse(
      await readFile(join(pasta, 'com', 'findings.json'), 'utf8'),
    ) as AuditRun;
    expect(findings.results.find((r) => r.unitId === UNIDADE_SENSIVEL)?.reason).toBe(
      MOTIVO_SENSIVEL,
    );
  });

  it('cobertura e contagens vêm da execução, não da lista: o caso com lacunas mantém os números do fixture', () => {
    const c = original.coverage.conclusiveAutomatable;
    expect(com.view.investigacaoGuiada.total).toBeGreaterThan(1);
    expect(com.view.coverage.numerator).toBe(c.numerator);
    expect(com.view.coverage.denominator).toBe(c.denominator);
    expect(com.view.coverage.notVerified).toBe(c.notVerifiedUnits);
  });

  it('sem lacunas: a seção não aparece no HTML', async () => {
    expect(sem.view.investigacaoGuiada).toEqual({ total: 0, itens: [] });
    const page = await navegador.newPage();
    await page.goto(servidorSem.url);
    expect(await page.locator('.investigacao-guiada').count()).toBe(0);
    expect(await page.getByRole('heading', { name: /Investigação guiada/ }).count()).toBe(0);
    await page.close();
    expect(await readFile(sem.html, 'utf8')).not.toContain('Investigação guiada');
  });

  it('teclado em 320 px: a região da tabela é alcançada pelo Tab e rola com as setas; a página não rola na horizontal', async () => {
    const page = await navegador.newPage({ viewport: { width: 320, height: 800 } });
    await page.goto(servidorCom.url);
    const regiao = page.locator('section.investigacao-guiada .tabela-rolagem');
    expect(await regiao.getAttribute('tabindex')).toBe('0');
    expect(await regiao.getAttribute('role')).toBe('region');
    // Nome próprio da região: não repete o nome da seção (evita landmark-unique).
    expect(await regiao.getAttribute('aria-labelledby')).toBeNull();
    expect(await regiao.getAttribute('aria-label')).toBe(
      'Tabela de lacunas por unidade, com rolagem horizontal',
    );

    let alcancada = false;
    for (let i = 0; i < 400 && !alcancada; i += 1) {
      await page.keyboard.press('Tab');
      alcancada = await page.evaluate(
        () => document.activeElement?.classList.contains('tabela-rolagem') ?? false,
      );
    }
    expect(alcancada).toBe(true);

    // A tabela é mais larga que a região (ela rola sozinha) e a página inteira não rola.
    expect(await regiao.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    // A coluna final ("Próximo passo") começa escondida pela largura da região.
    const regiaoBox = await regiao.boundingBox();
    const ultima = regiao.locator('thead th', { hasText: 'Próximo passo' });
    const antesBox = await ultima.boundingBox();
    if (!regiaoBox || !antesBox) throw new Error('caixa ausente');
    expect(antesBox.x + antesBox.width).toBeGreaterThan(regiaoBox.x + regiaoBox.width);
    // Com a região focada pelo Tab, a seta para a direita rola a tabela (não a página).
    const rolagemAntes = await regiao.evaluate((el) => el.scrollLeft);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(
      (antes) =>
        document.querySelector('section.investigacao-guiada .tabela-rolagem')!.scrollLeft > antes,
      rolagemAntes,
      { timeout: 5000 },
    );
    expect(await regiao.evaluate((el) => el.scrollLeft)).toBeGreaterThan(rolagemAntes);
    // Ao rolar até o fim, a coluna final cabe na região.
    await regiao.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    const depoisBox = await ultima.boundingBox();
    if (!depoisBox) throw new Error('caixa ausente');
    expect(depoisBox.x + depoisBox.width).toBeLessThanOrEqual(regiaoBox.x + regiaoBox.width + 1);
    await page.close();
  });
});
