import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  chromium,
  request as playwrightRequest,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Frame,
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
  evaluateWithoutGesture,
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
import {
  CLOSE_GRACE_MS,
  comPrazo,
  fecharComGraca,
  OPERATION_TIMEOUT_MS,
  PrazoEsgotadoError,
} from './prazo.js';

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
  /**
   * Teto de cada operação em volta da regra (criar contexto/página, leitura
   * CDP, detecção de gatilhos, entrada em estado, captura de evidência).
   * Vencido, a unidade afetada fica not-verified com o motivo; a auditoria
   * segue e o estado terminal é alcançado (caso 03).
   */
  operationTimeoutMs: number;
  /** Graça para fechar página/contexto/navegador antes de seguir sem esperar. */
  closeGraceMs: number;
}

export const DEFAULT_LIMITS: AuditLimits = {
  maxPages: 10,
  navigationTimeoutMs: 30_000,
  checkTimeoutMs: 30_000,
  runTimeoutMs: 20 * 60_000,
  readinessTimeoutMs: DEFAULT_READINESS_TIMEOUT_MS,
  operationTimeoutMs: OPERATION_TIMEOUT_MS,
  closeGraceMs: CLOSE_GRACE_MS,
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
   * Autorização explícita, por execução, do auto-post de pouso: se o destino
   * redirecionar para outra porta do mesmo host e a página se postar para criar
   * sessão (ex.: IntraWeb), um único envio desse formulário é aceito nas
   * condições estreitas da guarda. Padrão: falso — sem opt-in, nenhum POST sai.
   */
  allowLandingAutoPost?: boolean;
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
  'Páginas auditadas são apenas as selecionadas. Sub-recursos (scripts, estilos, fontes, imagens, CDNs), de qualquer origem, são carregados normalmente por GET/HEAD para não alterar a página avaliada; nenhuma regra é aplicada a eles. Sub-recurso para o mesmo host em porta não padrão só é aceito a partir de documento já nessa mesma origem: a autorização de redirect não é herdada por sub-recursos.',
  'Requisições com método diferente de GET/HEAD (de qualquer origem) e navegações do quadro principal para outra origem são abortadas, com uma exceção estreita só durante o carregamento inicial da página pedida: redirect/meta refresh do destino autorizado para o mesmo host em uma única outra porta (sem downgrade https para http) e, somente com autorização explícita por execução, para completar esse pouso (ex.: IntraWeb), um único auto-post de formulário do quadro principal para o próprio caminho atual, só depois do pouso na outra porta (ou em origem não padrão pedida explicitamente). Fora do carregamento inicial, navegação comum para outra porta e qualquer POST são abortados. Nos estados interativos, qualquer navegação de quadro principal (inclusive a primeira requisição de janelas novas) é abortada e janelas novas são fechadas. Requisições GET disparadas pelo JavaScript da página continuam permitidas. Isso pode alterar o comportamento de algumas páginas.',
  'Redirecionamentos HTTP da navegação principal e de sub-recursos do mesmo host são conferidos salto a salto antes de serem seguidos: destino em outra origem, outra porta não fixada ou com downgrade https para http é abortado sem ser solicitado, e a página é recusada sem executar regras nela.',
  'Fora do grupo de observação (somente leitura e axe-core), cada regra roda numa página nova; ao estourar o tempo limite, a página é fechada, a regra interrompida e as seguintes do grupo recebem uma página nova. Regras com isolamento "context", interação ou condições próprias usam um contexto descartável próprio.',
  'Operações em volta das regras (criar contexto e página, leitura CDP, amostra de prontidão, detecção de gatilhos, entrada em estado, captura de evidência) têm prazo próprio, e fechamentos têm graça limitada: operação pendurada vira unidade not-verified com o motivo, sem impedir o término da auditoria.',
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
  // Prazo de uma operação de entorno: o teto próprio da operação. Unidade já
  // admitida pode passar do orçamento da execução por esse teto (como já
  // podia passar executando a regra); nenhuma unidade nova começa depois do
  // orçamento, e a reserva para finalização/terminal é do servidor/worker.
  const prazoOperacao = () => limits.operationTimeoutMs;
  const fechar = (recurso: { close(): Promise<unknown> }) =>
    fecharComGraca(() => recurso.close(), limits.closeGraceMs);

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
        // Captura com prazo próprio (corrida): dentro de regra, o estouro
        // vira not-verified da unidade; na sondagem, a evidência fica sem
        // imagem. Nunca pendura a auditoria.
        await comPrazo('captura de evidência', prazoOperacao(), () =>
          page.screenshot({
            path: join(dir, name),
            ...(opts.clip ? { clip: opts.clip } : {}),
          }),
        );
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
      discover(
        browser,
        home,
        requestedPages,
        userAgent,
        limits,
        options.egressProxy,
        options.allowLandingAutoPost === true,
      ),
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
              options.allowLandingAutoPost === true,
              options.egressProxy,
              prazoOperacao(),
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
              prazoOperacao,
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
                prazoOperacao,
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
                fechar(pendente),
              );
              page = null;
            }
          }
        } finally {
          const aberta = page;
          if (aberta)
            await medir({ kind: 'close', label: 'fechar página', ...ids }, () => fechar(aberta));
        }
      } finally {
        if (dedicated)
          await medir({ kind: 'close', label: 'fechar contexto descartável', ...ids }, () =>
            fechar(runContext as BrowserContext),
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
            newGuardedContext(
              browser,
              viewport,
              userAgent,
              resolved.origin,
              null,
              cache,
              options.allowLandingAutoPost === true,
              options.egressProxy,
              prazoOperacao(),
            ),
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
            await fechar(probe.page);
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
              () => detectTriggers(probe.page as Page, prazoOperacao()),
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
              fechar(sondaNaoUsada.page),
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
              () => fechar(contextoViewport),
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
              newGuardedContext(
                browser,
                pair.viewport,
                userAgent,
                resolved.origin,
                null,
                cache,
                options.allowLandingAutoPost === true,
                options.egressProxy,
                prazoOperacao(),
              ),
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
            () => fechar(contextoRetomada),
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
      await medir({ kind: 'close', label: 'fechar navegador' }, () => fechar(navegador));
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
  allowLandingAutoPost = false,
): Promise<Awaited<ReturnType<typeof discoverPages>>> {
  const desktop = VIEWPORTS[1] as ViewportSpec;
  let menuLinks: string[] = [];
  let menuError: string | null = browser ? null : 'navegador indisponível';
  if (browser) {
    const context = await newGuardedContext(
      browser,
      desktop,
      userAgent,
      home.origin,
      null,
      null,
      allowLandingAutoPost,
      egressProxy,
      limits.operationTimeoutMs,
    );
    try {
      // Uma segunda tentativa: a primeira visita (cache frio) pode estourar o tempo.
      let loaded = await loadPage(context, home.href, home.origin, limits, desktop);
      if (!loaded.page && /erro de navegação/.test(loaded.load.error ?? '')) {
        loaded = await loadPage(context, home.href, home.origin, limits, desktop);
      }
      if (loaded.page) {
        await waitForReadiness(loaded.page, { timeoutMs: limits.readinessTimeoutMs });
        menuLinks = await readMenuLinks(loaded.page, limits.operationTimeoutMs).catch(
          (error: unknown) => {
            menuError = `leitura do menu falhou: ${errorMessage(error)}`;
            return [];
          },
        );
      } else {
        menuError = `home não carregada: ${loaded.load.error ?? 'motivo desconhecido'}`;
      }
    } finally {
      await fecharComGraca(() => context.close(), limits.closeGraceMs);
    }
  }
  const request = await comPrazo(
    'contexto de requisições da descoberta',
    limits.operationTimeoutMs,
    () =>
      playwrightRequest.newContext({
        ...(userAgent ? { userAgent } : {}),
        ...(egressProxy ? { proxy: { server: egressProxy } } : {}),
      }),
  );
  try {
    return await discoverPages({ home, requestedPages, request, menuLinks, menuError });
  } finally {
    await fecharComGraca(() => request.dispose(), limits.closeGraceMs);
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
    await fecharComGraca(() => context.close());
  }
}

/**
 * Contexto novo já com a guarda armada, com prazo total para criação +
 * guarda. Exportado para a regressão do caso 03 (parecer Codex 2026-12-29):
 * se `browser.newContext` resolve mas `guardContext` pendura ou rejeita, o
 * contexto já adquirido é fechado com graça (uma única vez) em vez de vazar;
 * contexto que só aparece depois do prazo é fechado ao chegar e nunca é
 * usado, e a guarda nem começa se o prazo já venceu.
 */
export async function newGuardedContext(
  browser: Browser,
  viewport: ViewportSpec,
  userAgent: string | null,
  origin: string,
  conditions: ContextConditions | null = null,
  cache: ResourceCache | null = null,
  allowLandingAutoPost = false,
  egressProxy?: string,
  timeoutMs: number = OPERATION_TIMEOUT_MS,
): Promise<BrowserContext> {
  let adquirido: BrowserContext | undefined;
  let prazoVencido = false;
  let fechamento: Promise<boolean> | undefined;
  /** Fecha o contexto adquirido no máximo uma vez, com graça. */
  const fecharAdquirido = (): Promise<boolean> => {
    if (!adquirido) return Promise.resolve(false);
    const context = adquirido;
    fechamento ??= fecharComGraca(() => context.close());
    return fechamento;
  };
  const criacao = (async (): Promise<BrowserContext> => {
    adquirido = await browser.newContext({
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
    if (prazoVencido) {
      // Chegou depois do prazo: fecha e descarta, sem armar a guarda.
      await fecharAdquirido();
      throw new PrazoEsgotadoError('criação de contexto do navegador', timeoutMs);
    }
    try {
      await guardContext(adquirido, origin, cache, allowLandingAutoPost, egressProxy, userAgent);
    } catch (error) {
      // Guarda rejeitou (ou o contexto foi fechado pelo prazo com a guarda
      // pendurada): o contexto adquirido não vaza.
      await fecharAdquirido();
      throw error;
    }
    return adquirido;
  })();
  try {
    return await comPrazo('criação de contexto do navegador', timeoutMs, criacao);
  } catch (error) {
    prazoVencido = true;
    // Guarda pendurada com contexto já adquirido: fecha agora, sem esperar
    // a guarda assentar. Se o contexto ainda não chegou, o fechamento fica
    // registrado para quando a criação resolver (prazoVencido acima) ou
    // para o resultado tardio abaixo.
    void fecharAdquirido();
    criacao.then(() => fecharAdquirido()).catch(() => undefined);
    throw error;
  }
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
      .then((opener) => (opener ? fecharComGraca(() => opened.close()) : undefined))
      .catch(() => undefined);
  });
}

/**
 * Estado da guarda por contexto. A exceção de outra porta é vinculada à cadeia
 * de carregamento inicial de uma página específica (a que loadPage abriu):
 * fora dela, navegação comum para outra porta e POST são abortados. A primeira
 * outra porta alcançada fica fixada para o contexto; uma segunda porta do
 * mesmo host nunca é aceita.
 */
interface LoadChain {
  page: Page;
  postUsed: boolean;
  postRedirects: number;
  crossings: number;
}
interface GuardState {
  pinnedOrigin: string | null;
  chain: LoadChain | null;
  allowAutoPost: boolean;
  /** Dependências exatas declaradas no corpo de recurso com integrity
   * redirecionado (import de módulo, url/@import de CSS): o navegador
   * resolve cada uma na URL inicial e só ela é remapeada para o destino.
   * Pedido independente, mesmo do mesmo tipo e diretório, não é trocado. */
  integrityDeps: { from: string; to: string; kind: string; parent: string }[];
  /** Iniciador de cada pedido pelo requestId do CDP Network: identidade
   * comum com o networkId do Fetch.requestPaused da mesma requisição,
   * vínculo que não depende do Referer nem da ordem dos eventos. */
  initiators: Map<
    string,
    {
      initiatorUrl: string | null;
      documentUrl: string | null;
      url: string;
      previousUrl: string | null;
      at: number;
      hops: number;
    }
  >;
  /** Páginas cuja sessão CDP já tem Fetch ativo para mídia/eventsource:
   * só nelas a guarda de rota pode deixar o navegador buscar o stream,
   * porque cada salto de redirect pausa no Fetch e é conferido antes de
   * ser solicitado. Sem isso, mídia/eventsource caem na busca bufferizada
   * da guarda. */
  streamFetchPages: WeakSet<Page>;
  /** Promessa do attach CDP de cada página, para loadPage esperar o Fetch
   * de mídia/eventsource estar ativo antes de navegar. Sem a espera, a
   * corrida entre attach e goto derruba a primeira mídia da página para a
   * busca bufferizada, que trava o elemento e distorce o autoplay. */
  streamFetchReady: WeakMap<Page, Promise<void>>;
}
const GUARD_STATE = new WeakMap<BrowserContext, GuardState>();

function guardState(context: BrowserContext): GuardState {
  let state = GUARD_STATE.get(context);
  if (!state) {
    state = {
      pinnedOrigin: null,
      chain: null,
      allowAutoPost: false,
      integrityDeps: [],
      initiators: new Map(),
      streamFetchPages: new WeakSet(),
      streamFetchReady: new WeakMap(),
    };
    GUARD_STATE.set(context, state);
  }
  return state;
}

/**
 * Registra as dependências relativas declaradas no corpo de um recurso com
 * integrity entregue sob a URL inicial: cada referência é resolvida na URL
 * inicial (o pedido que o navegador fará) e na URL final do redirect (o
 * destino do remapeamento). Só essas URLs exatas são remapeadas depois.
 */
function registerIntegrityDeps(
  state: GuardState,
  kind: string,
  body: string,
  originalUrl: string,
  finalUrl: string,
): void {
  const refs: string[] = [];
  if (kind === 'script') {
    for (const re of [
      /\bfrom\s*(['"])((?:\.|\/)[^'"]*)\1/g,
      /\bimport\s*(['"])((?:\.|\/)[^'"]*)\1/g,
      /\bimport\s*\(\s*(['"])((?:\.|\/)[^'"]*)\1/g,
      /\b(?:Worker|SharedWorker|importScripts)\s*\(\s*(['"])((?:\.|\/)[^'"]*)\1/g,
    ]) {
      for (const m of body.matchAll(re)) refs.push(m[2] as string);
    }
  } else if (kind === 'stylesheet') {
    for (const m of body.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
      refs.push((m[2] as string).trim());
    }
    for (const m of body.matchAll(/@import\s+(['"])([^'"]+)\1/gi)) {
      refs.push((m[2] as string).trim());
    }
  }
  for (const ref of refs) {
    if (/^(data:|blob:|https?:|\/\/|#)/i.test(ref)) continue;
    try {
      const from = new URL(ref, originalUrl);
      const to = new URL(ref, finalUrl);
      from.hash = '';
      to.hash = '';
      if (from.href === to.href) continue;
      const parent = new URL(originalUrl);
      parent.hash = '';
      if (
        !state.integrityDeps.some(
          (d) => d.from === from.href && d.to === to.href && d.parent === parent.href,
        )
      ) {
        state.integrityDeps.push({ from: from.href, to: to.href, kind, parent: parent.href });
      }
    } catch {
      // referência inválida: o navegador também não a resolve
    }
  }
}

/**
 * Origem onde o auto-post de pouso é aceito: a outra porta fixada após o
 * redirect autorizado, ou uma origem não padrão pedida explicitamente pelo
 * usuário (CLI local; no servidor a URL pedida é sempre em porta padrão).
 * Página comum na origem base em porta padrão nunca se autoposta.
 */
export function autoPostOriginAllowed(
  base: URL,
  current: URL,
  pinnedOrigin: string | null,
): boolean {
  if (pinnedOrigin !== null && current.origin === pinnedOrigin) {
    // Só a outra porta não padrão é pouso autorizado: um upgrade comum
    // http:80 -> https:443 no mesmo host não habilita o auto-post.
    const port = effectivePort(current);
    if (port !== 80 && port !== 443) return true;
  }
  return (
    current.origin === base.origin && effectivePort(base) !== 80 && effectivePort(base) !== 443
  );
}

const effectivePort = (u: URL): number =>
  u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
/**
 * Decisão pura da exceção de outra porta (testável sem navegador): só na cadeia
 * de carregamento inicial, só mesmo host, só a primeira porta (fixada) e nunca
 * com downgrade https -> http em relação à origem pedida ou ao documento atual.
 */
export function otherPortNavigationAllowed(input: {
  base: URL;
  target: URL;
  current: URL | null;
  pinnedOrigin: string | null;
  inChain: boolean;
  crossings: number;
}): boolean {
  const { base, target, current, pinnedOrigin, inChain, crossings } = input;
  const downgrade =
    target.protocol === 'http:' && (base.protocol === 'https:' || current?.protocol === 'https:');
  return (
    inChain &&
    target.hostname === base.hostname &&
    target.origin !== base.origin &&
    effectivePort(target) !== 80 &&
    effectivePort(target) !== 443 &&
    !target.username &&
    !target.password &&
    !downgrade &&
    (pinnedOrigin === null || target.origin === pinnedOrigin) &&
    crossings < 2
  );
}

/**
 * Downgrade https -> http no mesmo host é barrado sempre, inclusive quando o
 * destino é a origem inicial: carga que sobe http -> https e volta por meta
 * refresh para http não pode fazer a requisição em claro.
 */
export function sameHostDowngradeBlocked(base: URL, initiator: URL | null, target: URL): boolean {
  return (
    target.protocol === 'http:' &&
    target.hostname === base.hostname &&
    (base.protocol === 'https:' || initiator?.protocol === 'https:')
  );
}

/** Teto do corpo do único auto-post aceito (formulário de pouso, ex.: IntraWeb). */
const MAX_AUTO_POST_BYTES = 1_048_576;

/**
 * Regras de rede do contexto: uma única vez por contexto, para que os handlers não
 * se acumulem quando a mesma página é aberta várias vezes.
 */
async function guardContext(
  context: BrowserContext,
  origin: string,
  cache: ResourceCache | null = null,
  allowLandingAutoPost = false,
  egressProxy?: string,
  userAgent: string | null = null,
): Promise<void> {
  const base = new URL(origin);
  const state = guardState(context);
  state.allowAutoPost = allowLandingAutoPost;
  // Remapeamento de dependência SRI no domínio Fetch do CDP: o
  // Fetch.requestPaused traz o networkId, que é o requestId do
  // Network.requestWillBeSent da mesma requisição, cujo iniciador é o
  // módulo ou o CSS pai mesmo com referrerpolicy no-referrer. Identidade
  // comum, sem depender de ordem: pedido simultâneo de mesma URL em
  // outra página ou de outro iniciador tem networkId próprio e não é
  // trocado. Sem pai igual ao iniciador ou ao Referer, o pedido segue
  // para a guarda de rota normal.
  const cdpSessions = new Set<CDPSession>();
  let cdpSessionSeq = 0;
  // Mídia/eventsource pausam sempre no Fetch: entregar stream bufferizado
  // via fulfill trava o elemento e distorce o autoplay (o Chromium só
  // carrega depois de ativação do usuário, que a sondagem da auditoria
  // concede ao avaliar a página, e aí o áudio com som toca). Com o pause
  // por salto, o navegador busca o stream normalmente, com Range e
  // cookies próprios, e a guarda confere cada destino antes da solicitação.
  const syncFetchPatterns = async (only?: CDPSession): Promise<boolean> => {
    const patterns: {
      urlPattern: string;
      requestStage: 'Request';
      resourceType?: 'Media' | 'EventSource';
    }[] = [
      { urlPattern: '*', resourceType: 'Media', requestStage: 'Request' },
      { urlPattern: '*', resourceType: 'EventSource', requestStage: 'Request' },
      ...[...new Set(state.integrityDeps.map((d) => d.from))].map((urlPattern) => ({
        urlPattern,
        requestStage: 'Request' as const,
      })),
    ];
    const sessions = only ? [only] : [...cdpSessions];
    const results = await Promise.all(
      sessions.map((cdp) =>
        cdp
          .send('Fetch.enable', { patterns })
          .then(() => true)
          .catch(() => false),
      ),
    );
    return results.every(Boolean);
  };
  const attachInitiatorTracking = (page: Page): void => {
    const task = (async () => {
      try {
        const cdp = await context.newCDPSession(page);
        cdpSessionSeq += 1;
        const sessionId = cdpSessionSeq;
        cdpSessions.add(cdp);
        page.on('close', () => cdpSessions.delete(cdp));
        await cdp.send('Network.enable');
        cdp.on(
          'Network.requestWillBeSent',
          (event: {
            requestId: string;
            documentURL?: string;
            request: { url: string };
            initiator?: { url?: string; stack?: { callFrames?: { url?: string }[] } };
          }) => {
            const initiatorUrl =
              event.initiator?.url ?? event.initiator?.stack?.callFrames?.[0]?.url ?? null;
            // Chave por sessão e requestId, com a URL do salto atual: o
            // requestId é reutilizado ao longo da cadeia de redirect e
            // pode colidir entre sessões de páginas diferentes.
            const key = `${sessionId}:${event.requestId}`;
            const previous = state.initiators.get(key);
            state.initiators.set(key, {
              initiatorUrl,
              documentUrl: event.documentURL ?? null,
              url: event.request.url,
              previousUrl: previous?.url ?? null,
              at: Date.now(),
              hops: (previous?.hops ?? 0) + 1,
            });
            if (state.initiators.size > 500) {
              const oldest = state.initiators.keys().next().value;
              if (oldest) state.initiators.delete(oldest);
            }
          },
        );
        cdp.on(
          'Fetch.requestPaused',
          (event: {
            requestId: string;
            networkId?: string;
            resourceType?: string;
            request: { url: string; method: string; headers: Record<string, string> };
          }) => {
            void (async () => {
              const continueRequest = async (): Promise<void> => {
                await cdp
                  .send('Fetch.continueRequest', { requestId: event.requestId })
                  .catch(() => undefined);
              };
              try {
                const method = event.request.method;
                const type = (event.resourceType ?? '').toLowerCase();
                if (type === 'media' || type === 'eventsource') {
                  const failRequest = async (): Promise<void> => {
                    await cdp
                      .send('Fetch.failRequest', {
                        requestId: event.requestId,
                        errorReason: 'BlockedByClient',
                      })
                      .catch(() => undefined);
                  };
                  if (method !== 'GET' && method !== 'HEAD') return failRequest();
                  let target: URL;
                  try {
                    target = new URL(event.request.url);
                  } catch {
                    return failRequest();
                  }
                  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
                    return continueRequest();
                  }
                  const hopIndex = Number(event.requestId.split('.').pop());
                  let entry: {
                    documentUrl: string | null;
                    previousUrl: string | null;
                  } | null = null;
                  if (event.networkId && Number.isInteger(hopIndex) && hopIndex >= 0) {
                    for (let attempt = 0; attempt < 20; attempt += 1) {
                      const found = state.initiators.get(`${sessionId}:${event.networkId}`);
                      if (found && found.url === event.request.url && found.hops > hopIndex) {
                        entry = found;
                        break;
                      }
                      await new Promise((ok) => setTimeout(ok, 25));
                    }
                  }
                  // Primeiro salto sem evidência ainda passa pela guarda de
                  // rota, que decide o alvo inicial; salto de redirect sem
                  // evidência não tem quem confira o destino, então falha
                  // antes de solicitar.
                  if (!entry) return hopIndex > 0 ? failRequest() : continueRequest();
                  const parseHttp = (raw: string | null): URL | null => {
                    if (!raw) return null;
                    try {
                      const u = new URL(raw);
                      return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
                    } catch {
                      return null;
                    }
                  };
                  const document = parseHttp(entry.documentUrl);
                  if (target.username || target.password) return failRequest();
                  if (sameHostDowngradeBlocked(base, document, target)) return failRequest();
                  if (hopIndex === 0) {
                    const otherPortBlocked =
                      target.hostname === base.hostname &&
                      target.origin !== origin &&
                      effectivePort(target) !== 80 &&
                      effectivePort(target) !== 443 &&
                      (document?.origin !== target.origin || state.pinnedOrigin !== target.origin);
                    return otherPortBlocked ? failRequest() : continueRequest();
                  }
                  const at = parseHttp(entry.previousUrl);
                  if (!at || hopIndex > 20) return failRequest();
                  // Mesma decisão do redirect de sub-recurso na guarda de
                  // rota, aplicada ao destino antes de ele ser solicitado.
                  const destAllowed = ((): boolean => {
                    if (sameHostDowngradeBlocked(base, at, target)) return false;
                    if (
                      target.hostname === at.hostname &&
                      at.protocol === 'https:' &&
                      target.protocol === 'http:'
                    ) {
                      return false;
                    }
                    if (target.origin === at.origin) return true;
                    if (target.hostname !== base.hostname) {
                      return effectivePort(target) === 80 || effectivePort(target) === 443;
                    }
                    const downgrade =
                      target.protocol === 'http:' &&
                      (base.protocol === 'https:' || document?.protocol === 'https:');
                    if (downgrade) return false;
                    if (
                      target.origin !== origin &&
                      effectivePort(target) !== 80 &&
                      effectivePort(target) !== 443
                    ) {
                      return (
                        document?.origin === target.origin && state.pinnedOrigin === target.origin
                      );
                    }
                    return true;
                  })();
                  return destAllowed ? continueRequest() : failRequest();
                }
                const candidates = state.integrityDeps.filter(
                  (m) =>
                    m.from === event.request.url &&
                    (method === 'GET' || method === 'HEAD') &&
                    (m.kind === 'script'
                      ? type === 'script'
                      : ['font', 'image', 'stylesheet'].includes(type)),
                );
                if (candidates.length === 0) return continueRequest();
                // Vínculo inequívoco com o salto atual: mesma sessão,
                // mesmo networkId, entrada cuja URL é a deste salto e
                // contagem de eventos Network maior que o índice do
                // salto no requestId do Fetch (interception-job-N.salto,
                // medido em protótipo: .0 primeiro salto, .1 redirect,
                // inclusive quando o padrão só pausa o segundo salto).
                // Entrada de salto anterior com a mesma URL não satisfaz
                // a contagem. Sem essa evidência, segue pela guarda de
                // rota normal.
                const hopIndex = Number(event.requestId.split('.').pop());
                let entry: { initiatorUrl: string | null; documentUrl: string | null } | null =
                  null;
                if (event.networkId && Number.isInteger(hopIndex) && hopIndex >= 0) {
                  for (let attempt = 0; attempt < 20; attempt += 1) {
                    const found = state.initiators.get(`${sessionId}:${event.networkId}`);
                    if (found && found.url === event.request.url && found.hops > hopIndex) {
                      entry = found;
                      break;
                    }
                    await new Promise((ok) => setTimeout(ok, 25));
                  }
                }
                if (!entry) return continueRequest();
                const referer = Object.entries(event.request.headers).find(
                  ([name]) => name.toLowerCase() === 'referer',
                )?.[1];
                const mapping = candidates.find(
                  (m) => m.parent === entry.initiatorUrl || m.parent === referer,
                );
                if (!mapping) return continueRequest();
                // Decisões da guarda de rota antes de buscar ou cumprir:
                // cumprir no Fetch pula o handler, então protocolo,
                // credenciais na URL, downgrade e outra porta são
                // conferidos aqui; qualquer reprovação segue para a
                // guarda normal decidir, inclusive abortar.
                const target = new URL(event.request.url);
                const dest = new URL(mapping.to);
                const document = entry.documentUrl ? new URL(entry.documentUrl) : null;
                const otherPortBlocked = (u: URL): boolean =>
                  u.hostname === base.hostname &&
                  u.origin !== origin &&
                  effectivePort(u) !== 80 &&
                  effectivePort(u) !== 443 &&
                  (document?.origin !== u.origin || state.pinnedOrigin !== u.origin);
                const destBlocked =
                  dest.username ||
                  dest.password ||
                  (dest.protocol !== 'http:' && dest.protocol !== 'https:') ||
                  sameHostDowngradeBlocked(base, document, dest) ||
                  (dest.origin !== target.origin &&
                    dest.hostname !== base.hostname &&
                    effectivePort(dest) !== 80 &&
                    effectivePort(dest) !== 443) ||
                  (dest.origin !== target.origin && otherPortBlocked(dest));
                if (
                  target.username ||
                  target.password ||
                  (target.protocol !== 'http:' && target.protocol !== 'https:') ||
                  sameHostDowngradeBlocked(base, document, target) ||
                  otherPortBlocked(target) ||
                  destBlocked
                ) {
                  return continueRequest();
                }
                const mappedResp = await context.request.fetch(mapping.to, {
                  method,
                  maxRedirects: 0,
                });
                if (mappedResp.status() < 200 || mappedResp.status() >= 300) {
                  return continueRequest();
                }
                const headers = { ...mappedResp.headers() };
                delete headers['set-cookie'];
                delete headers['content-encoding'];
                delete headers['content-length'];
                const mappedBody = await mappedResp.body();
                if (type === 'script' || type === 'stylesheet') {
                  registerIntegrityDeps(
                    state,
                    type,
                    mappedBody.toString('utf8'),
                    event.request.url,
                    mapping.to,
                  );
                  await syncFetchPatterns();
                }
                await cdp.send('Fetch.fulfillRequest', {
                  requestId: event.requestId,
                  responseCode: mappedResp.status(),
                  responseHeaders: Object.entries(headers).map(([name, value]) => ({
                    name,
                    value,
                  })),
                  body: mappedBody.toString('base64'),
                });
              } catch {
                await continueRequest();
              }
            })();
          },
        );
        if (await syncFetchPatterns(cdp)) state.streamFetchPages.add(page);
      } catch {
        // sem CDP, o vínculo cai para o Referer na guarda de rota e
        // mídia/eventsource seguem pela busca bufferizada da guarda
      }
    })();
    state.streamFetchReady.set(page, task);
  };
  for (const page of context.pages()) attachInitiatorTracking(page);
  context.on('page', attachInitiatorTracking);
  // O Playwright não expõe o redirect mode do fetch: sem saber, seguir o
  // salto na guarda entregaria 200 final para fetch(..., {redirect:'error'})
  // e para 'manual', mudando o caminho do site. Um wrapper mínimo registra
  // (url, mode) em fila e a guarda consome na ordem das requisições.
  const fetchModeChannel = `__crivoFetchModes_${randomUUID().replace(/-/g, '')}`;
  await context.addInitScript((channel: string) => {
    const w = window as unknown as { fetch: typeof fetch };
    // Métodos nativos capturados antes de qualquer script da página: se ela
    // trocar Array.prototype.findIndex/splice, o consumo da fila não pode
    // classificar um follow como manual.
    const arrayPush = Array.prototype.push;
    const arraySplice = Array.prototype.splice;
    const arrayIndexOf = Array.prototype.indexOf;
    const arrayFindIndex = Array.prototype.findIndex;
    const nativeUrl = URL;
    const addEventListener = EventTarget.prototype.addEventListener;
    const promiseCatch = Promise.prototype.catch;
    const promiseThen = Promise.prototype.then;
    const nativeResponse = Response;
    const headersGet = Headers.prototype.get;
    const headersDelete = Headers.prototype.delete;
    const responseClone = Response.prototype.clone;
    const defineProperty = Object.defineProperty;
    // Fila em closure, nunca exposta: a página não pode injetar um modo
    // 'manual' falso para um fetch follow e receber o 302 bruto sem
    // validação. O único acesso é a função de consumo de nome aleatório;
    // chamá-la só remove entradas, e sem entrada a guarda assume follow
    // (o lado seguro, com validação salto a salto).
    const queue: { url: string; mode: string; fetchMode: string; credentials: string }[] = [];
    Object.defineProperty(window, channel, {
      value: (url: string): { mode: string; fetchMode: string; credentials: string } => {
        const index = arrayFindIndex.call(queue, (entry) => entry.url === url);
        if (index < 0) return { mode: 'follow', fetchMode: 'cors', credentials: 'same-origin' };
        const entry = arraySplice.call(queue, index, 1)[0];
        return {
          mode: entry?.mode ?? 'follow',
          fetchMode: entry?.fetchMode ?? 'cors',
          credentials: entry?.credentials ?? 'same-origin',
        };
      },
      enumerable: false,
      writable: false,
      configurable: false,
    });
    const original = w.fetch;
    w.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
      let entry: { url: string; mode: string; fetchMode: string; credentials: string } | null =
        null;
      try {
        const signal =
          init?.signal ??
          (typeof input === 'object' && !(input instanceof URL) ? input.signal : undefined);
        // Sinal já abortado: o navegador nem emite a requisição; registrar
        // deixaria entrada órfã para o próximo fetch da mesma URL consumir
        // com o modo errado (manual órfão + follow recebendo o 3xx bruto e
        // seguindo sem validação da guarda).
        if (!signal?.aborted) {
          const url = new nativeUrl(
            typeof input === 'string' || input instanceof URL ? String(input) : input.url,
            document.baseURI,
          ).href;
          const mode =
            init?.redirect ??
            (typeof input === 'object' && !(input instanceof URL) ? input.redirect : undefined) ??
            'follow';
          const fetchMode =
            init?.mode ??
            (typeof input === 'object' && !(input instanceof URL) ? input.mode : undefined) ??
            'cors';
          const credentials =
            init?.credentials ??
            (typeof input === 'object' && !(input instanceof URL)
              ? input.credentials
              : undefined) ??
            'same-origin';
          entry = { url, mode, fetchMode, credentials };
          arrayPush.call(queue, entry);
          if (queue.length > 200) arraySplice.call(queue, 0, queue.length - 200);
          // Aborto antes de emitir: remove a entrada na hora (o evento é
          // síncrono), para ela não ser consumida por outra requisição.
          if (signal) {
            addEventListener.call(
              signal,
              'abort',
              () => {
                const index = entry ? arrayIndexOf.call(queue, entry) : -1;
                if (index >= 0) arraySplice.call(queue, index, 1);
              },
              { once: true },
            );
          }
        }
      } catch {
        // sem registro: a guarda assume follow
      }
      const result = original.apply(window, [input, init] as Parameters<typeof fetch>);
      // fetch no-cors que a guarda seguiu até outra origem: a resposta
      // reentregue sob a URL original pareceria basic:200. A guarda sinaliza
      // com cabeçalho próprio e o wrapper devolve a forma opaca (type
      // opaque, status 0, corpo vazio), como a rede normal entregaria.
      const wrapped = promiseThen.call(result, (resp: Awaited<ReturnType<typeof fetch>>) => {
        try {
          if (entry?.fetchMode === 'no-cors' && headersGet.call(resp.headers, 'x-crivo-opaque')) {
            const makeOpaque = (): Awaited<ReturnType<typeof fetch>> => {
              const opaque = new nativeResponse(null, { status: 200 });
              defineProperty(opaque, 'type', { value: 'opaque' });
              defineProperty(opaque, 'status', { value: 0 });
              defineProperty(opaque, 'statusText', { value: '' });
              defineProperty(opaque, 'url', { value: '' });
              defineProperty(opaque, 'ok', { value: false });
              defineProperty(opaque, 'redirected', { value: false });
              // clone() de opaco continua opaco, não expõe o 200 interno.
              defineProperty(opaque, 'clone', { value: () => makeOpaque() });
              return opaque as unknown as Awaited<ReturnType<typeof fetch>>;
            };
            return makeOpaque();
          }
          // Redirect seguido pela guarda: Response.url/redirected precisam
          // apontar para o destino final, não para a URL inicial.
          const finalUrl = headersGet.call(resp.headers, 'x-crivo-final-url');
          if (finalUrl) {
            try {
              headersDelete.call(resp.headers, 'x-crivo-final-url');
            } catch {
              /* cabeçalhos imutáveis */
            }
            const mark = (r: Awaited<ReturnType<typeof fetch>>) => {
              defineProperty(r, 'url', { value: finalUrl });
              defineProperty(r, 'redirected', { value: true });
              defineProperty(r, 'clone', {
                value: () => mark(responseClone.call(r) as Awaited<ReturnType<typeof fetch>>),
              });
              return r;
            };
            return mark(resp);
          }
        } catch {
          // devolve a resposta como veio
        }
        return resp;
      }) as Promise<Response>;
      // Rejeição sem emitir requisição (URL inválida, aborto): a entrada não
      // pode ficar na fila. Se a requisição saiu, a guarda já consumiu.
      promiseCatch.call(wrapped, () => {
        const index = entry ? arrayIndexOf.call(queue, entry) : -1;
        if (index >= 0) arraySplice.call(queue, index, 1);
      });
      return wrapped;
    } as unknown as typeof fetch;
  }, fetchModeChannel);
  await context.route('**/*', async (route) => {
    const request = route.request();
    const method = request.method();
    let target: URL;
    try {
      target = new URL(request.url());
    } catch {
      return route.abort('blockedbyclient');
    }
    let mainFrameNavigation: boolean;
    let frameUrl: string | null = null;
    let parentFrameUrl: string | null = null;
    let framePage: Page | null = null;
    let requestFrame: Frame | null = null;
    try {
      const frame = request.frame();
      // Navegação do quadro principal: o quadro não tem pai.
      mainFrameNavigation = request.isNavigationRequest() && frame.parentFrame() === null;
      frameUrl = frame.url();
      parentFrameUrl = frame.parentFrame()?.url() ?? null;
      framePage = frame.page();
      requestFrame = frame;
    } catch {
      // Sem quadro associado: workers ou a primeira requisição de uma janela nova
      // (o quadro ainda não existe). Navegação sem quadro conhecido é tratada como
      // navegação de quadro principal, para não deixar passar a abertura de pop-ups.
      // Sem quadro também não há como provar vínculo com a cadeia de carregamento:
      // POST e outra porta ficam barrados para essas requisições.
      mainFrameNavigation = request.isNavigationRequest();
    }
    const chain = state.chain;
    const inChain = chain !== null && framePage !== null && chain.page === framePage;
    const parseHttp = (raw: string | null): URL | null => {
      if (!raw) return null;
      try {
        const u = new URL(raw);
        return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
      } catch {
        return null;
      }
    };
    const current = parseHttp(frameUrl);
    // Origem que disparou a requisição: o quadro atual, ou o pai quando o quadro
    // ainda está em about:blank (navegação de iframe a partir do documento).
    const initiator = current ?? parseHttp(parentFrameUrl);
    // Destino de redirect HTTP aceitável para navegação principal: origem base,
    // ou outra porta do mesmo host nas mesmas condições da exceção (cadeia,
    // porta fixada, sem downgrade). Outro host nunca.
    const mainRedirectAllowed = (dest: URL): boolean => {
      if (dest.username || dest.password) return false;
      if (dest.protocol !== 'http:' && dest.protocol !== 'https:') return false;
      const downgrade =
        dest.protocol === 'http:' && (base.protocol === 'https:' || target.protocol === 'https:');
      if (downgrade) return false;
      if (dest.origin === origin || dest.origin === target.origin) return true;
      if (
        dest.hostname === base.hostname &&
        (effectivePort(dest) === 80 || effectivePort(dest) === 443)
      ) {
        return true;
      }
      if (chain === null) return false;
      return otherPortNavigationAllowed({
        base,
        target: dest,
        current: target,
        pinnedOrigin: state.pinnedOrigin,
        inChain,
        crossings: chain.crossings,
      });
    };
    // Destino de redirect de sub-recurso/iframe: mesmo host em porta não padrão
    // só a partir de documento já nessa origem fixada; downgrade do mesmo host
    // nunca; outro host em porta padrão segue o comportamento normal.
    const subRedirectAllowed = (dest: URL, at: URL = target): boolean => {
      if (dest.username || dest.password) return false;
      if (dest.protocol !== 'http:' && dest.protocol !== 'https:') return false;
      // Downgrade considera também o salto atual: http -> https -> http no
      // mesmo host não pode solicitar o último salto em claro.
      if (sameHostDowngradeBlocked(base, at, dest)) return false;
      if (dest.hostname === at.hostname && at.protocol === 'https:' && dest.protocol === 'http:') {
        return false;
      }
      // Salto dentro da mesma origem já solicitada não amplia o alcance.
      if (dest.origin === at.origin) return true;
      if (dest.hostname !== base.hostname) {
        return effectivePort(dest) === 80 || effectivePort(dest) === 443;
      }
      const downgrade =
        dest.protocol === 'http:' &&
        (base.protocol === 'https:' || initiator?.protocol === 'https:');
      if (downgrade) return false;
      if (dest.origin !== origin && effectivePort(dest) !== 80 && effectivePort(dest) !== 443) {
        return initiator?.origin === dest.origin && state.pinnedOrigin === dest.origin;
      }
      return true;
    };
    const redirectDest = (headers: Record<string, string>, from: URL = target): URL | null => {
      const location = headers['location'];
      if (!location) return null;
      try {
        return new URL(location, from);
      } catch {
        return null;
      }
    };
    // Cookies de cada salto de redirect: o documento sintético e a resposta
    // final precisam carregá-los, senão um 302 que cria a sessão perde o
    // cookie e a página seguinte responde 401.
    const setCookiesOf = (resp: { headersArray(): { name: string; value: string }[] }): string[] =>
      resp
        .headersArray()
        .filter((h) => h.name.toLowerCase() === 'set-cookie')
        .map((h) => h.value);
    // Abortar faria a página de erro interromper a navegação seguinte; um
    // documento mínimo com meta refresh para o destino já validado leva o
    // navegador a pedir o destino como requisição nova, que passa pela
    // guarda outra vez. Os Set-Cookie do salto vão junto.
    const syntheticRedirect = (dest: URL, cookies: string[]) => {
      const href = dest.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      return route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        ...(cookies.length ? { headers: { 'set-cookie': cookies.join('\n') } } : {}),
        body:
          '<!doctype html><meta name="crivo-redirect-sintetico" content="1">' +
          `<meta http-equiv="refresh" content="0; url=${href}">`,
      });
    };
    // Entregar resposta buscada pela guarda via fulfill contorna o CORS do
    // Chromium: para fetch/xhr/eventsource de outra origem, a guarda confere
    // o ACAO de cada salto antes de entregar (com credenciais, ACAO exato e
    // allow-credentials). Sem isso, script da página leria dado cross-origin
    // que o navegador bloquearia.
    const corsAllowed = (
      respHeaders: Record<string, string>,
      at: URL,
      fetchMode = 'cors',
      fetchCredentials = 'same-origin',
    ): boolean => {
      const type = request.resourceType();
      if (type !== 'fetch' && type !== 'xhr' && type !== 'eventsource') return true;
      // fetch no-cors cross-origin resolve com resposta opaca mesmo sem
      // ACAO; abortar mudaria o caminho do site. O corpo é esvaziado na
      // entrega final, como o navegador faz.
      if (type === 'fetch' && fetchMode === 'no-cors') return true;
      if (!initiator || initiator.origin === at.origin) return true;
      const acao = respHeaders['access-control-allow-origin'];
      if (!acao) return false;
      const credentialed =
        fetchCredentials === 'include' ||
        Boolean(request.headers()['cookie'] || request.headers()['authorization']);
      if (credentialed) {
        return (
          acao === initiator.origin && respHeaders['access-control-allow-credentials'] === 'true'
        );
      }
      return acao === '*' || acao === initiator.origin;
    };

    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      // data:/blob: de sub-recurso não sai da máquina; navegação principal para
      // esquema não http(s) continua barrada.
      if (mainFrameNavigation) return route.abort('blockedbyclient');
      return route.continue();
    }

    if (sameHostDowngradeBlocked(base, initiator, target)) {
      return route.abort('blockedbyclient');
    }

    if (method !== 'GET' && method !== 'HEAD') {
      // Único POST aceito: auto-post de formulário do quadro principal durante o
      // carregamento inicial, para a própria origem e caminho atuais do destino
      // autorizado (base ou porta fixada), uma vez por cadeia. É o pouso de
      // sistemas como o IntraWeb, que se postam para criar a sessão; não há como
      // distinguir isso de uma mutação no mesmo caminho, por isso o cerco: só na
      // cadeia inicial da página pedida, só um, corpo de formulário com teto,
      // sem credenciais na URL e sem query nova. POST em iframe, sem quadro,
      // para outro caminho/host, após o carregamento ou após a trava é barrado.
      // Reenvio que porventura volte como requisição nova não conta como novo.
      const redirectedPost = request.redirectedFrom()?.method() === 'POST';
      let allowedPost = false;
      try {
        const contentType = (request.headers()['content-type'] ?? '').toLowerCase();
        const bodyBytes = request.postDataBuffer()?.length ?? 0;
        // IntraWeb monta a action com a query codificada (/?prm%3DX&tip%3DY):
        // aceita a mesma query com codificação diferente, nunca query nova.
        let searchOk = target.search === '' || target.search === current?.search;
        if (!searchOk && current) {
          try {
            searchOk = decodeURIComponent(target.search) === current.search;
          } catch {
            searchOk = false;
          }
        }
        allowedPost =
          state.allowAutoPost &&
          method === 'POST' &&
          mainFrameNavigation &&
          !NAVIGATION_LOCKED.has(context) &&
          inChain &&
          chain !== null &&
          (redirectedPost ? chain.postRedirects < 3 : !chain.postUsed) &&
          current !== null &&
          target.hostname === base.hostname &&
          autoPostOriginAllowed(base, current, state.pinnedOrigin) &&
          target.origin === current.origin &&
          target.pathname === current.pathname &&
          searchOk &&
          !target.username &&
          !target.password &&
          contentType.startsWith('application/x-www-form-urlencoded') &&
          bodyBytes <= MAX_AUTO_POST_BYTES;
      } catch {
        // mantém barrado
      }
      if (!allowedPost || chain === null) return route.abort('blockedbyclient');
      if (redirectedPost) chain.postRedirects += 1;
      else chain.postUsed = true;
      // O handler de rota só é chamado para a primeira URL de um redirect HTTP:
      // deixar o navegador seguir um 307/308 reenviaria o corpo sem passar
      // pela guarda (conferido em protótipo: o reenvio não chama o handler).
      // Por isso o POST é buscado sem seguir redirect e a resposta só é
      // entregue ao navegador se não for redirect de reenvio: 307/308 é
      // abortado sempre; 301/302/303 (viram GET) só para a origem base ou a
      // fixada, mesmo host e sem downgrade.
      try {
        const resp = await route.fetch({ maxRedirects: 0 });
        const status = resp.status();
        if (status === 307 || status === 308) return route.abort('blockedbyclient');
        if (status === 301 || status === 302 || status === 303) {
          const location = resp.headers()['location'];
          let dest: URL | null = null;
          try {
            dest = location ? new URL(location, target) : null;
          } catch {
            dest = null;
          }
          const downgrade =
            dest?.protocol === 'http:' &&
            (base.protocol === 'https:' || current?.protocol === 'https:');
          if (
            !dest ||
            dest.hostname !== base.hostname ||
            (dest.origin !== origin && dest.origin !== state.pinnedOrigin) ||
            dest.username ||
            dest.password ||
            downgrade
          ) {
            return route.abort('blockedbyclient');
          }
        }
        if (status === 301 || status === 302 || status === 303) {
          const dest = redirectDest(resp.headers());
          if (!dest) return route.abort('blockedbyclient');
          return syntheticRedirect(dest, setCookiesOf(resp));
        }
        return route.fulfill({ response: resp });
      } catch {
        return route.abort('blockedbyclient');
      }
    }

    if (mainFrameNavigation) {
      if (NAVIGATION_LOCKED.has(context)) return route.abort('blockedbyclient');
      if (target.origin !== origin) {
        const standardSameHost =
          target.hostname === base.hostname &&
          (effectivePort(target) === 80 || effectivePort(target) === 443) &&
          !target.username &&
          !target.password &&
          !(
            target.protocol === 'http:' &&
            (base.protocol === 'https:' || current?.protocol === 'https:')
          );
        if (target.origin === current?.origin) {
          // Navegar dentro da própria origem atual (pós-pouso na outra porta
          // ou após upgrade http -> https) é navegação comum, mesmo fora da
          // cadeia inicial.
          if (NAVIGATION_LOCKED.has(context)) return route.abort('blockedbyclient');
        } else if (standardSameHost) {
          // Upgrade comum no mesmo host (ex.: http:80 -> https:443) durante a
          // cadeia: não é a exceção de outra porta, não fixa porta nem conta
          // crossing, e não habilita auto-post.
          if (!inChain) return route.abort('blockedbyclient');
        } else {
          // Exceção restrita: só durante a cadeia de carregamento inicial, só para
          // o mesmo host, só para a primeira outra porta (fixada) e nunca com
          // downgrade https -> http (nem em relação à origem pedida nem ao
          // documento atual). Navegação comum (clique/JS após o carregamento,
          // pop-up, outra página do contexto) para outra porta é barrada.
          const allowedOtherPort =
            chain !== null &&
            otherPortNavigationAllowed({
              base,
              target,
              current,
              pinnedOrigin: state.pinnedOrigin,
              inChain,
              crossings: chain.crossings,
            });
          if (!allowedOtherPort || chain === null) return route.abort('blockedbyclient');
          // Conta só a primeira entrada na outra porta: o documento sintético
          // já contou ao validar o salto e a solicitação seguinte do Chromium
          // para a mesma origem fixada não é uma segunda travessia.
          if (current?.origin !== target.origin && state.pinnedOrigin !== target.origin) {
            chain.crossings += 1;
          }
          state.pinnedOrigin = target.origin;
        }
      }
    } else if (
      target.hostname === base.hostname &&
      target.origin !== origin &&
      effectivePort(target) !== 80 &&
      effectivePort(target) !== 443
    ) {
      // Sub-recurso (ou iframe) para o mesmo host em porta não padrão não herda
      // a autorização do redirect: só passa a partir de documento já nessa
      // mesma origem fixada (os recursos da página que pousou nela). A partir
      // da origem base, de terceiro ou sem quadro, é barrado.
      if (initiator?.origin !== target.origin || state.pinnedOrigin !== target.origin) {
        return route.abort('blockedbyclient');
      }
    }
    // Mídia/eventsource com Fetch ativo na página: o navegador busca o
    // stream (Range, cookies e CORS próprios) e cada salto de redirect
    // pausa no Fetch para conferência antes da solicitação. Bufferizar e
    // entregar via fulfill travava o elemento e distorcia o autoplay.
    // Sem Fetch ativo (worker, janela nova, CDP indisponível), segue a
    // busca da guarda abaixo, com teto para stream longo.
    if (
      (method === 'GET' || method === 'HEAD') &&
      !request.isNavigationRequest() &&
      (request.resourceType() === 'media' || request.resourceType() === 'eventsource') &&
      framePage !== null &&
      state.streamFetchPages.has(framePage) &&
      // Só o quadro principal: iframe de outra origem em processo
      // separado tem alvo CDP próprio e a sessão Fetch da página
      // principal não pausa os redirects dele. Mídia/eventsource em
      // iframe cai na busca bufferizada da guarda, que confere cada
      // salto antes de solicitar o destino.
      request.frame().parentFrame() === null
    ) {
      return route.continue();
    }
    // Redirect HTTP escapa do handler de rota nos saltos seguintes (conferido
    // em protótipo: fetch, imagem e documento só chamam o handler na primeira
    // URL). Por isso todo GET/HEAD é buscado sem seguir redirect e cada salto
    // é conferido antes de ser solicitado: documento (principal ou iframe)
    // com salto válido vira documento mínimo com meta refresh para o destino
    // validado; sub-recurso tem a cadeia seguida aqui na guarda, salto a
    // salto, e só a resposta final é entregue ao navegador. Entregar o 3xx
    // ao Chromium reabriria o segundo salto sem conferência (ex.: imagem da
    // origem base -> 302 permitido -> 302 para a outra porta; fetch da página
    // base -> 302 para a outra porta). Mídia/eventsource sem Fetch ativo têm
    // teto de busca: a resposta é bufferizada pela guarda, então stream
    // longo é abortado em vez de travar a auditoria.
    const isDocument = request.isNavigationRequest();
    if (
      (method === 'GET' || method === 'HEAD') &&
      !isDocument &&
      // Só sub-recursos que resolvem relativos a partir do recurso com
      // integrity (import de módulo, fonte/imagem de CSS): fetch/xhr
      // independente nunca é remapeado.
      ['script', 'stylesheet', 'font', 'image'].includes(request.resourceType()) &&
      state.integrityDeps.length > 0
    ) {
      const candidates = state.integrityDeps.filter(
        (m) =>
          m.from === target.href &&
          (m.kind === 'script'
            ? request.resourceType() === 'script'
            : ['font', 'image', 'stylesheet'].includes(request.resourceType())),
      );
      // Reserva da guarda de rota (worker ou Fetch não pausou): só a
      // dependência exata declarada no corpo do recurso com integrity e
      // com Referer igual ao pai. O caminho principal é o Fetch do CDP,
      // que vincula pelo networkId mesmo sem Referer.
      const mapping = candidates.find((m) => request.headers()['referer'] === m.parent);
      if (mapping) {
        try {
          const mappedResp = await context.request.fetch(mapping.to, {
            method,
            maxRedirects: 0,
          });
          if (mappedResp.status() >= 200 && mappedResp.status() < 300) {
            const headers = { ...mappedResp.headers() };
            delete headers['set-cookie'];
            delete headers['content-encoding'];
            delete headers['content-length'];
            const mappedBody = await mappedResp.body();
            // Dependência aninhada (import do import, @import do @import):
            // o corpo entregue sob a URL inicial declara as próximas, que
            // também só são remapeadas se forem as exatas declaradas.
            if (request.resourceType() === 'script' || request.resourceType() === 'stylesheet') {
              registerIntegrityDeps(
                state,
                request.resourceType(),
                mappedBody.toString('utf8'),
                target.href,
                mapping.to,
              );
              await syncFetchPatterns();
            }
            return route.fulfill({
              status: mappedResp.status(),
              headers,
              body: mappedBody,
            });
          }
        } catch {
          // segue o caminho normal abaixo
        }
      }
    }
    if ((method === 'GET' || method === 'HEAD') && request.resourceType() !== 'websocket') {
      // Cache só para recurso sem sessão: requisição com Cookie/Authorization
      // pode receber resposta conforme a sessão e não pode reaproveitar nem
      // alimentar o cache compartilhado entre viewports/contextos.
      const cacheable =
        cache &&
        method === 'GET' &&
        CACHEABLE_TYPES.has(request.resourceType()) &&
        !request.headers()['cookie'] &&
        !request.headers()['authorization'];
      if (cacheable && cache) {
        const hit = cache.entries.get(request.url());
        if (hit) {
          // Sessão criada depois do preenchimento pode mudar a resposta de
          // um salto posterior (cookie Path=/sessao): com qualquer cookie
          // do host no jar, o hit é ignorado e a cadeia é refeita.
          const jarCookies = await context.cookies().catch(() => []);
          // Qualquer cookie no jar pode personalizar um salto (inclusive
          // para CDN de outro host): com sessão presente, sem hit.
          const hasHostCookie = jarCookies.length > 0;
          if (!hasHostCookie) {
            cache.hits += 1;
            return route.fulfill({ status: hit.status, headers: hit.headers, body: hit.body });
          }
        }
      }
      let fetchRedirectMode = 'follow';
      let fetchMode = 'cors';
      let fetchCredentials = 'same-origin';
      if (request.resourceType() === 'fetch' && requestFrame) {
        try {
          const modes = await requestFrame.evaluate(
            ({ channel, url }: { channel: string; url: string }) => {
              const consume = (window as unknown as Record<string, unknown>)[channel];
              return typeof consume === 'function'
                ? (
                    consume as (u: string) => {
                      mode: string;
                      fetchMode: string;
                      credentials: string;
                    }
                  )(url)
                : { mode: 'follow', fetchMode: 'cors', credentials: 'same-origin' };
            },
            { channel: fetchModeChannel, url: target.href },
          );
          fetchRedirectMode = modes?.mode ?? 'follow';
          fetchMode = modes?.fetchMode ?? 'cors';
          fetchCredentials = modes?.credentials ?? 'same-origin';
        } catch {
          fetchRedirectMode = 'follow';
          fetchMode = 'cors';
          fetchCredentials = 'same-origin';
        }
      }
      if (
        request.resourceType() === 'fetch' &&
        fetchMode === 'same-origin' &&
        initiator &&
        target.origin !== initiator.origin
      ) {
        return route.abort('blockedbyclient');
      }
      const streamLike =
        request.resourceType() === 'media' || request.resourceType() === 'eventsource';
      const fetchTimeout = streamLike ? { timeout: 15_000 } : {};
      const omitCookies =
        request.resourceType() === 'fetch' &&
        (fetchCredentials === 'omit' ||
          (fetchCredentials === 'same-origin' &&
            initiator !== null &&
            target.origin !== initiator.origin));
      // credentials omit não envia nem grava cookie: route.fetch e
      // context.request gravariam o Set-Cookie no jar do contexto mesmo com
      // Cookie vazio. A cadeia inteira vai por um contexto de requisição
      // isolado (mesmo proxy de saída), descartado ao fim.
      let isolated =
        request.resourceType() === 'fetch' &&
        (fetchCredentials === 'omit' ||
          (fetchCredentials !== 'include' &&
            initiator !== null &&
            target.origin !== initiator.origin))
          ? await playwrightRequest.newContext({
              ...(userAgent ? { userAgent } : {}),
              ...(egressProxy ? { proxy: { server: egressProxy } } : {}),
            })
          : null;
      if (isolated) {
        const created = isolated;
        context.on('close', () => void fecharComGraca(() => created.dispose(), 1_000));
      }
      // Salto cross-origin sem credentials include também não pode gravar
      // Set-Cookie no jar do navegador: esse salto vai pelo contexto isolado.
      const isolatedFor = async (destOrigin: string) => {
        if (isolated) return isolated;
        if (
          request.resourceType() === 'fetch' &&
          fetchCredentials !== 'include' &&
          initiator !== null &&
          destOrigin !== initiator.origin
        ) {
          isolated = await playwrightRequest.newContext({
            ...(userAgent ? { userAgent } : {}),
            ...(egressProxy ? { proxy: { server: egressProxy } } : {}),
          });
          context.on(
            'close',
            () => void fecharComGraca(() => isolated?.dispose() ?? Promise.resolve(), 1_000),
          );
          return isolated;
        }
        return null;
      };
      const forwardHeaders = (destOrigin: string): Record<string, string> => {
        const headers: Record<string, string> = {};
        for (const [name, value] of Object.entries(request.headers())) {
          const lower = name.toLowerCase();
          if (['host', 'cookie', 'content-length', 'connection'].includes(lower)) continue;
          if (
            destOrigin !== target.origin &&
            (lower === 'authorization' || lower === 'proxy-authorization')
          ) {
            continue;
          }
          headers[name] = value;
        }
        return headers;
      };
      try {
        let at = target;
        let hopsFollowed = 0;
        let sawSetCookie = false;
        let sawVary = false;
        let sawNoStore = false;
        let sawHopCookie = false;
        let resp = isolated
          ? await isolated.fetch(target.href, {
              method,
              headers: forwardHeaders(target.origin),
              maxRedirects: 0,
              ...fetchTimeout,
            })
          : await route.fetch({
              maxRedirects: 0,
              ...fetchTimeout,
              ...(omitCookies ? { headers: { cookie: '' } } : {}),
            });
        for (let hop = 0; ; hop += 1) {
          if (setCookiesOf(resp).length > 0) sawSetCookie = true;
          if (resp.headers()['vary']) sawVary = true;
          if (/no-store|no-cache|private/i.test(resp.headers()['cache-control'] ?? '')) {
            sawNoStore = true;
          }
          if (!corsAllowed(resp.headers(), at, fetchMode, fetchCredentials)) {
            return route.abort('blockedbyclient');
          }
          const status = resp.status();
          if (!(status >= 300 && status < 400 && resp.headers()['location'])) break;
          const dest = redirectDest(resp.headers(), at);
          if (!dest) return route.abort('blockedbyclient');
          // fetch manual/error: o destino não é solicitado pelo navegador;
          // entregar o 3xx como veio faz o Chromium produzir opaqueredirect
          // (manual) ou rejeitar (error), como sem a guarda.
          if (hop === 0 && request.resourceType() === 'fetch' && fetchRedirectMode !== 'follow') {
            const manualBody = await resp.body();
            const manualHeaders = { ...resp.headers() };
            // Busca isolada (omit/cross sem include) não pode gravar cookie
            // no contexto da página via fulfill.
            if (isolated) delete manualHeaders['set-cookie'];
            await fecharComGraca(() => isolated?.dispose() ?? Promise.resolve(), 1_000);
            return route.fulfill({
              status: resp.status(),
              headers: manualHeaders,
              body: manualBody,
            });
          }
          if (isDocument) {
            if (mainFrameNavigation) {
              // Fora da cadeia inicial (ex.: location.assign após a carga, sem
              // trava de navegação), redirect para a mesma origem do pedido
              // é navegação comum e segue; outra origem/porta continua só na
              // cadeia inicial autorizada.
              const sameOriginHop = dest.origin === target.origin;
              if (!mainRedirectAllowed(dest) || (!sameOriginHop && (chain === null || !inChain))) {
                return route.abort('blockedbyclient');
              }
              if (
                dest.origin !== origin &&
                dest.origin !== target.origin &&
                effectivePort(dest) !== 80 &&
                effectivePort(dest) !== 443
              ) {
                if (chain !== null && state.pinnedOrigin !== dest.origin) chain.crossings += 1;
                state.pinnedOrigin = dest.origin;
              }
            } else if (!subRedirectAllowed(dest, at)) {
              return route.abort('blockedbyclient');
            }
            return syntheticRedirect(dest, setCookiesOf(resp));
          }
          if (!subRedirectAllowed(dest, at)) return route.abort('blockedbyclient');
          if (
            request.resourceType() === 'fetch' &&
            fetchMode === 'same-origin' &&
            initiator &&
            dest.origin !== initiator.origin
          ) {
            return route.abort('blockedbyclient');
          }
          if (hop >= 20) return route.abort('blockedbyclient');
          // Próximo salto buscado pela guarda: cabeçalhos da requisição
          // original, sem host/cookie/comprimento e sem Authorization ao
          // trocar de origem, como o navegador faz. Cookie é só pelo jar do
          // contexto: route.fetch/context.request já gravam o Set-Cookie de
          // cada salto com domínio/caminho próprios e só mandam ao destino
          // o que o escopo permite. Transformar Set-Cookie em cabeçalho
          // Cookie manual vazaria cookie de a.example para b.example.
          const headers = forwardHeaders(dest.origin);
          if (
            request.resourceType() === 'fetch' &&
            (fetchCredentials === 'omit' ||
              (fetchCredentials === 'same-origin' &&
                initiator !== null &&
                dest.origin !== initiator.origin))
          ) {
            headers['cookie'] = '';
          }
          if (cacheable && (await context.cookies(dest.href)).length > 0) {
            // Cookie que só entra num salto posterior (ex.: Path=/sessao)
            // pode personalizar a resposta final: fora do cache.
            sawHopCookie = true;
          }
          resp = await ((await isolatedFor(dest.origin)) ?? context.request).fetch(dest.href, {
            method: status === 303 && method !== 'HEAD' ? 'GET' : method,
            headers,
            maxRedirects: 0,
            ...fetchTimeout,
          });
          hopsFollowed += 1;
          at = dest;
        }
        // Set-Cookie já está no jar do contexto com o escopo de cada origem
        // (route.fetch/context.request gravam por salto). Reentregar o
        // Set-Cookie da resposta final no fulfill o registraria também sob
        // a URL original: imagem em a.example redirecionando para b.example
        // vazaria o cookie de b para a. Por isso a resposta final de
        // sub-recurso vai sem Set-Cookie (e sem content-encoding/length,
        // pois o corpo entregue já vem decodificado pela guarda).
        let finalHeaders = { ...resp.headers() };
        // Cabeçalhos internos da guarda nunca vêm do servidor: sem remover,
        // uma resposta comum poderia forjar x-crivo-final-url/opaque e o
        // wrapper alteraria Response.url/redirected ou o tipo.
        delete finalHeaders['x-crivo-final-url'];
        delete finalHeaders['x-crivo-opaque'];
        if (request.resourceType() === 'fetch' && hopsFollowed > 0) {
          finalHeaders['x-crivo-final-url'] = at.href;
          const expose = finalHeaders['access-control-expose-headers'];
          finalHeaders['access-control-expose-headers'] = expose
            ? `${expose}, x-crivo-final-url`
            : 'x-crivo-final-url';
        }
        delete finalHeaders['set-cookie'];
        delete finalHeaders['content-encoding'];
        delete finalHeaders['content-length'];
        if (
          request.resourceType() === 'fetch' &&
          fetchMode === 'cors' &&
          initiator !== null &&
          at.origin !== initiator.origin
        ) {
          // Entregar sob a URL original exporia cabeçalhos que o CORS
          // esconderia: só safelist + Access-Control-Expose-Headers + sinal.
          const exposed = new Set(
            (resp.headers()['access-control-expose-headers'] ?? '')
              .split(',')
              .map((h) => h.trim().toLowerCase())
              .filter(Boolean),
          );
          const safelist = new Set([
            'cache-control',
            'content-language',
            'content-length',
            'content-type',
            'expires',
            'last-modified',
            'pragma',
            'x-crivo-final-url',
            'access-control-expose-headers',
          ]);
          finalHeaders = Object.fromEntries(
            Object.entries(finalHeaders).filter(([name]) => {
              const lower = name.toLowerCase();
              return (
                safelist.has(lower) ||
                exposed.has(lower) ||
                (exposed.has('*') && fetchCredentials !== 'include')
              );
            }),
          );
        }
        // fetch no-cors cross-origin deve receber resposta opaca: entregar o
        // corpo lido pela guarda exporia dado que o navegador esconderia.
        if (
          request.resourceType() === 'fetch' &&
          fetchMode === 'no-cors' &&
          initiator &&
          initiator.origin !== at.origin
        ) {
          await fecharComGraca(() => isolated?.dispose() ?? Promise.resolve(), 1_000);
          return route.fulfill({
            status: 200,
            body: '',
            headers: { 'x-crivo-opaque': '1' },
          });
        }
        let finalBody = await resp.body();
        // Reescrever o corpo muda o hash: com integrity no elemento, a
        // requisição continua para o destino final já validado salto a
        // salto, preservando bytes, import.meta.url e imports relativos.
        let hasIntegrity = false;
        if (
          hopsFollowed > 0 &&
          (request.resourceType() === 'stylesheet' || request.resourceType() === 'script') &&
          requestFrame
        ) {
          // O pedido pode chegar pelo preload scanner antes de o parser
          // inserir o elemento: enquanto o documento carrega, espera curta
          // pelo elemento em vez de concluir sem integrity e reescrever o
          // corpo, o que quebraria o hash e bloquearia o recurso.
          for (let attempt = 0; attempt < 20 && !hasIntegrity; attempt += 1) {
            const found = await requestFrame
              .evaluate((url: string) => {
                const elements = document.querySelectorAll('script[src], link[href]');
                for (const el of Array.from(elements)) {
                  const ref =
                    el instanceof HTMLScriptElement ? el.src : (el as HTMLLinkElement).href;
                  if (ref === url) return el.getAttribute('integrity') ? 'integrity' : 'plain';
                }
                return document.readyState === 'loading' ? 'absent-loading' : 'absent';
              }, target.href)
              .catch(() => 'absent' as const);
            if (found === 'integrity') hasIntegrity = true;
            else if (found !== 'absent-loading') break;
            else await new Promise((ok) => setTimeout(ok, 25));
          }
        }
        if (hasIntegrity) {
          // Bytes originais preservam o hash; as dependências relativas
          // declaradas no corpo chegam pela URL inicial e só elas, exatas,
          // são remapeadas para o destino final.
          registerIntegrityDeps(
            state,
            request.resourceType(),
            finalBody.toString('utf8'),
            target.href,
            at.href,
          );
          // Padrões Fetch ativos antes de entregar o pai: a dependência
          // só nasce depois desta entrega e já nasce pausada pelo CDP.
          await syncFetchPatterns();
        }
        if (
          !hasIntegrity &&
          request.resourceType() === 'stylesheet' &&
          hopsFollowed > 0 &&
          (finalHeaders['content-type'] ?? '').includes('text/css')
        ) {
          // Entregue sob a URL original, url(./fonte.woff2) resolveria no
          // caminho errado: referências relativas viram absolutas a partir
          // da URL final do redirect.
          const css = finalBody.toString('utf8');
          const rebased = css
            .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (whole, quote: string, ref: string) => {
              const trimmed = ref.trim();
              if (/^(data:|https?:|\/\/|#)/i.test(trimmed)) return whole;
              try {
                return `url(${quote}${new URL(trimmed, at.href).href}${quote})`;
              } catch {
                return whole;
              }
            })
            .replace(/@import\s+(['"])([^'"]+)\1/gi, (whole, quote: string, ref: string) => {
              if (/^(data:|https?:|\/\/)/i.test(ref.trim())) return whole;
              try {
                return `@import ${quote}${new URL(ref.trim(), at.href).href}${quote}`;
              } catch {
                return whole;
              }
            });
          finalBody = Buffer.from(rebased, 'utf8');
        }
        if (
          !hasIntegrity &&
          request.resourceType() === 'script' &&
          hopsFollowed > 0 &&
          /(?:java|ecma)script/.test(finalHeaders['content-type'] ?? '')
        ) {
          // Módulo entregue sob a URL original resolveria import relativo no
          // caminho errado: especificadores relativos/absolutos de
          // import/export/import() viram absolutos a partir da URL final.
          const js = finalBody.toString('utf8');
          const rebaseSpecifier = (whole: string, prefix: string, quote: string, ref: string) => {
            if (!/^(\.|\/)/.test(ref)) return whole;
            try {
              return `${prefix}${quote}${new URL(ref, at.href).href}${quote}`;
            } catch {
              return whole;
            }
          };
          const replaceImportMetaUrl = (code: string): string => {
            let out = '';
            let i = 0;
            let state: 'normal' | 'single' | 'double' | 'template' | 'line' | 'block' = 'normal';
            const templateDepth: number[] = [];
            while (i < code.length) {
              const ch = code[i] as string;
              const next = code[i + 1] ?? '';
              if (state === 'normal') {
                if (ch === "'") state = 'single';
                else if (ch === '"') state = 'double';
                else if (ch === '`') state = 'template';
                else if (ch === '/' && next === '/') state = 'line';
                else if (ch === '/' && next === '*') state = 'block';
                else if (ch === '}' && templateDepth.length > 0) {
                  const depth = templateDepth[templateDepth.length - 1] as number;
                  if (depth === 0) {
                    templateDepth.pop();
                    state = 'template';
                  } else {
                    templateDepth[templateDepth.length - 1] = depth - 1;
                  }
                } else if (ch === '{' && templateDepth.length > 0) {
                  templateDepth[templateDepth.length - 1] =
                    (templateDepth[templateDepth.length - 1] as number) + 1;
                } else if (
                  code.startsWith('import.meta.url', i) &&
                  !/[\w$]/.test(code[i - 1] ?? '') &&
                  !/[\w$]/.test(code[i + 15] ?? '')
                ) {
                  out += JSON.stringify(at.href);
                  i += 15;
                  continue;
                }
                out += ch;
                i += 1;
              } else if (state === 'single' || state === 'double') {
                out += ch;
                if (ch === '\\') {
                  out += next;
                  i += 2;
                  continue;
                }
                if ((state === 'single' && ch === "'") || (state === 'double' && ch === '"')) {
                  state = 'normal';
                }
                i += 1;
              } else if (state === 'template') {
                if (ch === '\\') {
                  out += ch + next;
                  i += 2;
                  continue;
                }
                if (ch === '`') state = 'normal';
                else if (ch === '$' && next === '{') {
                  out += '${';
                  i += 2;
                  templateDepth.push(0);
                  state = 'normal';
                  continue;
                }
                out += ch;
                i += 1;
              } else if (state === 'line') {
                out += ch;
                if (ch === '\n') state = 'normal';
                i += 1;
              } else {
                out += ch;
                if (ch === '*' && next === '/') {
                  out += next;
                  i += 2;
                  state = 'normal';
                  continue;
                }
                i += 1;
              }
            }
            return out;
          };
          const rebased = replaceImportMetaUrl(js)
            .replace(
              /(\bfrom\s*)(['"])((?:\.|\/)[^'"]*)\2/g,
              (whole, prefix: string, quote: string, ref: string) =>
                rebaseSpecifier(whole, prefix, quote, ref),
            )
            .replace(
              /(\bimport\s*)(['"])((?:\.|\/)[^'"]*)\2/g,
              (whole, prefix: string, quote: string, ref: string) =>
                rebaseSpecifier(whole, prefix, quote, ref),
            )
            .replace(
              /(\bimport\s*\(\s*)(['"])((?:\.|\/)[^'"]*)\2/g,
              (whole, prefix: string, quote: string, ref: string) =>
                rebaseSpecifier(whole, prefix, quote, ref),
            );
          finalBody = Buffer.from(rebased, 'utf8');
        }
        // Mídia pede Range (bytes=0-) e o Chromium espera 206 ou uma
        // resposta de rede comum: entregar o corpo bufferizado como 200
        // sem content-length trava o carregamento da mídia e distorce o
        // autoplay observado. Se o servidor ignorou o Range e mandou 200
        // com o corpo inteiro, a guarda recorta o intervalo pedido e
        // entrega 206 coerente; se o servidor já mandou 206, só repõe o
        // content-length do corpo entregue. A validação salto a salto
        // acima não muda: nada é solicitado fora da guarda.
        let finalStatus = resp.status();
        if (request.resourceType() === 'media' && method === 'GET') {
          const range = request.headers()['range']?.trim();
          const single = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
          if (finalStatus === 200 && single && (single[1] || single[2])) {
            const total = finalBody.length;
            let start: number;
            let end: number;
            if (!single[1]) {
              const suffix = Number(single[2]);
              start = Math.max(0, total - suffix);
              end = total - 1;
            } else {
              start = Number(single[1]);
              end = single[2] ? Math.min(Number(single[2]), total - 1) : total - 1;
            }
            finalHeaders['accept-ranges'] = 'bytes';
            if (total === 0 || start >= total || end < start) {
              finalStatus = 416;
              finalHeaders['content-range'] = `bytes */${total}`;
              finalHeaders['content-length'] = '0';
              finalBody = Buffer.alloc(0);
            } else {
              finalStatus = 206;
              finalHeaders['content-range'] = `bytes ${start}-${end}/${total}`;
              finalBody = finalBody.subarray(start, end + 1);
              finalHeaders['content-length'] = String(finalBody.length);
            }
          } else if (finalStatus === 200 || finalStatus === 206) {
            finalHeaders['accept-ranges'] = 'bytes';
            finalHeaders['content-length'] = String(finalBody.length);
          }
        }
        if (cacheable && cache) {
          const body = finalBody;
          // Resposta com Set-Cookie em algum salto não entra no cache: o
          // próximo viewport, em contexto novo, precisa repetir o efeito de
          // sessão em vez de receber só o corpo final.
          if (
            resp.status() === 200 &&
            !sawSetCookie &&
            !sawVary &&
            !sawNoStore &&
            !sawHopCookie &&
            !hasIntegrity &&
            body.length <= ResourceCache.MAX_ENTRY &&
            cache.bytes + body.length <= ResourceCache.MAX_TOTAL
          ) {
            // Corpo já decodificado: cache guarda os cabeçalhos corrigidos
            // (sem content-encoding/length nem set-cookie), senão o próximo
            // viewport recebe gzip anunciado para corpo em claro.
            cache.entries.set(request.url(), { status: 200, headers: finalHeaders, body });
            cache.bytes += body.length;
          }
          cache.misses += 1;
          return route.fulfill({ status: resp.status(), headers: finalHeaders, body });
        }
        if (isDocument) return route.fulfill({ response: resp });
        await fecharComGraca(() => isolated?.dispose() ?? Promise.resolve(), 1_000);
        return route.fulfill({
          status: finalStatus,
          headers: finalHeaders,
          body: finalBody,
        });
      } catch {
        await fecharComGraca(() => isolated?.dispose() ?? Promise.resolve(), 1_000);
        // Falha ao buscar pela guarda: abortar é o lado seguro. Seguir pelo
        // caminho normal do navegador reabriria o redirect sem conferência
        // (inclusive com servidor que responde diferente na segunda vez).
        return route.abort('blockedbyclient');
      }
    }
    return route.continue();
  });
  // WebSocket não passa pelo handler de rota HTTP: sem esta guarda, a página
  // base abriria ws://mesmo-host:outra-porta sem herdar regra nenhuma. Só
  // passa para a origem base, para a outra porta já fixada pelo pouso, ou
  // para terceiro; downgrade wss -> ws no mesmo host é barrado.
  await context.routeWebSocket('**/*', async (ws) => {
    try {
      const u = new URL(ws.url());
      const httpOrigin = `${u.protocol === 'wss:' ? 'https:' : 'http:'}//${u.host}`;
      const port = u.port ? Number(u.port) : u.protocol === 'wss:' ? 443 : 80;
      const sameHost = u.hostname === base.hostname;
      const downgrade = sameHost && u.protocol === 'ws:' && base.protocol === 'https:';
      const otherPort =
        sameHost &&
        port !== 80 &&
        port !== 443 &&
        httpOrigin !== origin &&
        httpOrigin !== state.pinnedOrigin;
      if (downgrade || otherPort) {
        await ws.close({ code: 1008, reason: 'blockedbyclient' }).catch(() => undefined);
        return;
      }
    } catch {
      await ws.close({ code: 1008, reason: 'blockedbyclient' }).catch(() => undefined);
      return;
    }
    ws.connectToServer();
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
  const abertura = context.newPage();
  let page: Page;
  try {
    page = await comPrazo('abertura de página', limits.operationTimeoutMs, abertura);
  } catch (error) {
    abertura
      .then((tardia) => fecharComGraca(() => tardia.close(), limits.closeGraceMs))
      .catch(() => undefined);
    throw error;
  }
  page.setDefaultTimeout(limits.checkTimeoutMs);
  const state = guardState(context);
  // Espera curta pelo attach CDP (Fetch de mídia/eventsource) antes de
  // navegar: mídia da primeira carga precisa nascer pausada no Fetch,
  // senão cai na busca bufferizada da guarda. O evento de página pode
  // chegar logo depois de newPage resolver, por isso a espera pela
  // promessa aparecer também é limitada e sem avaliar a página.
  for (let attempt = 0; attempt < 20 && !state.streamFetchReady.has(page); attempt += 1) {
    await new Promise((ok) => setTimeout(ok, 25));
  }
  const streamReady = state.streamFetchReady.get(page);
  if (streamReady) {
    await Promise.race([streamReady, new Promise((ok) => setTimeout(ok, 2_000))]).catch(
      () => undefined,
    );
  }
  const chain: LoadChain = {
    page,
    postUsed: false,
    postRedirects: 0,
    crossings: 0,
  };
  const endChain = () => {
    if (state.chain === chain) state.chain = null;
  };
  const fail = (error: string, extra: Partial<PageLoad> = {}): { load: PageLoad } => {
    endChain();
    void fecharComGraca(() => page.close(), limits.closeGraceMs);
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

  // Respostas de navegação do quadro principal, em ordem. O status que vale é o
  // da resposta associada ao documento final (abaixo), nunca o da resposta
  // inicial do goto após meta refresh/auto-post.
  const navigationResponses: Response[] = [];
  page.on('response', (resp) => {
    try {
      const req = resp.request();
      if (req.isNavigationRequest() && req.frame().parentFrame() === null) {
        navigationResponses.push(resp);
      }
    } catch {
      // sem quadro: ignora
    }
  });
  state.chain = chain;
  try {
    // commit: um auto-post 204 mantém o documento e nunca comete navegação
    // nova; esperar domcontentloaded travaria até o prazo. O load ganha
    // espera limitada logo abaixo.
    await page.goto(url, {
      waitUntil: 'commit',
      timeout: limits.navigationTimeoutMs,
    });
    // Espera o load com teto, mas sai antes se o documento já está completo
    // (ex.: auto-post 204 segura o evento load sem trocar o documento).
    const loadDeadline = Date.now() + Math.min(LOAD_GRACE_MS, limits.navigationTimeoutMs);
    let streamInteractiveSince: number | null = null;
    while (Date.now() < loadDeadline) {
      const probe = await evaluateWithoutGesture<{ ready: string; stream: boolean }>(
        page,
        `({ ready: document.readyState, stream: !!document.querySelector('audio, video') })`,
        Math.max(250, Math.min(limits.operationTimeoutMs, loadDeadline - Date.now())),
      ).catch(() => null);
      if (probe?.ready === 'complete') break;
      // Stream de mídia sem content-length segura o evento load mesmo com
      // o documento interativo e a mídia já decidida pelo navegador:
      // esperar o teto inteiro atrasaria cada carga com mídia. Um segundo
      // interativo com mídia basta; a prontidão amostral segue depois.
      if (probe?.ready === 'interactive' && probe.stream) {
        streamInteractiveSince ??= Date.now();
        if (Date.now() - streamInteractiveSince >= 1_000) break;
      } else {
        streamInteractiveSince = null;
      }
      await page.waitForLoadState('load', { timeout: 500 }).catch(() => undefined);
    }
    // Meta refresh (ex.: destino que só responde em outra porta) e o documento
    // mínimo de redirect HTTP validado pela guarda: o goto retorna na página
    // inicial e a prontidão amostaria a transição. Aguarda a navegação do
    // refresh assentar antes de declarar a página carregada.
    const refreshDeadline = Date.now() + 10_000;
    for (let i = 0; i < 20 && Date.now() < refreshDeadline; i += 1) {
      const refreshing = await evaluateWithoutGesture<boolean>(
        page,
        '!!document.querySelector(\'meta[http-equiv="refresh" i]\')',
        Math.max(250, Math.min(limits.operationTimeoutMs, refreshDeadline - Date.now())),
      ).catch(() => null);
      if (refreshing === false) break;
      // Documento sintético da guarda + resposta 204/205 do destino: a
      // navegação não troca o documento e esperar mais não resolve.
      const syntheticStuck = await evaluateWithoutGesture<boolean>(
        page,
        '!!document.querySelector(\'meta[name="crivo-redirect-sintetico"]\')',
        Math.max(250, Math.min(limits.operationTimeoutMs, refreshDeadline - Date.now())),
      ).catch(() => false);
      if (
        syntheticStuck &&
        navigationResponses.some((r) => r.status() === 204 || r.status() === 205)
      ) {
        break;
      }
      await page.waitForLoadState('load', { timeout: 2_000 }).catch(() => undefined);
      await new Promise((ok) => setTimeout(ok, 250));
    }
    // Se o documento sintético de redirect continua instalado (destino
    // respondeu 204/205 ou nunca navegou), auditar esse HTML como página
    // final seria falso: a carga falha e as unidades ficam not-verified.
    const syntheticInstalled = await evaluateWithoutGesture<boolean>(
      page,
      '!!document.querySelector(\'meta[name="crivo-redirect-sintetico"]\')',
      limits.operationTimeoutMs,
    ).catch(() => false);
    if (syntheticInstalled) {
      return fail(
        'o redirect não instalou documento final (destino sem conteúdo, ex.: 204); ' +
          'o conteúdo do destino não foi alcançado',
        { finalUrl: page.url() },
      );
    }
  } catch (error) {
    return fail(`erro de navegação: ${errorMessage(error)}`);
  }
  endChain();

  const finalUrl = page.url();
  if (/^(chrome-error|about:neterror|edge-error):/.test(finalUrl)) {
    return fail(
      'a navegação foi bloqueada e o navegador caiu numa página de erro; o conteúdo do destino não foi alcançado',
      { finalUrl },
    );
  }
  let finalParsed: URL;
  try {
    finalParsed = new URL(finalUrl);
  } catch {
    return fail('a URL final do documento não pôde ser interpretada', { finalUrl });
  }
  const baseParsed = new URL(origin);
  const standardSameHostFinal =
    finalParsed.hostname === baseParsed.hostname &&
    (effectivePort(finalParsed) === 80 || effectivePort(finalParsed) === 443) &&
    !(baseParsed.protocol === 'https:' && finalParsed.protocol === 'http:');
  if (
    finalParsed.origin !== origin &&
    finalParsed.origin !== state.pinnedOrigin &&
    !standardSameHostFinal
  ) {
    return fail(`a página foi redirecionada para outra origem (${finalParsed.origin})`, {
      finalUrl,
    });
  }
  if (baseParsed.protocol === 'https:' && finalParsed.protocol === 'http:') {
    return fail('a página sofreu downgrade de https para http', { finalUrl });
  }
  // Associação resposta <-> documento final: a URL do documento que o navegador
  // carregou (navigation timing) precisa casar com uma resposta de navegação do
  // quadro principal. pushState/hash mudam a URL visível sem trocar o documento;
  // por isso o casamento é com a URL do documento, na mesma origem da URL final.
  // Sem casamento, o status é desconhecido: a carga falha e as unidades ficam
  // not-verified, em vez de herdar o status de outra resposta da cadeia.
  const documentInfo = await evaluateWithoutGesture<{
    documentUrl: string | null;
    responseStatus: number;
    contentType: string | null;
  }>(
    page,
    `(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return {
        documentUrl: nav?.name ?? null,
        responseStatus: nav?.responseStatus ?? 0,
        contentType: document.contentType,
      };
    })()`,
    limits.operationTimeoutMs,
  ).catch(() => ({
    documentUrl: null as string | null,
    responseStatus: 0,
    contentType: null as string | null,
  }));
  const semHash = (raw: string): string => {
    try {
      const u = new URL(raw);
      u.hash = '';
      return u.href;
    } catch {
      return raw;
    }
  };
  const documentUrl = documentInfo.documentUrl;
  let documentOrigin: string | null;
  try {
    documentOrigin = documentUrl ? new URL(documentUrl).origin : null;
  } catch {
    documentOrigin = null;
  }
  // Só resposta que instala documento conta: redirect não instala, e 204/205
  // mantêm o documento anterior (um auto-post 204 para a mesma URL não pode
  // virar o status do documento GET 200). O status do navigation timing do
  // documento final precisa bater com o da resposta associada.
  const documentResponse =
    documentUrl && documentOrigin === finalParsed.origin
      ? [...navigationResponses]
          .reverse()
          .find(
            (r) =>
              semHash(r.url()) === semHash(documentUrl) &&
              r.status() !== 204 &&
              r.status() !== 205 &&
              (r.status() < 300 || r.status() >= 400),
          )
      : undefined;
  const statusConfere =
    documentResponse !== undefined &&
    (documentInfo.responseStatus === 0 ||
      documentResponse.status() === documentInfo.responseStatus);
  if (!documentResponse || !statusConfere) {
    return fail(
      'a resposta do documento final não pôde ser associada à navegação; status HTTP não verificado',
      { finalUrl, httpStatus: null, contentType: documentInfo.contentType },
    );
  }
  const httpStatus = documentResponse.status();
  const contentType = documentResponse.headers()['content-type'] ?? documentInfo.contentType;
  const meta = { finalUrl, httpStatus, contentType };

  if (httpStatus >= 400) {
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
  prazoOperacao: () => number = () => limits.operationTimeoutMs,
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
    await fecharComGraca(() => page.close(), limits.closeGraceMs);
    return { reason: readinessReason(ready), stateFailure: false };
  }
  if (stateId === 'loaded') {
    // Regras interativas no loaded: a trava é armada depois do carregamento.
    if (armForInteraction) armNavigationLock(context);
    return { page, finalUrl };
  }
  if (!trigger || !(INTERACTIVE_STATES as readonly string[]).includes(stateId)) {
    await fecharComGraca(() => page.close(), limits.closeGraceMs);
    return { reason: `Estado ${stateId} não suportado nesta versão.`, stateFailure: true };
  }
  try {
    armNavigationLock(context);
    const entered = await medir({ kind: 'transition', label: stateId, ...ids }, () =>
      enterState(page, stateId as InteractiveState, trigger, prazoOperacao()),
    );
    if (entered.reached) return { page, finalUrl };
    await fecharComGraca(() => page.close(), limits.closeGraceMs);
    return { reason: `Estado ${stateId} não alcançado: ${entered.detail}.`, stateFailure: true };
  } catch (error) {
    await fecharComGraca(() => page.close(), limits.closeGraceMs);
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
