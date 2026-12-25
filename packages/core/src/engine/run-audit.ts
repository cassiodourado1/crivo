import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  chromium,
  request as playwrightRequest,
  type Browser,
  type BrowserContext,
  type Page,
} from 'playwright';
import type { CheckMeta } from '../contracts/check-meta.js';
import { CheckMetaSchema } from '../contracts/check-meta.js';
import {
  AuditRunSchema,
  makeUnitId,
  SCHEMA_VERSION,
  type AuditRun,
  type Discovery,
  type PlanUnit,
  type SampledPage,
  type ViewportSpec,
} from '../contracts/findings.js';
import { computeAnalysis } from '../contracts/analysis.js';
import { computeCoverage, computeSummary } from '../contracts/metrics.js';
import {
  UnitResultSchema,
  type Completeness,
  type Evidence,
  type Occurrence,
  type StateId,
  type UnitResult,
} from '../contracts/result.js';
import { WCAG22_SOURCE } from '../contracts/wcag.js';
import { TOOL_NAME, TOOL_VERSION, USER_AGENT_TOKEN } from '../version.js';
import {
  AssertionOutcomeSchema,
  checkStates,
  InformationalOutcomeSchema,
  truncateText,
  type AggregateEntry,
  type AssertionCheck,
  type CheckContext,
  type CheckDefinition,
  type ContextConditions,
  type EvidenceInput,
  type OccurrenceInput,
  type ReadinessPath,
} from './check-api.js';
import {
  BrowserUnavailableError,
  DEFAULT_BROWSER_STARTUP_TIMEOUT_MS,
  diagnoseBrowserStartupError,
  startBrowserWithDeadline,
  type BrowserStartupDiagnosis,
} from '../browser/startup.js';
import { discoverPages, MAX_DISCOVERED_PAGES, readMenuLinks } from './discovery.js';
import { groupFindings } from './grouping.js';
import {
  ANTICIPATED_METHOD,
  aceitarAntecipada,
  anticipatedEligibility,
  checarAntecipada,
  type ProbeReference,
} from './anticipated-readiness.js';
import {
  DEFAULT_READINESS_TIMEOUT_MS,
  READINESS_METHOD,
  READINESS_POLICY_VERSION,
  readinessReason,
  waitForReadiness,
} from './readiness.js';
import { STATE_SPECS } from './state-specs.js';
import {
  detectTriggers,
  enterState,
  INTERACTIVE_STATES,
  type InteractiveState,
  type StateTrigger,
} from './states.js';
import { resolveTargets, TargetValidationError } from './targets.js';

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

export interface AuditLimits {
  maxPages: number;
  navigationTimeoutMs: number;
  checkTimeoutMs: number;
  runTimeoutMs: number;
  /** Prazo máximo da política de prontidão de conteúdo, por carregamento. */
  readinessTimeoutMs: number;
}

export const DEFAULT_LIMITS: AuditLimits = {
  maxPages: 10,
  navigationTimeoutMs: 30_000,
  checkTimeoutMs: 30_000,
  runTimeoutMs: 20 * 60_000,
  readinessTimeoutMs: DEFAULT_READINESS_TIMEOUT_MS,
};

export interface AuditOptions {
  urls: readonly string[];
  checks: readonly CheckDefinition[];
  /**
   * Total de páginas. 1 (padrão) audita exatamente as URLs informadas. Acima de 1,
   * exige uma única URL inicial e descobre as demais (máximo MAX_DISCOVERED_PAGES).
   */
  pages?: number;
  limits?: Partial<AuditLimits>;
  /** Permite substituir o lançamento do navegador (usado em testes). */
  launchBrowser?: () => Promise<Browser>;
  /**
   * Prazo para o navegador lançar e responder (padrão: 60 s). Vencido o prazo, a execução
   * não espera: o navegador é fechado e o caso vira falha de inicialização.
   */
  startupTimeoutMs?: number;
  /**
   * Quando verdadeiro, lança BrowserUnavailableError se o navegador não iniciar; a execução
   * parcial (todas as unidades não verificadas, com o motivo) vai junto no erro. Padrão: falso,
   * a execução é devolvida normalmente, com o motivo em `limitations`.
   */
  requireBrowser?: boolean;
  /**
   * Proxy de saída obrigatório (ex.: servidor do M7): todo o tráfego do Chromium, inclusive
   * redirecionamentos, subrecursos e loopback, e as requisições da descoberta passam por ele.
   */
  egressProxy?: string;
  /** Pasta onde as capturas de evidência são gravadas (`capturas/`). Sem ela, não há capturas. */
  artifactsDir?: string;
  /** Recebe o custo medido de cada etapa (navegação, regra, captura, contexto). */
  onTiming?: (event: TimingEvent) => void;
  /**
   * Reaproveita, dentro da execução, scripts, CSS, imagens e fontes já baixados (padrão: sim).
   * Cada regra continua recebendo página e contexto novos; só a rede é poupada nas recargas.
   */
  cacheResources?: boolean;
  /**
   * Corrida load × prontidão (política 1.2.0) nos grupos elegíveis do estado loaded (padrão: sim).
   * Desligada, cada grupo espera o evento load como antes; usada para comparar resultados.
   */
  corridaLoad?: boolean;
}

/** Cache de recursos estáticos da execução (memória, com limite). */
export class ResourceCache {
  static readonly MAX_ENTRY = 5 * 1024 * 1024;
  static readonly MAX_TOTAL = 300 * 1024 * 1024;
  readonly entries = new Map<
    string,
    { status: number; headers: Record<string, string>; body: Buffer }
  >();
  bytes = 0;
  hits = 0;
  misses = 0;
}

const CACHEABLE_TYPES = new Set(['script', 'stylesheet', 'image', 'font']);

/**
 * Custo medido de uma etapa. Os campos de contexto são opcionais: quando a etapa pertence a
 * uma página, viewport, estado ou regra, eles são informados. `nested` marca custo já contido
 * em outro evento (captura e passo de regra dentro de uma verificação): quem soma os eventos
 * deve ignorá-los para não contar duas vezes.
 *
 * `ms` vem de performance.now() (relógio monotônico): é fracionário e nunca negativo, mesmo se o
 * relógio do sistema for ajustado. A precisão é mantida até a agregação, que arredonda.
 */
export interface TimingEvent {
  kind:
    | 'startup'
    | 'discovery'
    | 'context'
    | 'navigation'
    | 'readiness'
    | 'probe'
    | 'transition'
    | 'check'
    | 'capture'
    | 'rule-step'
    | 'close'
    | 'aggregation'
    | 'finalize'
    | 'output';
  label: string;
  ms: number;
  pageId?: string;
  viewportId?: string;
  stateId?: StateId;
  checkId?: string;
  nested?: boolean;
}

type TimingContext = Omit<TimingEvent, 'kind' | 'label' | 'ms'>;

/** Máximo de capturas de evidência por unidade. */
export const MAX_CAPTURES_PER_UNIT = 20;

/** Política de autoplay do navegador de teste (lançado sem flags de autoplay). */
export const AUTOPLAY_POLICY =
  'Padrão do Chromium do Playwright, sem flags: reprodução com som sem gesto do usuário é bloqueada e mídia sem som pode iniciar sozinha (verificado em protótipo).';

