import type { Page } from 'playwright';
import { z } from 'zod';
import type { AssertionCheckMeta, InformationalCheckMeta } from '../contracts/check-meta.js';
import {
  AssertionStatusSchema,
  CompletenessSchema,
  HTML_SNIPPET_MAX,
  InformationalStatusSchema,
  MeasurementSchema,
  RuleRefSchema,
  ScreenshotSchema,
  SubResultSchema,
  type AssertionResult,
  type StateId,
  type UnitResult,
} from '../contracts/result.js';
import type { ViewportSpec } from '../contracts/findings.js';

/** Contexto entregue a uma regra para uma unidade de execução. */
export interface CheckContext {
  /** Página nova, carregada e já no estado da unidade. Conteúdo é não confiável. */
  readonly page: Page;
  readonly unitId: string;
  readonly pageId: string;
  readonly stateId: StateId;
  readonly viewport: ViewportSpec;
  readonly requestedUrl: string;
  readonly finalUrl: string;
  /**
   * Cache de dados compartilhado pelas regras da mesma página × viewport × estado
   * (ex.: uma única execução do axe). Guarda dados, nunca a página.
   */
  memo<T>(key: string, compute: () => Promise<T>): Promise<T>;
  /** Gatilhos de estado detectados (sem interação) na página × viewport desta unidade. */
  readonly triggers: Readonly<
    Partial<
      Record<
        'menu-open' | 'modal-open' | 'form-empty-validated',
        { selector: string; label: string }
      >
    >
  >;
  /**
   * Captura de evidência (PNG) gravada na pasta de saída, limitada por unidade. Devolve
   * null quando não há pasta de saída configurada ou o limite foi atingido.
   */
  capture(options?: {
    /** Sufixo do arquivo (ex.: `antes`, `depois`), para vincular capturas da mesma unidade. */
    name?: string;
    clip?: { x: number; y: number; width: number; height: number };
    highlight?: { x: number; y: number; width: number; height: number };
  }): Promise<{
    path: string;
    highlight: { x: number; y: number; width: number; height: number } | null;
  } | null>;
  /** Registra o custo de uma etapa da regra (medição de desempenho). */
  timing(label: string, ms: number): void;
  /** Condições efetivas da medição quando a regra pediu um contexto próprio (D2). */
  readonly conditions: ContextConditions | null;
}

/**
 * Condições de contexto pedidas por uma regra (catálogo M2, D2). A descrição é gravada na
 * reprodução de cada evidência, para que a medição não seja atribuída ao viewport da unidade.
 */
export interface ContextConditions {
  viewport?: { width: number; height: number };
  deviceScaleFactor?: number;
  isMobile?: boolean;
  hasTouch?: boolean;
  forcedColors?: 'active';
  reducedMotion?: 'reduce';
  /** Ex.: "viewport 320×256 CSS px (emulação para reflow, unidade do viewport desktop)". */
  description: string;
}

/**
 * Evidência informada pela regra. URL, viewport, estado e passos básicos de
 * reprodução são preenchidos pelo motor.
 */
export const EvidenceInputSchema = z.strictObject({
  selector: z.string().min(1).optional(),
  /** Texto bruto; o motor trunca para HTML_SNIPPET_MAX caracteres. */
  html: z.string().optional(),
  measurement: MeasurementSchema.optional(),
  threshold: z.string().min(1).optional(),
  /** Passo específico da regra, acrescentado à reprodução padrão. */
  reproductionStep: z.string().min(1),
  suggestion: z.string().min(1).optional(),
  ruleRef: RuleRefSchema.optional(),
  screenshot: ScreenshotSchema.optional(),
});
export type EvidenceInput = z.infer<typeof EvidenceInputSchema>;

export const OccurrenceInputSchema = z.strictObject({
  cause: z.string().min(1),
  message: z.string().min(1),
  evidence: EvidenceInputSchema,
});
export type OccurrenceInput = z.infer<typeof OccurrenceInputSchema>;

const outcomeBase = {
  reason: z.string().min(1),
  evidence: z.array(EvidenceInputSchema).default([]),
  occurrences: z.array(OccurrenceInputSchema).default([]),
};

export const AssertionOutcomeSchema = z.strictObject({
  ...outcomeBase,
  status: AssertionStatusSchema,
  /** Opcional: o motor deduz a completude padrão a partir do status. */
  completeness: CompletenessSchema.exclude(['not-executed']).optional(),
  subResults: z.array(SubResultSchema).optional(),
});
export const InformationalOutcomeSchema = z.strictObject({
  ...outcomeBase,
  status: InformationalStatusSchema,
});

export type AssertionOutcome = z.input<typeof AssertionOutcomeSchema>;
export type InformationalOutcome = z.input<typeof InformationalOutcomeSchema>;

