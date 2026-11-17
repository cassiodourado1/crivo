import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import type { AuditRun } from '@validador/core';
import {
  cooccurrences,
  fieldFromResponse,
  parseDesempenho,
  profilesFor,
  runDesempenho,
  runPageSpeed,
  sessionWindowCls,
  spread,
  type DesempenhoRun,
  type FetchLike,
} from '@validador/desempenho';

/** Resposta sintética no formato da API v5 (dados de TESTE, não de um site real). */
const psiBody = (overrides: Record<string, unknown> = {}) => ({
  lighthouseResult: {
    lighthouseVersion: '12.0.0-teste',
    audits: {
      'largest-contentful-paint': { numericValue: 2100 },
      'cumulative-layout-shift': { numericValue: 0.05 },
      'total-blocking-time': { numericValue: 120 },
    },
  },
  loadingExperience: {
    metrics: {
      LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2300, category: 'AVERAGE' },
      INTERACTION_TO_NEXT_PAINT: { percentile: 180, category: 'FAST' },
      CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 12, category: 'AVERAGE' },
    },
  },
  ...overrides,
});
const fetchReturning = (
  responses: { status: number; body: unknown }[],
): FetchLike & { calls: string[] } => {
  const calls: string[] = [];
  let i = 0;
  const fn = (async (url: string) => {
    calls.push(url);
    const r = responses[Math.min(i, responses.length - 1)]!;
    i += 1;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
  }) as FetchLike & { calls: string[] };
  fn.calls = calls;
  return fn;
};

describe('métricas e estatística', () => {
  it('CLS por janela de sessão: maior soma, janelas separadas por 1 s sem deslocamento', () => {
    const r = sessionWindowCls([
      { t: 100, v: 0.05, sources: ['main#a'] },
      { t: 600, v: 0.05, sources: ['main#a'] },
      { t: 3000, v: 0.08, sources: ['div#b'] },
    ]);
    expect(r.cls).toBeCloseTo(0.1, 4);
    expect(r.sources).toEqual([{ selector: 'main#a', value: 0.1 }]);
    expect(sessionWindowCls([]).cls).toBe(0);
  });

  it('mediana, mínimo e máximo', () => {
    expect(spread([300, 100, 200])).toEqual({ min: 100, max: 300, median: 200 });
    expect(spread([1, 2, 3, 4])).toEqual({ min: 1, max: 4, median: 2.5 });
  });
});

describe('PageSpeed Insights (fetch simulado; nenhuma chamada externa)', () => {
  it('três medições com mediana e dados de campo do CrUX (CLS de campo dividido por 100)', async () => {
    const f = fetchReturning([{ status: 200, body: psiBody() }]);
    const r = await runPageSpeed('https://exemplo.com.br/', {
      strategy: 'mobile',
      runs: 3,
      fetch: f,
    });
    expect(f.calls).toHaveLength(3);
    expect(f.calls[0]).toContain('strategy=mobile');
    expect(f.calls[0]).not.toContain('key=');
    expect(r.result).toMatchObject({ status: 'measured', runs: 3, lcpMs: { median: 2100 } });
    expect(r.field).toEqual({
      status: 'observed',
      source: 'crux-via-pagespeed',
      scope: 'url',
      metrics: {
        lcp: { p75: 2300, unit: 'ms', category: 'AVERAGE' },
        inp: { p75: 180, unit: 'ms', category: 'FAST' },
        cls: { p75: 0.12, unit: 'score', category: 'AVERAGE' },
      },
    });
  });

  it('cota excedida (429): para de insistir e registra not-verified com o motivo', async () => {
    const f = fetchReturning([{ status: 429, body: { error: { message: 'Quota exceeded' } } }]);
    const r = await runPageSpeed('https://exemplo.com.br/', {
      strategy: 'desktop',
      runs: 3,
      fetch: f,
    });
    expect(f.calls).toHaveLength(1);
    expect(r.result.status).toBe('not-verified');
    expect(r.result.status === 'not-verified' && r.result.reason).toMatch(
      /HTTP 429.*cota excedida/,
    );
    expect(r.field).toBeNull();
  });

  it('sem dados de campo da URL usa os da origem; sem nenhum, explica a ausência', () => {
    const origin = fieldFromResponse({
      loadingExperience: {},
      originLoadingExperience: psiBody().loadingExperience,
    } as never);
    expect(origin).toMatchObject({ status: 'observed', scope: 'origin' });
    expect(fieldFromResponse({ loadingExperience: {} } as never)).toBeNull();
  });

  it('a chave opcional vai só na requisição', async () => {
    const f = fetchReturning([{ status: 200, body: psiBody() }]);
    await runPageSpeed('https://exemplo.com.br/', {
      strategy: 'mobile',
      runs: 1,
      apiKey: 'CHAVE-DE-TESTE',
      fetch: f,
    });
    expect(f.calls[0]).toContain('key=CHAVE-DE-TESTE');
  });
});