const BASE_LIMITATIONS = [
  'Auditoria automatizada parcial: avalia somente as regras listadas em "checks". Não declara conformidade com a WCAG; "passed" aprova apenas o procedimento automatizado descrito em cada regra.',
  'Estados avaliados: loaded e, quando um gatilho genérico é detectado, menu-open e modal-open (um clique) e form-empty-validated (somente form.reportValidity(), sem envio). Cada unidade de estado interativo roda em contexto descartável próprio; axe-wcag e axe-best-practice compartilham a mesma observação.',
  'Regras próprias rodam no estado loaded; o axe-core roda em todos os estados alcançados.',
  'As páginas auditadas são as URLs informadas ou, com descoberta, a home e as páginas selecionadas (ver target.discovery: método, fontes e páginas omitidas com motivo). A descoberta não garante representatividade de todos os modelos do site.',
  'Somente o documento principal é inspecionado pelas regras próprias; iframes ficam fora. O axe-core inspeciona os frames que conseguir alcançar.',
  'Páginas auditadas são apenas as selecionadas. Sub-recursos (scripts, estilos, fontes, imagens, CDNs), de qualquer origem, são carregados normalmente por GET/HEAD para não alterar a página avaliada; nenhuma regra é aplicada a eles.',
  'Requisições com método diferente de GET/HEAD (de qualquer origem) e navegações do quadro principal para outra origem são abortadas; nos estados interativos, qualquer navegação de quadro principal (inclusive a primeira requisição de janelas novas) é abortada e janelas novas são fechadas. Requisições GET disparadas pelo JavaScript da página continuam permitidas. Isso pode alterar o comportamento de algumas páginas.',
  'Redirecionamentos HTTP para outra origem são detectados após a resposta: a URL de destino chega a ser solicitada, mas a página é recusada e nenhuma regra é executada nela.',
  'Cada regra roda numa página nova; ao estourar o tempo limite, a página é fechada e a regra interrompida. Regras com isolamento "context" usam um contexto descartável próprio.',
  AUTOPLAY_POLICY,
  READINESS_METHOD,
  ANTICIPATED_METHOD,
  'groupedFindings reúne apenas ocorrências de regras diferentes com causa equivalente demonstrada, no mesmo elemento, página, estado e viewport; não altera resultados nem cobertura.',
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

type PageLoad = SampledPage['loads'][number];

interface Target {
  pageId: string;
  url: string;
  selection: SampledPage['selection'];
}

/** Executa a auditoria e devolve o objeto já validado pelo contrato. */
export async function runAudit(options: AuditOptions): Promise<AuditRun> {
  const limits: AuditLimits = { ...DEFAULT_LIMITS, ...options.limits };
  // Intervalos usam o relógio monotônico (performance.now); Date fica só para createdAt.
  const startedAt = performance.now();
  const createdAt = new Date().toISOString();
  const deadlineReason = () =>
    performance.now() - startedAt > limits.runTimeoutMs
      ? `Orçamento de tempo da execução (${limits.runTimeoutMs} ms) esgotado antes desta unidade.`
      : null;

  const requestedPages = options.pages ?? 1;
  if (
    !Number.isInteger(requestedPages) ||
    requestedPages < 1 ||
    requestedPages > MAX_DISCOVERED_PAGES
  ) {
    throw new TargetValidationError([
      `O número de páginas deve ser um inteiro entre 1 e ${MAX_DISCOVERED_PAGES}; recebido ${String(options.pages)}.`,
    ]);
  }
  if (requestedPages > 1 && options.urls.length !== 1) {
    throw new TargetValidationError([
      'A descoberta de páginas (--paginas maior que 1) exige exatamente uma URL inicial.',
    ]);
  }
  const resolved = resolveTargets(options.urls, limits.maxPages);

  const metas: CheckMeta[] = options.checks.map((c) => CheckMetaSchema.parse(c.meta));
  const ids = metas.map((m) => m.id);
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated) throw new Error(`Regra registrada mais de uma vez: ${repeated}`);
  const metaById = new Map(metas.map((m) => [m.id, m]));

  const limitations = [...BASE_LIMITATIONS];
  const cache = options.cacheResources === false ? null : new ResourceCache();
  const timing = (event: TimingEvent | Omit<TimingEvent, 'ms'>, start: number) =>
    options.onTiming?.({ ...event, ms: performance.now() - start });
  // Mede uma etapa assíncrona, mesmo quando ela falha (o evento sai no finally).
  const medir = async <T>(event: Omit<TimingEvent, 'ms'>, work: () => Promise<T>): Promise<T> => {
    const t0 = performance.now();
    try {
      return await work();
    } finally {
      timing(event, t0);
    }
  };
  const captureCount = new Map<string, number>();
  const captureFor =
    (
      page: Page,
      unitId: string,
      ids: TimingContext,
      nested: boolean,
      registrar?: (caminho: string) => void,
      /** Pasta provisória da tentativa antecipada; ausente grava em capturas/ (definitivo). */
      pasta?: string,
    ): CheckContext['capture'] =>
    async (opts = {}) => {
      if (!options.artifactsDir) return null;
      const n = (captureCount.get(unitId) ?? 0) + 1;
      if (n > MAX_CAPTURES_PER_UNIT) return null;
      captureCount.set(unitId, n);
      const suffix = opts.name ? opts.name.replace(/[^a-z0-9-]+/gi, '_').slice(0, 40) : String(n);
      const name = `${unitId.replace(/[^a-z0-9-]+/gi, '_')}-${suffix}.png`;
      const dir = pasta ?? join(options.artifactsDir, 'capturas');
      await medir({ kind: 'capture', label: 'captura de evidência', ...ids, nested }, async () => {
        await mkdir(dir, { recursive: true });
        await page.screenshot({
          path: join(dir, name),
          ...(opts.clip ? { clip: opts.clip } : {}),
        });
      });
      // Registrado só depois de gravado: a publicação e a limpeza trabalham só com arquivos reais.
      registrar?.(join(dir, name));
      return { path: `capturas/${name}`, highlight: opts.highlight ?? null };
    };
  let browser: Browser | undefined;
  let browserVersion = 'indisponível';
  let userAgent: string | null = null;
  let browserFailure: BrowserStartupDiagnosis | null = null;
  try {
    const started = await medir({ kind: 'startup', label: 'inicialização do navegador' }, () =>
      startBrowserWithDeadline(
        options.startupTimeoutMs ?? DEFAULT_BROWSER_STARTUP_TIMEOUT_MS,
        async (track) => {
          const launched = await (
            options.launchBrowser ??
            (() =>
              chromium.launch({
                headless: true,
                ...(options.egressProxy ? egressLaunchOptions(options.egressProxy) : {}),
              }))
          )();
          track(launched);
          const version = launched.version();
          const ua = await identifiableUserAgent(launched);
          return { launched, version, ua };
        },
      ),
    );
    browser = started.launched;
    browserVersion = started.version;
    userAgent = started.ua;
  } catch (error) {
    browserFailure = diagnoseBrowserStartupError(error);
    limitations.push(`O navegador não pôde ser iniciado: ${errorMessage(error)}`);
    browser = undefined;
  }

  let targets: Target[] = resolved.pages.map((p) => ({ ...p, selection: 'user-provided' }));
  let discovery: Discovery = {
    mode: 'user-provided',
    requestedPages: resolved.pages.length,
    method: 'URLs informadas pelo usuário, auditadas exatamente como recebidas.',
    sources: [],
    candidates: resolved.pages.length,
    omitted: [],
    omittedTruncated: 0,
  };
  if (requestedPages > 1) {
    const home = new URL((resolved.pages[0] as { url: string }).url);
    const found = await medir({ kind: 'discovery', label: 'descoberta de páginas' }, () =>
      discover(browser, home, requestedPages, userAgent, limits, options.egressProxy),
    );
    targets = found.pages.map((p, i) => ({
      pageId: `p${i + 1}`,
      url: p.url,
      selection: p.selection,
    }));
    discovery = found.discovery;
    if (targets.length < requestedPages) {
      limitations.push(
        `Foram selecionadas ${targets.length} de ${requestedPages} páginas pedidas: não havia candidatos suficientes de modelos distintos.`,
      );
    }
  }

  const plan = new Map<string, PlanUnit>();
  const results = new Map<string, UnitResult>();
  const urlOf = new Map(targets.map((t) => [t.pageId, t.url]));
  const ensureUnit = (checkId: string, pageId: string, stateId: StateId, viewportId: string) => {
    const unitId = makeUnitId(checkId, pageId, stateId, viewportId);
    if (!plan.has(unitId)) {
      plan.set(unitId, {
        unitId,
        checkId,
        pageId,
        stateId,
        viewportId,
        executed: false,
        notExecutedReason: 'Unidade planejada e ainda não executada.',
      });
    }
    return plan.get(unitId) as PlanUnit;
  };
  const notExecuted = (unit: PlanUnit, reason: string, evidence: Evidence[] = []): void => {
    plan.set(unit.unitId, { ...stripReason(unit), executed: false, notExecutedReason: reason });
    results.set(unit.unitId, {
      ...notVerifiedResult(unit, metaById.get(unit.checkId), reason, false, null),
      evidence,
    });
  };

  // Saída da sondagem por página × viewport: referência (pronta, com load observado) ou motivo.
  const corridaAtiva = options.corridaLoad !== false;
  const probeRefs = new Map<string, ProbeOutcome>();
  // Capturas provisórias de tentativas antecipadas ficam em pasta própria até a aceitação (nome com
  // UUID: não colide com outra tentativa nem com outra execução que use o mesmo artifactsDir).
  // Contadores da corrida load × prontidão e caminho de prontidão por unidade (evidência).
  const antecipacao: Record<string, number> = {};
  const contar = (chave: string) => {
    antecipacao[chave] = (antecipacao[chave] ?? 0) + 1;
  };
  const prontidaoPorUnidade = new Map<string, ReadinessPath>();
  const sampledPages: SampledPage[] = targets.map((t) => ({
    pageId: t.pageId,
    requestedUrl: t.url,
    selection: t.selection,
    loads: [],
    states: [],
  }));

  try {
    for (const target of targets) {
      const sampled = sampledPages.find((p) => p.pageId === target.pageId) as SampledPage;
      for (const viewport of VIEWPORTS) {
        const loadedChecks = options.checks.filter(
          (c) =>
            checkStates(c).includes('loaded') &&
            (c.viewports === undefined || c.viewports.includes(viewport.viewportId)),
        );
        const loadedUnits = loadedChecks.map((c) =>
          ensureUnit(c.meta.id, target.pageId, 'loaded', viewport.viewportId),
        );
        const skip = !browser ? 'Navegador indisponível.' : deadlineReason();
        if (skip || !browser) {
          sampled.loads.push(skipped(viewport, skip ?? 'Navegador indisponível.'));
          loadedUnits.forEach((u) => notExecuted(u, skip ?? 'Navegador indisponível.'));
          continue;
        }

        let context: BrowserContext | undefined;
        try {
          const ids = { pageId: target.pageId, viewportId: viewport.viewportId };
          context = await medir({ kind: 'context', label: 'contexto da sondagem', ...ids }, () =>
            newGuardedContext(browser, viewport, userAgent, resolved.origin, null, cache),
          );
          // Carregamento de sondagem: registra a página e procura gatilhos de estado.
          const probe = await medir({ kind: 'navigation', label: 'sondagem', ...ids }, () =>
            loadPage(context as BrowserContext, target.url, resolved.origin, limits, viewport),
          );
          sampled.loads.push(probe.load);
          if (!probe.page) {
            const reason = `Página não carregada: ${probe.load.error ?? 'motivo desconhecido'}`;
            loadedUnits.forEach((u) => notExecuted(u, reason));
            continue;
          }
          // Política de prontidão: a tela de carregamento não é avaliada como conteúdo real.
          const ready = await medir({ kind: 'readiness', label: 'sondagem', ...ids }, () =>
            waitForReadiness(probe.page as Page, {
              timeoutMs: limits.readinessTimeoutMs,
              withLayout: corridaAtiva,
            }),
          );
          const shot =
            ready.status === 'not-ready'
              ? await captureFor(
                  probe.page,
                  `prontidao-${target.pageId}-${viewport.viewportId}`,
                  ids,
                  false,
                )({ name: 'nao-pronta' }).catch(() => null)
              : null;
          const { fingerprint: _fingerprint, layout: _layout, url: _url, ...observed } = ready;
          // Corrida desligada não coleta nada; ligada, a saída (referência ou motivo) é registrada.
          if (corridaAtiva) {
            probeRefs.set(
              `${target.pageId}|${viewport.viewportId}`,
              sondagemParaCorrida(ready, probe.loadObserved === true),
            );
          }
          probe.load.readiness = { ...observed, screenshot: shot };
          if (ready.status === 'not-ready') {
            const reason = readinessReason(ready);
            const evidence: Evidence = {
              requestedUrl: target.url,
              finalUrl: probe.page.url(),
              viewportId: viewport.viewportId,
              stateId: 'loaded',
              measurement: {
                name: 'prontidão do conteúdo',
                value: truncateText(
                  `${ready.status}; sinais: ${ready.signals.join('; ') || 'nenhum'}; texto visível (${ready.textLength} caracteres): "${ready.excerpt}"`,
                ).text,
              },
              threshold: `prazo de ${limits.readinessTimeoutMs / 1000} s`,
              reproduction: `Abrir a página no viewport ${viewport.viewportId}, aguardar o evento load e observar a página por até ${limits.readinessTimeoutMs / 1000} s (sampledPages.loads[].readiness).`,
              ...(shot ? { screenshot: shot } : {}),
            };
            loadedUnits.forEach((u) => notExecuted(u, reason, [evidence]));
            await probe.page.close().catch(() => undefined);
            continue;
          }
          if (ready.status === 'continuous-updates') {
            limitations.push(
              `Página ${target.pageId} (${viewport.viewportId}): conteúdo em atualização contínua até o prazo de prontidão (${limits.readinessTimeoutMs / 1000} s); os resultados refletem o momento de cada observação.`,
            );
          }
          const requireStability = ready.status === 'ready';
          const reference = ready.status === 'ready' ? ready.fingerprint : undefined;
          let triggers: Partial<Record<InteractiveState, StateTrigger>> = {};
          const wantsInteractive = options.checks.some(
            (c) =>
              checkStates(c).some((st) => st !== 'loaded') &&
              (c.viewports === undefined || c.viewports.includes(viewport.viewportId)),
          );
          // Detecção só lê o DOM; os gatilhos também servem às regras de teclado no loaded.
          try {
            triggers = await medir({ kind: 'probe', label: 'detecção de gatilhos', ...ids }, () =>
              detectTriggers(probe.page as Page),
            );
          } catch (error) {
            limitations.push(
              `Detecção de estados falhou em ${target.pageId}/${viewport.viewportId}: ${errorMessage(error)}`,
            );
          }
          await medir({ kind: 'close', label: 'fechar página da sondagem', ...ids }, () =>
            (probe.page as Page).close().catch(() => undefined),
          );

          const states: StateId[] = ['loaded'];
          if (wantsInteractive) {
            for (const state of INTERACTIVE_STATES) {
              const trigger = triggers[state];
              sampled.states.push({
                viewportId: viewport.viewportId,
                stateId: state,
                status: trigger ? 'planned' : 'not-detected',
                trigger: trigger?.selector ?? null,
                detail: trigger
                  ? `gatilho detectado: "${truncateText(trigger.label || trigger.selector, 80).text}"`
                  : 'nenhum gatilho genérico detectado pelo método; estado não planejado',
              });
              if (trigger) states.push(state);
            }
          }

          for (const stateId of states) {
            const trigger =
              stateId === 'loaded' ? undefined : triggers[stateId as InteractiveState];
            let unreachable: string | null = null;
            let reached = false;
            const stateChecks = options.checks.filter(
              (c) =>
                checkStates(c).includes(stateId) &&
                (c.viewports === undefined || c.viewports.includes(viewport.viewportId)),
            );
            // Grupos de observação: regras do mesmo motor externo (axe-wcag e
            // axe-best-practice) leem a mesma observação; regras declaradas somente de
            // leitura (sem interação nem alteração da página) compartilham uma página
            // carregada; as demais, uma página (ou contexto) cada.
            const groups = new Map<string, CheckDefinition[]>();
            for (const c of stateChecks) {
              const sharesReadOnly =
                c.readOnly === true && !c.interaction && c.isolation !== 'context' && !c.conditions;
              const key = c.engine
                ? `engine:${c.engine.name}`
                : sharesReadOnly
                  ? 'read-only'
                  : `check:${c.meta.id}`;
              groups.set(key, [...(groups.get(key) ?? []), c]);
            }
            const interactive = stateId !== 'loaded';
            // Memo compartilhado pelas regras da mesma página × viewport × estado (como antes).
            const memoDoEstado = new Map<string, Promise<unknown>>();
            const executeGroup = async (
              group: CheckDefinition[],
              units: PlanUnit[],
              opcoes: {
                dedicated: boolean;
                conditions: ContextConditions | null;
                ancora: ProbeReference | null;
                repetido: boolean;
                /** Pasta exclusiva da tentativa para capturas provisórias (null: definitivas). */
                pasta: string | null;
              },
            ): Promise<
              { resultado: 'concluido' } | { resultado: 'invalidado'; motivo: string }
            > => {
              const { dedicated, conditions, ancora, repetido, pasta } = opcoes;
              const interacts = group.some((c) => c.interaction === true);
              const ids = { pageId: target.pageId, viewportId: viewport.viewportId, stateId };
              // Memo: começa como cópia do memo do estado, tanto na tentativa quanto na execução original
              // (inclusive quando a liberação é recusada e a mesma página segue). Só a execução original
              // devolve o que calculou; a tentativa invalidada descarta o seu.
              const memo = new Map<string, Promise<unknown>>(memoDoEstado);
              const devolverMemo = () => {
                for (const [chave, valor] of memo) memoDoEstado.set(chave, valor);
              };
              // Estados interativos: contexto descartável próprio por unidade de observação,
              // para que cookies, localStorage e efeitos do clique não cheguem às seguintes.
              const runContext = dedicated
                ? await medir({ kind: 'context', label: 'contexto descartável', ...ids }, () =>
                    newGuardedContext(
                      browser as Browser,
                      viewport,
                      userAgent,
                      resolved.origin,
                      conditions,
                      cache,
                    ),
                  )
                : (context as BrowserContext);
              const contexto = (
                page: Page,
                check: CheckDefinition,
                unit: PlanUnit,
                finalUrl: string,
                prontidao: ReadinessPath,
                registrar?: (caminho: string) => void,
              ): CheckContext => ({
                page,
                unitId: unit.unitId,
                pageId: unit.pageId,
                stateId,
                viewport,
                requestedUrl: target.url,
                finalUrl,
                prontidao,
                esperaCargaMs: graceDoLoad(limits),
                memo: <T>(key: string, compute: () => Promise<T>) => {
                  if (!memo.has(key)) memo.set(key, compute());
                  return memo.get(key) as Promise<T>;
                },
                triggers,
                conditions,
                capture: captureFor(
                  page,
                  unit.unitId,
                  { ...ids, checkId: check.meta.id },
                  true,
                  registrar,
                  pasta ?? undefined,
                ),
                timing: (label: string, ms: number) =>
                  options.onTiming?.({
                    kind: 'rule-step',
                    label: `${check.meta.id}: ${label}`,
                    ms,
                    ...ids,
                    checkId: check.meta.id,
                    nested: true,
                  }),
              });
              const rodar = (
                page: Page,
                check: CheckDefinition,
                unit: PlanUnit,
                finalUrl: string,
                prontidao: ReadinessPath,
                registrar?: (caminho: string) => void,
              ) =>
                medir({ kind: 'check', label: check.meta.id, ...ids, checkId: check.meta.id }, () =>
                  executeCheck(
                    check,
                    metaById.get(check.meta.id) as CheckMeta,
                    contexto(page, check, unit, finalUrl, prontidao, registrar),
                    limits.checkTimeoutMs,
                  ),
                );
              try {
                const prepared = await preparePage(
                  runContext,
                  target.url,
                  resolved.origin,
                  limits,
                  viewport,
                  stateId,
                  trigger,
                  interacts,
                  requireStability,
                  reference,
                  ids,
                  medir,
                  ancora ?? undefined,
                );
                // Retorno da liberação recusada: contado mesmo quando a recusa termina sem página.
                if (!prepared.page) {
                  if (ancora && prepared.motivoRetorno !== undefined)
                    contar(`retorno:${prepared.motivoRetorno}`);
                  // Falha na abertura antecipada: o caminho original é que decide o resultado.
                  if (prepared.antecipacaoFalhou)
                    return { resultado: 'invalidado', motivo: 'falha-abertura' };
                  units.forEach((u) => notExecuted(u, prepared.reason));
                  if (prepared.stateFailure) unreachable = prepared.reason;
                  return { resultado: 'concluido' };
                }
                reached = true;
                if (ancora && prepared.anticipated) contar('aceitas');
                if (ancora && !prepared.anticipated && prepared.motivoRetorno !== undefined)
                  contar(`retorno:${prepared.motivoRetorno}`);

                if (prepared.anticipated) {
                  // Resultados e capturas ficam provisórios até a validação final; qualquer falha
                  // (inclusive erro de avaliação) descarta tudo e repete o grupo pelo caminho original.
                  const referencia = ancora as ProbeReference;
                  const aceite = { mutacoesAceitas: prepared.mutacoesAceitas ?? 0 };
                  const page = prepared.page;
                  const provisorios: { unit: PlanUnit; result: UnitResult }[] = [];
                  const arquivos: string[] = [];
                  const capturasAntes = new Map(captureCount);
                  const pastaTentativa = pasta;
                  // Limpa a pasta da tentativa (sucesso ou não); falha de remoção vira limitação.
                  const limparPasta = async () => {
                    if (pastaTentativa === null) return;
                    await rm(pastaTentativa, { recursive: true, force: true }).catch((error) => {
                      limitations.push(
                        `Capturas provisórias de uma tentativa antecipada não foram removidas (${pastaTentativa}): ${errorMessage(error)}`,
                      );
                    });
                  };
                  const validarGrupo = async (): Promise<string | null> => {
                    let interagiu = false;
                    const modo = () => (interagiu ? 'relativo' : 'absoluto');
                    for (const [i, check] of group.entries()) {
                      const unit = units[i] as PlanUnit;
                      const antes = await checarAntecipada(page, referencia, aceite, true, modo());
                      if (!antes.ok) return antes.motivo;
                      const result = await rodar(
                        page,
                        check,
                        unit,
                        prepared.finalUrl,
                        'antecipada',
                        (caminho) => arquivos.push(caminho),
                      );
                      if (result.status === 'not-verified') return 'regra-nao-verificada';
                      if (check.interaction === true) interagiu = true;
                      const depois = await checarAntecipada(page, referencia, aceite, true, modo());
                      if (!depois.ok) return depois.motivo;
                      provisorios.push({ unit, result });
                    }
                    const final = await checarAntecipada(page, referencia, aceite, true, modo());
                    return final.ok ? null : final.motivo;
                  };
                  let motivo: string | null;
                  try {
                    motivo = await validarGrupo();
                  } catch (error) {
                    motivo = 'erro-validacao';
                    limitations.push(
                      `Validação antecipada de ${target.pageId}/${viewport.viewportId} falhou e a unidade voltou ao caminho original: ${errorMessage(error)}`,
                    );
                  } finally {
                    await medir({ kind: 'close', label: 'fechar página', ...ids }, () =>
                      page.close().catch(() => undefined),
                    );
                  }
                  if (motivo === null) {
                    // Publica só as capturas da tentativa aceita; falha ao publicar invalida.
                    const publicadas: string[] = [];
                    try {
                      if (arquivos.length > 0) {
                        await mkdir(join(options.artifactsDir as string, 'capturas'), {
                          recursive: true,
                        });
                      }
                      for (const caminho of arquivos) {
                        const destino = join(
                          options.artifactsDir as string,
                          'capturas',
                          basename(caminho),
                        );
                        await rename(caminho, destino);
                        publicadas.push(destino);
                      }
                    } catch (error) {
                      motivo = 'captura-nao-publicada';
                      for (const destino of publicadas) {
                        await rm(destino, { force: true }).catch((erro) => {
                          limitations.push(
                            `Captura de tentativa não publicada não foi removida (${destino}): ${errorMessage(erro)}`,
                          );
                        });
                      }
                      limitations.push(
                        `Capturas de uma tentativa antecipada não foram publicadas: ${errorMessage(error)}`,
                      );
                    }
                  }
                  await limparPasta();
                  if (motivo !== null) {
                    // Invalidada: os contadores de captura voltam ao que o caminho original recebe.
                    captureCount.clear();
                    for (const [chave, valor] of capturasAntes) captureCount.set(chave, valor);
                    return { resultado: 'invalidado', motivo };
                  }
                  for (const { unit, result } of provisorios) {
                    plan.set(unit.unitId, { ...stripReason(unit), executed: true });
                    results.set(unit.unitId, result);
                    prontidaoPorUnidade.set(unit.unitId, 'antecipada');
                  }
                  contar('antecipados');
                  return { resultado: 'concluido' };
                }

                // Caminho original (também quando a liberação antecipada foi recusada e a
                // mesma página seguiu pelo load e pela prontidão originais).
                const prontidaoDireta: ReadinessPath = repetido ? 'load-repetido' : 'load';
                let page: Page | null = prepared.page;
                let finalUrl = prepared.finalUrl;
                try {
                  for (const [i, check] of group.entries()) {
                    const unit = units[i] as PlanUnit;
                    if (!page) {
                      // A regra anterior do grupo estourou o tempo: página nova para a seguinte.
                      const again = await preparePage(
                        runContext,
                        target.url,
                        resolved.origin,
                        limits,
                        viewport,
                        stateId,
                        trigger,
                        interacts,
                        requireStability,
                        reference,
                        ids,
                        medir,
                      );
                      if (!again.page) {
                        notExecuted(unit, again.reason);
                        continue;
                      }
                      page = again.page;
                      finalUrl = again.finalUrl;
                    }
                    const result = await rodar(page, check, unit, finalUrl, prontidaoDireta);
                    plan.set(unit.unitId, { ...stripReason(unit), executed: true });
                    results.set(unit.unitId, result);
                    prontidaoPorUnidade.set(unit.unitId, prontidaoDireta);
                    if (
                      result.status === 'not-verified' &&
                      result.reason.startsWith('Tempo esgotado')
                    ) {
                      // Fecha a página para interromper a regra pendente; as seguintes do grupo
                      // recebem uma página nova (isolamento preservado).
                      const pendente = page;
                      await medir({ kind: 'close', label: 'fechar página', ...ids }, () =>
                        pendente.close().catch(() => undefined),
                      );
                      page = null;
                    }
                  }
                } finally {
                  const aberta = page;
                  if (aberta)
                    await medir({ kind: 'close', label: 'fechar página', ...ids }, () =>
                      aberta.close().catch(() => undefined),
                    );
                }
                devolverMemo();
                return { resultado: 'concluido' };
              } finally {
                if (dedicated)
                  await medir({ kind: 'close', label: 'fechar contexto descartável', ...ids }, () =>
                    (runContext as BrowserContext).close().catch(() => undefined),
                  );
              }
            };
            for (const group of groups.values()) {
              const units = group.map((c) =>
                ensureUnit(c.meta.id, target.pageId, stateId, viewport.viewportId),
              );
              const late = deadlineReason();
              if (late || unreachable) {
                units.forEach((u) => notExecuted(u, late ?? (unreachable as string)));
                continue;
              }
              const interacts = group.some((c) => c.interaction === true);
              const conditions = group[0]?.conditions?.(viewport) ?? null;
              const dedicated =
                interactive ||
                interacts ||
                conditions !== null ||
                group.some((c) => c.isolation === 'context');
              // Corrida load × prontidão: só no estado loaded, com referência da sondagem e grupo elegível.
              let ancora: ProbeReference | null = null;
              if (stateId === 'loaded') {
                if (!corridaAtiva) contar('corrida-desligada');
                else {
                  const saida: ProbeOutcome = probeRefs.get(
                    `${target.pageId}|${viewport.viewportId}`,
                  ) ?? { motivo: 'sondagem-sem-pagina' };
                  const elegibilidade = anticipatedEligibility(group);
                  if ('motivo' in saida) contar(`sem-referencia:${saida.motivo}`);
                  else if (!elegibilidade.ok) contar(`nao-elegivel:${elegibilidade.motivo}`);
                  else if (!dedicated) contar('nao-elegivel:contexto-compartilhado');
                  else ancora = saida.referencia;
                }
              }
              if (ancora) {
                contar('tentativas');
                const tentativa = await executeGroup(group, units, {
                  dedicated,
                  conditions,
                  ancora,
                  repetido: false,
                  pasta:
                    options.artifactsDir !== undefined
                      ? join(options.artifactsDir, `.tentativa-${randomUUID()}`)
                      : null,
                });
                if (tentativa.resultado === 'concluido') continue;
                contar(`invalidadas:${tentativa.motivo}`);
                // O prazo da auditoria é reavaliado antes da repetição pelo caminho original.
                const tarde = deadlineReason();
                if (tarde) {
                  units.forEach((u) => notExecuted(u, tarde));
                  continue;
                }
              }
              await executeGroup(group, units, {
                dedicated,
                conditions,
                ancora: null,
                repetido: ancora !== null,
                pasta: null,
              });
            }
            if (stateId !== 'loaded') {
              const record = sampled.states.find(
                (st) => st.viewportId === viewport.viewportId && st.stateId === stateId,
              );
              if (record) {
                record.status = reached ? 'reached' : 'not-reached';
                if (!reached && unreachable) record.detail = unreachable;
              }
            }
          }
        } catch (error) {
          const reason = `Falha no contexto do navegador: ${errorMessage(error)}`;
          if (!sampled.loads.some((l) => l.viewportId === viewport.viewportId)) {
            sampled.loads.push({ ...skipped(viewport, reason), status: 'failed' });
          }
          for (const unit of plan.values()) {
            if (
              unit.pageId === target.pageId &&
              unit.viewportId === viewport.viewportId &&
              !results.has(unit.unitId)
            ) {
              notExecuted(unit, reason);
            }
          }
        } finally {
          const contextoViewport = context;
          if (contextoViewport)
            await medir(
              {
                kind: 'close',
                label: 'fechar contexto da página',
                pageId: target.pageId,
                viewportId: viewport.viewportId,
              },
              () => contextoViewport.close().catch(() => undefined),
            );
        }
      }
    }
  } finally {
    const navegador = browser;
    if (navegador)
      await medir({ kind: 'close', label: 'fechar navegador' }, () =>
        navegador.close().catch(() => undefined),
      );
  }

  // Agregação entre páginas (ex.: títulos repetidos), por regra, viewport e estado.
  const tAgregacao = performance.now();
  for (const check of options.checks) {
    const aggregate = (check as AssertionCheck).aggregate?.bind(check);
    if (check.meta.kind !== 'assertion' || !aggregate) continue;
    const meta = metaById.get(check.meta.id) as CheckMeta;
    const entries: AggregateEntry[] = [...results.values()]
      .filter((r) => r.checkId === check.meta.id && plan.get(r.unitId)?.executed)
      .map((r) => ({ result: r, requestedUrl: urlOf.get(r.pageId) as string }));
    for (const override of aggregate(entries)) {
      const previous = results.get(override.unitId);
      if (!previous) continue;
      const candidate = {
        ...previous,
        status: override.status,
        completeness: override.completeness,
        reason: override.reason,
        occurrences: override.occurrences.map((o, i) =>
          toOccurrence(o, i, previous.unitId, {
            viewport: VIEWPORTS.find((v) => v.viewportId === previous.viewportId) as ViewportSpec,
            requestedUrl: urlOf.get(previous.pageId) as string,
            finalUrl: previous.evidence[0]?.finalUrl ?? (urlOf.get(previous.pageId) as string),
            stateId: previous.stateId,
            ...(prontidaoPorUnidade.has(previous.unitId)
              ? { prontidao: prontidaoPorUnidade.get(previous.unitId) as ReadinessPath }
              : {}),
          }),
        ),
      };
      const valid = UnitResultSchema.safeParse(candidate);
      if (valid.success) results.set(previous.unitId, valid.data);
      else
        limitations.push(
          `Agregação de ${meta.id} descartada para ${previous.unitId}: resultado inválido.`,
        );
    }
  }

  timing({ kind: 'aggregation', label: 'agregação entre páginas' }, tAgregacao);
  const tFinal = performance.now();
  const planUnits = [...plan.values()];
  for (const unit of planUnits) {
    if (!results.has(unit.unitId)) notExecuted(unit, 'Unidade planejada sem resultado registrado.');
  }
  const finalUnits = [...plan.values()];
  const resultList = finalUnits.map((u) => results.get(u.unitId) as UnitResult);
  const executed = finalUnits.filter((u) => u.executed).length;
  const groupedFindings = groupFindings(resultList);
  const axe = options.checks.find((c) => c.engine?.name === 'axe-core')?.engine;

  // Resumo antes das limitações dinâmicas (ex.: navegador indisponível), que seguem no fim.
  limitations.splice(BASE_LIMITATIONS.length, 0, resumoAntecipacao(antecipacao, corridaAtiva));
  const run: AuditRun = {
    schemaVersion: SCHEMA_VERSION,
    runId: randomUUID(),
    createdAt,
    target: {
      origin: resolved.origin,
      requestedUrls: resolved.pages.map((p) => p.url),
      discovery,
    },
    environment: {
      tool: { name: TOOL_NAME, version: TOOL_VERSION },
      node: process.version,
      nodeIntl: { icu: process.versions.icu ?? null, cldr: process.versions.cldr ?? null },
      platform: `${process.platform}-${process.arch}`,
      browser: { name: 'chromium', version: browserVersion },
      axeCore: { used: axe !== undefined, version: axe?.version ?? null },
      wcagTable: { recommendation: WCAG22_SOURCE.recommendation, sha256: WCAG22_SOURCE.sha256 },
      autoplayPolicy: AUTOPLAY_POLICY,
      userAgent,
    },
    sampledPages,
    checks: metas,
    executionPlan: {
      states: (['loaded', ...INTERACTIVE_STATES] as StateId[])
        .filter((st) => st === 'loaded' || finalUnits.some((u) => u.stateId === st))
        .map((st) => STATE_SPECS[st]),
      viewports: [...VIEWPORTS],
      units: finalUnits,
    },
    results: resultList,
    groupedFindings,
    summary: computeSummary(resultList, executed, groupedFindings.length),
    coverage: computeCoverage(resultList, metas),
    analysis: computeAnalysis(resultList, metas),
    limitations,
  };
  const parsed = AuditRunSchema.parse(run);
  timing({ kind: 'finalize', label: 'montagem e validação do resultado' }, tFinal);
  if (browserFailure && options.requireBrowser) {
    throw new BrowserUnavailableError(browserFailure, parsed);
  }
  return parsed;
}

