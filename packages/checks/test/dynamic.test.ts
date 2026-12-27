import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AuditRun } from '@validador/core';
import {
  colorOnlyCheck,
  hostMatches,
  librasPresenceCheck,
  movingContentCheck,
  overlayDetectionCheck,
  parseRefreshDelay,
  statusMessagesCheck,
  timeLimitsCheck,
} from '@validador/checks';
import { chromium } from 'playwright';
import { colorCandidatesInPage, STATE_CLASS } from '../src/dynamic/color-only.js';
import { inventoryInPage, PAUSE_CONTROL } from '../src/dynamic/shared.js';

let server: FixtureServer;
let temporal: AuditRun;
let other: AuditRun;
const artifactsDir = mkdtempSync(join(tmpdir(), 'dinamico-'));
const url = (p: string) => `${server.url}m3/${p}`;

beforeAll(async () => {
  server = await startFixtureServer();
  [temporal, other] = await Promise.all([
    runAudit({
      urls: [
        'estatico.html',
        'movimento-ruim.html',
        'movimento-ambiguo.html',
        'tempo-ruim.html',
        'tempo-ambiguo.html',
      ].map(url),
      checks: [movingContentCheck, timeLimitsCheck],
      artifactsDir,
    }),
    runAudit({
      urls: [
        'estatico.html',
        'status-bom.html',
        'status-ruim.html',
        'status-ambiguo.html',
        'cor-ruim.html',
        'cor-ambiguo.html',
        'cor-bom.html',
        'overlay.html',
        'libras.html',
        'so-iframe.html',
      ].map(url),
      checks: [statusMessagesCheck, colorOnlyCheck, overlayDetectionCheck, librasPresenceCheck],
      artifactsDir,
    }),
  ]);
}, 300_000);

afterAll(async () => {
  await server.close();
  rmSync(artifactsDir, { recursive: true, force: true });
});

const find = (run: AuditRun, id: string, file: string, viewport = 'desktop') => {
  const p = run.sampledPages.find((s) => s.requestedUrl.endsWith('/' + file));
  return run.results.find(
    (r) => r.pageId === p?.pageId && r.checkId === id && r.viewportId === viewport,
  );
};