/** Dados de uma unidade executada, entregues ao gancho de agregação entre páginas. */
export interface AggregateEntry {
  result: UnitResult;
  requestedUrl: string;
}

/**
 * Substituição de resultado proposta pela agregação (ex.: título repetido). As
 * evidências da unidade original são preservadas.
 */
export interface AggregateOverride {
  unitId: string;
  status: AssertionResult['status'];
  completeness: Exclude<AssertionResult['completeness'], 'not-executed'>;
  reason: string;
  occurrences: OccurrenceInput[];
}

interface CheckDefinitionBase {
  /** Estados em que a regra roda. Padrão: somente `loaded`. */
  readonly states?: readonly StateId[];
  /**
   * `page` (padrão): página nova no contexto do viewport. `context`: contexto
   * descartável próprio, para regras que alteram estilos ou estado da página.
   */
  readonly isolation?: 'page' | 'context';
  /**
   * A regra interage com a página (teclas, ponteiro, eventos). Cada unidade recebe um
   * contexto descartável e a trava de navegação do contexto é armada após o carregamento.
   */
  readonly interaction?: boolean;
  /**
   * A regra só lê a página (DOM, estilos, árvore de acessibilidade) e não a altera nem
   * interage. Regras assim compartilham a mesma página carregada por página × viewport ×
   * estado com as regras de motor externo (que rodam por último no grupo); se uma delas
   * estourar o tempo, as seguintes recebem uma página nova.
   */
  readonly readOnly?: boolean;
  /** Viewports em que a regra é planejada (padrão: todos). */
  readonly viewports?: readonly string[];
  /** Contexto descartável próprio com estas condições (implica isolamento por contexto). */
  readonly conditions?: (viewport: ViewportSpec) => ContextConditions;
  /**
   * Motor externo usado pela regra, registrado no ambiente para reprodução. Sem
   * interação, condições nem isolamento de contexto, a regra compartilha a página do
   * grupo de observação (somente leitura), rodando por último no grupo.
   */
  readonly engine?: { readonly name: 'axe-core'; readonly version: string };
}

export interface AssertionCheck extends CheckDefinitionBase {
  readonly meta: AssertionCheckMeta;
  run(ctx: CheckContext): Promise<AssertionOutcome>;
  /** Opcional: revisa resultados após todas as páginas (mesma regra, mesmo viewport e estado). */
  aggregate?(entries: readonly AggregateEntry[]): AggregateOverride[];
}

export interface InformationalCheck extends CheckDefinitionBase {
  readonly meta: InformationalCheckMeta;
  run(ctx: CheckContext): Promise<InformationalOutcome>;
}

export type CheckDefinition = AssertionCheck | InformationalCheck;

export function checkStates(check: CheckDefinition): readonly StateId[] {
  return check.states ?? ['loaded'];
}

export function truncateText(
  text: string,
  max: number = HTML_SNIPPET_MAX,
): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return { text: `${text.slice(0, max - 1)}…`, truncated: true };
}

/**
 * Redige o atributo `value` de campos sensíveis num trecho de HTML de
 * evidência: senha, campo oculto (tokens) e autocomplete de senha/código.
 * A evidência é copiada para findings e relatório; o valor nunca é necessário
 * para reproduzir o achado. Outros campos e elementos ficam intactos.
 */
export function redactSensitiveHtml(html: string): string {
  return html.replace(/<input\b[^>]*>/gi, (tag) => {
    const attr = (name: string): string => {
      const match = tag.match(
        new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'),
      );
      return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').toLowerCase();
    };
    const type = attr('type');
    const autocomplete = attr('autocomplete');
    const sensitive =
      type === 'password' ||
      type === 'hidden' ||
      /(?:current-password|new-password|one-time-code)/.test(autocomplete);
    if (!sensitive) return tag;
    return tag.replace(/(\bvalue\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/i, '$1"[redigido]"');
  });
}

/** Parâmetros de query que costumam carregar segredo (token, assinatura, chave). */
const SENSITIVE_QUERY_PARAMS =
  'token|access_token|refresh_token|id_token|api[_-]?key|password|passwd|secret|client_secret|auth|authorization|signature|sig|x-amz-signature|x-goog-signature|session[_-]?id|key';

/**
 * Redige segredos embutidos em URL no texto da evidência: credencial no
 * userinfo (`https://usuario:senha@host`) e valor de parâmetro sensível na
 * query (`?token=...`, assinatura de URL assinada). A evidência copia a tag
 * da página para findings e relatório, que podem ser compartilhados; o resto
 * do texto fica intacto.
 */
export function redactUrlSecrets(text: string): string {
  return text
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/|\/\/)[^/@\s"'<>]+@/gi, '$1[redigido]@')
    .replace(new RegExp(`([?&](?:${SENSITIVE_QUERY_PARAMS})=)[^&#\\s"'<>]+`, 'gi'), '$1[redigido]');
}