/**
 * Descoberta: links de nav/header da home (lidos no navegador, viewport desktop) e
 * sitemap/robots.txt (requisições GET com o User-Agent identificável).
 */
async function discover(
  browser: Browser | undefined,
  home: URL,
  requestedPages: number,
  userAgent: string | null,
  limits: AuditLimits,
  egressProxy?: string,
): Promise<Awaited<ReturnType<typeof discoverPages>>> {
  const desktop = VIEWPORTS[1] as ViewportSpec;
  let menuLinks: string[] = [];
  let menuError: string | null = browser ? null : 'navegador indisponível';
  if (browser) {
    const context = await newGuardedContext(browser, desktop, userAgent, home.origin);
    try {
      // Uma segunda tentativa: a primeira visita (cache frio) pode estourar o tempo.
      let loaded = await loadPage(context, home.href, home.origin, limits, desktop);
      if (!loaded.page && /erro de navegação/.test(loaded.load.error ?? '')) {
        loaded = await loadPage(context, home.href, home.origin, limits, desktop);
      }
      if (loaded.page) {
        await waitForReadiness(loaded.page, { timeoutMs: limits.readinessTimeoutMs });
        menuLinks = await readMenuLinks(loaded.page).catch((error: unknown) => {
          menuError = `leitura do menu falhou: ${errorMessage(error)}`;
          return [];
        });
      } else {
        menuError = `home não carregada: ${loaded.load.error ?? 'motivo desconhecido'}`;
      }
    } finally {
      await context.close().catch(() => undefined);
    }
  }
  const request = await playwrightRequest.newContext({
    ...(userAgent ? { userAgent } : {}),
    ...(egressProxy ? { proxy: { server: egressProxy } } : {}),
  });
  try {
    return await discoverPages({ home, requestedPages, request, menuLinks, menuError });
  } finally {
    await request.dispose();
  }
}

