import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import {
  DEFAULT_BROWSER_STARTUP_TIMEOUT_MS,
  resolveTargets,
  startBrowserWithDiagnosis,
  TOOL_NAME,
  TOOL_VERSION,
  type AuditRun,
} from '@validador/core';
import {
  DESEMPENHO_SCHEMA_VERSION,
  DesempenhoRunSchema,
  type DesempenhoPage,
  type DesempenhoRun,
  type FieldData,
  type Observation,
  type PageSpeedResult,
} from './contrato.js';
import { LAB_PROFILES, LAB_SETTLE_MS, measureLab, type LabProfile } from './laboratorio.js';
import { runPageSpeed, type FetchLike } from './pagespeed.js';

export const DESEMPENHO_FILE = 'desempenho.json';
export const MAX_DESEMPENHO_PAGES = 5;

export interface DesempenhoOptions {
  urls: readonly string[];
  /** Medições por perfil (1 a 5; padrão 3, com mediana). */
  runs?: number;
  /** Autoriza o envio das URLs ao PageSpeed Insights (Google). Padrão: não. */
  pagespeed?: boolean;
  pagespeedApiKey?: string | undefined;
  /** findings.json da mesma origem, para observações de coocorrência (opcional). */
  findings?: AuditRun;
  profiles?: readonly LabProfile[];
  fetch?: FetchLike;
  launchBrowser?: () => Promise<Browser>;
  /** Prazo para o Chromium iniciar, abrir uma página e responder (padrão: 60 s). */
  startupTimeoutMs?: number;
}

export const BASE_LIMITATIONS = [
  'Módulo opcional de desempenho: não altera os resultados, a cobertura nem os achados de acessibilidade. Core Web Vitals não são requisitos da WCAG.',
  `Laboratório local: Chromium do Playwright, contexto novo e cache vazio por medição, carga até o evento load e observação por mais ${LAB_SETTLE_MS / 1000} s. LCP e deslocamentos posteriores à janela não são observados. Resultados variam com a máquina e a rede: compare medições do mesmo ambiente.`,
  'A limitação de CPU e de rede no perfil celular é uma emulação do Chromium, não um aparelho real.',
  'INP não é medido em laboratório (exige interações reais); só aparece nos dados de campo (CrUX), quando existirem.',
  'Mesmas proteções da auditoria: só GET/HEAD, sem login, sem envio de formulários e navegação restrita à origem.',
  'Observações de relação com acessibilidade são coocorrências do mesmo elemento (mesmo id nas duas evidências), nunca causalidade presumida.',
];

/** Coocorrências: o mesmo elemento (mesmo id) na evidência de desempenho e num problema de acessibilidade. */
export function cooccurrences(pages: readonly DesempenhoPage[], findings: AuditRun): Observation[] {
  const idOf = (selector: string) => [...selector.matchAll(/#([A-Za-z][\w-]*)/g)].map((m) => m[1]);
  const pageByUrl = new Map(findings.sampledPages.map((p) => [p.requestedUrl, p.pageId]));
  const out: Observation[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    const auditPageId = pageByUrl.get(page.url);
    if (!auditPageId) continue;
    const perfElements: { selector: string; what: string }[] = [];
    for (const vp of page.lab) {
      for (const r of vp.runs) {
        if (r.status !== 'measured') continue;
        for (const s of r.metrics.shiftSources)
          perfElements.push({
            selector: s.selector,
            what: 'origem de deslocamento de layout (CLS)',
          });
        if (r.metrics.lcpElement)
          perfElements.push({ selector: r.metrics.lcpElement, what: 'elemento do LCP' });
      }
    }
    for (const issue of findings.analysis.issues) {
      if (!issue.pages.includes(auditPageId) || !issue.selector) continue;
      const issueIds = new Set(idOf(issue.selector));
      for (const el of perfElements) {
        const shared = idOf(el.selector).find((id) => id && issueIds.has(id));
        if (!shared) continue;
        const key = `${page.pageId}|${issue.issueId}|${el.what}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          kind: 'coocorrencia',
          pageId: page.pageId,
          selector: el.selector,
          issueId: issue.issueId,
          text: `O elemento #${shared}, ${el.what}, também aparece no problema de acessibilidade ${issue.issueId} (${issue.checkId}, ${issue.cause}). Coocorrência registrada como observação: não indica causa.`,
        });
      }
    }
  }
  return out;
}

