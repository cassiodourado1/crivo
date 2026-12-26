import {
  avaliarIntegridade,
  mensagemNaoAuditada,
  ROTULO_SITUACAO_EXECUCAO,
  ROTULO_SITUACAO_PAGINA,
  ROTULO_RESULTADO_PAGINA,
  type Integridade,
  type SituacaoExecucao,
  INVENTORY_CAUSES,
  lookupWcagCriterion,
  wcagAnchor,
  WCAG22_SOURCE,
  type AuditRun,
  type CheckMeta,
  type Issue,
  type Occurrence,
  type WcagRef,
} from '@validador/core';
import { axeRuleCriteria } from '@validador/checks';
import type { DesempenhoView } from './desempenho-view.ts';
import type { DiagnosticoView } from './diagnostico-view.ts';
import { plainFor, verifyTitle } from './linguagem.ts';
import { contrastRatio, safeCapturePath, safeHexColor, safeHref } from './safe.ts';

/**
 * Modelo de visualização do relatório (M4). Função pura: recebe um findings.json já validado
 * pelo contrato e devolve só texto, números e URLs/caminhos já saneados. O relatório nunca
 * relê o site e nunca renderiza HTML vindo dele. Toda frase de síntese é derivada dos números
 * da execução; nada de receita, risco jurídico, horas ou preço.
 */
export const REPORT_VERSION = '2.0.0';

/** Fundo do relatório na tela. As cores da marca precisam de contraste 4,5:1 com ele. */
export const THEME_BACKGROUND = '#ffffff';

export interface Branding {
  nome: string;
  subtitulo: string;
  /** Acento principal (roxo Crivo por padrão). */
  corPrimaria: string;
  /** Acento secundário (verde escuro por padrão). */
  corDestaque: string;
}

export const DEFAULT_BRANDING: Branding = {
  nome: 'CRIVO',
  subtitulo: 'Diagnóstico de acessibilidade digital',
  corPrimaria: '#4a35c9',
  corDestaque: '#1d5c3a',
};

export interface BrandingResult {
  branding: Branding;
  warnings: string[];
}

/** Aplica a marca local; cor fora de #rrggbb ou sem contraste 4,5:1 com o fundo é recusada. */
export function resolveBranding(input: unknown): BrandingResult {
  const warnings: string[] = [];
  const raw = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const text = (v: unknown, fallback: string, field: string) => {
    if (v === undefined) return fallback;
    if (typeof v === 'string' && v.trim().length > 0 && v.length <= 120) return v.trim();
    warnings.push(`marca.${field} inválido (texto de 1 a 120 caracteres); usado o padrão.`);
    return fallback;
  };
  const color = (v: unknown, fallback: string, field: string) => {
    if (v === undefined) return fallback;
    const c = safeHexColor(v);
    if (!c) {
      warnings.push(`marca.${field} deve ser #rrggbb; usado o padrão.`);
      return fallback;
    }
    const ratio = contrastRatio(c, THEME_BACKGROUND);
    if (ratio < 4.5) {
      warnings.push(
        `marca.${field} ${c} tem contraste ${ratio.toFixed(2)}:1 com o fundo ${THEME_BACKGROUND} (mínimo 4,5:1); usado o padrão.`,
      );
      return fallback;
    }
    return c;
  };
  return {
    branding: {
      nome: text(raw.nome, DEFAULT_BRANDING.nome, 'nome'),
      subtitulo: text(raw.subtitulo, DEFAULT_BRANDING.subtitulo, 'subtitulo'),
      corPrimaria: color(raw.corPrimaria, DEFAULT_BRANDING.corPrimaria, 'corPrimaria'),
      corDestaque: color(raw.corDestaque, DEFAULT_BRANDING.corDestaque, 'corDestaque'),
    },
    warnings,
  };
}

export type IssueGroup = 'falha' | 'revisao' | 'boa-pratica';

export interface ViewLink {
  text: string;
  href: string | null;
}

export interface ViewScreenshot {
  /** Captura original (preservada e acessível por link). */
  src: string;
  width: number;
  height: number;
  /** Destaque em pixels da captura original, quando registrado. */
  highlight: { x: number; y: number; width: number; height: number } | null;
  /** Recorte legível em torno do destaque, gerado pelo gerador (null até lá). */
  crop: { src: string; width: number; height: number; x: number; y: number } | null;
  alt: string;
  /** Legenda completa (URL e condição), mostrada nos detalhes. */
  caption: string;
  /** Página curta (caminho) e condição da captura, para a vitrine de evidências. */
  pageShort: string;
  condition: string;
  /** Ocorrência da qual a captura foi tirada (só ela ganha o link para a captura original). */
  ocorrenciaId: string;
}

/** Ocorrência (cartão): um elemento ou condição concreta, com o código encontrado. */
export interface ViewOcorrencia {
  id: string;
  pageId: string;
  pageUrl: ViewLink;
  pageShort: string;
  viewport: string;
  state: string;
  selector: string | null;
  /** Trecho de HTML do site: texto escapado, nunca executado. */
  html: string | null;
  htmlTruncated: boolean;
  /** Mensagem da ocorrência; null quando a regra é do axe (mensagens em inglês ficam nos dados técnicos). */
  message: string | null;
  suggestion: string | null;
  measurement: string | null;
  threshold: string | null;
  reproduction: string;
  /** Critérios WCAG da regra, para filtro. */
  criterios: string[];
  /** Caminho da captura original, só na ocorrência que tem a captura. */
  screenshotSrc: string | null;
}

export interface ViewIssue {
  id: string;
  group: IssueGroup;
  checkId: string;
  family: string;
  familyLabel: string;
  /** Título em português simples (por causa); o título da regra fica em ruleTitle. */
  title: string;
  ruleTitle: string;
  task: string;
  deliverable: string;
  benefit: string;
  message: string;
  explanation: string;
  affected: string;
  priority: Issue['priority'];
  priorityLabel: string;
  confidenceLabel: string;
  sourceLabel: string;
  wcag: { criterion: string; level: string; title: string; href: string }[];
  wcagNote: string | null;
  nbr: string;
  pages: (ViewLink & { pageId: string })[];
  selector: string | null;
  html: string | null;
  states: string[];
  viewports: string[];
  occurrenceCount: number;
  /** Uma por ocorrência detectada (cartão), na ordem do findings.json. */
  ocorrencias: ViewOcorrencia[];
  screenshot: ViewScreenshot | null;
  technical: { label: string; value: string }[];
  suggestion: string;
}