function stripReason(unit: PlanUnit): PlanUnit {
  const { notExecutedReason: _omit, ...rest } = unit;
  return rest as PlanUnit;
}

function notVerifiedResult(
  unit: Pick<PlanUnit, 'unitId' | 'checkId' | 'pageId' | 'stateId' | 'viewportId'>,
  meta: CheckMeta | undefined,
  reason: string,
  started: boolean,
  durationMs: number | null,
): UnitResult {
  const base = {
    unitId: unit.unitId,
    checkId: unit.checkId,
    pageId: unit.pageId,
    stateId: unit.stateId,
    viewportId: unit.viewportId,
    reason,
    evidence: [],
    occurrences: [],
    durationMs,
  };
  if (meta?.kind === 'informational')
    return { kind: 'informational', status: 'not-verified', ...base };
  const completeness: Completeness = started ? 'partial' : 'not-executed';
  return {
    kind: 'assertion',
    status: 'not-verified',
    completeness,
    ...base,
    ...(meta?.kind === 'assertion' && meta.aggregator && started ? { subResults: [] } : {}),
  };
}

function skipped(viewport: ViewportSpec, reason: string): PageLoad {
  return {
    viewportId: viewport.viewportId,
    status: 'skipped',
    finalUrl: null,
    httpStatus: null,
    contentType: null,
    error: reason,
    readiness: null,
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

async function newGuardedContext(
  browser: Browser,
  viewport: ViewportSpec,
  userAgent: string | null,
  origin: string,
  conditions: ContextConditions | null = null,
  cache: ResourceCache | null = null,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: conditions?.viewport ?? { width: viewport.width, height: viewport.height },
    isMobile: conditions?.isMobile ?? viewport.isMobile,
    hasTouch: conditions?.hasTouch ?? viewport.hasTouch,
    deviceScaleFactor: conditions?.deviceScaleFactor ?? viewport.deviceScaleFactor,
    ...(conditions?.forcedColors ? { forcedColors: conditions.forcedColors } : {}),
    ...(conditions?.reducedMotion ? { reducedMotion: conditions.reducedMotion } : {}),
    ...(userAgent ? { userAgent } : {}),
    acceptDownloads: false,
    serviceWorkers: 'block',
  });
  await guardContext(context, origin, cache);
  return context;
}

