import { randomUUID } from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import type { CheckMeta } from '../contracts/check-meta.js';
import { CheckMetaSchema } from '../contracts/check-meta.js';
import {
  AuditRunSchema,
  makeUnitId,
  SCHEMA_VERSION,
  type AuditRun,
  type PlanUnit,
  type SampledPage,
  type StateSpec,
  type ViewportSpec,
} from '../contracts/findings.js';
import { computeCoverage, computeSummary } from '../contracts/metrics.js';
import {
  UnitResultSchema,
  type Evidence,
  type Occurrence,
  type UnitResult,
} from '../contracts/result.js';
import { TOOL_NAME, TOOL_VERSION, USER_AGENT_TOKEN } from '../version.js';
import {
  AssertionOutcomeSchema,
  InformationalOutcomeSchema,
  truncateText,
  type CheckContext,
  type CheckDefinition,
  type EvidenceInput,
} from './check-api.js';
import { resolveTargets } from './targets.js';

export const VIEWPORTS: readonly ViewportSpec[] = [
  {
    viewportId: 'mobile',
    label: 'Celular 390 × 844',
    width: 390,
    height: 844,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  },
  {
    viewportId: 'desktop',
    label: 'Desktop 1366 × 768',
    width: 1366,
    height: 768,
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  },
];

/** No M0 existe um único estado. */
export const STATES: readonly StateSpec[] = [
  { stateId: 'loaded', description: 'Página após o evento load, sem nenhuma interação.' },
];

export interface AuditLimits {
  maxPages: number;
  navigationTimeoutMs: number;
  checkTimeoutMs: number;
  runTimeoutMs: number;
}

export const DEFAULT_LIMITS: AuditLimits = {
  maxPages: 10,
  navigationTimeoutMs: 30_000,
  checkTimeoutMs: 15_000,
  runTimeoutMs: 10 * 60_000,
};

export interface AuditOptions {
  urls: readonly string[];
  checks: readonly CheckDefinition[];
  limits?: Partial<AuditLimits>;
  /** Permite substituir o lançamento do navegador (usado em testes). */
  launchBrowser?: () => Promise<Browser>;
}

const BASE_LIMITATIONS = [
  'Auditoria automatizada parcial: avalia somente as regras listadas em "checks". Não declara conformidade com a WCAG.',
  'Um único estado por página (loaded: após o evento load, sem interação). Menus, modais e formulários não são acionados.',
  'As páginas auditadas são exatamente as URLs informadas; não há descoberta de páginas.',
  'axe-core não é executado nesta versão.',
  'Páginas auditadas são apenas as URLs informadas. Sub-recursos (scripts, estilos, fontes, imagens, CDNs), de qualquer origem, são carregados normalmente por GET/HEAD para não alterar a página avaliada; nenhuma regra é aplicada a eles.',
  'Requisições com método diferente de GET/HEAD (de qualquer origem) e navegações do quadro principal para outra origem são abortadas, o que pode alterar o comportamento de algumas páginas.',
  'Redirecionamentos HTTP para outra origem são detectados após a resposta: a URL de destino chega a ser solicitada, mas a página é recusada e nenhuma regra é executada nela.',
  'Se uma regra exceder o tempo limite, ela é marcada como not-verified, mas não é cancelada: pode continuar usando a mesma página até o contexto ser fechado.',
  'Agrupamento de ocorrências em achados ainda não é feito: groupedFindings fica vazio.',
];

class TimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  // Mensagens do Playwright podem trazer logs longos; mantém a primeira linha.
  return truncateText(raw.split('\n')[0] ?? raw, 300).text;
}

function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const type = contentType.split(';')[0]?.trim().toLowerCase();
  return type === 'text/html' || type === 'application/xhtml+xml';
}

interface LoadedPage {
  page: Page;
  finalUrl: string;
}