/** Barreira = problemas com o mesmo título simples, somados (elementos, páginas, ocorrências). */
export interface ViewBarrier {
  key: string;
  /** Numeração única (1..N) usada na capa, na fila de trabalho e nos detalhes. */
  numero: number;
  group: IssueGroup;
  title: string;
  affected: string;
  task: string;
  deliverable: string;
  benefit: string;
  priority: Issue['priority'];
  priorityLabel: string;
  elements: number;
  occurrences: number;
  pages: string[];
  /** Alcance para ordenar a fila: ocorrências × páginas afetadas. */
  alcance: number;
  /** Primeiro passo concreto (ação sugerida da regra), sem o rótulo "Ação sugerida:". */
  primeiroPasso: string;
  wcag: string[];
  issueIds: string[];
  /** Problema com evidência visual (para a seção de evidências). */
  evidenceIssueId: string | null;
  /** Só inventário (existe na página, sem suspeita): checklist de revisão, não indício. */
  inventario: boolean;
}

export interface ReportView {
  version: string;
  branding: Branding;
  summary: {
    /** Aviso de demonstração (dados do site de teste local), quando aplicável. */
    notice: string | null;
    /** Execução parcial (unidades planejadas não executadas), explícita na capa e nos limites. */
    execution: { partial: boolean; text: string };
    /** Situação da execução e de cada página (derivada por avaliarIntegridade; nunca "sucesso" sem verificação). */
    situacao: {
      codigo: SituacaoExecucao;
      rotulo: string;
      motivo: string | null;
      paginas: { pageId: string; requestedUrl: string; rotulo: string; detalhe: string }[];
    };
    domain: string;
    conclusion: string;
    method: string;
    indicators: { value: string; label: string; detail: string }[];
    /** Primeira ação nomeada, derivada da barreira nº 1 (nunca um texto fixo). */
    primeiraAcao: string;
  };
  site: {
    origin: ViewLink;
    createdAt: string;
    pages: {
      pageId: string;
      link: ViewLink;
      selection: string;
      loads: { viewport: string; status: string }[];
    }[];
    states: string[];
    viewports: string[];
  };
  coverage: {
    /** Único enquadramento da cobertura (D1): X de Y, sem percentual. */
    numerator: number;
    denominator: number;
    notVerified: number;
    needsReview: number;
    catalog: string;
    humanPending: number;
    humanApplicable: number;
    unitsPlanned: number;
  };
  totals: {
    issues: number;
    occurrences: number;
    byGroup: Record<IssueGroup, number>;
    byPriority: Record<Issue['priority'], number>;
  };
  barriers: ViewBarrier[];
  /** Até 5 barreiras confirmadas (só falhas WCAG), por prioridade e alcance. */
  topBarriers: string[];
  /** Verificação manual pendente (apêndice): não é correção, por isso não entra na fila. */
  verificacaoManual: { titulo: string; acao: string; beneficio: string; escopo: string };
  approved: { title: string; wcag: string; units: number }[];
  issues: ViewIssue[];
  informational: { title: string; units: number; pages: string[]; examples: string[] }[];
  notVerified: { total: number; reasons: { reason: string; units: number }[] };
  /**
   * Investigação guiada das lacunas: cada unidade parcial ou não verificada, ligada à regra, à
   * página, ao estado, ao viewport e ao motivo registrado. Não é aprovação nem reprovação, e não
   * altera cobertura, contagens nem notVerified.
   */
  investigacaoGuiada: { total: number; itens: ViewLacuna[] };
  filters: {
    criterio: FilterOption[];
    priority: FilterOption[];
    group: FilterOption[];
    page: FilterOption[];
    family: FilterOption[];
  };
  limitations: string[];
  keyLimits: string[];
  /** Seção independente de desempenho (M5), quando um desempenho.json é informado. */
  desempenho: DesempenhoView | null;
  /** Seção independente do diagnóstico ampliado (M8), quando um diagnostico.json é informado. */
  diagnostico: DiagnosticoView | null;
  /** Contexto legal (LBI, art. 63), nunca verificação de cumprimento. */
  legalContext: { text: string; source: ViewLink };
  technical: { label: string; value: string }[];
  disclaimers: string[];
}

/** Lacuna: unidade com completude parcial ou não verificada. Nunca é aprovação nem reprovação. */
export interface ViewLacuna {
  unitId: string;
  checkId: string;
  ruleTitle: string;
  pageId: string;
  pageUrl: ViewLink;
  state: string;
  viewport: string;
  /** Rótulo do status da unidade (reaproveita os rótulos de origem do relatório). */
  status: string;
  /** Rótulo da completude da unidade. */
  completude: string;
  /** Motivo registrado pela regra, como está no findings.json (sem redação; uso interno). */
  reason: string;
  /**
   * Motivo seguro para publicação: saneado pelo saneador informado em BuildOptions.redigirMotivo
   * (URLs sem query, dados pessoais e segredos omitidos), sem truncar. É o único texto de motivo
   * que o HTML mostra. Sem saneador informado, vale um texto que omite o motivo.
   */
  motivoPublico: string;
  proximoPasso: string;
}

export interface FilterOption {
  value: string;
  label: string;
  count: number;
}

const PRIORITY_LABEL: Record<Issue['priority'], string> = {
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
};
const CONFIDENCE_LABEL: Record<string, string> = {
  high: 'Alta',
  medium: 'Média',
  low: 'Baixa',
};
export const GROUP_LABEL: Record<IssueGroup, string> = {
  falha: 'Falha em critério WCAG detectada pelo procedimento automatizado',
  revisao: 'Indício que exige revisão humana',
  'boa-pratica': 'Recomendação de boa prática (não é requisito WCAG)',
};
const FAMILY_LABEL: Record<string, string> = {
  axe: 'Verificações do axe-core',
  content: 'Conteúdo e semântica',
  keyboard: 'Teclado e foco',
  form: 'Formulários',
  layout: 'Adaptação visual',
  pointer: 'Ponteiro e toque',
  media: 'Mídia',
  dynamic: 'Conteúdo dinâmico',
  brasil: 'Contexto brasileiro',
};

