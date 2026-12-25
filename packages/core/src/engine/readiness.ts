import type { Page } from 'playwright';
import type { Readiness } from '../contracts/findings.js';

/**
 * Política de prontidão de conteúdo (etapa de confiabilidade pré-M4).
 *
 * Nenhum sinal isolado prova prontidão: `load`, `networkidle`, silêncio do DOM e espera fixa
 * não são usados como critério. A página é considerada pronta quando, ao mesmo tempo:
 * (1) nenhum sinal observável de carregamento domina a página; (2) há conteúdo; e
 * (3) duas leituras consecutivas têm estrutura estável. Tudo dentro de um prazo máximo.
 * Não existe detector universal de SPA pronta: os limites estão em READINESS_METHOD.
 */
export const READINESS_POLICY_VERSION = '1.2.0';
export const READINESS_INTERVAL_MS = 500;
export const DEFAULT_READINESS_TIMEOUT_MS = 10_000;

/** Palavras genéricas de carregamento (pt, en, es), sem nomes de framework ou de site. */
export const LOADING_TEXT =
  /\b(carregando|aguarde|aguardando|preparando|loading|please wait|cargando)\b/i;
/** Texto visível total até este limite: a página é tratada como "tela mínima". */
export const SMALL_PAGE_TEXT = 80;
/** Fração do texto visível da página que o elemento sinalizador precisa conter. */
export const DOMINANT_TEXT_SHARE = 0.3;

export const READINESS_METHOD = [
  `Política de prontidão ${READINESS_POLICY_VERSION}: após o evento load, leituras a cada ${READINESS_INTERVAL_MS} ms até o prazo (padrão ${DEFAULT_READINESS_TIMEOUT_MS / 1000} s).`,
  `Sinais de conteúdo não pronto: aria-busy="true", role="progressbar" e texto curto de carregamento (${LOADING_TEXT.source}) quando dominam a página (o elemento contém pelo menos ${DOMINANT_TEXT_SHARE * 100}% do texto visível, cobre pelo menos 25% do viewport, é html/body/main ou contém o main, ou, só para o texto de carregamento, a página toda tem até ${SMALL_PAGE_TEXT} caracteres visíveis); e main/[role=main] exibido sem texto nem mídia, quando nenhum outro main exibido tem conteúdo (main oculto não conta; 1.1.0: um role=main vazio de embed não bloqueia a página).`,
  'Pronta: nenhum sinal, conteúdo visível (texto ou ao menos um elemento semântico: link, título, imagem, controle, parágrafo ou item de lista) e duas leituras consecutivas estáveis (variação de elementos até max(3, 2%) e de texto até max(20, 2%)).',
  'Recargas da mesma página × viewport (uma por grupo de regras): aceitas na primeira leitura só quando, sem sinais e com conteúdo, a impressão digital (hash do texto visível renderizado e do innerHTML) é idêntica à do estado aceito na sondagem; não é prova de prontidão, só de que é o mesmo DOM já aceito. Qualquer diferença, inclusive por outro viewport ou condição de contexto, usa o critério conservador de estabilidade.',
  'continuous-updates: sem sinal e com conteúdo, mas instável até o prazo (ex.: feed ou relógio com mudança estrutural); a auditoria segue e a limitação é registrada. not-ready: sinal presente ou sem conteúdo no prazo; as unidades da página × viewport ficam not-verified com motivo e evidência.',
  'Corrida load × prontidão (1.2.0, somente grupos elegíveis do estado loaded, ver anticipated-readiness): a referência da sondagem (impressão digital de texto e HTML e impressão digital de layout, com geometria, estilos computados relevantes, foco e rolagem) só é gravada quando a sondagem ficou pronta e o load foi observado nela. Recargas desses grupos podem ser liberadas antes do evento load somente com duas leituras limpas, idênticas à referência, sem mutação do DOM entre elas e com fontes, folhas de estilo e imagens prontas. O load continua contado: se disparar antes da liberação, ou se a validação de qualquer ponto falhar, a unidade segue pelo caminho original; resultados provisórios são descartados e o grupo é repetido em página nova. Limite: a referência prova só o que foi observado até a liberação; conteúdo ou efeito que chega depois, sem mutação nem mudança de layout observáveis antes do fim do grupo, não é detectado.',
  'Limite: não existe detector universal de página pronta. Conteúdo que chega sem nenhum sinal observável depois de uma tela com conteúdo estável não é detectado; indicadores fora destes sinais (ex.: tela só com logotipo e animação, sem texto de carregamento nem ARIA no contêiner) não são reconhecidos e a página pode ser tratada como pronta.',
].join(' ');

