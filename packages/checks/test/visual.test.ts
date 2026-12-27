import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AuditRun } from '@validador/core';
import {
  reflowCheck,
  textResizeCheck,
  textSpacingCheck,
  orientationCheck,
  nontextContrastCheck,
  forcedColorsCheck,
  reducedMotionCheck,
  targetSizeCheck,
  dragAlternativeCheck,
  hoverFocusCheck,
} from '@validador/checks';
import { hasSpacing } from '../src/pointer/target-size.js';
import { contrast } from '../src/layout/nontext-contrast.js';
const checks = [
  reflowCheck,
  textResizeCheck,
  textSpacingCheck,
  orientationCheck,
  nontextContrastCheck,
  forcedColorsCheck,
  reducedMotionCheck,
  targetSizeCheck,
  dragAlternativeCheck,
  hoverFocusCheck,
];
const pages = [
  'bom.html',
  'ruim.html',
  'ambiguo.html',
  'orientacao.html',
  'hover.html',
  'vazio.html',
  'sem-texto.html',
  'arraste-herdado.html',
  'espacamento-quase-total.html',
  'csp-estilo.html',
];
/** Texto visualmente oculto: execução separada (limite de 10 URLs por execução), só reflow. */
const hiddenPages = [
  'oculto.html',
  'oculto-ruim.html',
  'oculto-parcial.html',
  'clip-estatico.html',
  'iframe-oculto.html',
  'iframe-visivel.html',
];
let server: FixtureServer;
let run: AuditRun;
let hiddenRun: AuditRun;
const artifactsDir = mkdtempSync(join(tmpdir(), 'visual-'));
beforeAll(async () => {
  server = await startFixtureServer();
  [run, hiddenRun] = await Promise.all([
    runAudit({
      urls: pages.map((p) => `${server.url}m2/visual/${p}`),
      checks,
      artifactsDir,
    }),
    runAudit({
      urls: hiddenPages.map((p) => `${server.url}m2/visual/${p}`),
      checks: [reflowCheck],
      artifactsDir,
    }),
  ]);
}, 180_000);
afterAll(async () => {
  await server.close();
  rmSync(artifactsDir, { recursive: true, force: true });
});
const result = (id: string, file: string, viewport = 'desktop') => {
  const source = hiddenPages.includes(file) ? hiddenRun : run;
  const p = source.sampledPages.find((p) => p.requestedUrl.endsWith('/' + file));
  return source.results.find(
    (r) => r.pageId === p?.pageId && r.checkId === id && r.viewportId === viewport,
  );
};
describe('M2 entrega 3: medições reais no Chromium', () => {
  it('reflow: overflow real continua reprovando e o texto visualmente oculto não vira ocorrência', () => {
    // layout-reflow é planejada só no viewport desktop (medição em 320×256).
    expect(result('layout-reflow', 'oculto-ruim.html', 'mobile')).toBeUndefined();
    const r = result('layout-reflow', 'oculto-ruim.html')!;
    expect(r.status).toBe('failed');
    const html = r.occurrences.map((o) => o.evidence.htmlSnippet ?? '').join(' ');
    expect(html).toContain('sem-quebra');
    expect(html).not.toContain('sr-only');
    expect(html).not.toContain('grade-caixa-alta');
    for (const [file, cls] of [
      ['oculto-parcial.html', 'parcial'],
      ['clip-estatico.html', 'estatico'],
    ] as const) {
      const x = result('layout-reflow', file)!;
      const snippets = x.occurrences.map((o) => o.evidence.htmlSnippet ?? '').join(' ');
      expect(snippets, file).toContain(`class="${cls}"`);
    }
    // Caso sr-only totalmente oculto preservado.
    const ok = result('layout-reflow', 'oculto.html')!;
    expect(ok.status).toBe('passed');
  });

  it('página totalmente vazia: prontidão not-ready, unidades not-verified (nunca not-applicable)', () => {
    const p = run.sampledPages.find((x) => x.requestedUrl.endsWith('/vazio.html'))!;
    expect(p.loads.map((l) => l.readiness?.status)).toEqual(['not-ready', 'not-ready']);
    const rs = run.results.filter((r) => r.pageId === p.pageId);
    expect(rs.length).toBeGreaterThan(0);
    for (const r of rs) {
      expect(r.status).toBe('not-verified');
      expect(r.reason).toMatch(/Conteúdo não pronto/);
    }
  });

  it('serializa execução válida e não perde unidades planejadas', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(() => parseAuditRun(hiddenRun)).not.toThrow();
    expect(run.results.length).toBe(run.executionPlan.units.length);
    expect(
      run.results.filter(
        (r) => r.status === 'not-verified' && r.reason.includes('Erro ao executar'),
      ),
    ).toEqual([]);
  });
  const cases: [string, string, string, string?][] = [
    ['layout-reflow', 'bom.html', 'passed'],
    ['layout-reflow', 'ruim.html', 'failed'],
    ['layout-reflow', 'ambiguo.html', 'needs-review'],
    // Texto só para leitor de tela (falso positivo confirmado na validação externa).
    ['layout-reflow', 'oculto.html', 'passed'],
    ['layout-reflow', 'oculto-ruim.html', 'failed'],
    // Recortes parciais ou sem efeito continuam medidos (revisão do PR #9).
    ['layout-reflow', 'oculto-parcial.html', 'failed'],
    ['layout-reflow', 'clip-estatico.html', 'failed'],
    ['layout-text-resize', 'bom.html', 'needs-review'],
    ['layout-text-resize', 'ruim.html', 'needs-review'],
    ['layout-text-resize', 'sem-texto.html', 'not-applicable'],
    ['layout-text-spacing', 'bom.html', 'passed'],
    ['layout-text-spacing', 'ruim.html', 'failed'],
    ['layout-text-spacing', 'ambiguo.html', 'needs-review'],
    // Um bloco em 41 com estilo do site de maior prioridade (até 5%): medição válida.
    ['layout-text-spacing', 'espacamento-quase-total.html', 'passed'],
    ['layout-orientation', 'bom.html', 'needs-review', 'mobile'],
    ['layout-orientation', 'orientacao.html', 'needs-review', 'mobile'],
    ['layout-nontext-contrast', 'bom.html', 'needs-review'],
    ['layout-nontext-contrast', 'ruim.html', 'needs-review'],
    ['layout-nontext-contrast', 'sem-texto.html', 'not-applicable'],
    ['layout-forced-colors', 'bom.html', 'needs-review'],
    ['layout-forced-colors', 'sem-texto.html', 'not-applicable'],
    ['layout-reduced-motion', 'bom.html', 'needs-review'],
    ['layout-reduced-motion', 'ambiguo.html', 'needs-review'],
    ['pointer-target-size', 'bom.html', 'needs-review'],
    ['pointer-target-size', 'ruim.html', 'needs-review'],
    ['pointer-target-size', 'sem-texto.html', 'not-applicable'],
    ['pointer-drag-alternative', 'ruim.html', 'needs-review'],
    ['pointer-drag-alternative', 'ambiguo.html', 'needs-review'],
    ['pointer-drag-alternative', 'vazio.html', 'not-verified'],
    ['pointer-hover-focus', 'hover.html', 'needs-review'],
    ['pointer-hover-focus', 'bom.html', 'not-verified'],
  ];
  it.each(cases)('%s em %s → %s', (id, file, status, viewport) => {
    expect(result(id, file, viewport)?.status, result(id, file, viewport)?.reason).toBe(status);
  });
  it('aria-disabled em caixa alta exclui alvo pequeno e campo sem contraste', () => {
    for (const id of ['pointer-target-size', 'layout-nontext-contrast']) {
      const html = result(id, 'bom.html')!
        .occurrences.map((o) => o.evidence.htmlSnippet ?? '')
        .join(' ');
      expect(html, id).not.toContain('desativado');
    }
  });
  it('aplica espaçamento de texto em página com style-src sem unsafe-inline', () => {
    const r = result('layout-text-spacing', 'csp-estilo.html')!;
    expect(r.status, r.reason).toBe('passed');
    expect(r.reason).toMatch(/aplicado em 3 de 3 bloco\(s\) de texto/);
  });
  it('planeja somente os viewports permitidos, inclusive quando o navegador falha', async () => {
    const r = await runAudit({
      urls: [server.url],
      checks: [reflowCheck, orientationCheck],
      launchBrowser: () => Promise.reject(new Error('fixture sem browser')),
    });
    expect(r.executionPlan.units.map((u) => [u.checkId, u.viewportId])).toEqual([
      ['layout-orientation', 'mobile'],
      ['layout-reflow', 'desktop'],
    ]);
    expect(r.results.every((x) => x.status === 'not-verified')).toBe(true);
    expect(
      run.results.some((r) => r.checkId === 'layout-reflow' && r.viewportId === 'mobile'),
    ).toBe(false);
  });
  it('iframe 0×0 de tag não manda a página para revisão; iframe visível manda', () => {
    const r = (file: string) =>
      hiddenRun.results.find(
        (x) =>
          x.checkId === 'layout-reflow' &&
          hiddenRun.sampledPages.find((p) => p.pageId === x.pageId)?.requestedUrl.endsWith(file),
      );
    expect(r('/iframe-oculto.html')?.status, r('/iframe-oculto.html')?.reason).toBe('passed');
    expect(r('/iframe-visivel.html')?.status, r('/iframe-visivel.html')?.reason).toBe(
      'needs-review',
    );
  });
  it('role interativo em caixa alta entra em alvo e contraste como o Chromium expoe', () => {
    const target = result('pointer-target-size', 'ruim.html')!;
    const html = target.occurrences.map((o) => o.evidence.htmlSnippet ?? '').join(' ');
    expect(html).toContain('role="BUTTON"');
    expect(html).toContain('role="LINK"');
    expect(result('layout-nontext-contrast', 'ruim.html')?.reason).toMatch(/4 controle/);
  });
  it('cursor de arrastar herdado: um candidato pelo carrossel, não um por item', () => {
    const r = result('pointer-drag-alternative', 'arraste-herdado.html')!;
    expect(r.status).toBe('needs-review');
    expect(r.occurrences.map((o) => o.evidence.selector)).toEqual([
      '#carrossel',
      '#arrastavel-caixa-alta',
      '#slider-caixa-alta',
    ]);
  });
  it('evidência registra 320×256 e distingue aproximação de zoom', () => {
    expect(result('layout-reflow', 'ruim.html')?.occurrences[0]?.evidence.reproduction).toContain(
      '320×256',
    );
    expect(result('layout-text-resize', 'bom.html')?.evidence[0]?.reproduction).toContain(
      'NÃO zoom real',
    );
  });
  it('reclassificadas como revisão humana e fora da cobertura conclusiva', () => {
    const ids = [
      'layout-nontext-contrast',
      'pointer-target-size',
      'layout-orientation',
      'pointer-hover-focus',
    ];
    for (const c of checks.filter((c) => ids.includes(c.meta.id)))
      expect(c.meta.automationLevel).toBe('human-review-required');
    const conclusive = new Set(
      run.checks
        .filter((c) => c.kind === 'assertion' && c.automationLevel === 'conclusive-capable')
        .map((c) => c.id),
    );
    for (const id of ids) expect(conclusive.has(id)).toBe(false);
  });
  it.each([
    ['layout-reflow', 'ruim.html', 'desktop', 'referência 1366×768', '320×256'],
    ['layout-text-spacing', 'ruim.html', 'desktop', 'sem a folha', 'folha de espaçamento'],
    ['layout-orientation', 'bom.html', 'mobile', 'retrato 390×844', 'paisagem 844×390'],
    ['layout-forced-colors', 'bom.html', 'desktop', 'forced-colors: none', 'forced-colors: active'],
  ])('%s em %s grava par antes/depois na mesma unidade', (id, file, viewport, a, b) => {
    const r = result(id, file, viewport);
    const base = `capturas/${r?.unitId.replace(/[^a-z0-9-]+/gi, '_')}`;
    const pair = (label: string) =>
      r?.evidence.find((e) => e.measurement?.name === `captura ${label}`);
    const before = pair('antes');
    const after = pair('depois');
    expect(before?.screenshot?.path).toBe(`${base}-antes.png`);
    expect(after?.screenshot?.path).toBe(`${base}-depois.png`);
    expect(String(before?.measurement?.value)).toContain(a);
    expect(String(after?.measurement?.value)).toContain(b);
    for (const e of [before, after])
      expect(existsSync(join(artifactsDir, e!.screenshot!.path))).toBe(true);
  });
  it('regras humanas não concluem nem contaminam cobertura', () => {
    const human = checks
      .filter((c) => c.meta.automationLevel === 'human-review-required')
      .map((c) => c.meta.id);
    for (const r of run.results.filter((r) => human.includes(r.checkId)))
      expect(['needs-review', 'not-verified', 'not-applicable']).toContain(r.status);
  });
  it('não envia formulário nem faz POST', () => {
    expect(server.requests.filter((r) => r.method !== 'GET' && r.method !== 'HEAD')).toEqual([]);
  });
});
describe('geometria e contraste', () => {
  it('círculos pequenos exigem distância de 24px', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(hasSpacing(a, [{ ...a, x: 23 }])).toBe(false);
    expect(hasSpacing(a, [{ ...a, x: 24 }])).toBe(true);
  });
  it('círculo pequeno não pode cruzar caixa de alvo grande', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(hasSpacing(a, [{ x: 16, y: 0, width: 30, height: 30 }])).toBe(false);
    expect(hasSpacing(a, [{ x: 17, y: 0, width: 30, height: 30 }])).toBe(true);
  });
  it('contraste: preto/branco 21, mesmas cores 1', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBe(21);
    expect(contrast([128, 128, 128], [128, 128, 128])).toBe(1);
  });
});