/** Quem é afetado, por critério (mais específico primeiro) e, sem critério, por família. */
const AFFECTED_BY_CRITERION: [string, string][] = [
  ['1.1', 'Pessoas cegas ou com baixa visão que usam leitor de tela.'],
  ['1.2', 'Pessoas surdas ou com deficiência auditiva e pessoas cegas (audiodescrição).'],
  ['1.3', 'Pessoas que usam leitor de tela ou outras tecnologias assistivas.'],
  ['1.4.1', 'Pessoas com daltonismo ou baixa visão.'],
  ['1.4.2', 'Pessoas que usam leitor de tela, cuja fala é encoberta pelo áudio.'],
  ['1.4.3', 'Pessoas com baixa visão ou daltonismo e qualquer pessoa sob luz forte.'],
  ['1.4.11', 'Pessoas com baixa visão ou daltonismo.'],
  ['1.4.13', 'Pessoas com baixa visão que usam ampliação e pessoas que navegam por teclado.'],
  ['1.4', 'Pessoas com baixa visão que ampliam o texto ou a página.'],
  [
    '2.1',
    'Pessoas que navegam só pelo teclado, inclusive usuárias de leitor de tela e de acionadores.',
  ],
  [
    '2.2',
    'Pessoas que precisam de mais tempo para ler ou agir e pessoas que se distraem com movimento.',
  ],
  ['2.3', 'Pessoas com fotossensibilidade.'],
  ['2.4', 'Pessoas que navegam por teclado ou leitor de tela e pessoas com deficiência cognitiva.'],
  ['2.5', 'Pessoas com limitações motoras ou que usam tela sensível ao toque.'],
  ['3.1', 'Pessoas que usam leitor de tela (pronúncia) e pessoas com deficiência cognitiva.'],
  ['3.2', 'Pessoas com deficiência cognitiva ou que usam leitor de tela.'],
  ['3.3', 'Pessoas com deficiência cognitiva, visual ou motora ao preencher formulários.'],
  ['4.1', 'Pessoas que usam leitor de tela e outras tecnologias assistivas.'],
];
const AFFECTED_BY_FAMILY: Record<string, string> = {
  content: 'Pessoas que usam leitor de tela ou outras tecnologias assistivas.',
  keyboard: 'Pessoas que navegam só pelo teclado.',
  form: 'Pessoas que usam leitor de tela ou têm deficiência cognitiva ao preencher formulários.',
  layout: 'Pessoas com baixa visão que ampliam ou adaptam a página.',
  pointer: 'Pessoas com limitações motoras ou que usam tela sensível ao toque.',
  media: 'Pessoas surdas, cegas ou que usam leitor de tela.',
  dynamic: 'Pessoas que usam leitor de tela ou que precisam de mais tempo e menos distração.',
  axe: 'Pessoas que usam tecnologias assistivas.',
  brasil: 'Pessoas que usam tecnologias assistivas.',
};

function affectedFor(wcag: readonly WcagRef[], family: string): string {
  for (const [prefix, text] of AFFECTED_BY_CRITERION) {
    if (wcag.some((w) => w.criterion === prefix || w.criterion.startsWith(`${prefix}.`)))
      return text;
  }
  return AFFECTED_BY_FAMILY[family] ?? 'Pessoas que usam tecnologias assistivas.';
}

/** Título oficial e link para o critério no texto da WCAG 2.2 (mesma âncora do mapeamento). */
function wcagInfo(criterion: string): { title: string; href: string } {
  const found = lookupWcagCriterion(criterion);
  return found
    ? { title: found.title, href: `${WCAG22_SOURCE.url}#${wcagAnchor(found.title)}` }
    : { title: 'critério não encontrado na tabela WCAG 2.2', href: WCAG22_SOURCE.url };
}

/** Caminho curto da página para o cartão ("Página inicial" na raiz). */
function shortPage(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname === '/' ? 'Página inicial' : decodeURIComponent(u.pathname);
  } catch {
    return url;
  }
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: 'UTC',
      }).format(d) + ' (UTC)';
}

export interface BuildOptions {
  branding?: Branding;
  /** Dimensões de uma captura copiada (null se não existir ou não for PNG válido). */
  imageSize?: (path: string) => { width: number; height: number } | null;
  /**
   * Saneador do texto de motivo publicado (verificações não concluídas e lacunas). O relatório
   * gerado usa o mesmo saneador das comparações (textoApresentado). Sem ele, o texto publicado é
   * um aviso fixo: um chamador nunca publica o motivo bruto por esquecimento.
   */
  redigirMotivo?: (motivo: string) => string;
}

/** Texto publicado quando o chamador não informou o saneador de motivos. */
const MOTIVO_SEM_SANEAMENTO = '[motivo omitido: saneamento não informado]';

/** Próximo passo determinístico de uma lacuna. Não inventa orientação além da regra e da lacuna. */
function proximoPassoLacuna(r: AuditRun['results'][number], meta: CheckMeta | undefined): string {
  if (r.status === 'not-verified' && r.kind === 'assertion' && r.completeness === 'not-executed') {
    return 'Verificar manualmente em ambiente seguro, sem preencher nem enviar dados reais; ou manter registrado como não verificado.';
  }
  if (r.checkId === 'dynamic-moving-content') {
    // A regra observa sem interação. Pergunta o que ela não distingue: o início sozinho, a duração
    // e a convivência com outro conteúdo. Interação só serve para ver o que ela dispara.
    return 'Confirmar sem interagir: se o movimento começa sozinho ao carregar a página, se dura mais de 5 s e se aparece junto de outro conteúdo; se houver controle de pausa, testar se ele funciona. Rolagem ou clique só para ver o que disparam: movimento que depende deles é outra condição e deve ser registrado à parte.';
  }
  const primeiro = meta?.manualReview[0];
  return primeiro
    ? `Verificação humana, começando por: ${primeiro}`
    : 'Registrar verificação humana antes de qualquer conclusão.';
}

const ROTULO_COMPLETUDE: Record<'complete' | 'partial' | 'not-executed', string> = {
  complete: 'Completa',
  partial: 'Parcial',
  'not-executed': 'Não executada',
};

