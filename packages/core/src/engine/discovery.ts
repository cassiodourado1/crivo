import type { APIRequestContext, Page } from 'playwright';
import { comPrazo, OPERATION_TIMEOUT_MS } from './prazo.js';
import type { Discovery, SampledPage } from '../contracts/findings.js';

export const MAX_DISCOVERED_PAGES = 8;
const MAX_SITEMAP_BYTES = 5 * 1024 * 1024;
const MAX_SITEMAPS = 5;
const MAX_OMITTED_RECORDED = 100;
/** Segmento com cara de idioma/país: br, en, es, pt-br, en-us. */
const IDIOMA = /^[a-z]{2}(-[a-z]{2})?$/i;

/** Caminhos que indicam fluxos de risco (login, cadastro, compra): nunca entram na amostra. */
const RISKY_PATH =
  /(^|[/_-])(login|logout|signin|sign-in|signup|sign-up|entrar|sair|cadastr\w*|registr\w*|conta|minha-conta|account|carrinho|cart|checkout|pagamento|payment|admin|wp-admin|wp-login|salvos|favoritos|lista-de-desejos|wishlist|meus-pedidos|pedidos)([/_.-]|$)/i;
/** Extensões que não são páginas HTML. */
const NON_HTML =
  /\.(pdf|jpe?g|png|gif|webp|svg|avif|zip|rar|7z|gz|docx?|xlsx?|pptx?|odt|ods|mp3|mp4|webm|wav|avi|mov|csv|xml|json|txt|exe|dmg|apk)$/i;

export interface DiscoveredPage {
  url: string;
  selection: SampledPage['selection'];
}

interface Candidate {
  url: URL;
  source: 'menu' | 'sitemap';
}

/** Lê `Disallow` aplicáveis a `User-agent: *` e as linhas `Sitemap`. */
export function parseRobots(text: string): { disallow: string[]; sitemaps: string[] } {
  const disallow: string[] = [];
  const sitemaps: string[] = [];
  let applies = false;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = (m[1] as string).toLowerCase();
    const value = (m[2] as string).trim();
    if (key === 'sitemap') {
      sitemaps.push(value);
      continue;
    }
    if (key === 'user-agent') {
      applies = lastWasAgent ? applies || value === '*' : value === '*';
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'disallow' && applies && value) disallow.push(value);
  }
  return { disallow, sitemaps };
}

/** Extrai `<loc>` de sitemap ou índice de sitemaps (texto, sem executar nada). */
export function parseSitemap(xml: string): { pages: string[]; sitemaps: string[] } {
  const locs = (block: string) =>
    [...block.matchAll(/<loc>\s*(?:<!\[CDATA\[\s*)?([^<\s\]]+)\s*(?:\]\]>\s*)?<\/loc>/gi)].map(
      (m) => (m[1] as string).replace(/&amp;/g, '&'),
    );
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  return isIndex ? { pages: [], sitemaps: locs(xml) } : { pages: locs(xml), sitemaps: [] };
}

/** Chave de "modelo" de página: primeiro segmento do caminho + profundidade. */
export function templateKey(url: URL): string {
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return '/';
  const shape = segments.map((s) => (/^\d+$/.test(s) ? ':n' : 's')).join('/');
  return `${segments[0]}|${segments.length}|${shape}`;
}

async function fetchText(
  request: APIRequestContext,
  url: string,
): Promise<{ status: 'ok' | 'not-found' | 'failed'; text: string; detail: string | null }> {
  try {
    const res = await request.get(url, { timeout: 15_000, maxRedirects: 3 });
    if (res.status() === 404) return { status: 'not-found', text: '', detail: 'HTTP 404' };
    if (!res.ok()) return { status: 'failed', text: '', detail: `HTTP ${res.status()}` };
    if (new URL(res.url()).origin !== new URL(url).origin) {
      return { status: 'failed', text: '', detail: 'redirecionado para outra origem' };
    }
    const body = await res.body();
    if (body.length > MAX_SITEMAP_BYTES) {
      return { status: 'failed', text: '', detail: `maior que ${MAX_SITEMAP_BYTES} bytes` };
    }
    return { status: 'ok', text: body.toString('utf8'), detail: null };
  } catch (error) {
    const msg = error instanceof Error ? error.message.split('\n')[0] : String(error);
    return { status: 'failed', text: '', detail: (msg ?? 'erro').slice(0, 200) };
  }
}

/** Links do menu principal: navegações e cabeçalho do documento já carregado. */
export async function readMenuLinks(
  page: Page,
  timeoutMs: number = OPERATION_TIMEOUT_MS,
): Promise<string[]> {
  const leitura = page.evaluate(() => {
    const roots = Array.from(
      document.querySelectorAll('nav, [role="navigation" i], header, [role="banner" i]'),
    );
    const hrefs: string[] = [];
    for (const root of roots) {
      for (const a of Array.from(root.querySelectorAll('a[href]'))) {
        hrefs.push((a as HTMLAnchorElement).href);
      }
    }
    // nav dentro de header seria lido duas vezes: cada link conta uma vez.
    return [...new Set(hrefs)].slice(0, 500);
  });
  return comPrazo('leitura dos links do menu', timeoutMs, leitura);
}

/**
 * Seleciona a home + até (requestedPages - 1) páginas de modelos distintos, da
 * mesma origem, preferindo links do menu e depois o sitemap.
 */
