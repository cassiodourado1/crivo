import type { CDPSession, Page } from 'playwright';
import type { Readiness } from '../contracts/findings.js';
import { comPrazo, fecharComGraca, OPERATION_TIMEOUT_MS } from './prazo.js';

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
/**
 * Piso para declarar pronta uma página sem nenhum texto visível (1.2.0): cascas de SPA
 * com elemento semântico visível (imagem, botão de ícone) e texto zero ficavam estáveis
 * em 500 ms e eram aceitas antes de o conteúdo chegar. O piso só adia a declaração;
 * não prolonga o prazo de prontidão.
 */
export const EMPTY_TEXT_FLOOR_MS = 2_000;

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
  `Pronta: nenhum sinal, conteúdo visível (texto ou ao menos um elemento semântico: link, título, imagem, controle, parágrafo ou item de lista) e duas leituras consecutivas estáveis (variação de elementos até max(3, 2%) e de texto até max(20, 2%)). Sem nenhum texto visível, a declaração espera ao menos ${EMPTY_TEXT_FLOOR_MS / 1000} s de observação (1.2.0: casca de SPA com semântico visível e texto zero não é aceita na primeira estabilidade); se o prazo de prontidão acabar antes do piso, a página fica not-ready. Recarga com impressão digital idêntica à do estado já aceito na sondagem dispensa o piso, pois é o mesmo DOM já aceito.`,
  'Recargas da mesma página × viewport (uma por grupo de regras): aceitas na primeira leitura só quando, sem sinais e com conteúdo, a impressão digital (hash do texto visível renderizado e do innerHTML) é idêntica à do estado aceito na sondagem; não é prova de prontidão, só de que é o mesmo DOM já aceito. Qualquer diferença, inclusive por outro viewport ou condição de contexto, usa o critério conservador de estabilidade.',
  'continuous-updates: sem sinal e com conteúdo, mas instável até o prazo (ex.: feed ou relógio com mudança estrutural); a auditoria segue e a limitação é registrada. not-ready: sinal presente ou sem conteúdo no prazo; as unidades da página × viewport ficam not-verified com motivo e evidência.',
  'Limite: não existe detector universal de página pronta. Casca sem texto que persiste além do piso, ou casca com alguma palavra visível, ainda pode ser aceita antes do conteúdo real. Conteúdo que chega sem nenhum sinal observável depois de uma tela com conteúdo estável não é detectado; indicadores fora destes sinais (ex.: tela só com logotipo e animação, sem texto de carregamento nem ARIA no contêiner) não são reconhecidos e a página pode ser tratada como pronta.',
].join(' ');

/**
 * Avalia expressão na página sem conceder ativação do usuário.
 * page.evaluate do Playwright marca userActivation como ativa; durante a
 * carga isso libera autoplay com som que o navegador bloquearia sem
 * gesto, distorcendo a observação de mídia. Runtime.evaluate com
 * userGesture false lê o DOM sem esse efeito (medido em protótipo).
 * Sessão nova por leitura, descartada ao fim: sessão reaproveitada após
 * navegação entre origens avalia no contexto de execução anterior e lê
 * a página errada (documento vazio da transição). Sem CDP disponível,
 * cai para page.evaluate.
 */
export async function evaluateWithoutGesture<T>(
  page: Page,
  expression: string,
  timeoutMs: number = OPERATION_TIMEOUT_MS,
): Promise<T> {
  // Prazo total da leitura (abrir sessão CDP, avaliar e destacar): renderer que
  // não responde não pode pendurar prontidão/navegação além do orçamento.
  return comPrazo('leitura da página (CDP)', timeoutMs, async () => {
    let cdp: CDPSession;
    try {
      cdp = await page.context().newCDPSession(page);
    } catch {
      return page.evaluate(expression) as Promise<T>;
    }
    try {
      const response = (await cdp.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: false,
      })) as {
        result: { value?: T };
        exceptionDetails?: { text?: string; exception?: { description?: string } };
      };
      if (response.exceptionDetails) {
        throw new Error(
          response.exceptionDetails.exception?.description ??
            response.exceptionDetails.text ??
            'erro ao avaliar a página',
        );
      }
      return response.result.value as T;
    } finally {
      // Destacar também tem graça: sessão que não responde não segura a leitura.
      await fecharComGraca(() => cdp.detach(), 1_000);
    }
  });
}

export interface ReadinessSample {
  textLength: number;
  elements: number;
  semantic: number;
  signals: string[];
  excerpt: string;
  /** Hash (FNV-1a) do texto visível renderizado e do innerHTML do body. */
  fingerprint: string;
}