/** Contextos com a trava de navegação armada (depois do carregamento da página). */
const NAVIGATION_LOCKED = new WeakSet<BrowserContext>();

/**
 * Arma a trava do contexto descartável antes de uma interação: a partir daqui,
 * qualquer navegação de quadro principal (inclusive a primeira requisição de uma
 * janela nova) é abortada, e janelas abertas pela página são fechadas.
 */
function armNavigationLock(context: BrowserContext): void {
  NAVIGATION_LOCKED.add(context);
  // Fecha só janelas abertas pela página (com opener). Páginas criadas pelo próprio
  // motor no contexto (ex.: a página em branco que o @axe-core/playwright abre para
  // concluir a execução) não têm opener e não fazem requisição de rede.
  context.on('page', (opened) => {
    void opened
      .opener()
      .then((opener) => (opener ? opened.close() : undefined))
      .catch(() => undefined);
  });
}

/**
 * Regras de rede do contexto: uma única vez por contexto, para que os handlers não
 * se acumulem quando a mesma página é aberta várias vezes.
 */
async function guardContext(
  context: BrowserContext,
  origin: string,
  cache: ResourceCache | null = null,
): Promise<void> {
  await context.route('**/*', async (route) => {
    const request = route.request();
    const method = request.method();
    if (method !== 'GET' && method !== 'HEAD') return route.abort('blockedbyclient');
    let mainFrameNavigation: boolean;
    try {
      // Navegação do quadro principal: o quadro não tem pai.
      mainFrameNavigation = request.isNavigationRequest() && request.frame().parentFrame() === null;
    } catch {
      // Sem quadro associado: workers ou a primeira requisição de uma janela nova
      // (o quadro ainda não existe). Navegação sem quadro conhecido é tratada como
      // navegação de quadro principal, para não deixar passar a abertura de pop-ups.
      mainFrameNavigation = request.isNavigationRequest();
    }
    if (
      mainFrameNavigation &&
      (NAVIGATION_LOCKED.has(context) || new URL(request.url()).origin !== origin)
    ) {
      return route.abort('blockedbyclient');
    }
    if (cache && method === 'GET' && CACHEABLE_TYPES.has(request.resourceType())) {
      const url = request.url();
      const hit = cache.entries.get(url);
      if (hit) {
        cache.hits += 1;
        return route.fulfill({ status: hit.status, headers: hit.headers, body: hit.body });
      }
      try {
        // Sem seguir redirecionamento aqui: o cliente HTTP do Playwright lê os cookies do contexto
        // a cada salto e, com o contexto já fechado, a falha escapa sem tratamento e derruba o
        // processo. O 3xx vai para o navegador, que o segue (e a nova requisição passa por aqui).
        const resp = await route.fetch({ maxRedirects: 0 });
        const body = await resp.body();
        if (
          resp.status() === 200 &&
          body.length <= ResourceCache.MAX_ENTRY &&
          cache.bytes + body.length <= ResourceCache.MAX_TOTAL
        ) {
          const headers = { ...resp.headers() };
          delete headers['set-cookie'];
          cache.entries.set(url, { status: 200, headers, body });
          cache.bytes += body.length;
        }
        cache.misses += 1;
        return route.fulfill({ response: resp, body });
      } catch {
        // Falha ao buscar pelo cache: segue o caminho normal do navegador.
        return route.continue().catch(() => undefined);
      }
    }
    return route.continue();
  });
}