describe('M3: regras dinâmicas (revisão humana) e informativas brasileiras', () => {
  it('execuções válidas, sem erro de regra e sem unidades perdidas', () => {
    for (const run of [temporal, other]) {
      expect(() => parseAuditRun(run)).not.toThrow();
      expect(run.results.length).toBe(run.executionPlan.units.length);
      expect(run.results.filter((r) => r.reason.includes('Erro ao executar'))).toEqual([]);
    }
  });

  it('regras dinâmicas nunca aprovam nem reprovam e ficam fora da cobertura conclusiva', () => {
    for (const run of [temporal, other]) {
      const dynamic = run.results.filter((r) => r.checkId.startsWith('dynamic-'));
      expect(dynamic.length).toBeGreaterThan(0);
      for (const r of dynamic) expect(['needs-review', 'not-verified']).toContain(r.status);
      for (const c of run.checks.filter((c) => c.id.startsWith('dynamic-'))) {
        expect(c).toMatchObject({ kind: 'assertion', automationLevel: 'human-review-required' });
      }
      expect(run.coverage.conclusiveAutomatable.denominator).toBe(0);
    }
  });

  const cases: [() => AuditRun, string, string, string, string?][] = [
    // movimento
    [() => temporal, 'dynamic-moving-content', 'movimento-ruim.html', 'needs-review'],
    [() => temporal, 'dynamic-moving-content', 'movimento-ambiguo.html', 'needs-review'],
    [() => temporal, 'dynamic-moving-content', 'estatico.html', 'not-verified'],
    // tempo
    [() => temporal, 'dynamic-time-limits', 'tempo-ruim.html', 'needs-review'],
    [() => temporal, 'dynamic-time-limits', 'tempo-ambiguo.html', 'needs-review'],
    [() => temporal, 'dynamic-time-limits', 'estatico.html', 'not-verified'],
    // status
    [() => other, 'dynamic-status-messages', 'status-bom.html', 'needs-review'],
    [() => other, 'dynamic-status-messages', 'status-ruim.html', 'needs-review'],
    [() => other, 'dynamic-status-messages', 'status-ambiguo.html', 'not-verified'],
    [() => other, 'dynamic-status-messages', 'estatico.html', 'not-verified'],
    // cor
    [() => other, 'dynamic-color-only', 'cor-ruim.html', 'needs-review'],
    [() => other, 'dynamic-color-only', 'cor-ambiguo.html', 'needs-review'],
    [() => other, 'dynamic-color-only', 'cor-bom.html', 'not-verified'],
    // informativas
    [() => other, 'brasil-overlay-detection', 'overlay.html', 'observed'],
    [() => other, 'brasil-overlay-detection', 'estatico.html', 'not-observed'],
    [() => other, 'brasil-overlay-detection', 'so-iframe.html', 'not-verified'],
    [() => other, 'brasil-libras-presence', 'libras.html', 'observed'],
    [() => other, 'brasil-libras-presence', 'overlay.html', 'not-observed'],
    [() => other, 'brasil-libras-presence', 'so-iframe.html', 'not-verified'],
  ];
  for (const [run, id, file, status, viewport] of cases) {
    it(`${id} em ${file}: ${status}`, () => {
      const r = find(run(), id, file, viewport);
      expect(r?.status, r?.reason).toBe(status);
      if (status !== 'not-verified' || viewport) {
        expect(find(run(), id, file, 'mobile')?.status).toBe(status);
      }
    });
  }

  it('movimento: distingue carrossel, marquee, animação infinita e possível indicador de carregamento', () => {
    const causes = (file: string) =>
      new Set(find(temporal, 'dynamic-moving-content', file)?.occurrences.map((o) => o.cause));
    expect(causes('movimento-ruim.html')).toEqual(
      new Set(['auto-advancing-carousel', 'marquee', 'long-animation']),
    );
    const amb = find(temporal, 'dynamic-moving-content', 'movimento-ambiguo.html')!;
    expect(new Set(amb.occurrences.map((o) => o.cause))).toEqual(
      new Set(['auto-advancing-carousel', 'possible-loading-indicator']),
    );
    const carousel = amb.occurrences.find((o) => o.cause === 'auto-advancing-carousel')!;
    expect(carousel.message).toContain('controle de pausa encontrado: "Pausar destaques"');
    const ruim = find(temporal, 'dynamic-moving-content', 'movimento-ruim.html')!;
    expect(ruim.occurrences.find((o) => o.cause === 'auto-advancing-carousel')!.message).toContain(
      'nenhum controle de pausa reconhecido',
    );
    // Capturas no início e no fim da janela, na mesma unidade.
    const shots = ruim.evidence.flatMap((e) => (e.screenshot ? [e.screenshot.path] : []));
    expect(shots).toHaveLength(2);
    for (const s of shots) expect(existsSync(join(artifactsDir, s))).toBe(true);
  });

  it('tempo: meta refresh, contagem com duas leituras e exceção de 20 h', () => {
    const ruim = find(temporal, 'dynamic-time-limits', 'tempo-ruim.html')!;
    const refresh = ruim.occurrences.find((o) => o.cause === 'meta-refresh-delay')!;
    expect(refresh.evidence.measurement).toMatchObject({ value: 600, unit: 's' });
    const countdown = ruim.occurrences.find((o) => o.cause === 'countdown-text')!;
    const leituras = String(countdown.evidence.measurement?.value).match(/\d{2}:\d{2}/g) ?? [];
    expect(leituras).toHaveLength(2);
    const segundos = leituras.map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
    expect(segundos[0]).toBeLessThanOrEqual(300);
    expect(segundos[1]!).toBeLessThan(segundos[0]!);
    const amb = find(temporal, 'dynamic-time-limits', 'tempo-ambiguo.html')!;
    expect(amb.occurrences.map((o) => o.cause)).toEqual(['meta-refresh-over-20h']);
    expect(parseRefreshDelay('0; url=/x')).toBe(0);
    expect(parseRefreshDelay(' 30 ;url=/')).toBe(30);
    expect(parseRefreshDelay('abc')).toBeNull();
    // Fração sem zero inicial atualiza no Chromium; letra colada ao número, não.
    expect(parseRefreshDelay('.5; url=/x')).toBe(0.5);
    expect(parseRefreshDelay(' .05 ;url=/x')).toBe(0.05);
    expect(parseRefreshDelay('5seconds; url=/x')).toBeNull();
    expect(parseRefreshDelay('5e1; url=/x')).toBeNull();
    // Regressão: fração válida continua valendo, mas "5.5seconds" não pode
    // retroceder para 5; o token inteiro tem de ser o atraso.
    expect(parseRefreshDelay('5.5; url=/x')).toBe(5.5);
    expect(parseRefreshDelay('5.5seconds; url=/x')).toBeNull();
    expect(parseRefreshDelay('.5seconds; url=/x')).toBeNull();
    expect(parseRefreshDelay('.; url=/x')).toBeNull();
    // Pontos/dígitos seguintes são consumidos (algoritmo de refresh do
    // HTML): "1..5" navega no Chromium com atraso de 1 s, e o mesmo
    // vale para fração repetida. Letra depois do sufixo continua
    // barrando, como em "5seconds".
    expect(parseRefreshDelay('1..5; url=/destino')).toBe(1);
    expect(parseRefreshDelay('5.5.5; url=/x')).toBe(5.5);
    expect(parseRefreshDelay('1..5seconds; url=/x')).toBeNull();
    // Entrada longa inválida não pode custar quadrático: com a regex
    // anterior, dígitos seguidos de letra retrocediam entre os trechos
    // de dígitos e a leitura travava antes de barrar na letra.
    expect(parseRefreshDelay(`${'1'.repeat(100_000)}x`)).toBeNull();
  });

  it('status: separa mudança dentro e fora de região viva; envio bloqueado vira not-verified', () => {
    const bom = find(other, 'dynamic-status-messages', 'status-bom.html')!;
    // Único par em caixa alta (SEARCHBOX/STATUS): sem o seletor insensível
    // à caixa o campo não é digitado (not-verified, sem ocorrência) ou a
    // mudança cai fora de região viva.
    expect(bom.occurrences.map((o) => o.cause)).toEqual(['status-change-in-live-region']);
    expect(bom.occurrences[0]!.evidence.measurement?.value).toBe('3 resultados encontrados');
    expect(bom.occurrences[0]!.evidence.selector).toBe('#contagem');
    expect(bom.occurrences[0]!.evidence.htmlSnippet).toContain('role="STATUS"');
    expect(bom.occurrences[0]!.message).toContain('#q');
    const ruim = find(other, 'dynamic-status-messages', 'status-ruim.html')!;
    expect(ruim.occurrences.map((o) => o.cause)).toEqual(['status-change-outside-live-region']);
    const amb = find(other, 'dynamic-status-messages', 'status-ambiguo.html')!;
    expect(amb.reason).toMatch(/tentou enviar ou navegar/);
    // Nenhum POST chegou ao servidor: a submissão foi cancelada/bloqueada.
    expect(server.requests.filter((r) => r.method !== 'GET' && r.method !== 'HEAD')).toEqual([]);
    // Par antes/depois por campo.
    const names = bom.evidence.map((e) => e.measurement?.name);
    expect(names).toContain('captura antes (campo 1)');
    expect(names).toContain('captura depois (campo 1)');
  });

  it('cor: trecho só por cor e estado de erro sem texto', () => {
    const ruim = find(other, 'dynamic-color-only', 'cor-ruim.html')!;
    expect(ruim.occurrences.map((o) => o.cause).sort()).toEqual([
      'color-only-inline',
      'state-color-only',
    ]);
    expect(ruim.occurrences[0]!.message).toContain('vermelho');
  });

  it('informativas: registram só sinais observados, sem aprovar nem reprovar', () => {
    const o = find(other, 'brasil-overlay-detection', 'overlay.html')!;
    expect(o.occurrences[0]!.cause).toBe('signature-script:UserWay');
    expect(o.reason).toMatch(/presença não comprova acessibilidade/);
    const l = find(other, 'brasil-libras-presence', 'libras.html')!;
    expect(new Set(l.occurrences.map((x) => x.cause))).toEqual(
      new Set(['signature-script:VLibras', 'signature-element:VLibras']),
    );
    const none = find(other, 'brasil-libras-presence', 'overlay.html')!;
    expect(none.reason).toMatch(/não comprova ausência/);
    expect(hostMatches('https://cdn.userway.org/a.js', ['userway.org'])).toBe('userway.org');
    expect(hostMatches('https://userway.org.exemplo.com/a.js', ['userway.org'])).toBeNull();
    expect(hostMatches('nada', ['userway.org'])).toBeNull();
    // Informativas não geram problemas na análise.
    expect(other.analysis.issues.filter((i) => i.checkId.startsWith('brasil-'))).toEqual([]);
  });
});