/** Executa a auditoria e devolve o objeto já validado pelo contrato. */
export async function runAudit(options: AuditOptions): Promise<AuditRun> {
  const limits: AuditLimits = { ...DEFAULT_LIMITS, ...options.limits };
  const startedAt = Date.now();
  const createdAt = new Date(startedAt).toISOString();
  const targets = resolveTargets(options.urls, limits.maxPages);

  const metas: CheckMeta[] = options.checks.map((c) => CheckMetaSchema.parse(c.meta));
  const ids = metas.map((m) => m.id);
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated) throw new Error(`Regra registrada mais de uma vez: ${repeated}`);

  // Plano completo: página × viewport × estado × regra.
  const plan = new Map<string, PlanUnit>();
  for (const { pageId } of targets.pages) {
    for (const { viewportId } of VIEWPORTS) {
      for (const { stateId } of STATES) {
        for (const meta of metas) {
          const unitId = makeUnitId(meta.id, pageId, stateId, viewportId);
          plan.set(unitId, {
            unitId,
            checkId: meta.id,
            pageId,
            stateId,
            viewportId,
            executed: false,
            notExecutedReason: 'Unidade planejada e ainda não executada.',
          });
        }
      }
    }
  }

  const results = new Map<string, UnitResult>();
  const notVerified = (unit: PlanUnit, reason: string, executed: boolean): void => {
    plan.set(unit.unitId, toPlanUnit(unit, executed, reason));
    const kind = metas.find((m) => m.id === unit.checkId)?.kind ?? 'assertion';
    results.set(unit.unitId, {
      kind,
      status: 'not-verified',
      unitId: unit.unitId,
      checkId: unit.checkId,
      pageId: unit.pageId,
      stateId: unit.stateId,
      viewportId: unit.viewportId,
      reason,
      evidence: [],
      occurrences: [],
      durationMs: null,
    } as UnitResult);
  };
  const unitsOf = (pageId: string, viewportId: string, stateId: string): PlanUnit[] =>
    metas.map((m) => plan.get(makeUnitId(m.id, pageId, stateId, viewportId)) as PlanUnit);

  const sampledPages: SampledPage[] = targets.pages.map((p) => ({
    pageId: p.pageId,
    requestedUrl: p.url,
    selection: 'user-provided',
    loads: [],
  }));
  const limitations = [...BASE_LIMITATIONS];

  let browser: Browser | undefined;
  let browserVersion = 'indisponível';
  let userAgent: string | null = null;
  try {
    browser = await (options.launchBrowser ?? (() => chromium.launch({ headless: true })))();
    browserVersion = browser.version();
    userAgent = await identifiableUserAgent(browser);
  } catch (error) {
    limitations.push(`O navegador não pôde ser iniciado: ${errorMessage(error)}`);
    await browser?.close().catch(() => undefined);
    browser = undefined;
  }

  try {
    for (const target of targets.pages) {
      const sampled = sampledPages.find((p) => p.pageId === target.pageId) as SampledPage;
      for (const viewport of VIEWPORTS) {
        for (const state of STATES) {
          const units = unitsOf(target.pageId, viewport.viewportId, state.stateId);
          if (!browser) {
            sampled.loads.push(skipped(viewport, 'Navegador indisponível.'));
            units.forEach((u) => notVerified(u, 'Navegador indisponível.', false));
            continue;
          }
          if (Date.now() - startedAt > limits.runTimeoutMs) {
            const reason = `Orçamento de tempo da execução (${limits.runTimeoutMs} ms) esgotado antes desta unidade.`;
            sampled.loads.push(skipped(viewport, reason));
            units.forEach((u) => notVerified(u, reason, false));
            continue;
          }

          let context: BrowserContext | undefined;
          let loadRecorded = false;
          try {
            context = await browser.newContext({
              viewport: { width: viewport.width, height: viewport.height },
              isMobile: viewport.isMobile,
              hasTouch: viewport.hasTouch,
              deviceScaleFactor: viewport.deviceScaleFactor,
              ...(userAgent ? { userAgent } : {}),
              acceptDownloads: false,
              serviceWorkers: 'block',
            });
            await guardContext(context, targets.origin);
            for (const [i, unit] of units.entries()) {
              const check = options.checks[i] as CheckDefinition;
              if (Date.now() - startedAt > limits.runTimeoutMs) {
                notVerified(
                  unit,
                  `Orçamento de tempo da execução (${limits.runTimeoutMs} ms) esgotado antes desta unidade.`,
                  false,
                );
                continue;
              }
              // Página nova por regra: estado JavaScript e DOM não vazam entre regras,
              // e fechar a página interrompe uma regra que estourou o tempo limite.
              const loaded = await loadPage(context, target.url, targets.origin, limits, viewport);
              if (!loadRecorded) {
                sampled.loads.push(loaded.load);
                loadRecorded = true;
              }
              if (!loaded.page) {
                const reason = `Página não carregada: ${loaded.load.error ?? 'motivo desconhecido'}`;
                units.slice(i).forEach((u) => notVerified(u, reason, false));
                break;
              }
              const page = loaded.page;
              try {
                const ctx: CheckContext = {
                  page: page.page,
                  unitId: unit.unitId,
                  pageId: unit.pageId,
                  stateId: unit.stateId,
                  viewport,
                  requestedUrl: target.url,
                  finalUrl: page.finalUrl,
                };
                const result = await executeCheck(check, ctx, limits.checkTimeoutMs);
                plan.set(unit.unitId, toPlanUnit(unit, true));
                results.set(unit.unitId, result);
              } finally {
                await page.page.close().catch(() => undefined);
              }
            }
          } finally {
            await context?.close().catch(() => undefined);
          }
        }
      }
    }
  } finally {
    await browser?.close().catch(() => undefined);
  }

  const planUnits = [...plan.values()];
  const resultList = planUnits.map((u) => results.get(u.unitId) as UnitResult);
  const executed = planUnits.filter((u) => u.executed).length;

  const run: AuditRun = {
    schemaVersion: SCHEMA_VERSION,
    runId: randomUUID(),
    createdAt,
    target: { origin: targets.origin, requestedUrls: targets.pages.map((p) => p.url) },
    environment: {
      tool: { name: TOOL_NAME, version: TOOL_VERSION },
      node: process.version,
      nodeIntl: { icu: process.versions.icu ?? null, cldr: process.versions.cldr ?? null },
      platform: `${process.platform}-${process.arch}`,
      browser: { name: 'chromium', version: browserVersion },
      axeCore: { used: false, version: null },
      userAgent,
    },
    sampledPages,
    checks: metas,
    executionPlan: { states: [...STATES], viewports: [...VIEWPORTS], units: planUnits },
    results: resultList,
    groupedFindings: [],
    summary: computeSummary(resultList, executed, 0),
    coverage: computeCoverage(resultList, metas),
    limitations,
  };
  return AuditRunSchema.parse(run);
}