/** Espera máxima pelo evento load depois do DOM pronto. */
const LOAD_GRACE_MS = 15_000;

/** Fim da graça do evento load: espera máxima, em ms, antes de seguir sem ele (ver abrirPagina). */
function graceDoLoad(limits: AuditLimits): number {
  return Math.min(LOAD_GRACE_MS, limits.navigationTimeoutMs);
}

type NavResponse = Awaited<ReturnType<Page['goto']>>;

/** Página aberta com o DOM pronto; o load segue sendo aguardado em paralelo. */
interface AbertaPagina {
  page: Page;
  response: NavResponse;
  /** Resolve true quando o load dispara dentro da graça; false quando a graça estoura. */
  loadEvent: Promise<boolean>;
  loadFired: () => boolean;
  graceMs: number;
  /** Instante (performance.now) em que a graça termina, contado a partir do DOM pronto. */
  graceEndsAt: number;
}

function falhaDeCarga(viewport: ViewportSpec, error: string): PageLoad {
  return {
    viewportId: viewport.viewportId,
    status: 'failed',
    finalUrl: null,
    httpStatus: null,
    contentType: null,
    error,
    readiness: null,
  };
}

/** Navega até o DOM pronto e deixa o evento load em espera limitada (mesma graça de antes). */
async function abrirPagina(
  context: BrowserContext,
  url: string,
  limits: AuditLimits,
): Promise<AbertaPagina | { error: string }> {
  const page = await context.newPage();
  page.setDefaultTimeout(limits.checkTimeoutMs);
  let response: NavResponse;
  try {
    // DOM pronto basta para seguir; o evento load ganha uma espera limitada, porque widgets de
    // terceiros podem nunca deixá-lo disparar. A prontidão (readiness) confere a estabilidade.
    response = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: limits.navigationTimeoutMs,
    });
  } catch (error) {
    void page.close().catch(() => undefined);
    return { error: `erro de navegação: ${errorMessage(error)}` };
  }
  const graceMs = graceDoLoad(limits);
  let fired = false;
  const loadEvent = page.waitForLoadState('load', { timeout: graceMs }).then(
    () => {
      fired = true;
      return true;
    },
    () => false,
  );
  return {
    page,
    response,
    loadEvent,
    loadFired: () => fired,
    graceMs,
    graceEndsAt: performance.now() + graceMs,
  };
}

