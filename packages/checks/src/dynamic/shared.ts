import type { AssertionCheckMeta, CheckContext, EvidenceInput } from '@validador/core';

/** Janela fixa de observação temporal do M3 (catálogo M3, G4). */
export const OBSERVATION_WINDOW_MS = 6_000;
/** Limite do critério 2.2.2: movimento que dura mais de 5 s. */
export const MOVEMENT_LIMIT_MS = 5_000;
/** 20 horas, exceção do critério 2.2.1. */
export const TWENTY_HOURS_S = 20 * 60 * 60;

/**
 * Controle de pausa: termo como palavra inteira, não trecho de outra
 * ("Preparar", "Parecer técnico", "Paredes", "Pausadamente", "Stop2" e
 * "nonstop" não são controle; "Pare" e "interrompa" são), e sem negação na
 * mesma oração ("sem pausa" não é controle). Os limites são Unicode dos
 * dois lados: letra acentuada ou de outro alfabeto colada ao termo também
 * faz dele trecho de outra palavra ("PréPausar" e "Pausarβ" não são
 * controle), o que o \b ASCII e a faixa latina não barravam. À direita,
 * hífen seguido de letra também compõe outra palavra ("Pausar-beta" não
 * é controle); hífen solto ou seguido de espaço continua limite.
 */
export const PAUSE_CONTROL =
  /(?<!\b(?:sem|não|nao|no|nunca|cannot|can.t|never|impossível|impossivel)\b[^.;,]{0,24})(?<![\p{L}\p{N}\p{M}_])(?:paus(?:a|as|ar|e|es|ed|ing|ando|ado|ada|ou|am)?|par(?:ar|e|ando|ado|ada)|interromp(?:er|a|e|endo|ido|ida|eu)?|stop(?:s|ping|ped)?)(?![\p{L}\p{N}\p{M}_]|-\p{L})/iu;

export const DYNAMIC_NOTE =
  'Regra de revisão humana (catálogo M3, G1): nunca passed nem failed; fica fora da cobertura conclusiva. Ausência de sinal não prova inaplicabilidade e resulta em not-verified (G2). Somente o documento principal; iframes e shadow DOM não são inspecionados.';

export function dynamicMeta(
  fields: Pick<
    AssertionCheckMeta,
    | 'id'
    | 'title'
    | 'description'
    | 'method'
    | 'wcag'
    | 'severity'
    | 'references'
    | 'applicability'
    | 'exceptions'
    | 'manualReview'
  > &
    Partial<Pick<AssertionCheckMeta, 'version'>>,
): AssertionCheckMeta {
  return {
    ...fields,
    kind: 'assertion',
    family: 'dynamic',
    normative: 'wcag',
    nbr: [],
    confidence: 'low',
    automationLevel: 'human-review-required',
    aggregator: false,
    version: fields.version ?? '1.0.0',
  };
}

export const understanding = (slug: string, title: string) => ({
  title: `WCAG 2.2 — Compreendendo o critério ${title}`,
  url: `https://www.w3.org/WAI/WCAG22/Understanding/${slug}.html`,
});

/** Instantâneo de um elemento candidato (movimento ou contagem regressiva). */
export interface Snapshot {
  key: number;
  selector: string;
  startTag: string;
  kind: string;
  transform: string;
  scrollLeft: number;
  scrollTop: number;
  text: string;
  hiddenChildren: string;
}

export interface AnimationInfo {
  selector: string;
  startTag: string;
  name: string;
  iterations: number | null;
  durationMs: number | null;
  totalMs: number | null;
  small: boolean;
  busy: boolean;
}

export interface MediaInfo {
  selector: string;
  startTag: string;
  autoplay: boolean;
  loop: boolean;
  paused: boolean;
}

export interface Observation {
  /** Tempo desde o início da navegação quando a janela começou (performance.now()). */
  startedAtMs: number;
  windowMs: number;
  before: Snapshot[];
  /** Leitura no meio da janela: conteúdo cíclico pode voltar ao estado inicial no fim. */
  middle: Snapshot[];
  after: Snapshot[];
  animations: AnimationInfo[];
  marquees: { selector: string; startTag: string }[];
  media: MediaInfo[];
  pauseControls: { selector: string; label: string; scope: string[] }[];
  shots: { start: EvidenceInput | null; end: EvidenceInput | null };
}

/**
 * Função serializável executada na página: inventaria candidatos a movimento e a contagem
 * regressiva, sem alterar o DOM. A marcação `data-*` não é usada; os elementos são
 * reencontrados pela ordem de `querySelectorAll` (mesmo documento, sem navegação).
 */
