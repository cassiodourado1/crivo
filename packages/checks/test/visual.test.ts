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
];
let server: FixtureServer;
let run: AuditRun;
beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({ urls: pages.map((p) => `${server.url}m2/visual/${p}`), checks });
}, 120_000);
afterAll(async () => {
  await server.close();
});
const result = (id: string, file: string, viewport = 'desktop') => {
  const p = run.sampledPages.find((p) => p.requestedUrl.endsWith('/' + file));
  return run.results.find(
    (r) => r.pageId === p?.pageId && r.checkId === id && r.viewportId === viewport,
  );
};
describe('M2 entrega 3: medições reais no Chromium', () => {
  it('serializa execução válida e não perde unidades planejadas', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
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
    ['layout-text-resize', 'bom.html', 'needs-review'],
    ['layout-text-resize', 'ruim.html', 'needs-review'],
    ['layout-text-resize', 'vazio.html', 'not-applicable'],
    ['layout-text-spacing', 'bom.html', 'passed'],
    ['layout-text-spacing', 'ruim.html', 'failed'],
    ['layout-text-spacing', 'ambiguo.html', 'needs-review'],
    ['layout-orientation', 'bom.html', 'passed', 'mobile'],
    ['layout-orientation', 'orientacao.html', 'needs-review', 'mobile'],
    ['layout-nontext-contrast', 'ruim.html', 'needs-review'],
    ['layout-nontext-contrast', 'vazio.html', 'not-applicable'],
    ['layout-forced-colors', 'bom.html', 'needs-review'],
    ['layout-forced-colors', 'vazio.html', 'not-applicable'],
    ['layout-reduced-motion', 'bom.html', 'needs-review'],
    ['layout-reduced-motion', 'ambiguo.html', 'needs-review'],
    ['pointer-target-size', 'bom.html', 'passed'],
    ['pointer-target-size', 'ruim.html', 'needs-review'],
    ['pointer-target-size', 'vazio.html', 'not-applicable'],
    ['pointer-drag-alternative', 'ruim.html', 'needs-review'],
    ['pointer-drag-alternative', 'ambiguo.html', 'needs-review'],
    ['pointer-drag-alternative', 'vazio.html', 'not-verified'],
    ['pointer-hover-focus', 'hover.html', 'needs-review'],
    ['pointer-hover-focus', 'bom.html', 'not-verified'],
  ];
  it.each(cases)('%s em %s → %s', (id, file, status, viewport) => {
    expect(result(id, file, viewport)?.status, result(id, file, viewport)?.reason).toBe(status);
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
  it('evidência registra 320×256 e distingue aproximação de zoom', () => {
    expect(result('layout-reflow', 'ruim.html')?.occurrences[0]?.evidence.reproduction).toContain(
      '320×256',
    );
    expect(result('layout-text-resize', 'bom.html')?.evidence[0]?.reproduction).toContain(
      'NÃO zoom real',
    );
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