/** Lacunas (completude parcial ou não verificada), ordenadas por regra, página, estado e viewport. */
function lacunasDe(
  run: AuditRun,
  metas: Map<string, CheckMeta>,
  pageUrl: Map<string, string>,
  viewportLabel: Map<string, string>,
  stateLabel: Map<string, string>,
  link: (url: string) => ViewLink,
  redigir: (motivo: string) => string,
): { total: number; itens: ViewLacuna[] } {
  const collator = new Intl.Collator('en', { numeric: true });
  const pendentes = run.results.filter(
    (r) => r.status === 'not-verified' || (r.kind === 'assertion' && r.completeness === 'partial'),
  );
  pendentes.sort(
    (a, b) =>
      collator.compare(a.checkId, b.checkId) ||
      collator.compare(a.pageId, b.pageId) ||
      collator.compare(a.stateId, b.stateId) ||
      collator.compare(a.viewportId, b.viewportId) ||
      collator.compare(a.unitId, b.unitId),
  );
  const itens = pendentes.map((r): ViewLacuna => {
    const meta = metas.get(r.checkId);
    const url = pageUrl.get(r.pageId) ?? r.pageId;
    const status =
      r.status === 'failed'
        ? 'Confirmado no teste automatizado'
        : r.status === 'needs-review'
          ? 'Indício: precisa de revisão humana'
          : 'Não verificado';
    return {
      unitId: r.unitId,
      checkId: r.checkId,
      ruleTitle: meta?.title ?? r.checkId,
      pageId: r.pageId,
      pageUrl: link(url),
      state: stateLabel.get(r.stateId) ?? r.stateId,
      viewport: viewportLabel.get(r.viewportId) ?? r.viewportId,
      status,
      completude:
        r.kind === 'assertion'
          ? ROTULO_COMPLETUDE[r.completeness]
          : 'Não se aplica (regra informativa)',
      reason: r.reason,
      motivoPublico: redigir(r.reason),
      proximoPasso: proximoPassoLacuna(r, meta),
    };
  });
  return { total: itens.length, itens };
}

/**
 * Motivos da integridade (por página e da execução) carregam texto de erro do navegador e de
 * verificações não concluídas: passam pelo mesmo saneador antes de qualquer texto publicado.
 */
function sanearIntegridade(i: Integridade, redigir: (motivo: string) => string): Integridade {
  const texto = (m: string | null) => (m === null ? null : redigir(m));
  return {
    ...i,
    motivo: texto(i.motivo),
    paginas: i.paginas.map((p) => ({ ...p, motivo: texto(p.motivo) })),
  };
}

const PRIORITY_ORDER = { alta: 0, media: 1, baixa: 2 } as const;
const GROUP_ORDER: Record<IssueGroup, number> = { falha: 0, revisao: 1, 'boa-pratica': 2 };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Primeira ação nomeada (1.1 do plano): a barreira nº 1 com a escala. Sem barreira confirmada,
 * a ação é confirmar o indício nº 1. Sem nenhum falha ou indício, diz isso sem prometer aprovação.
 */
function primeiraAcaoDe(barriers: ViewBarrier[]): string {
  const alvo = barriers.find((b) => b.group !== 'boa-pratica');
  if (!alvo) {
    return 'Nenhum item foi reprovado nem sinalizado para revisão nas verificações executadas. Isso não é aprovação: veja os limites na metodologia.';
  }
  const escala = `${plural(alvo.elements, 'elemento', 'elementos')} em ${plural(alvo.pages.length, 'página', 'páginas')}`;
  return alvo.group === 'falha'
    ? `Comece por: ${alvo.title} — ${escala}`
    : `Confirme o indício nº ${alvo.numero}: ${alvo.title} — ${escala}`;
}