export interface ReadinessSample {
  textLength: number;
  elements: number;
  semantic: number;
  signals: string[];
  excerpt: string;
  /** Hash (FNV-1a) do texto visível renderizado e do innerHTML do body. */
  fingerprint: string;
  /**
   * Hash (FNV-1a) da geometria e de estilos computados relevantes dos elementos visíveis, com
   * viewport, rolagem e foco. Só calculado quando pedido (referência da corrida antecipada).
   */
  layout?: string;
  /** URL (com fragmento) lida na mesma leitura da impressão digital. */
  url: string;
  /** Coleta de layout pedida e falhou: a leitura segue válida, sem referência. */
  layoutErro?: boolean;
}

/** Limite de elementos lidos para a impressão digital de layout (custo por leitura). */
export const LAYOUT_MAX_ELEMENTS = 4000;

/** Função serializável: só lê o DOM e estilos computados. */
export function readinessSampleInPage(args: {
  loading: string;
  small: number;
  share: number;
  /** Elementos lidos para a impressão digital de layout; ausente ou 0 desliga o cálculo. */
  layoutMax?: number;
}): ReadinessSample {
  const loading = new RegExp(args.loading, 'i');
  const body = document.body;
  if (!body)
    return {
      textLength: 0,
      elements: 0,
      semantic: 0,
      signals: ['documento sem body'],
      excerpt: '',
      fingerprint: '',
      url: location.href,
    };
  const fnv = (str: string) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  const text = (body.innerText ?? '').replace(/\s+/g, ' ').trim();
  const vw = window.innerWidth * window.innerHeight || 1;
  const max = args.layoutMax ?? 0;
  const layoutHash = (): string => {
    const parts: string[] = [
      `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`,
      `rolagem ${window.scrollX},${window.scrollY}`,
      `foco ${document.activeElement ? `${document.activeElement.localName}#${document.activeElement.id}` : 'nenhum'}`,
    ];
    const all = body.getElementsByTagName('*');
    let count = 0;
    for (let i = 0; i < all.length && count < max; i += 1) {
      const el = all[i] as Element;
      if (!visible(el)) continue;
      count += 1;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      parts.push(
        [
          el.localName,
          r.left.toFixed(1),
          r.top.toFixed(1),
          r.width.toFixed(1),
          r.height.toFixed(1),
          cs.color,
          cs.backgroundColor,
          cs.fontFamily,
          cs.fontSize,
          cs.fontWeight,
          cs.lineHeight,
          cs.letterSpacing,
          cs.wordSpacing,
          cs.display,
          cs.visibility,
          cs.position,
          cs.opacity,
          cs.outlineStyle,
          cs.transform,
          cs.borderTopWidth,
          cs.paddingTop,
        ].join('|'),
      );
    }
    return fnv(parts.join('\n'));
  };
  const visible = (el: Element) => {
    const s = getComputedStyle(el);
    return (
      el.getClientRects().length > 0 &&
      s.visibility !== 'hidden' &&
      s.display !== 'none' &&
      s.opacity !== '0'
    );
  };
  const area = (el: Element) => {
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
    return (w * h) / vw;
  };
  const small = text.length <= args.small;
  const share = (t: string) =>
    text.length === 0 ? 0 : t.replace(/\s+/g, ' ').trim().length / text.length;
  // Página mínima só conta para texto de carregamento; aria-busy/progressbar exigem
  // proporção de texto, área ou o landmark principal (um spinner pequeno ao lado do conteúdo
  // não bloqueia a página).
  const dominant = (el: Element, ownText?: string) =>
    (ownText !== undefined && small) ||
    share(ownText ?? (el as HTMLElement).innerText ?? '') >= args.share ||
    area(el) >= 0.25 ||
    el === document.documentElement ||
    el === body ||
    el.matches('main, [role="main"]') ||
    el.querySelector('main, [role="main"]') !== null;
  const signals: string[] = [];
  const tag = (el: Element) => `${el.localName}${el.id ? `#${el.id}` : ''}`.slice(0, 60);
  for (const el of Array.from(document.querySelectorAll('[aria-busy="true"]')).slice(0, 50)) {
    if (visible(el) && dominant(el)) signals.push(`aria-busy em ${tag(el)}`);
  }
  for (const el of Array.from(document.querySelectorAll('[role="progressbar"], progress')).slice(
    0,
    50,
  )) {
    if (visible(el) && dominant(el)) signals.push(`indicador de progresso ${tag(el)}`);
  }
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let n = walker.nextNode();
  let scanned = 0;
  while (n && scanned < 3000 && signals.length < 10) {
    scanned += 1;
    const t = (n.textContent ?? '').trim();
    const el = n.parentElement;
    if (el && t.length > 0 && t.length <= 80 && loading.test(t) && visible(el) && dominant(el, t)) {
      signals.push(`texto de carregamento "${t.slice(0, 40)}"`);
    }
    n = walker.nextNode();
  }
  // main oculto (display: none, hidden, visibility) não é sinal: só o principal exibido conta.
  // Um main/[role=main] vazio só é sinal se nenhum outro main exibido tem conteúdo (embeds de
  // terceiros, como formulários de newsletter, às vezes usam role="main" e ficam vazios).
  const mains = Array.from(document.querySelectorAll('main, [role="main"]'))
    .slice(0, 5)
    .filter((m) => visible(m));
  const vazio = (m: Element) =>
    ((m as HTMLElement).innerText ?? '').trim() === '' &&
    m.querySelector('img, svg, video, canvas, iframe, picture') === null;
  if (!mains.some((m) => !vazio(m))) {
    for (const main of mains) if (vazio(main)) signals.push(`${tag(main)} vazio`);
  }
  const semantic = Array.from(
    body.querySelectorAll(
      'a[href], h1, h2, h3, h4, h5, h6, img, input, select, textarea, button, p, li',
    ),
  )
    .slice(0, 400)
    .filter(visible).length;
  // Só a leitura limpa (sem sinais e com conteúdo) pode ser aceita: o layout é colhido só nela.
  // Falha na coleta não invalida a leitura: segue com o mesmo resultado de prontidão, sem layout
  // (e sem referência para a corrida).
  let layout: { layout?: string; layoutErro?: boolean } = {};
  const limpa = signals.length === 0 && (text.length > 0 || semantic > 0);
  if (max > 0 && limpa) {
    try {
      layout = { layout: layoutHash() };
    } catch {
      layout = { layoutErro: true };
    }
  }
  return {
    textLength: text.length,
    elements: body.getElementsByTagName('*').length,
    semantic,
    signals: [...new Set(signals)].slice(0, 10),
    excerpt: text.slice(0, 200),
    // innerText depende de CSS e do viewport; innerHTML cobre atributos e nós ocultos.
    fingerprint: `${fnv(body.innerText ?? '')}-${fnv(body.innerHTML)}-${text.length}`,
    url: location.href,
    ...layout,
  };
}

