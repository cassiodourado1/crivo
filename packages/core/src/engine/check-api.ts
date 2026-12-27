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

export { redactUrlSecrets, type RedactUrlSecretsOptions } from '../contracts/redacao-url.js';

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
 * A identificação é estrutural: a tag é percorrida como no HTML (um `>`
 * dentro de valor entre aspas não encerra a tag, mas aspa dentro de valor
 * sem aspas é caractere dele e não abre valor entre aspas) e os atributos
 * são lidos pelo nome exato, para `data-value` não ser confundido com
 * `value` nem um `value=...` dentro do valor de outro atributo contar
 * como atributo.
 */

/** Branco ASCII do HTML: espaço, tabulação, LF, FF e CR. */
const BRANCO_ASCII_RE = /[ \t\r\n\f]/;

/**
 * Índice do `>` que encerra a tag (ou o fim do texto), lendo os atributos
 * como o HTML: aspa só abre valor entre aspas quando é o primeiro
 * caractere do valor, depois do `=`. Aspa dentro de valor sem aspas
 * (`value=abc<U+202F>type="text type=text>`) é caractere desse valor, que
 * encerra no branco ASCII seguinte, e o primeiro `>` encerra a tag.
 * Alternar aspas em qualquer posição deixava essa aspa sem fechamento
 * engolir as tags seguintes (`<input type=password value=SEGREDO>`), que
 * saíam sem redação. Valor entre aspas de verdade continua protegendo o
 * `>` interno (`title="a > b"`).
 */