export async function runDesempenho(options: DesempenhoOptions): Promise<DesempenhoRun> {
  const runs = Math.min(5, Math.max(1, options.runs ?? 3));
  const resolved = resolveTargets(options.urls, MAX_DESEMPENHO_PAGES);
  const started = await startBrowserWithDiagnosis(
    options.startupTimeoutMs ?? DEFAULT_BROWSER_STARTUP_TIMEOUT_MS,
    async (track) => {
      const browser = await (
        options.launchBrowser ?? (() => chromium.launch({ headless: true }))
      )();
      track(browser);
      const browserVersion = browser.version();
      const page = await browser.newPage();
      try {
        const userAgent = await page.evaluate(() => navigator.userAgent);
        return { browser, browserVersion, userAgent };
      } finally {
        await page.close();
      }
    },
  );
  const { browser, browserVersion, userAgent: ua } = started;
  const limitations = [...BASE_LIMITATIONS];
  const pages: DesempenhoPage[] = [];
  try {
    for (const target of resolved.pages) {
      const lab = await measureLab(browser, target.url, resolved.origin, {
        runs,
        userAgent: ua,
        ...(options.profiles ? { profiles: options.profiles } : {}),
      });
      let pagespeed: PageSpeedResult[];
      let field: FieldData;
      if (!options.pagespeed) {
        const reason =
          'PageSpeed Insights não autorizado nesta execução (opção --pagespeed): a URL não foi enviada ao Google.';
        pagespeed = [{ status: 'not-requested', reason }];
        field = {
          status: 'not-requested',
          reason: 'Dados de campo (CrUX) vêm do PageSpeed Insights, que não foi autorizado.',
        };
      } else {
        pagespeed = [];
        let found: FieldData | null = null;
        let lastReason = 'Dados de campo não obtidos.';
        for (const strategy of ['mobile', 'desktop'] as const) {
          const r = await runPageSpeed(target.url, {
            strategy,
            runs,
            apiKey: options.pagespeedApiKey,
            ...(options.fetch ? { fetch: options.fetch } : {}),
          });
          pagespeed.push(r.result);
          if (!found && r.field) found = r.field;
          if (r.fieldReason) lastReason = r.fieldReason;
        }
        field = found ?? { status: 'not-verified', reason: lastReason };
      }
      pages.push({ pageId: target.pageId, url: target.url, lab, pagespeed, field });
    }
    if (options.pagespeed) {
      limitations.push(
        'PageSpeed Insights autorizado: as URLs foram enviadas à API do Google. O laboratório do PSI roda na infraestrutura do Google e os dados de campo (CrUX) refletem usuários reais do Chrome nos últimos 28 dias; a origem de cada número está indicada.',
      );
    }
    const observations = options.findings ? cooccurrences(pages, options.findings) : [];
    if (options.findings && options.findings.target.origin !== resolved.origin) {
      limitations.push(
        'O findings.json informado é de outra origem: nenhuma observação de coocorrência foi feita.',
      );
    }
    return DesempenhoRunSchema.parse({
      schemaVersion: DESEMPENHO_SCHEMA_VERSION,
      runId: randomUUID(),
      createdAt: new Date().toISOString(),
      target: { origin: resolved.origin, urls: resolved.pages.map((p) => p.url) },
      environment: {
        tool: { name: TOOL_NAME, version: TOOL_VERSION },
        node: process.version,
        browser: `chromium ${browserVersion}`,
        runsPerViewport: runs,
      },
      pages,
      observations:
        options.findings && options.findings.target.origin === resolved.origin ? observations : [],
      limitations,
    });
  } finally {
    await browser.close();
  }
}

export async function writeDesempenho(run: DesempenhoRun, dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const file = join(dir, DESEMPENHO_FILE);
  await writeFile(file, `${JSON.stringify(run, null, 2)}\n`, 'utf8');
  return file;
}

/** Perfis por id (para testes e para a CLI limitar o trabalho). */
export function profilesFor(ids: readonly string[]): LabProfile[] {
  return LAB_PROFILES.filter((p) => ids.includes(p.viewportId));
}
