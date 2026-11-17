import type { Browser, BrowserContext, Page } from 'playwright';
import { USER_AGENT_TOKEN } from '@validador/core';
import { spread, type LabMetrics, type LabViewport } from './contrato.js';

/** Janela após o evento load em que LCP e deslocamentos continuam sendo observados. */
export const LAB_SETTLE_MS = 3_000;

export interface LabProfile {
  viewportId: 'mobile' | 'desktop';
  viewport: { width: number; height: number };
  isMobile: boolean;
  hasTouch: boolean;
  /** Limitação de CPU (multiplicador) e de rede; null = sem limitação. */
  cpuSlowdown: number | null;
  network: { latencyMs: number; downloadKbps: number; uploadKbps: number } | null;
  description: string;
}

/** Perfis de laboratório: celular limitado (próximo do perfil móvel usual) e desktop sem limitação. */
export const LAB_PROFILES: readonly LabProfile[] = [
  {
    viewportId: 'mobile',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    cpuSlowdown: 4,
    network: { latencyMs: 150, downloadKbps: 1600, uploadKbps: 750 },
    description:
      'Celular 390 × 844, CPU limitada 4×, rede emulada (latência 150 ms, 1,6 Mbps de download, 750 kbps de upload), cache vazio.',
  },
  {
    viewportId: 'desktop',
    viewport: { width: 1366, height: 768 },
    isMobile: false,
    hasTouch: false,
    cpuSlowdown: null,
    network: null,
    description: 'Desktop 1366 × 768, sem limitação de CPU nem de rede, cache vazio.',
  },
];

interface RawPerf {
  lcp: number | null;
  lcpElement: string | null;
  shifts: { t: number; v: number; sources: string[] }[];
}