/** Valida origem, HTTP e tipo do conteúdo de uma página já aberta (fecha a página se inválida). */
async function validarCarga(
  aberta: AbertaPagina,
  origin: string,
  viewport: ViewportSpec,
): Promise<{ load: PageLoad; page?: Page }> {
  const { page, response } = aberta;
  const fail = (error: string, extra: Partial<PageLoad> = {}): { load: PageLoad } => {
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
        readiness: null,
      },
    };
  };

  const finalUrl = page.url();
  const httpStatus = response?.status() ?? null;
  const contentType =
    response?.headers()['content-type'] ?? (await page.evaluate(() => document.contentType));
  const meta = { finalUrl, httpStatus, contentType };

  if (new URL(finalUrl).origin !== origin) {
    return fail(`a página foi redirecionada para outra origem (${new URL(finalUrl).origin})`, meta);
  }
  if (httpStatus !== null && httpStatus >= 400) {
    return fail(`a página respondeu com HTTP ${httpStatus}`, meta);
  }
  if (!isHtmlContentType(contentType)) {
    return fail(`o conteúdo não é HTML (Content-Type: ${contentType ?? 'ausente'})`, meta);
  }
  return {
    load: {
      viewportId: viewport.viewportId,
      status: 'loaded',
      ...meta,
      error: null,
      readiness: null,
    },
    page,
  };
}

async function loadPage(
  context: BrowserContext,
  url: string,
  origin: string,
  limits: AuditLimits,
  viewport: ViewportSpec,
): Promise<{ load: PageLoad; page?: Page; loadObserved?: boolean }> {
  const aberta = await abrirPagina(context, url, limits);
  if ('error' in aberta) return { load: falhaDeCarga(viewport, aberta.error) };
  const loadObserved = await aberta.loadEvent;
  return { ...(await validarCarga(aberta, origin, viewport)), loadObserved };
}

/**
 * Página nova, carregada e levada ao estado da unidade. Com `ancora` (grupo elegível do estado
 * loaded), tenta liberar a página antes do load; se a liberação for recusada, segue na mesma
 * página pelo saldo da graça e pela prontidão original, a partir do zero.
 */
async function preparePage(
  context: BrowserContext,
  url: string,
  origin: string,
  limits: AuditLimits,
  viewport: ViewportSpec,
  stateId: StateId,
  trigger: StateTrigger | undefined,
  armForInteraction = false,
  requireStability = true,
  reference: string | undefined,
  ids: TimingContext,
  medir: <T>(event: Omit<TimingEvent, 'ms'>, work: () => Promise<T>) => Promise<T>,
  ancora?: ProbeReference,
): Promise<
  | {
      page: Page;
      finalUrl: string;
      anticipated: boolean;
      mutacoesAceitas?: number;
      motivoRetorno?: string;
    }
  | {
      page?: undefined;
      reason: string;
      stateFailure: boolean;
      antecipacaoFalhou?: boolean;
      motivoRetorno?: string;
    }
> {
  let page: Page;
  let finalUrl: string;
  let motivoRetorno: string | undefined;
  if (ancora) {
    const abertura = await medir(
      { kind: 'navigation', label: `${stateId} antecipada`, ...ids },
      () => abrirPagina(context, url, limits),
    );
    if ('error' in abertura) {
      return { reason: abertura.error, stateFailure: false, antecipacaoFalhou: true };
    }
    const aceite = await medir({ kind: 'readiness', label: `${stateId} antecipada`, ...ids }, () =>
      aceitarAntecipada(abertura.page, ancora, {
        loadFired: abertura.loadFired,
        deadlineAt: abertura.graceEndsAt,
        graceMs: abertura.graceMs,
      }),
    );
    if (aceite.ok) {
      const validada = await validarCarga(abertura, origin, viewport);
      if (!validada.page) {
        return {
          reason: `Página não carregada: ${validada.load.error ?? 'motivo desconhecido'}`,
          stateFailure: false,
          antecipacaoFalhou: true,
        };
      }
      if (armForInteraction) {
        // Grupo de interação: a trava de navegação vale a partir da liberação. A base de layout foi
        // gravada pela própria leitura que validou a liberação (mesma avaliação, sem nova leitura).
        armNavigationLock(context);
      }
      return {
        page: validada.page,
        finalUrl: validada.load.finalUrl as string,
        anticipated: true,
        mutacoesAceitas: aceite.mutacoesAceitas,
      };
    }
    // Liberação recusada: o saldo da graça e a prontidão original seguem na mesma página, desde que a
    // vigia tenha sido desarmada. Se não foi, a página não é reutilizável: a repetição parte de página
    // nova (e, por ser grupo dedicado, de contexto novo).
    motivoRetorno = aceite.motivo;
    if (!aceite.vigiaDesarmada) {
      await abertura.page.close().catch(() => undefined);
      return {
        reason: `Liberação antecipada recusada (${aceite.motivo}) e a vigia da página não foi desarmada; página descartada`,
        stateFailure: false,
        antecipacaoFalhou: true,
        motivoRetorno,
      };
    }
    await medir(
      { kind: 'navigation', label: `${stateId} saldo da graça do load`, ...ids },
      () => abertura.loadEvent,
    );
    const validada = await validarCarga(abertura, origin, viewport);
    if (!validada.page) {
      return {
        reason: `Página não carregada: ${validada.load.error ?? 'motivo desconhecido'}`,
        stateFailure: false,
        motivoRetorno,
      };
    }
    page = validada.page;
    finalUrl = validada.load.finalUrl as string;
  } else {
    const loaded = await medir({ kind: 'navigation', label: stateId, ...ids }, () =>
      loadPage(context, url, origin, limits, viewport),
    );
    if (!loaded.page) {
      return {
        reason: `Página não carregada: ${loaded.load.error ?? 'motivo desconhecido'}`,
        stateFailure: false,
      };
    }
    page = loaded.page;
    finalUrl = loaded.load.finalUrl as string;
  }
  const ready = await medir({ kind: 'readiness', label: stateId, ...ids }, () =>
    waitForReadiness(page, {
      timeoutMs: limits.readinessTimeoutMs,
      requireStability,
      ...(reference ? { referenceFingerprint: reference } : {}),
    }),
  );
  if (ready.status === 'not-ready') {
    await page.close().catch(() => undefined);
    return {
      reason: readinessReason(ready),
      stateFailure: false,
      ...(motivoRetorno !== undefined ? { motivoRetorno } : {}),
    };
  }
  if (stateId === 'loaded') {
    // Regras interativas no loaded: a trava é armada depois do carregamento.
    if (armForInteraction) armNavigationLock(context);
    return {
      page,
      finalUrl,
      anticipated: false,
      ...(motivoRetorno !== undefined ? { motivoRetorno } : {}),
    };
  }
  if (!trigger || !(INTERACTIVE_STATES as readonly string[]).includes(stateId)) {
    await page.close().catch(() => undefined);
    return { reason: `Estado ${stateId} não suportado nesta versão.`, stateFailure: true };
  }
  try {
    armNavigationLock(context);
    const entered = await medir({ kind: 'transition', label: stateId, ...ids }, () =>
      enterState(page, stateId as InteractiveState, trigger),
    );
    if (entered.reached) return { page, finalUrl, anticipated: false };
    await page.close().catch(() => undefined);
    return { reason: `Estado ${stateId} não alcançado: ${entered.detail}.`, stateFailure: true };
  } catch (error) {
    await page.close().catch(() => undefined);
    return {
      reason: `Estado ${stateId} não alcançado: ${errorMessage(error)}`,
      stateFailure: true,
    };
  }
}