/** Função serializável: só lê o DOM e estilos computados. */
export function readinessSampleInPage(args: {
  loading: string;
  small: number;
  share: number;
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
    el.matches('main, [role="main" i]') ||
    el.querySelector('main, [role="main" i]') !== null;
  const signals: string[] = [];
  const tag = (el: Element) => `${el.localName}${el.id ? `#${el.id}` : ''}`.slice(0, 60);
  // aria-busy ativo é qualquer valor presente, não vazio e diferente de "false" sem
  // distinção de caixa, como o Chromium expõe na árvore de acessibilidade ("TRUE", "yes").
  // Inativos (false/vazio) são filtrados antes do limite: 50 aria-busy="false"
  // antes do ativo não podem escondê-lo da leitura.
  const ocupados = Array.from(document.querySelectorAll('[aria-busy]'))
    .filter((el) => {
      const busy = el.getAttribute('aria-busy');
      return busy !== null && busy !== '' && busy.toLowerCase() !== 'false';
    })
    .slice(0, 50);
  for (const el of ocupados) {
    if (visible(el) && dominant(el)) signals.push(`aria-busy em ${tag(el)}`);
  }
  // Token de role não distingue caixa nem espaços ao redor: role="PROGRESSBAR" e
  // role=" progressbar " são progressbar na árvore de acessibilidade do Chromium.
  // A busca por trecho só pré-filtra; a igualdade após trim/minúsculas evita
  // progressbarx e lista de fallback contarem como indicador.
  const progressos = Array.from(document.querySelectorAll('[role*="progressbar" i], progress'))
    .filter(
      (el) =>
        el.localName === 'progress' ||
        (el.getAttribute('role') ?? '').trim().toLowerCase() === 'progressbar',
    )
    .slice(0, 50);
  for (const el of progressos) {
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
  const mains = Array.from(document.querySelectorAll('main, [role="main" i]'))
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
  return {
    textLength: text.length,
    elements: body.getElementsByTagName('*').length,
    semantic,
    signals: [...new Set(signals)].slice(0, 10),
    excerpt: text.slice(0, 200),
    // innerText depende de CSS e do viewport; innerHTML cobre atributos e nós ocultos.
    fingerprint: `${fnv(body.innerText ?? '')}-${fnv(body.innerHTML)}-${text.length}`,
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
}

/** Aguarda a prontidão com prazo máximo; nunca lança por causa do conteúdo do site. */
export async function waitForReadiness(
  page: Page,
  options: ReadinessOptions,
): Promise<Omit<Readiness, 'screenshot'> & { fingerprint: string }> {
  const start = performance.now();
  const requireStability = options.requireStability ?? true;
  let prev: ReadinessSample | null = null;
  let last: ReadinessSample;
  let samples = 0;
  for (;;) {
    let s: ReadinessSample;
    try {
      // Cada amostra tem o prazo restante da prontidão: leitura pendurada
      // (renderer bloqueado) vira not-ready no prazo, não espera infinita.
      const restanteMs = Math.max(1, options.timeoutMs - (performance.now() - start));
      s = await evaluateWithoutGesture<ReadinessSample>(
        page,
        `(${readinessSampleInPage.toString()})(${JSON.stringify({
          loading: LOADING_TEXT.source,
          small: SMALL_PAGE_TEXT,
          share: DOMINANT_TEXT_SHARE,
        })})`,
        restanteMs,
      );
    } catch (error) {
      // Navegação no meio da leitura (ex.: redirecionamento por script): nova leitura.
      s = {
        textLength: 0,
        elements: 0,
        semantic: 0,
        signals: [`leitura interrompida: ${String(error).slice(0, 80)}`],
        excerpt: '',
        fingerprint: '',
      };
    }
    samples += 1;
    last = s;
    const clean = s.signals.length === 0 && hasContent(s);
    const fingerprintMatch =
      prev === null &&
      options.referenceFingerprint !== undefined &&
      s.fingerprint !== '' &&
      s.fingerprint === options.referenceFingerprint;
    const stable = (prev !== null && stableBetween(prev, s)) || fingerprintMatch;
    // Piso de texto vazio: sem texto visível, estabilidade rápida não basta (casca de
    // SPA). A impressão digital idêntica à da sondagem já aceita dispensa o piso.
    const floorOk =
      s.textLength > 0 || fingerprintMatch || performance.now() - start >= EMPTY_TEXT_FLOOR_MS;
    if (clean && (!requireStability || stable) && floorOk) {
      return result('ready', s, samples, start, options.timeoutMs);
    }
    prev = s;
    if (performance.now() - start + READINESS_INTERVAL_MS > options.timeoutMs) break;
    await new Promise((ok) => setTimeout(ok, READINESS_INTERVAL_MS));
  }
  const floorBlocked =
    last.signals.length === 0 &&
    hasContent(last) &&
    last.textLength === 0 &&
    performance.now() - start < EMPTY_TEXT_FLOOR_MS;
  if (floorBlocked) {
    last = {
      ...last,
      signals: [
        `sem texto visível antes do piso de ${EMPTY_TEXT_FLOOR_MS / 1000} s de observação (possível casca de SPA)`,
      ],
    };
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
): Omit<Readiness, 'screenshot'> & { fingerprint: string } {
  return {
    fingerprint: s.fingerprint,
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
