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
 *
 * A identificação é estrutural: a tag é percorrida respeitando aspas (um `>`
 * dentro de valor entre aspas não encerra a tag) e os atributos são lidos
 * pelo nome exato, para `data-value` não ser confundido com `value` nem um
 * `value=...` dentro do valor de outro atributo contar como atributo.
 */
export function redactSensitiveHtml(html: string): string {
  let out = '';
  let i = 0;
  const open = /<input(?=[\s/>])/gi;
  let match: RegExpExecArray | null;
  while ((match = open.exec(html)) !== null) {
    const tagStart = match.index;
    // Fim da tag: primeiro `>` fora de aspas.
    let j = tagStart + match[0].length;
    let quote: string | null = null;
    while (j < html.length) {
      const c = html[j] as string;
      if (quote !== null) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j += 1;
    }
    const tagEnd = j < html.length ? j + 1 : html.length;
    out += html.slice(i, tagStart) + redactInputTag(html.slice(tagStart, tagEnd));
    i = tagEnd;
    open.lastIndex = tagEnd;
  }
  return out + html.slice(i);
}

interface AttrSpan {
  name: string;
  value: string;
  /** Intervalo do valor (com aspas, se houver) dentro da tag. */
  start: number;
  end: number;
}

function parseAttrs(tag: string): AttrSpan[] {
  const attrs: AttrSpan[] = [];
  let i = '<input'.length;
  while (i < tag.length) {
    // Separadores entre atributos (espaço, `/` de fechamento).
    while (i < tag.length && /[\s/]/.test(tag[i] as string)) i += 1;
    if (i >= tag.length || tag[i] === '>') break;
    const nameStart = i;
    while (i < tag.length && !/[\s=/>]/.test(tag[i] as string)) i += 1;
    const name = tag.slice(nameStart, i).toLowerCase();
    while (i < tag.length && /\s/.test(tag[i] as string)) i += 1;
    if (tag[i] !== '=') {
      if (name) attrs.push({ name, value: '', start: i, end: i });
      continue;
    }
    i += 1;
    while (i < tag.length && /\s/.test(tag[i] as string)) i += 1;
    const start = i;
    const q = tag[i];
    if (q === '"' || q === "'") {
      i += 1;
      while (i < tag.length && tag[i] !== q) i += 1;
      const value = tag.slice(start + 1, i);
      i = Math.min(i + 1, tag.length);
      attrs.push({ name, value, start, end: i });
    } else {
      while (i < tag.length && !/[\s>]/.test(tag[i] as string)) i += 1;
      attrs.push({ name, value: tag.slice(start, i), start, end: i });
    }
  }
  return attrs;
}

function redactInputTag(tag: string): string {
  const attrs = parseAttrs(tag);
  // Como no HTML, a primeira ocorrência de cada atributo é a que vale.
  const first = (name: string) => (attrs.find((a) => a.name === name)?.value ?? '').toLowerCase();
  const sensitive =
    first('type') === 'password' ||
    first('type') === 'hidden' ||
    /(?:current-password|new-password|one-time-code)/.test(first('autocomplete'));
  if (!sensitive) return tag;
  let out = tag;
  // De trás para frente, para os intervalos anteriores não se deslocarem.
  for (const attr of attrs.filter((a) => a.name === 'value').reverse()) {
    out = `${out.slice(0, attr.start)}"[redigido]"${out.slice(attr.end)}`;
  }
  return out;
}

/** Parâmetros de query que costumam carregar segredo (token, assinatura, chave). */
const SENSITIVE_QUERY_PARAMS = [
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'api_key',
  'api-key',
  'apikey',
  'password',
  'passwd',
  'secret',
  'client_secret',
  'auth',
  'authorization',
  'signature',
  'sig',
  'x-amz-signature',
  'x-goog-signature',
  'session_id',
  'session-id',
  'sessionid',
  'key',
];

/**
 * Nome de parâmetro como padrão que também casa a forma percent-encoded de
 * cada caractere (`%74oken`, `access%5Ftoken`): a evidência copia a URL como
 * ela aparece na página, e a codificação não pode esconder o parâmetro.
 * Letra codificada em caixa alta tem outro código (`%54` é "T", não "t"):
 * as duas formas entram, senão `?%54oken=` escaparia da redação.
 */
function encodedParamPattern(name: string): string {
  return [...name]
    .map((c) => {
      const literal = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const variants = /[a-z]/.test(c) ? [c, c.toUpperCase()] : [c];
      const encoded = variants.map((v) => `%${v.charCodeAt(0).toString(16).padStart(2, '0')}`);
      return `(?:${[literal, ...encoded].join('|')})`;
    })
    .join('');
}

const SENSITIVE_PARAM_RE = new RegExp(
  // Separador da query como aparece no HTML (`&amp;`) ou percent-encoded
  // (`%26`, `%3F`), e o `=` também pode vir percent-encoded (`%3D`).
  `([?&]|&amp;|%26|%3f)(${SENSITIVE_QUERY_PARAMS.map(encodedParamPattern).join('|')})(=|%3d)[^&#\\s"'<>]+`,
  'gi',
);

/**
 * Redige segredos embutidos em URL no texto da evidência: credencial no
 * userinfo (`https://usuario:senha@host`) e valor de parâmetro sensível na
 * query (`?token=[redigido]`, inclusive após `&amp;` e com o nome do
 * parâmetro percent-encoded). A evidência copia a tag da página para
 * findings e relatório, que podem ser compartilhados; o resto do texto fica
 * intacto.
 */
export function redactUrlSecrets(text: string): string {
  return text
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/|\/\/)[^/@\s"'<>]+@/gi, '$1[redigido]@')
    .replace(SENSITIVE_PARAM_RE, '$1$2$3[redigido]');
}