function buildEvidence(input: EvidenceInput, ctx: EvidenceContext): Evidence {
  const v = ctx.viewport;
  // A descrição é da validação aplicada a esta unidade, não de toda a página: ver limitations.
  // Caminho original: a espera pelo load é limitada (evento ou fim da graça); a evidência não afirma
  // que o evento ocorreu, porque o resultado dele é observado por navegação e não é registrado aqui.
  const esperaLimitada =
    ctx.esperaCargaMs !== undefined
      ? `com espera limitada até o fim da graça de ${ctx.esperaCargaMs / 1000} s`
      : 'com espera limitada pelo fim da graça';
  const esperaDaPagina =
    ctx.prontidao === 'antecipada'
      ? `aguardar somente a prontidão, sem esperar o evento load (espera limitada pelo load: a regra roda antes dele); a liberação foi validada antes e depois desta regra (sem load, mesmo documento e URL, sem mutação do DOM, com texto, precondições e layout iguais à referência ou à base da liberação)${ctx.interativa ? '; foco e rolagem só são aceitos dentro da janela de entrada desta regra, atribuída por tempo e não por prova' : ''}`
      : ctx.prontidao === 'load-repetido'
        ? `aguardar o evento load, ${esperaLimitada} (grupo repetido em página nova após invalidação da via antecipada); se o evento não ocorrer nesse prazo, a regra roda sem ele`
        : `aguardar o evento load, ${esperaLimitada}; se o evento não ocorrer nesse prazo, a regra roda sem ele`;
  const stateStep =
    ctx.stateId === 'loaded'
      ? ctx.interativa
        ? `${esperaDaPagina} e executar somente a interação descrita abaixo.`
        : `${esperaDaPagina} e não interagir.`
      : `${esperaDaPagina} e levar a página ao estado ${ctx.stateId} (ver sampledPages.states).`;
  const evidence: Evidence = {
    requestedUrl: ctx.requestedUrl,
    finalUrl: ctx.finalUrl,
    viewportId: v.viewportId,
    stateId: ctx.stateId,
    reproduction: `Abrir ${ctx.finalUrl} no Chromium com ${ctx.conditions ? ctx.conditions.description : `viewport ${v.width}×${v.height}${v.isMobile ? ' (modo móvel com toque)' : ''}`}, ${stateStep} ${input.reproductionStep}`,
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
  if (input.ruleRef) evidence.ruleRef = input.ruleRef;
  if (input.screenshot) evidence.screenshot = input.screenshot;
  return evidence;
}

type EvidenceContext = Pick<CheckContext, 'viewport' | 'finalUrl' | 'requestedUrl' | 'stateId'> &
  Partial<Pick<CheckContext, 'conditions' | 'prontidao' | 'esperaCargaMs'>> & {
    /** Regra de interação: a reprodução exige a interação descrita, não "não interagir". */
    interativa?: boolean;
  };

function toOccurrence(
  input: OccurrenceInput,
  index: number,
  unitId: string,
  ctx: EvidenceContext,
): Occurrence {
  return {
    occurrenceId: `${unitId}#${index + 1}`,
    unitId,
    cause: input.cause,
    message: input.message,
    evidence: buildEvidence(input.evidence, ctx),
  };
}

function defaultCompleteness(meta: CheckMeta, status: string): Completeness {
  if (status === 'needs-review') {
    return meta.kind === 'assertion' && meta.automationLevel === 'human-review-required'
      ? 'complete'
      : 'partial';
  }
  return status === 'not-verified' ? 'partial' : 'complete';
}

/**
 * Executa uma regra numa unidade. Qualquer exceção, tempo esgotado ou resultado
 * incompatível com o tipo da regra vira `not-verified` com motivo, sem abortar a
 * auditoria.
 */
async function executeCheck(
  check: CheckDefinition,
  meta: CheckMeta,
  ctx: CheckContext,
  timeoutMs: number,
): Promise<UnitResult> {
  const started = performance.now();
  const failed = (reason: string) =>
    notVerifiedResult(
      {
        unitId: ctx.unitId,
        checkId: meta.id,
        pageId: ctx.pageId,
        stateId: ctx.stateId,
        viewportId: ctx.viewport.viewportId,
      },
      meta,
      reason,
      true,
      Math.round(performance.now() - started),
    );

  let raw: unknown;
  try {
    raw = await withTimeout(
      (check.run as (c: CheckContext) => Promise<unknown>)(ctx),
      timeoutMs,
      `a regra excedeu o tempo limite de ${timeoutMs} ms`,
    );
  } catch (error) {
    const prefix = error instanceof TimeoutError ? 'Tempo esgotado' : 'Erro ao executar a regra';
    return failed(`${prefix}: ${errorMessage(error)}`);
  }

  const schema = meta.kind === 'assertion' ? AssertionOutcomeSchema : InformationalOutcomeSchema;
  const outcome = schema.safeParse(raw);
  if (!outcome.success) {
    const detail = outcome.error.issues
      .map((i) => `${i.path.join('.') || 'resultado'}: ${i.message}`)
      .join('; ');
    return failed(
      `A regra devolveu um resultado inválido para o tipo ${meta.kind}: ${truncateText(detail, 200).text}`,
    );
  }

  const data = outcome.data;
  const contextoEvidencia: EvidenceContext = { ...ctx, interativa: check.interaction === true };
  const evidence = data.evidence.map((e) => buildEvidence(e, contextoEvidencia));
  const occurrences = data.occurrences.map((o, i) =>
    toOccurrence(o, i, ctx.unitId, contextoEvidencia),
  );
  const common = {
    unitId: ctx.unitId,
    checkId: meta.id,
    pageId: ctx.pageId,
    stateId: ctx.stateId,
    viewportId: ctx.viewport.viewportId,
    reason: data.reason,
    evidence,
    occurrences,
    durationMs: Math.round(performance.now() - started),
  };
  const candidate =
    meta.kind === 'assertion'
      ? {
          kind: 'assertion' as const,
          status: data.status,
          completeness:
            ('completeness' in data && data.completeness) || defaultCompleteness(meta, data.status),
          ...common,
          ...('subResults' in data && data.subResults ? { subResults: data.subResults } : {}),
        }
      : { kind: 'informational' as const, status: data.status, ...common };
  const validated = UnitResultSchema.safeParse(candidate);
  if (!validated.success) {
    const detail = validated.error.issues.map((i) => i.message).join('; ');
    return failed(`A regra devolveu um resultado inconsistente: ${truncateText(detail, 200).text}`);
  }
  if (validated.data.kind === 'assertion' && meta.kind === 'assertion') {
    const r = validated.data;
    if (
      meta.automationLevel === 'human-review-required' &&
      (r.status === 'passed' || r.status === 'failed')
    ) {
      return failed(`A regra human-review-required devolveu ${r.status}, que não é permitido.`);
    }
    if (meta.aggregator !== (r.subResults !== undefined)) {
      return failed(
        'A regra devolveu subResults incompatíveis com o seu tipo (agregadora ou não).',
      );
    }
  }
  return validated.data;
}

/**
 * Opções de lançamento com proxy de saída: sem a lista de exceção "<-loopback>", o Chromium
 * nunca envia endereços de loopback ao proxy; o WebRTC fica restrito a tráfego via proxy.
 */
export function egressLaunchOptions(proxy: string): { proxy: { server: string }; args: string[] } {
  return {
    proxy: { server: proxy },
    args: [
      '--proxy-bypass-list=<-loopback>',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--disable-quic',
    ],
  };
}

/** Resumo inspecionável da corrida load × prontidão desta execução (contadores por motivo). */
/** Saída da sondagem para a corrida: a referência, ou o motivo de não haver referência. */
type ProbeOutcome = { referencia: ProbeReference } | { motivo: string };

/**
 * Referência só com prontidão aceita, load observado e layout, URL e impressão digital da mesma
 * amostra. Falha na coleta extra não altera o resultado da sondagem: a unidade segue sem referência.
 */
function sondagemParaCorrida(
  ready: Awaited<ReturnType<typeof waitForReadiness>>,
  loadObservado: boolean,
): ProbeOutcome {
  if (ready.status !== 'ready') return { motivo: 'sondagem-sem-prontidao' };
  if (!loadObservado) return { motivo: 'sem-load-observado' };
  if (ready.layout === undefined || ready.url === undefined || ready.url === '') {
    return { motivo: 'coleta-falhou' };
  }
  return {
    referencia: { fingerprint: ready.fingerprint, layout: ready.layout, finalUrl: ready.url },
  };
}

/** Modo configurado sempre aparece, mesmo sem nenhum grupo do estado loaded (ativa ou desligada). */
function resumoAntecipacao(contagens: Record<string, number>, corridaAtiva: boolean): string {
  const partes = Object.entries(contagens)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([chave, valor]) => `${chave}=${valor}`);
  const semContagem = corridaAtiva
    ? 'nenhum grupo do estado loaded com referência elegível'
    : 'nenhum grupo do estado loaded nesta execução';
  return `Corrida load × prontidão (política ${READINESS_POLICY_VERSION}), modo ${
    corridaAtiva ? 'ativa' : 'desligada'
  }; contadores desta execução: ${partes.length > 0 ? partes.join('; ') : semContagem}.`;
}