export async function discoverPages(options: {
  home: URL;
  requestedPages: number;
  request: APIRequestContext;
  menuLinks: readonly string[];
  /** Motivo quando a home não pôde ser lida para extrair o menu. */
  menuError?: string | null;
}): Promise<{ pages: DiscoveredPage[]; discovery: Discovery }> {
  const { home, requestedPages, request } = options;
  const origin = home.origin;
  const sources: Discovery['sources'] = [];
  const omitted: Discovery['omitted'] = [];
  let omittedTruncated = 0;
  const omit = (url: string, reason: string) => {
    if (omitted.length < MAX_OMITTED_RECORDED) omitted.push({ url, reason });
    else omittedTruncated += 1;
  };

  const robotsUrl = new URL('/robots.txt', origin).href;
  const robots = await fetchText(request, robotsUrl);
  sources.push({ kind: 'robots', url: robotsUrl, status: robots.status, detail: robots.detail });
  const { disallow, sitemaps: declared } =
    robots.status === 'ok' ? parseRobots(robots.text) : { disallow: [], sitemaps: [] };

  const queue = [...declared, new URL('/sitemap.xml', origin).href];
  const visited = new Set<string>();
  const sitemapPages: string[] = [];
  while (queue.length > 0 && visited.size < MAX_SITEMAPS) {
    const next = queue.shift() as string;
    let url: URL;
    try {
      url = new URL(next, origin);
    } catch {
      continue;
    }
    if (visited.has(url.href)) continue;
    if (url.origin !== origin) {
      sources.push({ kind: 'sitemap', url: url.href, status: 'skipped', detail: 'outra origem' });
      visited.add(url.href);
      continue;
    }
    visited.add(url.href);
    const res = await fetchText(request, url.href);
    sources.push({ kind: 'sitemap', url: url.href, status: res.status, detail: res.detail });
    if (res.status !== 'ok') continue;
    const parsed = parseSitemap(res.text);
    sitemapPages.push(...parsed.pages);
    queue.push(...parsed.sitemaps);
  }
  sources.push({
    kind: 'menu',
    url: home.href,
    status: options.menuError ? 'failed' : 'ok',
    detail: options.menuError ?? `${options.menuLinks.length} links em nav/header`,
  });

  const candidates: Candidate[] = [];
  const seen = new Set<string>([home.href]);
  const consider = (raw: string, source: Candidate['source']) => {
    let url: URL;
    try {
      url = new URL(raw, origin);
    } catch {
      omit(raw.slice(0, 200), 'URL inválida');
      return;
    }
    url.hash = '';
    if (seen.has(url.href)) return;
    seen.add(url.href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      return omit(url.href, 'esquema não http(s)');
    if (url.origin !== origin) return omit(url.href, 'outra origem');
    if (url.username || url.password) return omit(url.href, 'credenciais na URL');
    if (NON_HTML.test(url.pathname)) return omit(url.href, 'arquivo não HTML');
    if (RISKY_PATH.test(url.pathname))
      return omit(url.href, 'fluxo de risco ou área de conta (login, cadastro, compra, salvos)');
    if (disallow.some((rule) => url.pathname.startsWith(rule))) {
      return omit(url.href, 'bloqueado por robots.txt');
    }
    candidates.push({ url, source });
  };
  for (const link of options.menuLinks) consider(link, 'menu');
  for (const link of sitemapPages) consider(link, 'sitemap');

  // Home numa seção (ex.: /br/ de um site multilíngue): o modelo é calculado sem o prefixo
  // (senão tudo vira "br|2|s/s") e seções de outro idioma ficam de fora.
  const prefix = home.pathname.split('/').filter(Boolean)[0] ?? null;
  const semPrefixo = (u: URL) => {
    if (!prefix) return u;
    const c = new URL(u.href);
    c.pathname = c.pathname.replace(new RegExp(`^/${prefix}(?=/|$)`), '') || '/';
    return c;
  };
  const chosen: DiscoveredPage[] = [{ url: home.href, selection: 'home' }];
  const models = new Set<string>([templateKey(semPrefixo(home)), templateKey(home)]);
  for (const c of candidates) {
    // Outra seção de idioma (/en/, /es/, /pt-pt/...) que não a da home: fora da amostra.
    const primeiro = c.url.pathname.split('/').filter(Boolean)[0] ?? '';
    if (prefix && IDIOMA.test(prefix) && IDIOMA.test(primeiro) && primeiro !== prefix) {
      omit(c.url.href, `outra seção de idioma (/${primeiro}/)`);
      continue;
    }
    const key = templateKey(semPrefixo(c.url));
    if (chosen.length >= requestedPages) {
      omit(c.url.href, 'limite de páginas atingido');
      continue;
    }
    if (models.has(key)) {
      omit(c.url.href, 'mesmo modelo de URL de uma página já selecionada');
      continue;
    }
    models.add(key);
    chosen.push({ url: c.url.href, selection: c.source });
  }

  return {
    pages: chosen,
    discovery: {
      mode: 'discovered',
      requestedPages,
      method:
        'Home + links de nav/header da home e URLs do sitemap (robots.txt e /sitemap.xml, um nível de índice), mesma origem; uma página por modelo de URL (primeiro segmento, profundidade e segmentos numéricos), menu antes do sitemap. Se a home está numa seção de idioma (ex.: /br/), seções de outro idioma (/en/, /es/) ficam de fora e o modelo é calculado sem o prefixo. Excluídos: outra origem, arquivos não HTML, fluxos de login/cadastro/compra e caminhos bloqueados por robots.txt para *.',
      sources,
      candidates: candidates.length,
      omitted,
      omittedTruncated,
    },
  };
}