describe('coocorrência com acessibilidade', () => {
  it('só relaciona o mesmo elemento (mesmo id) e descreve como observação, não causa', () => {
    const pages = [
      {
        pageId: 'p1',
        url: 'https://exemplo.com.br/',
        lab: [
          {
            viewportId: 'desktop',
            conditions: 'x',
            runs: [
              {
                run: 1,
                status: 'measured' as const,
                metrics: {
                  lcpMs: 1,
                  cls: 0.2,
                  fcpMs: 1,
                  ttfbMs: 1,
                  transferBytes: 1,
                  lcpElement: 'div#outro',
                  shiftSources: [{ selector: 'main#conteudo', value: 0.2 }],
                },
              },
            ],
            summary: null,
            inp: { status: 'not-verified' as const, reason: 'x' },
          },
        ],
        pagespeed: [],
        field: { status: 'not-requested' as const, reason: 'x' },
      },
    ];
    const findings = {
      target: { origin: 'https://exemplo.com.br' },
      sampledPages: [{ pageId: 'p1', requestedUrl: 'https://exemplo.com.br/' }],
      analysis: {
        issues: [
          {
            issueId: 'i-1',
            checkId: 'keyboard-focus-visible',
            cause: 'focus-visible-none',
            pages: ['p1'],
            selector: '#conteudo > a',
          },
          {
            issueId: 'i-2',
            checkId: 'content-link-accessible-name',
            cause: 'link-empty-name',
            pages: ['p1'],
            selector: 'main > a:nth-of-type(2)',
          },
        ],
      },
    } as unknown as AuditRun;
    const obs = cooccurrences(pages, findings);
    expect(obs).toHaveLength(1);
    expect(obs[0]).toMatchObject({ issueId: 'i-1', selector: 'main#conteudo' });
    expect(obs[0]!.text).toMatch(/não indica causa/);
    expect(obs[0]!.text).not.toMatch(/WCAG/);
  });
});

describe('laboratório local na fixture', () => {
  let server: FixtureServer;
  let run: DesempenhoRun;
  let psiRun: DesempenhoRun;
  const page = (r: DesempenhoRun, file: string) => r.pages.find((p) => p.url.endsWith(file))!;

  beforeAll(async () => {
    server = await startFixtureServer();
    run = await runDesempenho({
      urls: ['estavel.html', 'deslocamento.html', 'lcp-tardio.html'].map(
        (f) => `${server.url}m5/${f}`,
      ),
      runs: 3,
      profiles: profilesFor(['desktop']),
    });
    // PSI autorizado, mas com fetch simulado; perfil celular (CPU e rede limitadas), 1 medição.
    psiRun = await runDesempenho({
      urls: [`${server.url}m5/estavel.html`],
      runs: 1,
      profiles: profilesFor(['mobile']),
      pagespeed: true,
      fetch: fetchReturning([{ status: 200, body: psiBody() }]),
    });
  }, 240_000);
  afterAll(async () => {
    await server.close();
  });

  it('contrato válido; três medições com mediana; INP e PSI explícitos como não medidos', () => {
    expect(() => parseDesempenho(run)).not.toThrow();
    for (const p of run.pages) {
      const lab = p.lab[0]!;
      expect(lab.runs).toHaveLength(3);
      expect(lab.summary?.measuredRuns).toBe(3);
      expect(lab.inp.status).toBe('not-verified');
      expect(p.pagespeed).toEqual([expect.objectContaining({ status: 'not-requested' })]);
      expect(p.field.status).toBe('not-requested');
    }
    expect(run.limitations.join(' ')).toMatch(/não são requisitos da WCAG/);
  });

  it('deslocamento injetado gera CLS alto com origem identificada; página estável não', () => {
    const estavel = page(run, 'estavel.html').lab[0]!.summary!;
    const desl = page(run, 'deslocamento.html').lab[0]!;
    expect(estavel.cls.max).toBeLessThan(0.01);
    expect(desl.summary!.cls.median).toBeGreaterThan(0.1);
    const firstRun = desl.runs.find((r) => r.status === 'measured');
    // A atribuição do Chromium pode subir para um ancestral (aqui, o body): a origem é
    // registrada como o navegador informa, sem inferir o elemento.
    const sources = firstRun?.status === 'measured' ? firstRun.metrics.shiftSources : [];
    expect(sources.length).toBeGreaterThan(0);
    expect(sources[0]!.value).toBeGreaterThan(0.1);
  });

  it('LCP tardio: mediana após a chegada do bloco principal', () => {
    const tardio = page(run, 'lcp-tardio.html').lab[0]!;
    expect(tardio.summary!.lcpMs!.median).toBeGreaterThanOrEqual(1100);
    const r = tardio.runs.find((x) => x.status === 'measured');
    expect(r?.status === 'measured' && r.metrics.lcpElement).toMatch(/#destaque/);
  });

  it('perfil celular limitado mede; PSI autorizado registra campo e laboratório do Google', () => {
    expect(() => parseDesempenho(psiRun)).not.toThrow();
    const p = psiRun.pages[0]!;
    expect(p.lab[0]).toMatchObject({ viewportId: 'mobile', summary: { measuredRuns: 1 } });
    expect(p.lab[0]!.conditions).toMatch(/CPU limitada 4×/);
    expect(p.pagespeed.map((x) => x.status)).toEqual(['measured', 'measured']);
    expect(p.field).toMatchObject({ status: 'observed', scope: 'url' });
    expect(psiRun.limitations.join(' ')).toMatch(/enviadas à API do Google/);
  });
});
