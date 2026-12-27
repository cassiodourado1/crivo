import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  chromium,
  request as playwrightRequest,
  type Browser,
  type BrowserContext,
  type Page,
  type Response,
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
import { criarPastaDeSaida } from './output.js';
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
  redactSensitiveHtml,
  redactUrlSecrets,
  truncateText,
  type AggregateEntry,
  type AssertionCheck,
  type CheckContext,
  type CheckDefinition,
  type ContextConditions,
  type EvidenceInput,
  type OccurrenceInput,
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
  DEFAULT_READINESS_TIMEOUT_MS,
  READINESS_METHOD,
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
  'Estados avaliados: loaded e, quando um gatilho genérico é detectado, menu-open e modal-open (um clique) e form-empty-validated (somente form.reportValidity(), sem envio). Cada unidade de estado interativo roda em contexto descartável próprio; regras declaradas somente de leitura e o axe-core (axe-wcag e axe-best-practice) compartilham a mesma página carregada, com o axe por último, e a página da sondagem é reaproveitada pelo primeiro grupo do estado loaded sem contexto dedicado, sem recarregar.',
  'Regras próprias rodam no estado loaded; o axe-core roda em todos os estados alcançados.',
  'As páginas auditadas são as URLs informadas ou, com descoberta, a home e as páginas selecionadas (ver target.discovery: método, fontes e páginas omitidas com motivo). A descoberta não garante representatividade de todos os modelos do site.',
  'Somente o documento principal é inspecionado pelas regras próprias; iframes ficam fora. O axe-core inspeciona os frames que conseguir alcançar.',
  'Páginas auditadas são apenas as selecionadas. Sub-recursos (scripts, estilos, fontes, imagens, CDNs), de qualquer origem, são carregados normalmente por GET/HEAD para não alterar a página avaliada; nenhuma regra é aplicada a eles.',
  'Requisições com método diferente de GET/HEAD (de qualquer origem) e navegações do quadro principal para outra origem são abortadas; nos estados interativos, qualquer navegação de quadro principal (inclusive a primeira requisição de janelas novas) é abortada e janelas novas são fechadas. Requisições GET disparadas pelo JavaScript da página continuam permitidas. Isso pode alterar o comportamento de algumas páginas.',
  'Redirecionamentos HTTP para outra origem são detectados após a resposta: a URL de destino chega a ser solicitada, mas a página é recusada e nenhuma regra é executada nela.',
  'Fora do grupo de observação (somente leitura e axe-core), cada regra roda numa página nova; ao estourar o tempo limite, a página é fechada, a regra interrompida e as seguintes do grupo recebem uma página nova. Regras com isolamento "context", interação ou condições próprias usam um contexto descartável próprio.',
  AUTOPLAY_POLICY,
  READINESS_METHOD,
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
  // A mensagem pode ecoar a URL navegada (falha de navegação vai para
  // loads[].error e para o motivo das unidades): redige segredo de URL
  // antes de truncar, senão o corte pode deixar um prefixo do segredo sem
  // o restante que o padrão de redação reconhece.
  return truncateText(redactUrlSecrets(raw.split('\n')[0] ?? raw), 300).text;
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
  // Pasta de capturas conferida antes do navegador: saída não gravável falha
  // rápido e claro, em vez de travar na primeira captura.
  if (options.artifactsDir) await criarPastaDeSaida(join(options.artifactsDir, 'capturas'));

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
    (page: Page, unitId: string, ids: TimingContext, nested: boolean): CheckContext['capture'] =>
    async (opts = {}) => {
      if (!options.artifactsDir) return null;
      const n = (captureCount.get(unitId) ?? 0) + 1;
      if (n > MAX_CAPTURES_PER_UNIT) return null;
      captureCount.set(unitId, n);
      const suffix = opts.name ? opts.name.replace(/[^a-z0-9-]+/gi, '_').slice(0, 40) : String(n);
      const name = `${unitId.replace(/[^a-z0-9-]+/gi, '_')}-${suffix}.png`;
      const dir = join(options.artifactsDir, 'capturas');
      await medir({ kind: 'capture', label: 'captura de evidência', ...ids, nested }, async () => {
        await criarPastaDeSaida(dir);
        await page.screenshot({
          path: join(dir, name),
          ...(opts.clip ? { clip: opts.clip } : {}),
        });
      });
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

  const sampledPages: SampledPage[] = targets.map((t) => ({
    pageId: t.pageId,
    requestedUrl: t.url,
    selection: t.selection,
    loads: [],
    states: [],
  }));

  // Orçamento por página/viewport: a fase 1 executa o baseline (loaded) de cada par até
  // uma cota local (75% da fatia justa do prazo), a fase 2 executa os estados interativos
  // detectados e a fase 3 retoma os grupos loaded adiados com o saldo. Sem isso, as
  // primeiras páginas consomem o prazo inteiro e as últimas nem começam.
  const quotaMs = (0.75 * limits.runTimeoutMs) / (targets.length * VIEWPORTS.length);
  interface PairWork {
    target: Target;
    viewport: ViewportSpec;
    sampled: SampledPage;
    ok: boolean;
    triggers: Partial<Record<InteractiveState, StateTrigger>>;
    interactiveStates: InteractiveState[];
    requireStability: boolean;
    reference: string | undefined;
    deferredLoaded: CheckDefinition[][];
    memoByState: Map<StateId, Map<string, Promise<unknown>>>;
    unreachableByState: Map<StateId, string>;
    reachedByState: Set<StateId>;
    /**
     * Página da sondagem (loaded + prontidão + detecção de gatilhos, só leitura), no
     * contexto compartilhado do par. Reaproveitada pelo primeiro grupo loaded sem
     * contexto dedicado; se não for usada (adiamento, grupo dedicado), é fechada.
     */
    probePage: { page: Page; finalUrl: string } | undefined;
  }
  const pairs: PairWork[] = [];
  let deferredAny = false;
  let pendingAfterCut = false;

  const stateGroups = (stateId: StateId, viewport: ViewportSpec): CheckDefinition[][] => {
    const stateChecks = options.checks.filter(
      (c) =>
        checkStates(c).includes(stateId) &&
        (c.viewports === undefined || c.viewports.includes(viewport.viewportId)),
    );
    // Grupo de observação: regras declaradas somente de leitura (sem interação nem
    // alteração da página) e regras de motor externo sem interação, condições nem
    // isolamento de contexto (axe-wcag e axe-best-practice) leem a mesma página
    // carregada; as demais, uma página (ou contexto) cada. Dentro do grupo, o motor
    // externo roda por último: ele injeta o próprio script na página, e as regras
    // somente de leitura devem observar a página como carregada.
    const groups = new Map<string, CheckDefinition[]>();
    for (const c of stateChecks) {
      const sharesObservation =
        !c.interaction &&
        c.isolation !== 'context' &&
        !c.conditions &&
        (c.readOnly === true || c.engine !== undefined);
      const key = sharesObservation ? 'observation' : `check:${c.meta.id}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    return [...groups.values()].map((group) =>
      [...group].sort((a, b) => Number(a.engine !== undefined) - Number(b.engine !== undefined)),
    );
  };

  const runGroups = async (
    pair: PairWork,
    stateId: StateId,
    groupList: CheckDefinition[][],
    sharedContext: BrowserContext | undefined,
    quotaStart: number | null,
  ): Promise<CheckDefinition[][]> => {
    const { target, viewport } = pair;
    const trigger = stateId === 'loaded' ? undefined : pair.triggers[stateId as InteractiveState];
    if (!pair.memoByState.has(stateId)) pair.memoByState.set(stateId, new Map());
    const memo = pair.memoByState.get(stateId) as Map<string, Promise<unknown>>;
    const interactive = stateId !== 'loaded';
    const deferred: CheckDefinition[][] = [];
    const quotaExceeded = () => quotaStart !== null && performance.now() - quotaStart >= quotaMs;
    for (const [groupIndex, group] of groupList.entries()) {
      const units = group.map((c) =>
        ensureUnit(c.meta.id, target.pageId, stateId, viewport.viewportId),
      );
      if (quotaExceeded()) {
        deferred.push(group);
        continue;
      }
      const unreachable = pair.unreachableByState.get(stateId) ?? null;
      const late = deadlineReason();
      if (late || unreachable) {
        if (late) pendingAfterCut = true;
        units.forEach((u) => notExecuted(u, late ?? (unreachable as string)));
        continue;
      }
      // Estados interativos: contexto descartável próprio por unidade de observação,
      // para que cookies, localStorage e efeitos do clique não cheguem às seguintes.
      const interacts = group.some((c) => c.interaction === true);
      const conditions = group[0]?.conditions?.(viewport) ?? null;
      const dedicated =
        interactive ||
        interacts ||
        conditions !== null ||
        group.some((c) => c.isolation === 'context');
      const ids = { pageId: target.pageId, viewportId: viewport.viewportId, stateId };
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
        : sharedContext;
      try {
        // Primeiro grupo loaded sem contexto dedicado reaproveita a página da
        // sondagem: mesmo contexto, viewport e URL, já carregada e com prontidão
        // aceita, e a detecção de gatilhos só lê o DOM. Recarregar repetiria a
        // mesma navegação e a mesma espera de prontidão. Grupos seguintes não
        // reaproveitam: a página envelheceria durante os grupos anteriores.
        const probe =
          stateId === 'loaded' && groupIndex === 0 && !dedicated ? pair.probePage : undefined;
        if (probe) pair.probePage = undefined;
        const prepared = probe
          ? { page: probe.page, finalUrl: probe.finalUrl }
          : await preparePage(
              runContext as BrowserContext,
              target.url,
              resolved.origin,
              limits,
              viewport,
              stateId,
              trigger,
              interacts,
              pair.requireStability,
              pair.reference,
              ids,
              medir,
            );
        if (!prepared.page) {
          // preparePage pode consumir o saldo do prazo e falhar já depois do
          // vencimento: revalidar o prazo primeiro nesse caminho, para as
          // pendentes ficarem not-verified com o motivo do prazo, não o da
          // falha.
          const lateAfterPrepare = deadlineReason();
          if (lateAfterPrepare) {
            pendingAfterCut = true;
            units.forEach((u) => notExecuted(u, lateAfterPrepare));
            if (prepared.stateFailure) pair.unreachableByState.set(stateId, prepared.reason);
            continue;
          }
          // Preparo inicial malsucedido também pode consumir a cota local
          // com saldo do prazo global (ex.: grupo posterior com contexto
          // dedicado falha depois da sondagem ok): adiar o grupo inteiro
          // para a retomada (fase 3, sem cota), como na recriação
          // malsucedida, em vez de marcá-lo not-verified fora da fase 3.
          // Não registrar unreachableByState aqui: isso barraria a retomada.
          if (quotaExceeded()) {
            deferred.push(group);
            continue;
          }
          units.forEach((u) => notExecuted(u, prepared.reason));
          if (prepared.stateFailure) pair.unreachableByState.set(stateId, prepared.reason);
          continue;
        }
        pair.reachedByState.add(stateId);
        let page: Page | null = prepared.page;
        let finalUrl = prepared.finalUrl;
        try {
          for (const [i, check] of group.entries()) {
            const unit = units[i] as PlanUnit;
            // Cota local conferida antes de admitir cada unidade, não só na
            // entrada do grupo: no grupo unificado de observação, a leitura
            // pode consumir a cota do par e o motor externo (axe, por
            // último) não é admitido na fase 1. As restantes são adiadas
            // como grupo, preservadas para a retomada com o saldo (fase 3),
            // em vez de rodarem fora da cota ou virarem not-verified.
            if (quotaExceeded()) {
              deferred.push(group.slice(i));
              break;
            }
            // Prazo conferido antes de cada unidade, não só na entrada do
            // grupo: no grupo de observação, a leitura pode consumir o saldo
            // e o motor externo (axe, por último) não começa após o
            // vencimento. As restantes ficam not-verified com o motivo.
            const lateUnit = deadlineReason();
            if (lateUnit) {
              pendingAfterCut = true;
              for (const rest of units.slice(i)) notExecuted(rest, lateUnit);
              break;
            }
            if (!page) {
              // A regra anterior do grupo estourou o tempo: página nova para a seguinte.
              const again = await preparePage(
                runContext as BrowserContext,
                target.url,
                resolved.origin,
                limits,
                viewport,
                stateId,
                trigger,
                interacts,
                pair.requireStability,
                pair.reference,
                ids,
                medir,
              );
              if (!again.page) {
                // Recriação malsucedida também pode ter consumido o saldo do
                // prazo: revalidar antes de seguir, senão esta unidade fica
                // com o motivo da falha (e, sendo a última, o corte nem é
                // registrado). As pendentes ficam not-verified com o prazo.
                const lateAfterFailedRecreate = deadlineReason();
                if (lateAfterFailedRecreate) {
                  pendingAfterCut = true;
                  for (const rest of units.slice(i)) notExecuted(rest, lateAfterFailedRecreate);
                  break;
                }
                // Recriação malsucedida também pode consumir a cota local
                // com saldo do prazo global: adiar esta unidade e as
                // restantes para a retomada (fase 3, sem cota), em vez de
                // marcar esta not-verified pela falha e só adiar as
                // seguintes quando a cota fosse conferida de novo.
                if (quotaExceeded()) {
                  deferred.push(group.slice(i));
                  break;
                }
                notExecuted(unit, again.reason);
                continue;
              }
              page = again.page;
              finalUrl = again.finalUrl;
              // Recriar a página pode consumir a cota local: conferir de novo
              // antes de admitir a unidade, adiando as restantes para a
              // retomada em vez de executá-las fora da cota.
              if (quotaExceeded()) {
                deferred.push(group.slice(i));
                break;
              }
              // Recriar a página pode consumir o saldo do prazo: conferir de
              // novo antes de executar, senão a próxima unidade começa depois
              // do vencimento. As pendentes ficam not-verified com o motivo.
              const lateAfterRecreate = deadlineReason();
              if (lateAfterRecreate) {
                pendingAfterCut = true;
                for (const rest of units.slice(i)) notExecuted(rest, lateAfterRecreate);
                break;
              }
            }
            const ctx: CheckContext = {
              page,
              unitId: unit.unitId,
              pageId: unit.pageId,
              stateId,
              viewport,
              requestedUrl: target.url,
              finalUrl,
              memo: <T>(key: string, compute: () => Promise<T>) => {
                if (!memo.has(key)) memo.set(key, compute());
                return memo.get(key) as Promise<T>;
              },
              triggers: pair.triggers,
              conditions,
              capture: captureFor(page, unit.unitId, { ...ids, checkId: check.meta.id }, true),
              timing: (label: string, ms: number) =>
                options.onTiming?.({
                  kind: 'rule-step',
                  label: `${check.meta.id}: ${label}`,
                  ms,
                  ...ids,
                  checkId: check.meta.id,
                  nested: true,
                }),
            };
            const result = await medir(
              { kind: 'check', label: check.meta.id, ...ids, checkId: check.meta.id },
              () =>
                executeCheck(
                  check,
                  metaById.get(check.meta.id) as CheckMeta,
                  ctx,
                  limits.checkTimeoutMs,
                ),
            );
            plan.set(unit.unitId, { ...stripReason(unit), executed: true });
            results.set(unit.unitId, result);
            if (result.status === 'not-verified' && result.reason.startsWith('Tempo esgotado')) {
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
      } finally {
        if (dedicated)
          await medir({ kind: 'close', label: 'fechar contexto descartável', ...ids }, () =>
            (runContext as BrowserContext).close().catch(() => undefined),
          );
      }
    }
    return deferred;
  };

  const failPair = (pair: PairWork, error: unknown): void => {
    const reason = `Falha no contexto do navegador: ${errorMessage(error)}`;
    if (!pair.sampled.loads.some((l) => l.viewportId === pair.viewport.viewportId)) {
      pair.sampled.loads.push({ ...skipped(pair.viewport, reason), status: 'failed' });
    }
    for (const unit of plan.values()) {
      if (
        unit.pageId === pair.target.pageId &&
        unit.viewportId === pair.viewport.viewportId &&
        !results.has(unit.unitId)
      ) {
        notExecuted(unit, reason);
      }
    }
    for (const record of pair.sampled.states) {
      if (record.viewportId !== pair.viewport.viewportId || record.status !== 'planned') continue;
      const reached = pair.reachedByState.has(record.stateId as InteractiveState);
      record.status = reached ? 'reached' : 'not-reached';
      if (!reached) record.detail = reason;
    }
    pair.ok = false;
    pair.deferredLoaded = [];
  };

  try {
    // Fase 1: sondagem e baseline loaded de cada par, até a cota local.
    for (const target of targets) {
      const sampled = sampledPages.find((p) => p.pageId === target.pageId) as SampledPage;
      for (const viewport of VIEWPORTS) {
        const pair: PairWork = {
          target,
          viewport,
          sampled,
          ok: false,
          triggers: {},
          interactiveStates: [],
          requireStability: false,
          reference: undefined,
          deferredLoaded: [],
          memoByState: new Map(),
          unreachableByState: new Map(),
          reachedByState: new Set(),
          probePage: undefined,
        };
        pairs.push(pair);
        const loadedUnits = stateGroups('loaded', viewport)
          .flat()
          .map((c) => ensureUnit(c.meta.id, target.pageId, 'loaded', viewport.viewportId));
        const skip = !browser ? 'Navegador indisponível.' : deadlineReason();
        if (skip || !browser) {
          if (skip && browser) pendingAfterCut = true;
          sampled.loads.push(skipped(viewport, skip ?? 'Navegador indisponível.'));
          loadedUnits.forEach((u) => notExecuted(u, skip ?? 'Navegador indisponível.'));
          continue;
        }

        let context: BrowserContext | undefined;
        const quotaStart = performance.now();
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
            waitForReadiness(probe.page as Page, { timeoutMs: limits.readinessTimeoutMs }),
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
          const { fingerprint: _fingerprint, ...observed } = ready;
          probe.load.readiness = { ...observed, screenshot: shot };
          if (ready.status === 'not-ready') {
            const reason = readinessReason(ready);
            const evidence: Evidence = {
              // A evidência é copiada para findings/relatório: segredo na
              // URL pedida ou final sai redigido, como no HTML da evidência.
              requestedUrl: redactUrlSecrets(target.url, { urlInteira: true }),
              finalUrl: redactUrlSecrets(probe.page.url(), { urlInteira: true }),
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
          pair.requireStability = ready.status === 'ready';
          pair.reference = ready.status === 'ready' ? ready.fingerprint : undefined;
          const wantsInteractive = options.checks.some(
            (c) =>
              checkStates(c).some((st) => st !== 'loaded') &&
              (c.viewports === undefined || c.viewports.includes(viewport.viewportId)),
          );
          // Detecção só lê o DOM; os gatilhos também servem às regras de teclado no loaded.
          try {
            pair.triggers = await medir(
              { kind: 'probe', label: 'detecção de gatilhos', ...ids },
              () => detectTriggers(probe.page as Page),
            );
          } catch (error) {
            limitations.push(
              `Detecção de estados falhou em ${target.pageId}/${viewport.viewportId}: ${errorMessage(error)}`,
            );
          }
          // A página da sondagem fica aberta para o primeiro grupo loaded sem
          // contexto dedicado reaproveitá-la (ver runGroups); se não for usada,
          // é fechada logo após a fase 1 deste par.
          pair.probePage = {
            page: probe.page as Page,
            finalUrl: probe.load.finalUrl as string,
          };

          if (wantsInteractive) {
            for (const state of INTERACTIVE_STATES) {
              const trigger = pair.triggers[state];
              sampled.states.push({
                viewportId: viewport.viewportId,
                stateId: state,
                status: trigger ? 'planned' : 'not-detected',
                trigger: trigger?.selector ?? null,
                detail: trigger
                  ? `gatilho detectado: "${truncateText(trigger.label || trigger.selector, 80).text}"`
                  : 'nenhum gatilho genérico detectado pelo método; estado não planejado',
              });
              if (trigger) {
                pair.interactiveStates.push(state);
                // Registra as unidades já na sondagem: o adiamento é da fila, não do plano.
                for (const group of stateGroups(state, viewport))
                  for (const c of group)
                    ensureUnit(c.meta.id, target.pageId, state, viewport.viewportId);
              }
            }
          }
          pair.ok = true;
          pair.deferredLoaded = await runGroups(
            pair,
            'loaded',
            stateGroups('loaded', viewport),
            context,
            quotaStart,
          );
          if (pair.deferredLoaded.length > 0) deferredAny = true;
          const sondaNaoUsada = pair.probePage;
          if (sondaNaoUsada) {
            pair.probePage = undefined;
            await medir({ kind: 'close', label: 'fechar página da sondagem', ...ids }, () =>
              sondaNaoUsada.page.close().catch(() => undefined),
            );
          }
        } catch (error) {
          failPair(pair, error);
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

    // Fase 2: estados interativos detectados, com os gatilhos da sondagem revalidados
    // na página nova de cada grupo (preparePage/enterState).
    for (const pair of pairs) {
      if (!pair.ok) continue;
      try {
        for (const stateId of pair.interactiveStates) {
          await runGroups(pair, stateId, stateGroups(stateId, pair.viewport), undefined, null);
          const record = pair.sampled.states.find(
            (st) => st.viewportId === pair.viewport.viewportId && st.stateId === stateId,
          );
          if (record) {
            const reached = pair.reachedByState.has(stateId);
            record.status = reached ? 'reached' : 'not-reached';
            if (!reached) {
              const reason = pair.unreachableByState.get(stateId) ?? deadlineReason() ?? undefined;
              if (reason) record.detail = reason;
            }
          }
        }
      } catch (error) {
        failPair(pair, error);
      }
    }

    // Fase 3: grupos loaded adiados pela cota, com o saldo do prazo e contexto novo.
    for (const pair of pairs) {
      if (!pair.ok || pair.deferredLoaded.length === 0) continue;
      let context: BrowserContext | undefined;
      try {
        if (browser && !deadlineReason()) {
          context = await medir(
            {
              kind: 'context',
              label: 'contexto da retomada',
              pageId: pair.target.pageId,
              viewportId: pair.viewport.viewportId,
            },
            () =>
              newGuardedContext(browser, pair.viewport, userAgent, resolved.origin, null, cache),
          );
        }
        await runGroups(pair, 'loaded', pair.deferredLoaded, context, null);
        pair.deferredLoaded = [];
      } catch (error) {
        failPair(pair, error);
      } finally {
        const contextoRetomada = context;
        if (contextoRetomada)
          await medir(
            {
              kind: 'close',
              label: 'fechar contexto da retomada',
              pageId: pair.target.pageId,
              viewportId: pair.viewport.viewportId,
            },
            () => contextoRetomada.close().catch(() => undefined),
          );
      }
    }
    if (deferredAny) {
      limitations.push(
        `Orçamento por página/viewport: o baseline (loaded) de cada par roda primeiro até uma cota local de ${(quotaMs / 1000).toFixed(quotaMs < 10_000 ? 1 : 0)} s (75% da fatia justa do prazo da execução); os estados interativos rodam em seguida e os grupos loaded adiados são retomados com o saldo. Unidade já admitida pode passar da cota e do prazo; nenhuma unidade nova começa depois do prazo.`,
      );
    }
    if (pendingAfterCut) {
      limitations.push(
        'O prazo da execução esgotou com trabalho pendente: unidades não iniciadas ficaram not-verified com o motivo, sem admissão de unidades novas depois do corte.',
      );
    }
  } finally {
    const navegador = browser;
    if (navegador)
      await medir({ kind: 'close', label: 'fechar navegador' }, () =>
        navegador.close().catch(() => undefined),
      );
  }

  // Ordem canônica do plano/resultados: página, viewport, estado e regra, independente
  // da ordem em que as fases executaram os grupos.
  const canonicalUnits = (units: PlanUnit[]): PlanUnit[] => {
    const pageOrder = new Map(targets.map((t, i) => [t.pageId, i]));
    const viewportOrder = new Map(VIEWPORTS.map((v, i) => [v.viewportId, i]));
    const stateOrder = new Map(
      (['loaded', ...INTERACTIVE_STATES] as StateId[]).map((st, i) => [st, i]),
    );
    const checkOrder = new Map(options.checks.map((c, i) => [c.meta.id, i]));
    return [...units].sort(
      (a, b) =>
        (pageOrder.get(a.pageId) ?? 0) - (pageOrder.get(b.pageId) ?? 0) ||
        (viewportOrder.get(a.viewportId) ?? 0) - (viewportOrder.get(b.viewportId) ?? 0) ||
        (stateOrder.get(a.stateId) ?? 0) - (stateOrder.get(b.stateId) ?? 0) ||
        (checkOrder.get(a.checkId) ?? 0) - (checkOrder.get(b.checkId) ?? 0),
    );
  };

  // Agregação entre páginas (ex.: títulos repetidos), por regra, viewport e estado.
  const tAgregacao = performance.now();
  for (const check of options.checks) {
    const aggregate = (check as AssertionCheck).aggregate?.bind(check);
    if (check.meta.kind !== 'assertion' || !aggregate) continue;
    const meta = metaById.get(check.meta.id) as CheckMeta;
    const entries: AggregateEntry[] = canonicalUnits([...plan.values()])
      .map((u) => results.get(u.unitId))
      .filter(
        (r): r is UnitResult =>
          r !== undefined && r.checkId === check.meta.id && plan.get(r.unitId)?.executed === true,
      )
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
  const finalUnits = canonicalUnits([...plan.values()]);
  const resultList = finalUnits.map((u) => results.get(u.unitId) as UnitResult);
  const executed = finalUnits.filter((u) => u.executed).length;
  const groupedFindings = groupFindings(resultList);
  const axe = options.checks.find((c) => c.engine?.name === 'axe-core')?.engine;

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
    let mainFrameNavigation: boolean;
    let frameUrl: string | null = null;
    try {
      // Navegação do quadro principal: o quadro não tem pai.
      mainFrameNavigation = request.isNavigationRequest() && request.frame().parentFrame() === null;
      frameUrl = request.frame().url();
    } catch {
      // Sem quadro associado: workers ou a primeira requisição de uma janela nova
      // (o quadro ainda não existe). Navegação sem quadro conhecido é tratada como
      // navegação de quadro principal, para não deixar passar a abertura de pop-ups.
      mainFrameNavigation = request.isNavigationRequest();
    }
    if (method !== 'GET' && method !== 'HEAD') {
      // POST só como auto-post de navegação do quadro principal para o próprio
      // caminho atual do mesmo host autorizado (ex.: IntraWeb). POST em iframe, sem
      // quadro, para outro caminho/host ou após a trava segue barrado.
      let allowedPost = false;
      try {
        const target = new URL(request.url());
        const current = frameUrl ? new URL(frameUrl) : null;
        allowedPost =
          method === 'POST' &&
          mainFrameNavigation &&
          !NAVIGATION_LOCKED.has(context) &&
          current !== null &&
          target.hostname === new URL(origin).hostname &&
          target.origin === current.origin &&
          target.pathname === current.pathname;
      } catch {
        // mantém barrado
      }
      if (!allowedPost) return route.abort('blockedbyclient');
    }
    if (mainFrameNavigation) {
      const target = new URL(request.url());
      const base = new URL(origin);
      // Exceção restrita: redirect/meta refresh do destino autorizado para o
      // mesmo host em outra porta (ex.: site que só responde em :8888). Host
      // diferente continua barrado; a trava de interação não muda.
      const sameHostOtherPort =
        target.hostname === base.hostname &&
        (target.protocol === 'http:' || target.protocol === 'https:');
      if (NAVIGATION_LOCKED.has(context) || (target.origin !== origin && !sameHostOtherPort)) {
        return route.abort('blockedbyclient');
      }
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

async function loadPage(
  context: BrowserContext,
  url: string,
  origin: string,
  limits: AuditLimits,
  viewport: ViewportSpec,
): Promise<{ load: PageLoad; page?: Page }> {
  const page = await context.newPage();
  page.setDefaultTimeout(limits.checkTimeoutMs);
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

  let response;
  // Resposta final da navegação principal: após meta refresh/POST a resposta do
  // goto é a inicial e não pode mascarar um 404 da página final.
  let finalResponse: Response | undefined;
  page.on('response', (resp) => {
    try {
      const req = resp.request();
      if (req.isNavigationRequest() && req.frame().parentFrame() === null) finalResponse = resp;
    } catch {
      // sem quadro: ignora
    }
  });
  try {
    // DOM pronto basta para seguir; o evento load ganha uma espera limitada, porque widgets de
    // terceiros podem nunca deixá-lo disparar. A prontidão (readiness) confere a estabilidade.
    response = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: limits.navigationTimeoutMs,
    });
    await page
      .waitForLoadState('load', { timeout: Math.min(LOAD_GRACE_MS, limits.navigationTimeoutMs) })
      .catch(() => undefined);
    // Meta refresh (ex.: destino que só responde em outra porta): o goto retorna
    // na página inicial vazia e a prontidão amostaria a transição. Aguarda a
    // navegação do refresh assentar antes de declarar a página carregada.
    for (let i = 0; i < 20; i += 1) {
      const refreshing = await page
        .evaluate(() => !!document.querySelector('meta[http-equiv="refresh" i]'))
        .catch(() => false);
      if (!refreshing) break;
      await page.waitForLoadState('load', { timeout: 2_000 }).catch(() => undefined);
      await page.waitForTimeout(250).catch(() => undefined);
    }
  } catch (error) {
    return fail(`erro de navegação: ${errorMessage(error)}`);
  }

  const finalUrl = page.url();
  const effectiveResponse =
    finalResponse && finalResponse.url() === finalUrl ? finalResponse : (finalResponse ?? response);
  const httpStatus = effectiveResponse?.status() ?? null;
  const contentType =
    effectiveResponse?.headers()['content-type'] ??
    (await page.evaluate(() => document.contentType));
  const meta = { finalUrl, httpStatus, contentType };

  if (/^(chrome-error|about:neterror|edge-error):/.test(finalUrl)) {
    return fail(
      'a navegação foi bloqueada e o navegador caiu numa página de erro; o conteúdo do destino não foi alcançado',
      meta,
    );
  }
  const finalParsed = new URL(finalUrl);
  const baseParsed = new URL(origin);
  if (finalParsed.origin !== origin && finalParsed.hostname !== baseParsed.hostname) {
    return fail(`a página foi redirecionada para outra origem (${finalParsed.origin})`, meta);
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

/** Página nova, carregada e levada ao estado da unidade. */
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
): Promise<
  { page: Page; finalUrl: string } | { page?: undefined; reason: string; stateFailure: boolean }
> {
  const loaded = await medir({ kind: 'navigation', label: stateId, ...ids }, () =>
    loadPage(context, url, origin, limits, viewport),
  );
  if (!loaded.page) {
    return {
      reason: `Página não carregada: ${loaded.load.error ?? 'motivo desconhecido'}`,
      stateFailure: false,
    };
  }
  const page = loaded.page;
  const finalUrl = loaded.load.finalUrl as string;
  const ready = await medir({ kind: 'readiness', label: stateId, ...ids }, () =>
    waitForReadiness(page, {
      timeoutMs: limits.readinessTimeoutMs,
      requireStability,
      ...(reference ? { referenceFingerprint: reference } : {}),
    }),
  );
  if (ready.status === 'not-ready') {
    await page.close().catch(() => undefined);
    return { reason: readinessReason(ready), stateFailure: false };
  }
  if (stateId === 'loaded') {
    // Regras interativas no loaded: a trava é armada depois do carregamento.
    if (armForInteraction) armNavigationLock(context);
    return { page, finalUrl };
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
    if (entered.reached) return { page, finalUrl };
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
  const stateStep =
    ctx.stateId === 'loaded'
      ? 'aguardar o evento load e não interagir.'
      : `aguardar o evento load e levar a página ao estado ${ctx.stateId} (ver sampledPages.states).`;
  // requestedUrl/finalUrl/reproduction são gravados nos findings: segredo
  // embutido na URL (token na query, credencial no userinfo) sai redigido,
  // como já acontecia com o HTML e a medição da evidência.
  const finalUrl = redactUrlSecrets(ctx.finalUrl, { urlInteira: true });
  const evidence: Evidence = {
    requestedUrl: redactUrlSecrets(ctx.requestedUrl, { urlInteira: true }),
    finalUrl,
    viewportId: v.viewportId,
    stateId: ctx.stateId,
    reproduction: redactUrlSecrets(
      `Abrir ${finalUrl} no Chromium com ${ctx.conditions ? ctx.conditions.description : `viewport ${v.width}×${v.height}${v.isMobile ? ' (modo móvel com toque)' : ''}`}, ${stateStep} ${input.reproductionStep}`,
    ),
  };
  if (input.selector) evidence.selector = input.selector;
  if (input.html !== undefined) {
    const { text, truncated } = truncateText(redactUrlSecrets(redactSensitiveHtml(input.html)));
    evidence.htmlSnippet = text;
    evidence.htmlTruncated = truncated;
  }
  if (input.measurement) {
    evidence.measurement =
      typeof input.measurement.value === 'string'
        ? { ...input.measurement, value: redactUrlSecrets(input.measurement.value) }
        : input.measurement;
  }
  if (input.threshold) evidence.threshold = input.threshold;
  if (input.suggestion) evidence.suggestion = input.suggestion;
  if (input.ruleRef) evidence.ruleRef = input.ruleRef;
  if (input.screenshot) evidence.screenshot = input.screenshot;
  return evidence;
}

type EvidenceContext = Pick<CheckContext, 'viewport' | 'finalUrl' | 'requestedUrl' | 'stateId'> &
  Partial<Pick<CheckContext, 'conditions'>>;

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
  const evidence = data.evidence.map((e) => buildEvidence(e, ctx));
  const occurrences = data.occurrences.map((o, i) => toOccurrence(o, i, ctx.unitId, ctx));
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