/** Instalado antes de qualquer script da página: só observa, não altera o DOM. */
function installObservers(): void {
  const describe = (node: Node | null | undefined): string | null => {
    if (!node || node.nodeType !== 1) return null;
    const parts: string[] = [];
    let el: Element | null = node as Element;
    while (el && parts.length < 6) {
      const tag = el.localName;
      if (el.id) {
        parts.unshift(`${tag}#${el.id}`);
        break;
      }
      const parent: Element | null = el.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const same = Array.from(parent.children).filter((c) => c.localName === tag);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(el) + 1})` : tag);
      el = parent;
    }
    return parts.join(' > ').slice(0, 300);
  };
  const state: RawPerf = { lcp: null, lcpElement: null, shifts: [] };
  (window as unknown as { __vaPerf: RawPerf }).__vaPerf = state;
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        element?: Element;
        url?: string;
      })[]) {
        state.lcp = e.startTime;
        state.lcpElement = describe(e.element) ?? (e.url ? `recurso ${e.url.slice(0, 200)}` : null);
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources?: { node?: Node }[];
      })[]) {
        if (e.hadRecentInput) continue;
        state.shifts.push({
          t: e.startTime,
          v: e.value,
          sources: (e.sources ?? []).map((s) => describe(s.node)).filter((x): x is string => !!x),
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    // Navegador sem suporte: as métricas ficam nulas e a execução registra o motivo.
  }
}

/**
 * CLS pela definição de janela de sessão: deslocamentos com intervalo de até 1 s entre si, em
 * janela de no máximo 5 s; o CLS é a maior soma. Devolve também as origens dessa janela.
 */
export function sessionWindowCls(shifts: readonly { t: number; v: number; sources: string[] }[]): {
  cls: number;
  sources: { selector: string; value: number }[];
} {
  let best = { value: 0, items: [] as (typeof shifts)[number][] };
  let current: (typeof shifts)[number][] = [];
  let currentValue = 0;
  for (const s of [...shifts].sort((a, b) => a.t - b.t)) {
    const first = current[0];
    const last = current[current.length - 1];
    if (first && last && (s.t - last.t > 1000 || s.t - first.t > 5000)) {
      current = [];
      currentValue = 0;
    }
    current.push(s);
    currentValue += s.v;
    if (currentValue > best.value) best = { value: currentValue, items: [...current] };
  }
  const bySource = new Map<string, number>();
  for (const s of best.items)
    for (const src of s.sources) bySource.set(src, (bySource.get(src) ?? 0) + s.v);
  return {
    cls: Number(best.value.toFixed(4)),
    sources: [...bySource]
      .map(([selector, value]) => ({ selector, value: Number(value.toFixed(4)) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10),
  };
}

async function guardedContext(browser: Browser, profile: LabProfile, origin: string, ua: string) {
  const context = await browser.newContext({
    viewport: profile.viewport,
    isMobile: profile.isMobile,
    hasTouch: profile.hasTouch,
    userAgent: ua,
    serviceWorkers: 'block',
  });
  await context.route('**/*', (route) => {
    const req = route.request();
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.abort('blockedbyclient');
    let mainFrame: boolean;
    try {
      mainFrame = req.isNavigationRequest() && req.frame().parentFrame() === null;
    } catch {
      mainFrame = req.isNavigationRequest();
    }
    if (mainFrame && new URL(req.url()).origin !== origin) return route.abort('blockedbyclient');
    return route.continue();
  });
  await context.addInitScript(installObservers);
  return context;
}

async function applyThrottling(page: Page, profile: LabProfile): Promise<void> {
  if (!profile.cpuSlowdown && !profile.network) return;
  const cdp = await page.context().newCDPSession(page);
  if (profile.cpuSlowdown)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuSlowdown });
  if (profile.network) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: profile.network.latencyMs,
      downloadThroughput: (profile.network.downloadKbps * 1024) / 8,
      uploadThroughput: (profile.network.uploadKbps * 1024) / 8,
    });
  }
}

/** Uma medição: contexto novo (cache frio), carga até load, janela fixa e leitura das métricas. */
async function measureOnce(
  browser: Browser,
  url: string,
  origin: string,
  profile: LabProfile,
  ua: string,
  timeoutMs: number,
): Promise<LabMetrics> {
  let context: BrowserContext | null = null;
  try {
    context = await guardedContext(browser, profile, origin, ua);
    const page = await context.newPage();
    await applyThrottling(page, profile);
    const response = await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
    if (response && response.status() >= 400) throw new Error(`HTTP ${response.status()}`);
    if (new URL(page.url()).origin !== origin) throw new Error('redirecionada para outra origem');
    await page.waitForTimeout(LAB_SETTLE_MS);
    const raw = await page.evaluate(() => {
      const perf = (window as unknown as { __vaPerf?: RawPerf }).__vaPerf ?? null;
      const nav = performance.getEntriesByType('navigation')[0] as
        PerformanceNavigationTiming | undefined;
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      return {
        perf,
        fcp: fcp ? fcp.startTime : null,
        ttfb: nav ? nav.responseStart : null,
        bytes: resources.reduce((n, r) => n + (r.transferSize || 0), nav?.transferSize ?? 0),
      };
    });
    const { cls, sources } = sessionWindowCls(raw.perf?.shifts ?? []);
    return {
      lcpMs: raw.perf?.lcp != null ? Math.round(raw.perf.lcp) : null,
      cls,
      fcpMs: raw.fcp != null ? Math.round(raw.fcp) : null,
      ttfbMs: raw.ttfb != null ? Math.round(raw.ttfb) : null,
      transferBytes: Math.round(raw.bytes),
      lcpElement: raw.perf?.lcpElement ?? null,
      shiftSources: sources,
    };
  } finally {
    await context?.close().catch(() => undefined);
  }
}

export interface LabOptions {
  runs: number;
  profiles?: readonly LabProfile[];
  navigationTimeoutMs?: number;
  userAgent: string;
}

/** Medições de laboratório de uma página: N execuções por perfil, mediana e variação. */
export async function measureLab(
  browser: Browser,
  url: string,
  origin: string,
  options: LabOptions,
): Promise<LabViewport[]> {
  const out: LabViewport[] = [];
  for (const profile of options.profiles ?? LAB_PROFILES) {
    const runs: LabViewport['runs'] = [];
    for (let run = 1; run <= options.runs; run += 1) {
      try {
        const metrics = await measureOnce(
          browser,
          url,
          origin,
          profile,
          `${options.userAgent} ${USER_AGENT_TOKEN}`,
          options.navigationTimeoutMs ?? 45_000,
        );
        runs.push({ run, status: 'measured', metrics });
      } catch (error) {
        runs.push({
          run,
          status: 'not-verified',
          reason: `Medição não concluída: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
        });
      }
    }
    const ok = runs.flatMap((r) => (r.status === 'measured' ? [r.metrics] : []));
    const nums = (pick: (m: LabMetrics) => number | null) => {
      const v = ok.map(pick).filter((x): x is number => x !== null);
      return v.length ? spread(v) : null;
    };
    out.push({
      viewportId: profile.viewportId,
      conditions: profile.description,
      runs,
      summary: ok.length
        ? {
            measuredRuns: ok.length,
            lcpMs: nums((m) => m.lcpMs),
            cls: spread(ok.map((m) => m.cls)),
            fcpMs: nums((m) => m.fcpMs),
            ttfbMs: nums((m) => m.ttfbMs),
            transferBytes: spread(ok.map((m) => m.transferBytes)),
          }
        : null,
      inp: {
        status: 'not-verified',
        reason:
          'INP exige interações reais de usuários; o laboratório local não interage com a página. Use os dados de campo (CrUX), quando disponíveis.',
      },
    });
  }
  return out;
}