function fimDaTag(html: string, inicio: number): number {
  let i = inicio;
  while (i < html.length) {
    while (i < html.length && (BRANCO_ASCII_RE.test(html[i] as string) || html[i] === '/')) {
      i += 1;
    }
    if (i >= html.length || html[i] === '>') return i;
    // Nome do atributo: até branco ASCII, `=`, `/` ou `>`. Um `=` inicial
    // é caractere do nome, não separador, então a aspa depois dele não
    // abre valor entre aspas.
    if (html[i] === '=') i += 1;
    while (
      i < html.length &&
      !BRANCO_ASCII_RE.test(html[i] as string) &&
      html[i] !== '=' &&
      html[i] !== '/' &&
      html[i] !== '>'
    ) {
      i += 1;
    }
    while (i < html.length && BRANCO_ASCII_RE.test(html[i] as string)) i += 1;
    if (html[i] !== '=') continue;
    i += 1;
    while (i < html.length && BRANCO_ASCII_RE.test(html[i] as string)) i += 1;
    if (i >= html.length || html[i] === '>') return i;
    const q = html[i] as string;
    if (q === '"' || q === "'") {
      i += 1;
      while (i < html.length && html[i] !== q) i += 1;
      if (i < html.length) i += 1;
    } else {
      // Valor sem aspas: só branco ASCII ou `>` encerra; espaço unicode
      // e aspas internas são caracteres dele.
      while (i < html.length && !BRANCO_ASCII_RE.test(html[i] as string) && html[i] !== '>') {
        i += 1;
      }
    }
  }
  return i;
}
export function redactSensitiveHtml(html: string): string {
  let out = '';
  let i = 0;
  const open = /<input(?=[\s/>])/gi;
  let match: RegExpExecArray | null;
  while ((match = open.exec(html)) !== null) {
    const tagStart = match.index;
    const j = fimDaTag(html, tagStart + match[0].length);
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
  /**
   * Lido dentro do intervalo de um `value` sem aspas (depois de espaço
   * unicode): é texto desse valor, não atributo da tag. Só conta para
   * detecção quando não há atributo real de mesmo nome.
   */
  interno: boolean;
}

function parseAttrs(tag: string): AttrSpan[] {
  const attrs: AttrSpan[] = [];
  // Fim do intervalo já lido de um `value` sem aspas: um atributo dentro
  // dele é texto do valor, não um segundo atributo com intervalo
  // próprio, e não tem precedência sobre o atributo real seguinte.
  let fimDoValueSemAspas = -1;
  let i = '<input'.length;
  while (i < tag.length) {
    // Separadores entre atributos (espaço, `/` de fechamento). A leitura
    // é ampla (`\s` do JS, espaço unicode incluído) para continuar
    // achando `type`/`autocomplete`/`value` depois de espaço unicode.
    while (i < tag.length && /[\s/]/.test(tag[i] as string)) i += 1;
    if (i >= tag.length || tag[i] === '>') break;
    const nameStart = i;
    while (i < tag.length && !/[\s=/>]/.test(tag[i] as string)) i += 1;
    const name = tag.slice(nameStart, i).toLowerCase();
    const interno = nameStart < fimDoValueSemAspas;
    // Pseudoatributo dentro do `value` sem aspas só é lido até o fim do
    // intervalo dele (branco ASCII ou `>`): todo avanço da leitura para
    // nesse limite, inclusive o branco depois do nome e depois do `=`.
    // Sem limitar o avanço depois do `=`, um pseudoatributo vazio no fim
    // do intervalo (`value=SEGREDO<U+202F>type= type=password`) pulava o
    // branco que encerra o `value` e consumia o `type=password` real
    // seguinte como valor dele, e o segredo saía exposto.
    const limite = interno ? fimDoValueSemAspas : tag.length;
    while (i < limite && /\s/.test(tag[i] as string)) i += 1;
    if (tag[i] !== '=') {
      // Atributo sem `=` tem valor vazio. Dentro do intervalo já lido de
      // um `value` sem aspas ele é texto desse valor: registrá-lo criava
      // um intervalo vazio no atributo seguinte (`value=abc<U+202F>value
      // title=Ajuda` inseria `[redigido]` colado no title) e um `type`
      // vazio ali mascarava o `type=password` seguinte.
      if (name && !interno) {
        attrs.push({ name, value: '', start: i, end: i, interno });
      }
      continue;
    }
    i += 1;
    // Antes do valor, só branco ASCII é separador para o `value`: espaço
    // unicode logo depois do `=` é o primeiro caractere do valor sem
    // aspas, não separador. Para os demais atributos a leitura ampla
    // continua valendo (`type=<U+202F>password` ainda é detectado).
    if (name === 'value') {
      while (i < limite && BRANCO_ASCII_RE.test(tag[i] as string)) i += 1;
    } else {
      while (i < limite && /\s/.test(tag[i] as string)) i += 1;
    }
    const start = i;
    const q = tag[i];
    if (q === '"' || q === "'") {
      // Pseudoatributo dentro do `value` sem aspas: a aspa é caractere
      // desse valor, que já encerrou no branco ASCII seguinte, então a
      // leitura entre aspas para nesse fim. Sem o limite, uma aspa sem
      // fechamento no intervalo (`type="text type=password
      // title="Ajuda"`) consumia o `type=password` real seguinte como
      // texto do pseudoatributo e o segredo saía exposto.
      i += 1;
      while (i < limite && tag[i] !== q) i += 1;
      const value = tag.slice(start + 1, i);
      i = Math.min(i + 1, limite);
      if (name !== 'value' || !interno) {
        attrs.push({ name, value, start, end: i, interno });
      }
    } else if (name === 'value') {
      // O `value` sem aspas é um único intervalo desde a leitura da tag:
      // só branco ASCII do HTML ou `>` o encerra. Espaço unicode interno
      // (U+202F, U+2003...) é caractere do valor, então o sufixo depois
      // dele, inclusive um `value=...` colado, sai redigido junto, e o
      // atributo seguinte separado por branco ASCII (`title=Ajuda`)
      // fica preservado. A leitura ampla continua a partir do primeiro
      // espaço unicode só para detectar `type`/`autocomplete` dentro do
      // intervalo; um `value=` interno não vira segundo intervalo, que
      // sobreposto ao primeiro corrompia a substituição, e um atributo
      // interno com `=` (`type=text`, `autocomplete=off`) não mascara o
      // real seguinte: sem atributo real de mesmo nome ele ainda conta
      // para detecção, com real quem vale é o real.
      let end = start;
      while (end < limite && tag[end] !== '>' && !BRANCO_ASCII_RE.test(tag[end] as string)) {
        end += 1;
      }
      if (!interno) {
        attrs.push({ name, value: tag.slice(start, end), start, end, interno });
        fimDoValueSemAspas = Math.max(fimDoValueSemAspas, end);
      }
      while (i < limite && !/[\s>]/.test(tag[i] as string)) i += 1;
    } else {
      while (i < limite && !/[\s>]/.test(tag[i] as string)) i += 1;
      attrs.push({ name, value: tag.slice(start, i), start, end: i, interno });
    }
  }
  return attrs;
}

function redactInputTag(tag: string): string {
  const attrs = parseAttrs(tag);
  // Como no HTML, a primeira ocorrência real de cada atributo é a que
  // vale. Atributo interno ao `value` sem aspas é texto do valor: só
  // conta quando não há real de mesmo nome, para um `type=text` ou
  // `autocomplete=off` internos não mascararem o `type=password` ou o
  // `autocomplete=current-password` reais seguintes e exporem o valor.
  const first = (name: string) =>
    (
      attrs.find((a) => a.name === name && !a.interno) ?? attrs.find((a) => a.name === name)
    )?.value.toLowerCase() ?? '';
  const sensitive =
    first('type') === 'password' ||
    first('type') === 'hidden' ||
    /(?:current-password|new-password|one-time-code)/.test(first('autocomplete'));
  if (!sensitive) return tag;
  let out = tag;
  // De trás para frente, para os intervalos anteriores não se deslocarem.
  // Os intervalos vêm prontos da leitura da tag e não se sobrepõem.
  // Valor vazio (sem `=`, `value=""`, `value=>`) não tem segredo e fica
  // intacto, sem `[redigido]` colado no atributo seguinte.
  for (const attr of attrs.filter((a) => a.name === 'value' && a.value !== '').reverse()) {
    out = `${out.slice(0, attr.start)}"[redigido]"${out.slice(attr.end)}`;
  }
  return out;
}