export function snapshotInPage(): {
  now: number;
  snaps: Snapshot[];
} {
  const esc = (v: string) => CSS.escape(v);
  const pathOf = (node: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = node;
    while (cur && cur.nodeType === 1) {
      if (cur.id && document.querySelectorAll(`#${esc(cur.id)}`).length === 1) {
        parts.unshift(`#${esc(cur.id)}`);
        break;
      }
      const parent: Element | null = cur.parentElement;
      if (!parent) {
        parts.unshift(cur.localName);
        break;
      }
      const tag = cur.localName;
      const same = Array.from(parent.children).filter((c) => c.localName === tag);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
      cur = parent;
    }
    return parts.join(' > ');
  };
  const startTag = (el: Element) =>
    `<${el.localName}${Array.from(el.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
  const MOVING =
    '[aria-roledescription*="carousel" i], [aria-roledescription*="carrossel" i], [class*="carousel" i], [class*="carrossel" i], [class*="slider" i], [class*="swiper" i], [class*="slick" i], [class*="ticker" i], [class*="marquee" i]';
  const TIME = /\b\d{1,2}:\d{2}(:\d{2})?\b|\b\d+\s*(segundos?|minutos?|seconds?|minutes?|s)\b/i;
  const snaps: Snapshot[] = [];
  const seen = new Set<Element>();
  const add = (el: Element, kind: string) => {
    if (seen.has(el) || snaps.length >= 300) return;
    seen.add(el);
    const s = getComputedStyle(el);
    snaps.push({
      key: snaps.length,
      selector: pathOf(el),
      startTag: startTag(el),
      kind,
      transform: s.transform,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      text: (el as HTMLElement).innerText?.slice(0, 200) ?? '',
      hiddenChildren: Array.from(el.children)
        .map((c) =>
          c.getAttribute('aria-hidden')?.toLowerCase() === 'true' ||
          getComputedStyle(c).display === 'none'
            ? '1'
            : '0',
        )
        .join(''),
    });
  };
  for (const el of Array.from(document.querySelectorAll(MOVING)).slice(0, 100)) {
    add(el, 'carousel');
    for (const child of Array.from(el.children).slice(0, 10)) add(child, 'carousel-part');
  }
  // Contagem regressiva: elementos folha com texto curto que lembra tempo.
  const walker = document.createTreeWalker(document.body ?? document.documentElement, 1);
  let n: Node | null = walker.nextNode();
  let scanned = 0;
  while (n && scanned < 5000) {
    scanned += 1;
    const el = n as Element;
    if (
      el.children.length === 0 &&
      !['script', 'style', 'noscript', 'template'].includes(el.localName)
    ) {
      const t = el.textContent?.trim() ?? '';
      if (t.length > 0 && t.length <= 120 && TIME.test(t)) add(el.parentElement ?? el, 'time-text');
    }
    n = walker.nextNode();
  }
  return { now: performance.now(), snaps };
}

/** Inventário de animações, marquee, mídia e controles de pausa (serializável). */
export function inventoryInPage(pauseSource: string): {
  animations: AnimationInfo[];
  marquees: { selector: string; startTag: string }[];
  media: MediaInfo[];
  pauseControls: { selector: string; label: string; scope: string[] }[];
} {
  const pause = new RegExp(pauseSource, 'iu');
  const esc = (v: string) => CSS.escape(v);
  const pathOf = (node: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = node;
    while (cur && cur.nodeType === 1) {
      if (cur.id && document.querySelectorAll(`#${esc(cur.id)}`).length === 1) {
        parts.unshift(`#${esc(cur.id)}`);
        break;
      }
      const parent: Element | null = cur.parentElement;
      if (!parent) {
        parts.unshift(cur.localName);
        break;
      }
      const tag = cur.localName;
      const same = Array.from(parent.children).filter((c) => c.localName === tag);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
      cur = parent;
    }
    return parts.join(' > ');
  };
  const startTag = (el: Element) =>
    `<${el.localName}${Array.from(el.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
  const animations: AnimationInfo[] = [];
  const list = typeof document.getAnimations === 'function' ? document.getAnimations() : [];
  for (const a of list.slice(0, 200)) {
    const effect = a.effect as KeyframeEffect | null;
    const target = effect?.target ?? null;
    if (!effect || !target || a.playState !== 'running') continue;
    const timing = effect.getComputedTiming();
    const iterations = timing.iterations ?? 1;
    const duration = typeof timing.duration === 'number' ? timing.duration : null;
    const total =
      iterations === Infinity || duration === null ? null : duration * Number(iterations);
    const rect = target.getBoundingClientRect();
    animations.push({
      selector: pathOf(target),
      startTag: startTag(target),
      name:
        (a as Animation & { animationName?: string }).animationName ??
        (a as Animation & { transitionProperty?: string }).transitionProperty ??
        a.id ??
        '',
      iterations: iterations === Infinity ? null : Number(iterations),
      durationMs: duration,
      totalMs: total,
      small: rect.width <= 64 && rect.height <= 64,
      busy: (() => {
        // aria-busy ativo: valor presente, não vazio e diferente de "false" sem distinção
        // de caixa, como o Chromium expõe ("TRUE", "yes" contam).
        for (let el: Element | null = target; el !== null; el = el.parentElement) {
          const busy = el.getAttribute('aria-busy');
          if (busy !== null && busy !== '' && busy.toLowerCase() !== 'false') return true;
          // Token de role não distingue caixa nem espaços ao redor:
          // role="PROGRESSBAR"/"STATUS" também é indicador de carregamento.
          const role = (el.getAttribute('role') ?? '').trim().toLowerCase();
          if (role === 'progressbar' || role === 'status') return true;
        }
        return false;
      })(),
    });
  }
  const marquees = Array.from(document.querySelectorAll('marquee'))
    .slice(0, 20)
    .map((m) => ({ selector: pathOf(m), startTag: startTag(m) }));
  const media = Array.from(document.querySelectorAll('video'))
    .slice(0, 20)
    .map((v) => ({
      selector: pathOf(v),
      startTag: startTag(v),
      autoplay: v.autoplay,
      loop: v.loop,
      paused: v.paused,
    }));
  const pauseControls: { selector: string; label: string; scope: string[] }[] = [];
  // Token de role não distingue caixa (role="BUTTON" é button na árvore de
  // acessibilidade); sem o modificador `i`, controle de pausa em caixa alta
  // escapa e o movimento ganha indício falso de sem pausa.
  for (const el of Array.from(
    document.querySelectorAll('button, [role="button" i], a[href], input[type="button"]'),
  ).slice(0, 500)) {
    const label = [
      el.textContent ?? '',
      el.getAttribute('aria-label') ?? '',
      el.getAttribute('title') ?? '',
      (el as HTMLInputElement).value ?? '',
    ]
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!pause.test(label)) continue;
    // Escopo: até três ancestrais, para associar o controle ao conteúdo próximo.
    const scope: string[] = [];
    let p = el.parentElement;
    for (let i = 0; i < 3 && p; i += 1, p = p.parentElement) scope.push(pathOf(p));
    pauseControls.push({ selector: pathOf(el), label: label.slice(0, 80), scope });
  }
  return { animations, marquees, media, pauseControls };
}

/**
 * Observação compartilhada por `dynamic-moving-content` e `dynamic-time-limits` na mesma
 * página × viewport × estado (memo): uma única janela de 6 s. As capturas de início e fim
 * pertencem à unidade da regra que abriu a janela.
 */
export function observeWindow(ctx: CheckContext, withShots: boolean): Promise<Observation> {
  return ctx.memo('dynamic-observation', async () => {
    const start = withShots ? await shot(ctx, 'inicio') : null;
    const first = await ctx.page.evaluate(snapshotInPage);
    await ctx.page.waitForTimeout(OBSERVATION_WINDOW_MS / 2);
    const middle = await ctx.page.evaluate(snapshotInPage);
    await ctx.page.waitForTimeout(OBSERVATION_WINDOW_MS / 2);
    const second = await ctx.page.evaluate(snapshotInPage);
    const inventory = await ctx.page.evaluate(inventoryInPage, PAUSE_CONTROL.source);
    const end = withShots ? await shot(ctx, 'fim') : null;
    return {
      startedAtMs: Math.round(first.now),
      windowMs: Math.round(second.now - first.now),
      before: first.snaps,
      middle: middle.snaps,
      after: second.snaps,
      ...inventory,
      shots: { start, end },
    };
  });
}

async function shot(ctx: CheckContext, label: 'inicio' | 'fim'): Promise<EvidenceInput> {
  const s = await ctx.capture({ name: label });
  const what = label === 'inicio' ? 'início' : 'fim';
  return {
    measurement: { name: `captura ${what} da janela`, value: `${OBSERVATION_WINDOW_MS / 1000} s` },
    reproductionStep: `Captura do viewport no ${what} da janela de observação de ${OBSERVATION_WINDOW_MS / 1000} s, sem interação.`,
    ...(s ? { screenshot: s } : {}),
  };
}

const differs = (a: Snapshot, b: Snapshot) =>
  a.transform !== b.transform ||
  a.scrollLeft !== b.scrollLeft ||
  a.scrollTop !== b.scrollTop ||
  a.text !== b.text ||
  a.hiddenChildren !== b.hiddenChildren;

/**
 * Elementos que mudaram sozinhos: compara início, meio e fim da janela (mesmo seletor e
 * tipo). Devolve a leitura inicial e a primeira leitura posterior diferente.
 */
export function changedPairs(o: Observation, kinds: readonly string[]) {
  const index = (list: Snapshot[]) => new Map(list.map((s) => [`${s.kind}|${s.selector}`, s]));
  const middle = index(o.middle);
  const after = index(o.after);
  const pairs: { before: Snapshot; after: Snapshot }[] = [];
  for (const b of o.before) {
    if (!kinds.includes(b.kind)) continue;
    const key = `${b.kind}|${b.selector}`;
    const later = [middle.get(key), after.get(key)].find(
      (x): x is Snapshot => x !== undefined && differs(b, x),
    );
    if (later) pairs.push({ before: b, after: later });
  }
  return pairs;
}