function toPlanUnit(unit: PlanUnit, executed: boolean, reason?: string): PlanUnit {
  const base: PlanUnit = {
    unitId: unit.unitId,
    checkId: unit.checkId,
    pageId: unit.pageId,
    stateId: unit.stateId,
    viewportId: unit.viewportId,
    executed,
  };
  return executed || !reason ? base : { ...base, notExecutedReason: reason };
}

function skipped(viewport: ViewportSpec, reason: string): SampledPage['loads'][number] {
  return {
    viewportId: viewport.viewportId,
    status: 'skipped',
    finalUrl: null,
    httpStatus: null,
    contentType: null,
    error: reason,
  };
}

async function identifiableUserAgent(browser: Browser): Promise<string> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const ua = await page.evaluate(() => navigator.userAgent);
    return `${ua} ${USER_AGENT_TOKEN}`;
  } finally {
    await context.close();
  }
}

/**
 * Regras de rede do contexto: uma única vez por contexto, para que os handlers não
 * se acumulem quando a mesma página é aberta várias vezes.
 */
async function guardContext(context: BrowserContext, origin: string): Promise<void> {
  await context.route('**/*', async (route) => {
    const request = route.request();
    const method = request.method();
    if (method !== 'GET' && method !== 'HEAD') return route.abort('blockedbyclient');
    let mainFrameNavigation: boolean;
    try {
      // Navegação do quadro principal: o quadro não tem pai.
      mainFrameNavigation = request.isNavigationRequest() && request.frame().parentFrame() === null;
    } catch {
      // Requisições sem quadro associado (ex.: workers) não são navegações.
      mainFrameNavigation = false;
    }
    if (mainFrameNavigation && new URL(request.url()).origin !== origin) {
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
}

async function loadPage(
  context: BrowserContext,
  url: string,
  origin: string,
  limits: AuditLimits,
  viewport: ViewportSpec,
): Promise<{ load: SampledPage['loads'][number]; page?: LoadedPage }> {
  const page = await context.newPage();
  page.setDefaultTimeout(limits.checkTimeoutMs);
  const fail = (
    error: string,
    extra: Partial<SampledPage['loads'][number]> = {},
  ): { load: SampledPage['loads'][number] } => {
    void page.close().catch(() => undefined);
    return {
      load: {
        viewportId: viewport.viewportId,
        status: 'failed',
        finalUrl: null,
        httpStatus: null,
        contentType: null,
        ...extra,
        error,
      },
    };
  };

  let response;
  try {
    response = await page.goto(url, { waitUntil: 'load', timeout: limits.navigationTimeoutMs });
  } catch (error) {
    return fail(`erro de navegação: ${errorMessage(error)}`);
  }

  const finalUrl = page.url();
  const httpStatus = response?.status() ?? null;
  const contentType =
    response?.headers()['content-type'] ?? (await page.evaluate(() => document.contentType));
  const meta = { finalUrl, httpStatus, contentType };

  if (new URL(finalUrl).origin !== origin) {
    return fail(`a página foi redirecionada para outra origem (${new URL(finalUrl).origin})`, {
      ...meta,
      finalUrl,
    });
  }
  if (httpStatus !== null && httpStatus >= 400) {
    return fail(`a página respondeu com HTTP ${httpStatus}`, meta);
  }
  if (!isHtmlContentType(contentType)) {
    return fail(`o conteúdo não é HTML (Content-Type: ${contentType ?? 'ausente'})`, meta);
  }
  return {
    load: { viewportId: viewport.viewportId, status: 'loaded', ...meta, error: null },
    page: { page, finalUrl },
  };
}

function buildEvidence(input: EvidenceInput, ctx: CheckContext): Evidence {
  const v = ctx.viewport;
  const reproduction =
    `Abrir ${ctx.finalUrl} no Chromium com viewport ${v.width}×${v.height}` +
    `${v.isMobile ? ' (modo móvel com toque)' : ''}, aguardar o evento load e não interagir. ` +
    input.reproductionStep;
  const evidence: Evidence = {
    requestedUrl: ctx.requestedUrl,
    finalUrl: ctx.finalUrl,
    viewportId: v.viewportId,
    stateId: ctx.stateId,
    reproduction,
  };
  if (input.selector) evidence.selector = input.selector;
  if (input.html !== undefined) {
    const { text, truncated } = truncateText(input.html);
    evidence.htmlSnippet = text;
    evidence.htmlTruncated = truncated;
  }
  if (input.measurement) evidence.measurement = input.measurement;
  if (input.threshold) evidence.threshold = input.threshold;
  if (input.suggestion) evidence.suggestion = input.suggestion;
  return evidence;
}

/**
 * Executa uma regra numa unidade. Qualquer exceção, tempo esgotado ou resultado
 * incompatível com o tipo da regra vira `not-verified` com motivo, sem abortar a
 * auditoria.
 */
async function executeCheck(
  check: CheckDefinition,
  ctx: CheckContext,
  timeoutMs: number,
): Promise<UnitResult> {
  const started = Date.now();
  const base = {
    unitId: ctx.unitId,
    checkId: check.meta.id,
    pageId: ctx.pageId,
    stateId: ctx.stateId,
    viewportId: ctx.viewport.viewportId,
  };
  const notVerified = (reason: string): UnitResult =>
    ({
      ...base,
      kind: check.meta.kind,
      status: 'not-verified',
      reason,
      evidence: [],
      occurrences: [],
      durationMs: Date.now() - started,
    }) as UnitResult;

  let raw: unknown;
  try {
    raw = await withTimeout(
      (check.run as (c: CheckContext) => Promise<unknown>)(ctx),
      timeoutMs,
      `a regra excedeu o tempo limite de ${timeoutMs} ms`,
    );
  } catch (error) {
    const prefix = error instanceof TimeoutError ? 'Tempo esgotado' : 'Erro ao executar a regra';
    return notVerified(`${prefix}: ${errorMessage(error)}`);
  }

  const schema =
    check.meta.kind === 'assertion' ? AssertionOutcomeSchema : InformationalOutcomeSchema;
  const outcome = schema.safeParse(raw);
  if (!outcome.success) {
    const detail = outcome.error.issues
      .map((i) => `${i.path.join('.') || 'resultado'}: ${i.message}`)
      .join('; ');
    return notVerified(
      `A regra devolveu um resultado inválido para o tipo ${check.meta.kind}: ${truncateText(detail, 200).text}`,
    );
  }

  const occurrences: Occurrence[] = outcome.data.occurrences.map((o, i) => ({
    occurrenceId: `${ctx.unitId}#${i + 1}`,
    unitId: ctx.unitId,
    message: o.message,
    evidence: buildEvidence(o.evidence, ctx),
  }));
  const candidate = {
    ...base,
    kind: check.meta.kind,
    status: outcome.data.status,
    reason: outcome.data.reason,
    evidence: outcome.data.evidence.map((e) => buildEvidence(e, ctx)),
    occurrences,
    durationMs: Date.now() - started,
  };
  const validated = UnitResultSchema.safeParse(candidate);
  if (!validated.success) {
    const detail = validated.error.issues.map((i) => i.message).join('; ');
    return notVerified(
      `A regra devolveu um resultado inconsistente: ${truncateText(detail, 200).text}`,
    );
  }
  return validated.data;
}