export function stableBetween(a: ReadinessSample, b: ReadinessSample): boolean {
  const near = (x: number, y: number, abs: number) =>
    Math.abs(x - y) <= Math.max(abs, 0.02 * Math.max(x, y));
  return near(a.elements, b.elements, 3) && near(a.textLength, b.textLength, 20);
}

const hasContent = (s: ReadinessSample) => s.textLength > 0 || s.semantic > 0;

export interface ReadinessOptions {
  timeoutMs: number;
  /**
   * Exige estabilidade estrutural (padrão). Desligado só nas recargas de uma página × viewport
   * cuja sondagem já resultou em `continuous-updates`, para não esperar o prazo inteiro a cada
   * recarga; sinais de carregamento e presença de conteúdo continuam exigidos.
   */
  requireStability?: boolean;
  /**
   * Impressão digital do estado aceito como pronto na sondagem da mesma página × viewport.
   * Numa recarga, a primeira leitura sem sinais, com conteúdo e com impressão digital
   * idêntica (mesmo texto visível renderizado e mesmo innerHTML) é aceita sem segunda leitura.
   * Isso não comprova que o conteúdo está pronto; só que é o mesmo DOM já aceito pela política.
   * Qualquer diferença (inclusive por condições de viewport) usa o caminho conservador.
   * Contagem de elementos ou tamanho de texto nunca bastam (uma tela provisória pode coincidir).
   */
  referenceFingerprint?: string;
  /**
   * Inclui a impressão digital de layout e a URL, lidas na mesma amostra aceita (sondagem que
   * alimenta a corrida). Falha na coleta de layout deixa o resultado sem layout, sem alterar o status.
   */
  withLayout?: boolean;
}