describe('PAUSE_CONTROL (controle de pausa)', () => {
  it('termo como palavra inteira é controle', () => {
    for (const rotulo of [
      'Pare',
      'Pare o vídeo',
      'Parar',
      'Pausar destaques',
      'Interromper',
      'Stop',
      'Pause',
      'Pausar - destaques',
    ])
      expect(PAUSE_CONTROL.test(rotulo), rotulo).toBe(true);
  });

  it('trecho de outra palavra não é controle', () => {
    for (const rotulo of [
      'Parecer técnico',
      'Paredes',
      'Preparar',
      'nonstop',
      'sem pausa',
      'Pausadamente',
      'Stop2',
      'PréPausar',
      'Pausarβ',
      // Composto com hífen: o termo é trecho de outra palavra, não o
      // rótulo do controle.
      'Pausar-beta',
      'Stop-beta',
    ])
      expect(PAUSE_CONTROL.test(rotulo), rotulo).toBe(false);
  });
});

describe('limites e caixa alta nas regras dinâmicas', () => {
  it('aria-invalid=false não consome o limite de 2000 antes do ativo', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const inativos = Array.from({ length: 2100 }, () => '<input aria-invalid="false" />').join(
        '',
      );
      await page.setContent(
        `<main><h1>Formulário</h1>${inativos}<input id="alvo" aria-invalid="true" /></main>`,
      );
      const { candidates } = await page.evaluate(colorCandidatesInPage, STATE_CLASS.source);
      expect(candidates.map((c) => c.selector)).toContain('#alvo');
    } finally {
      await browser.close();
    }
  });

  it('animação em role=PROGRESSBAR/STATUS em caixa alta conta como carregamento', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(`<style>
        @keyframes girar { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .girando { width: 24px; height: 24px; animation: girar 1s linear infinite; }
      </style>
      <main><h1>Portal</h1>
        <div id="progresso" role="PROGRESSBAR" class="girando"></div>
        <div id="estado" role="STATUS" class="girando"></div>
      </main>`);
      const { animations } = await page.evaluate(inventoryInPage, PAUSE_CONTROL.source);
      const porSeletor = new Map(animations.map((a) => [a.selector, a.busy]));
      expect(porSeletor.get('#progresso')).toBe(true);
      expect(porSeletor.get('#estado')).toBe(true);
    } finally {
      await browser.close();
    }
  });
});