export function buildReportView(run: AuditRun, options: BuildOptions = {}): ReportView {
  const metas = new Map<string, CheckMeta>(run.checks.map((c) => [c.id, c]));
  const occurrences = new Map<string, Occurrence>();
  for (const r of run.results) for (const o of r.occurrences) occurrences.set(o.occurrenceId, o);
  const pageUrl = new Map(run.sampledPages.map((p) => [p.pageId, p.requestedUrl]));
  const pageIdByUrl = new Map(run.sampledPages.map((p) => [p.requestedUrl, p.pageId]));
  const viewportLabel = new Map(run.executionPlan.viewports.map((v) => [v.viewportId, v.label]));
  const stateLabel = new Map(run.executionPlan.states.map((s) => [s.stateId, s.description]));
  const link = (url: string): ViewLink => ({ text: url, href: safeHref(url) });

  const issues: ViewIssue[] = run.analysis.issues.map((issue) => {
    const meta = metas.get(issue.checkId);
    const occs = issue.occurrences
      .map((id) => occurrences.get(id))
      .filter((o): o is Occurrence => o !== undefined);
    const first = occs[0];
    const axeRule = first?.evidence.ruleRef?.engine === 'axe-core' ? first.evidence.ruleRef : null;
    const wcag = axeRule ? axeRuleCriteria(axeRule.ruleId) : issue.wcag;
    const group: IssueGroup =
      issue.normative === 'best-practice'
        ? 'boa-pratica'
        : issue.sourceStatus === 'failed'
          ? 'falha'
          : 'revisao';
    const ruleTitle = axeRule
      ? `Regra ${axeRule.ruleId} do axe-core`
      : (meta?.title ?? issue.checkId);
    const plain = plainFor(issue.cause, issue.family, meta?.title ?? issue.checkId);
    // Indício (needs-review) nunca afirma o problema: título pede verificação.
    const plainTitle = issue.sourceStatus === 'failed' ? plain.titulo : verifyTitle(plain);
    const shotOcc = occs.find((o) => safeCapturePath(o.evidence.screenshot?.path));
    let screenshot: ViewScreenshot | null = null;
    if (shotOcc?.evidence.screenshot) {
      const src = safeCapturePath(shotOcc.evidence.screenshot.path) as string;
      const size = options.imageSize?.(src) ?? null;
      if (size) {
        const h = shotOcc.evidence.screenshot.highlight;
        const page = pageUrl.get(shotOcc.unitId.split('::')[1] ?? '') ?? '';
        const vp = viewportLabel.get(shotOcc.evidence.viewportId) ?? shotOcc.evidence.viewportId;
        const vpSpec = run.executionPlan.viewports.find(
          (v) => v.viewportId === shotOcc.evidence.viewportId,
        );
        screenshot = {
          src,
          ocorrenciaId: shotOcc.occurrenceId,
          width: size.width,
          height: size.height,
          highlight: h ? { x: h.x, y: h.y, width: h.width, height: h.height } : null,
          crop: null,
          alt: `${plainTitle}: captura de ${page} (${vp})${h ? ', com o elemento contornado' : ''}.`,
          pageShort: (() => {
            try {
              const u = new URL(page);
              return u.pathname === '/' ? 'Página inicial' : decodeURIComponent(u.pathname);
            } catch {
              return page;
            }
          })(),
          condition:
            vpSpec && (vpSpec.width !== size.width || vpSpec.height !== size.height)
              ? `${vp} · captura de ${size.width} × ${size.height} px`
              : vp,
          // A regra pode medir em condição própria (ex.: 320 × 256 no reflow): a legenda diz
          // o tamanho real da captura em vez de atribuí-la ao viewport da unidade.
          caption:
            vpSpec && (vpSpec.width !== size.width || vpSpec.height !== size.height)
              ? `${page} · captura de ${size.width} × ${size.height} px registrada pela regra (unidade ${vp})`
              : `${page} · ${vp}`,
        };
      }
    }
    const ev = first?.evidence;
    const technical: { label: string; value: string }[] = [
      { label: 'Mensagem da regra', value: issue.message },
      { label: 'Regra', value: `${issue.checkId} (versão ${meta?.version ?? '?'})` },
      { label: 'Causa', value: issue.cause },
      ...(axeRule
        ? [{ label: 'Regra do axe-core', value: `${axeRule.ruleId} ${axeRule.version}` }]
        : []),
      { label: 'Ocorrências', value: String(issue.occurrenceCount) },
      { label: 'Unidades de origem', value: issue.units.join(', ') },
      ...(ev?.measurement
        ? [
            {
              label: `Medida: ${ev.measurement.name}`,
              value: `${String(ev.measurement.value)}${ev.measurement.unit ? ` ${ev.measurement.unit}` : ''}`,
            },
          ]
        : []),
      ...(ev?.threshold ? [{ label: 'Limiar', value: ev.threshold }] : []),
      ...(ev ? [{ label: 'Como reproduzir', value: ev.reproduction }] : []),
    ];
    const ocorrencias: ViewOcorrencia[] = occs.map((o) => {
      const e = o.evidence;
      const m = e.measurement;
      return {
        id: o.occurrenceId,
        pageId: pageIdByUrl.get(e.requestedUrl) ?? e.requestedUrl,
        pageUrl: link(e.requestedUrl),
        pageShort: shortPage(e.requestedUrl),
        viewport: viewportLabel.get(e.viewportId) ?? e.viewportId,
        state: stateLabel.get(e.stateId) ?? e.stateId,
        selector: e.selector ?? null,
        html: e.htmlSnippet ?? null,
        htmlTruncated: e.htmlTruncated ?? false,
        message: axeRule ? null : o.message,
        suggestion: e.suggestion ?? null,
        measurement: m ? `${m.name}: ${String(m.value)}${m.unit ? ` ${m.unit}` : ''}` : null,
        threshold: e.threshold ?? null,
        reproduction: e.reproduction,
        criterios: wcag.map((w) => w.criterion),
        screenshotSrc:
          screenshot && screenshot.ocorrenciaId === o.occurrenceId ? screenshot.src : null,
      };
    });
    return {
      id: issue.issueId,
      ocorrencias,
      group,
      checkId: issue.checkId,
      family: issue.family,
      familyLabel: FAMILY_LABEL[issue.family] ?? issue.family,
      title: plainTitle,
      ruleTitle,
      task: plain.tarefa,
      deliverable: plain.entrega,
      benefit: plain.beneficio,
      // Mensagens do axe-core (em inglês) ficam só nos dados técnicos.
      message: axeRule ? plain.tarefa : issue.message,
      explanation: meta?.description ?? '',
      affected: affectedFor(wcag, issue.family),
      priority: issue.priority,
      priorityLabel: PRIORITY_LABEL[issue.priority],
      confidenceLabel: CONFIDENCE_LABEL[meta?.confidence ?? ''] ?? 'Não informada',
      sourceLabel:
        issue.sourceStatus === 'failed'
          ? 'Confirmado no teste automatizado'
          : 'Indício: precisa de revisão humana',
      wcag: wcag.map((w) => ({ criterion: w.criterion, level: w.level, ...wcagInfo(w.criterion) })),
      wcagNote: axeRule
        ? `Critérios associados à regra ${axeRule.ruleId} pelos metadados do axe-core instalado; a execução usou o axe-core ${axeRule.version}.`
        : null,
      // Execuções antigas (nbr vazio em todas as regras) e regras sem item caem no texto neutro.
      nbr: meta?.nbr.length
        ? `Itens relacionados da ABNT NBR 17225:2025: ${meta.nbr.join(', ')}. Relação pelo critério WCAG e pelo assunto; não é verificação completa dos itens nem conformidade com a norma.`
        : 'Sem item da ABNT NBR 17225:2025 relacionado a esta regra nesta execução.',
      pages: issue.pages.map((id) => ({ pageId: id, ...link(pageUrl.get(id) ?? id) })),
      selector: issue.selector,
      html: issue.html,
      states: issue.states.map((s) => stateLabel.get(s) ?? s),
      viewports: issue.viewports.map((v) => viewportLabel.get(v) ?? v),
      occurrenceCount: issue.occurrenceCount,
      screenshot,
      technical,
      suggestion: occs.find((o) => o.evidence.suggestion)?.evidence.suggestion ?? plain.entrega,
    };
  });
  issues.sort(
    (a, b) =>
      GROUP_ORDER[a.group] - GROUP_ORDER[b.group] ||
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
      b.occurrenceCount - a.occurrenceCount ||
      a.id.localeCompare(b.id),
  );

  const inventarioDe = new Map(
    run.analysis.issues.map((x) => [x.issueId, INVENTORY_CAUSES.has(x.cause)]),
  );
  // Barreiras: mesmo grupo e mesmo título simples.
  const barrierMap = new Map<string, ViewBarrier>();
  for (const i of issues) {
    const key = `${i.group}:${i.title}`;
    let b = barrierMap.get(key);
    if (!b) {
      b = {
        key: `b-${barrierMap.size + 1}`,
        numero: 0,
        group: i.group,
        title: i.title,
        affected: i.affected,
        task: i.task,
        deliverable: i.deliverable,
        benefit: i.benefit,
        priority: i.priority,
        priorityLabel: i.priorityLabel,
        elements: 0,
        occurrences: 0,
        pages: [],
        alcance: 0,
        primeiroPasso: i.deliverable,
        wcag: [],
        issueIds: [],
        evidenceIssueId: null,
        inventario: true,
      };
      barrierMap.set(key, b);
    }
    b.elements += 1;
    b.occurrences += i.occurrenceCount;
    for (const p of i.pages) if (!b.pages.includes(p.pageId)) b.pages.push(p.pageId);
    for (const w of i.wcag) {
      const label = `${w.criterion} ${w.title}`;
      if (!b.wcag.includes(label)) b.wcag.push(label);
    }
    b.issueIds.push(i.id);
    if (!inventarioDe.get(i.id)) b.inventario = false;
    if (!b.evidenceIssueId && i.screenshot) b.evidenceIssueId = i.id;
    if (PRIORITY_ORDER[i.priority] < PRIORITY_ORDER[b.priority]) {
      b.priority = i.priority;
      b.priorityLabel = i.priorityLabel;
    }
  }
  // Eixo da fila: alcance (ocorrências × páginas), não o chip de prioridade (R.3 do plano).
  for (const b of barrierMap.values()) b.alcance = b.occurrences * b.pages.length;
  const barriers = [...barrierMap.values()].sort(
    (a, b) =>
      GROUP_ORDER[a.group] - GROUP_ORDER[b.group] ||
      b.alcance - a.alcance ||
      b.elements - a.elements ||
      a.title.localeCompare(b.title),
  );
  // Numeração única: a mesma barreira tem o mesmo número na capa, na fila e nos detalhes.
  barriers.forEach((b, n) => {
    b.numero = n + 1;
    b.key = `b-${n + 1}`;
  });
  const confirmed = barriers.filter((b) => b.group === 'falha');
  const review = barriers.filter((b) => b.group === 'revisao');
  const topBarriers = confirmed.slice(0, 5).map((b) => b.key);

  const nvTotal = run.results.filter((r) => r.status === 'not-verified').length;
  // A fila de barreiras é o plano (R.3): não há seção de plano repetida. A verificação manual
  // não é correção e fica no apêndice.
  const verificacaoManual = {
    titulo: 'Testes manuais e com tecnologia assistiva',
    acao: `Avaliar com leitor de tela e teclado as ${plural(run.coverage.humanReview.applicableUnits, 'verificação', 'verificações')} que exigem julgamento humano e as ${plural(nvTotal, 'verificação não concluída', 'verificações não concluídas')}.`,
    beneficio: 'Diagnóstico completo antes de declarar qualquer adequação.',
    escopo: `${run.sampledPages.length} página(s) da amostra; ampliar a amostra se o site tiver outros modelos de página.`,
  };

  // Aspectos aprovados: regras conclusivas com unidades aprovadas e nenhuma pendente.
  const approved: ReportView['approved'] = [];
  for (const meta of run.checks) {
    if (meta.kind !== 'assertion' || meta.automationLevel !== 'conclusive-capable') continue;
    const units = run.results.filter((r) => r.checkId === meta.id);
    const passed = units.filter((r) => r.status === 'passed').length;
    const blocking = units.filter(
      (r) => r.status === 'failed' || r.status === 'needs-review' || r.status === 'not-verified',
    ).length;
    if (passed > 0 && blocking === 0) {
      approved.push({
        title: meta.title,
        wcag: meta.wcag.map((w) => `${w.criterion} (${w.level})`).join(', ') || 'boa prática',
        units: passed,
      });
    }
  }

  const informational: ReportView['informational'] = [];
  for (const meta of run.checks) {
    if (meta.kind !== 'informational') continue;
    const observed = run.results.filter((r) => r.checkId === meta.id && r.status === 'observed');
    if (observed.length === 0) continue;
    informational.push({
      title: meta.title,
      units: observed.length,
      pages: [...new Set(observed.map((r) => pageUrl.get(r.pageId) ?? r.pageId))],
      examples: [...new Set(observed.flatMap((r) => r.occurrences.map((o) => o.message)))].slice(
        0,
        3,
      ),
    });
  }

  // Motivos de não verificadas vêm do navegador e da página: publicados só depois do saneador.
  const redigir = options.redigirMotivo ?? (() => MOTIVO_SEM_SANEAMENTO);
  const nvReasons = new Map<string, number>();
  for (const r of run.results) {
    if (r.status !== 'not-verified') continue;
    const motivo = redigir(r.reason);
    const key = motivo.length > 160 ? `${motivo.slice(0, 159)}…` : motivo;
    nvReasons.set(key, (nvReasons.get(key) ?? 0) + 1);
  }

  const count = <T extends string>(values: T[]) => {
    const m = new Map<T, number>();
    for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
    return m;
  };
  // Filtros contam ocorrências (cartões), não achados agrupados.
  const byPriority = count(issues.flatMap((i) => i.ocorrencias.map(() => i.priority)));
  const byGroup = count(issues.flatMap((i) => i.ocorrencias.map(() => i.group)));
  const byFamily = count(issues.flatMap((i) => i.ocorrencias.map(() => i.family)));
  const byPage = count(issues.flatMap((i) => i.ocorrencias.map((o) => o.pageId)));
  const byCriterio = count(issues.flatMap((i) => i.ocorrencias.flatMap((o) => o.criterios)));
  // Totais e indicadores contam achados agrupados (um por problema), como antes.
  const porGrupoAchado = count(issues.map((i) => i.group));
  const porPrioridadeAchado = count(issues.map((i) => i.priority));
  const c = run.coverage.conclusiveAutomatable;
  const cat = run.coverage.catalog;
  const env = run.environment;

  // Execução parcial: unidades planejadas que não chegaram a executar, com o motivo principal.
  const units = run.summary.units;
  const notExecReasons = new Map<string, number>();
  for (const u of run.executionPlan.units) {
    if (u.executed) continue;
    const reason = (u.notExecutedReason ?? 'motivo não registrado').replace(/\s+/g, ' ');
    const key = reason.length > 110 ? `${reason.slice(0, 109)}…` : reason;
    notExecReasons.set(key, (notExecReasons.get(key) ?? 0) + 1);
  }
  const mainReason = [...notExecReasons].sort((a, b) => b[1] - a[1])[0];
  // Motivo técnico traduzido para quem lê o relatório; o texto original fica nos detalhes técnicos.
  const motivoSimples = (motivo: string | undefined) => {
    if (!motivo) return 'por limitações da análise automática';
    if (/form-empty-validated|gatilho/.test(motivo))
      return 'porque não encontramos um formulário nesta página para testar';
    if (/tempo esgotado|não carregada/i.test(motivo))
      return 'porque a página demorou demais para carregar';
    return 'por limitações da análise automática';
  };
  const integridade: Integridade = sanearIntegridade(avaliarIntegridade(run), redigir);
  const execucaoPlanejada =
    units.notExecuted > 0
      ? {
          partial: true,
          text: `Execução parcial: ${units.executed} de ${units.planned} verificações foram executadas; ${units.notExecuted} não puderam ser feitas ${motivoSimples(mainReason?.[0])}. Elas não são aprovações.`,
        }
      : {
          partial: false,
          text: `Execução completa: as ${units.planned} verificações planejadas foram executadas.`,
        };
  // A parcialidade segue a integridade (core), não só as unidades não executadas: uma página
  // só com não aplicáveis deixa a execução parcial mesmo com todas as unidades executadas.
  const execution =
    integridade.situacao === 'nao-auditada'
      ? {
          partial: true,
          text: `Nenhuma verificação foi concluída nesta análise (${integridade.motivo ?? 'motivo não registrado'}). Não há resultado sobre estas páginas; ausência de achados não é aprovação.`,
        }
      : integridade.situacao === 'parcial'
        ? {
            partial: true,
            text:
              units.notExecuted > 0
                ? `${execucaoPlanejada.text} Páginas: ${integridade.motivo ?? 'parte da amostra não foi auditada'}.`
                : `Execução parcial: ${integridade.motivo ?? 'parte da amostra não foi auditada'}. O que não foi auditado não é aprovação.`,
          }
        : execucaoPlanejada;

  // Síntese: só números da execução. "Analisadas" são as páginas com alguma verificação
  // avaliativa (situação auditada ou parcial), nunca a amostra inteira.
  const pagesTotal = run.sampledPages.length;
  const analisadas = integridade.paginas.filter(
    (p) => p.situacao === 'auditada' || p.situacao === 'parcial',
  ).length;
  const naoAnalisadas = pagesTotal - analisadas;
  const semAnalise =
    naoAnalisadas > 0
      ? ` ${plural(naoAnalisadas, 'página da amostra não pôde ser analisada e não tem resultado', 'páginas da amostra não puderam ser analisadas e não têm resultado')}.`
      : '';
  const failPages = new Set(confirmed.flatMap((b) => b.pages)).size;
  const domain = (() => {
    try {
      return new URL(run.target.origin).host;
    } catch {
      return run.target.origin;
    }
  })();
  const conclusion =
    integridade.situacao === 'nao-auditada'
      ? `Análise não realizada: ${mensagemNaoAuditada(integridade)}. Nenhum site, nem parte dele, foi avaliado aqui; isso não é aprovação.`
      : confirmed.length > 0
        ? `O teste automatizado confirmou ${plural(confirmed.length, 'tipo de barreira', 'tipos de barreira')} em ${failPages} de ${plural(analisadas, 'página analisada', 'páginas analisadas')}.${semAnalise} Outros ${plural(review.length, 'ponto precisa', 'pontos precisam')} de revisão humana antes de qualquer conclusão.`
        : `Nenhuma barreira foi confirmada automaticamente, mas isso não significa que o site esteja acessível.${semAnalise} ${plural(review.length, 'ponto precisa', 'pontos precisam')} de revisão humana e ${plural(nvTotal, 'verificação não pôde ser concluída', 'verificações não puderam ser concluídas')}.`;
  const vpLabels = run.executionPlan.viewports.map((v) => v.label.split(' ')[0]?.toLowerCase());
  const method = `Análise automatizada feita de fora, sem login e sem envio de formulários, em ${vpLabels.join(' e ')}: ${plural(run.summary.units.planned, 'verificação planejada', 'verificações planejadas')} com ${cat.totalChecks} regras.`;

  return {
    version: REPORT_VERSION,
    branding: options.branding ?? DEFAULT_BRANDING,
    summary: {
      notice: /^(127\.|localhost$|\[?::1\]?$)/.test(new URL(run.target.origin).hostname)
        ? 'Demonstração de teste: dados do site de teste local do validador, não de um cliente real.'
        : null,
      execution,
      situacao: {
        codigo: integridade.situacao,
        rotulo: ROTULO_SITUACAO_EXECUCAO[integridade.situacao],
        motivo: integridade.motivo,
        paginas: integridade.paginas.map((p) => ({
          pageId: p.pageId,
          requestedUrl: p.requestedUrl,
          rotulo: ROTULO_SITUACAO_PAGINA[p.situacao],
          detalhe: [p.resultado ? ROTULO_RESULTADO_PAGINA[p.resultado] : null, p.motivo]
            .filter((x): x is string => x !== null)
            .join(' — '),
        })),
      },
      domain,
      conclusion,
      method,
      indicators: [
        {
          value: String(confirmed.length),
          label: 'barreiras confirmadas',
          detail: `${plural(porGrupoAchado.get('falha') ?? 0, 'elemento', 'elementos')} reprovados no teste automatizado`,
        },
        {
          value: String(porGrupoAchado.get('falha') ?? 0),
          label: 'elementos reprovados',
          detail: `${plural(
            confirmed.reduce((n, b) => n + b.occurrences, 0),
            'ocorrência',
            'ocorrências',
          )} nas ${plural(failPages, 'página', 'páginas')} com barreira confirmada`,
        },
        {
          value: String(review.length),
          label: 'pontos em revisão humana',
          detail: `${plural(porGrupoAchado.get('revisao') ?? 0, 'indício', 'indícios')} que as regras não concluem sozinhas`,
        },
      ],
      primeiraAcao: primeiraAcaoDe(barriers),
    },
    site: {
      origin: link(run.target.origin),
      createdAt: formatDate(run.createdAt),
      pages: run.sampledPages.map((p) => ({
        pageId: p.pageId,
        link: link(p.requestedUrl),
        selection: p.selection,
        loads: p.loads.map((l) => ({
          viewport: viewportLabel.get(l.viewportId) ?? l.viewportId,
          status:
            l.status !== 'loaded'
              ? `não carregada: ${redigir(l.error ?? 'motivo não informado')}`
              : l.readiness === null
                ? 'carregada (prontidão não avaliada)'
                : l.readiness.status === 'ready'
                  ? 'carregada e pronta'
                  : l.readiness.status === 'continuous-updates'
                    ? 'carregada, conteúdo em atualização contínua'
                    : 'conteúdo não ficou pronto: unidades não verificadas',
        })),
      })),
      states: run.executionPlan.states.map((s) => s.description),
      viewports: run.executionPlan.viewports.map((v) => v.label),
    },
    coverage: {
      numerator: c.numerator,
      denominator: c.denominator,
      notVerified: c.notVerifiedUnits,
      needsReview: c.needsReviewUnits,
      catalog: `${cat.totalChecks} regras no catálogo: ${cat.wcagConclusiveCapable} WCAG conclusivas, ${cat.wcagHumanReviewRequired} WCAG de revisão humana, ${cat.bestPractice} de boa prática e ${cat.informational} informativas.`,
      humanPending: run.coverage.humanReview.needsReviewUnits,
      humanApplicable: run.coverage.humanReview.applicableUnits,
      unitsPlanned: run.summary.units.planned,
    },
    totals: {
      issues: issues.length,
      occurrences: issues.reduce((n, i) => n + i.occurrenceCount, 0),
      byGroup: {
        falha: porGrupoAchado.get('falha') ?? 0,
        revisao: porGrupoAchado.get('revisao') ?? 0,
        'boa-pratica': porGrupoAchado.get('boa-pratica') ?? 0,
      },
      byPriority: {
        alta: porPrioridadeAchado.get('alta') ?? 0,
        media: porPrioridadeAchado.get('media') ?? 0,
        baixa: porPrioridadeAchado.get('baixa') ?? 0,
      },
    },
    barriers,
    topBarriers,
    verificacaoManual,
    approved,
    issues,
    informational,
    notVerified: {
      total: nvTotal,
      reasons: [...nvReasons]
        .map(([reason, units]) => ({ reason, units }))
        .sort((a, b) => b.units - a.units || a.reason.localeCompare(b.reason))
        .slice(0, 15),
    },
    investigacaoGuiada: lacunasDe(run, metas, pageUrl, viewportLabel, stateLabel, link, redigir),
    filters: {
      criterio: [...byCriterio.keys()].sort().map((c) => ({
        value: c,
        label: `${c} ${wcagInfo(c).title}`,
        count: byCriterio.get(c) ?? 0,
      })),
      priority: (['alta', 'media', 'baixa'] as const).map((p) => ({
        value: p,
        label: PRIORITY_LABEL[p],
        count: byPriority.get(p) ?? 0,
      })),
      group: (['falha', 'revisao', 'boa-pratica'] as const).map((g) => ({
        value: g,
        label: { falha: 'Confirmados', revisao: 'Revisão humana', 'boa-pratica': 'Boas práticas' }[
          g
        ],
        count: byGroup.get(g) ?? 0,
      })),
      page: run.sampledPages.map((p) => ({
        value: p.pageId,
        label: `${p.pageId}: ${p.requestedUrl}`,
        count: byPage.get(p.pageId) ?? 0,
      })),
      family: [...byFamily.keys()].sort().map((f) => ({
        value: f,
        label: FAMILY_LABEL[f] ?? f,
        count: byFamily.get(f) ?? 0,
      })),
    },
    limitations: run.limitations,
    legalContext: {
      text: 'Contexto legal: a Lei Brasileira de Inclusão (Lei 13.146/2015), art. 63, torna obrigatória a acessibilidade nos sítios da internet mantidos por empresas com sede ou representação comercial no País ou por órgãos de governo, conforme as melhores práticas e diretrizes de acessibilidade adotadas internacionalmente, e o § 1º pede símbolo de acessibilidade em destaque. Este relatório não verifica o cumprimento da lei: apresenta resultados de testes técnicos (base WCAG 2.2) na amostra analisada.',
      source: link('https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm'),
    },
    desempenho: null,
    diagnostico: null,
    keyLimits: [
      ...(execution.partial ? [execution.text] : []),
      'Auditoria automatizada parcial: não é certificação, laudo nem declaração de conformidade com a WCAG, a NBR 17225 ou qualquer norma.',
      `Testes automáticos executados: ${c.numerator} de ${c.denominator} verificações conclusivas. Isso mede quanto da análise rodou, não o nível de acessibilidade do site.`,
      `${plural(run.coverage.humanReview.applicableUnits, 'verificação exige', 'verificações exigem')} julgamento humano e ${plural(nvTotal, 'não foi concluída', 'não foram concluídas')}; ausência de achado nelas não é aprovação.`,
      `Amostra de ${plural(pagesTotal, 'página', 'páginas')}, sem login, sem envio de formulários e sem interação além da descrita em cada regra; outras páginas e fluxos não foram avaliados.`,
      'NBR 17225: correspondências não verificadas na fonte oficial.',
    ],
    technical: [
      { label: 'Execução', value: run.runId },
      { label: 'Data', value: formatDate(run.createdAt) },
      { label: 'Contrato do findings.json', value: run.schemaVersion },
      { label: 'Análise', value: run.analysis.version },
      { label: 'Ferramenta', value: `${env.tool.name} ${env.tool.version}` },
      { label: 'Navegador', value: `${env.browser.name} ${env.browser.version}` },
      {
        label: 'axe-core',
        value: env.axeCore.used ? (env.axeCore.version ?? 'versão não registrada') : 'não usado',
      },
      { label: 'Tabela WCAG 2.2', value: env.wcagTable.recommendation },
      { label: 'Relatório', value: REPORT_VERSION },
    ],
    disclaimers: [
      'Este relatório resulta de uma auditoria automatizada parcial. Não é certificação, laudo nem declaração de conformidade com a WCAG, a NBR 17225 ou qualquer norma.',
      'Uma barreira confirmada indica que o procedimento automatizado reprovou o item na amostra observada; a confirmação e a correção devem ser feitas por pessoas qualificadas.',
      'Indícios para revisão e recomendações de boa prática não são violações. Aspectos aprovados valem só para o procedimento automatizado descrito em cada regra.',
      'A cobertura mede a execução dos testes conclusivos: não é nota de acessibilidade, nem cobertura da WCAG, nem percentual de conformidade.',
    ],
  };
}

/**
 * Resumo curto do relatório para a página de detalhe do servidor (Lote 2). É calculado uma vez,
 * na geração, e gravado como resumo.json: o servidor só lê esse arquivo, sem recalcular nem
 * acessar o site.
 */
export interface ResumoRelatorio {
  versao: 1;
  barreirasConfirmadas: number;
  pontosRevisao: number;
  /** Até três títulos simples das barreiras confirmadas, na ordem da fila. */
  principais: string[];
}

export function resumoDoRelatorio(view: ReportView): ResumoRelatorio {
  const confirmadas = view.barriers.filter((b) => b.group === 'falha');
  return {
    versao: 1,
    barreirasConfirmadas: confirmadas.length,
    pontosRevisao: view.barriers.filter((b) => b.group === 'revisao').length,
    principais: confirmadas.slice(0, 3).map((b) => b.title),
  };
}