/**
 * Aguarda a prontidão com prazo máximo; nunca lança por causa do conteúdo do site. Com
 * `withLayout`, cada leitura já traz o layout e a URL; o resultado aceito usa a própria leitura,
 * sem nova avaliação (impressão digital, layout e URL vêm da mesma amostra).
 */
export async function waitForReadiness(
  page: Page,
  options: ReadinessOptions,
): Promise<Omit<Readiness, 'screenshot'> & { fingerprint: string; layout?: string; url?: string }> {
  const start = performance.now();
  const requireStability = options.requireStability ?? true;
  const layoutMax = options.withLayout === true ? LAYOUT_MAX_ELEMENTS : 0;
  let prev: ReadinessSample | null = null;
  let last: ReadinessSample;
  let samples = 0;
  for (;;) {
    let s: ReadinessSample;
    try {
      s = await page.evaluate(readinessSampleInPage, {
        loading: LOADING_TEXT.source,
        small: SMALL_PAGE_TEXT,
        share: DOMINANT_TEXT_SHARE,
        layoutMax,
      });
    } catch (error) {
      // Navegação no meio da leitura (ex.: redirecionamento por script): nova leitura.
      s = {
        textLength: 0,
        elements: 0,
        semantic: 0,
        signals: [`leitura interrompida: ${String(error).slice(0, 80)}`],
        excerpt: '',
        fingerprint: '',
        url: '',
      };
    }
    samples += 1;
    last = s;
    const clean = s.signals.length === 0 && hasContent(s);
    const stable =
      (prev !== null && stableBetween(prev, s)) ||
      (prev === null &&
        options.referenceFingerprint !== undefined &&
        s.fingerprint !== '' &&
        s.fingerprint === options.referenceFingerprint);
    if (clean && (!requireStability || stable)) {
      return result('ready', s, samples, start, options.timeoutMs);
    }
    prev = s;
    if (performance.now() - start + READINESS_INTERVAL_MS > options.timeoutMs) break;
    await page.waitForTimeout(READINESS_INTERVAL_MS);
  }
  const status = last.signals.length === 0 && hasContent(last) ? 'continuous-updates' : 'not-ready';
  return result(status, last, samples, start, options.timeoutMs);
}

function result(
  status: Readiness['status'],
  s: ReadinessSample,
  samples: number,
  start: number,
  timeoutMs: number,
): Omit<Readiness, 'screenshot'> & { fingerprint: string; layout?: string; url?: string } {
  return {
    fingerprint: s.fingerprint,
    ...(s.layout !== undefined ? { layout: s.layout } : {}),
    ...(s.url !== '' ? { url: s.url } : {}),
    policy: READINESS_POLICY_VERSION,
    status,
    elapsedMs: Math.round(performance.now() - start),
    timeoutMs,
    samples,
    signals: s.signals,
    textLength: s.textLength,
    elements: s.elements,
    excerpt: s.excerpt,
  };
}

/** Motivo legível para unidades não verificadas por falta de prontidão. */
export function readinessReason(
  r: Pick<Readiness, 'status' | 'elapsedMs' | 'signals' | 'textLength'>,
): string {
  const why =
    r.signals.length > 0
      ? `sinais de carregamento: ${r.signals.join('; ')}`
      : 'nenhum texto nem elemento semântico visível';
  return `Conteúdo não pronto após ${(r.elapsedMs / 1000).toFixed(1)} s (política de prontidão ${READINESS_POLICY_VERSION}): ${why}. A tela de carregamento não é avaliada como conteúdo real.`;
}
