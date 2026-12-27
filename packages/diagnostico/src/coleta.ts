import { promises as dnsp } from 'node:dns';
import { connect as tlsConnect } from 'node:tls';
import type { Browser, BrowserContext } from 'playwright';
import type { Modulo } from './contrato.js';

/**
 * Coleta do diagnóstico ampliado. Só observa: GET/HEAD na origem auditada, consultas DNS e
 * leitura do certificado TLS. Não clica, não envia formulários, não aceita banner de cookies.
 * Scripts de terceiros carregam como para um visitante (é isso que se mede), sem interação.
 */

export interface Requisicao {
  url: string;
  method: string;
  postData: string | null;
}

export interface CookieColetado {
  name: string;
  domain: string;
  secure: boolean;
  httpOnly: boolean;
  session: boolean;
}

export interface DomColetado {
  lang: string;
  title: string;
  metaDescription: string | null;
  canonical: string | null;
  robotsMeta: string | null;
  h1: string[];
  hreflang: string[];
  og: Record<string, string>;
  jsonLd: string[];
  linkPrivacidade: boolean;
  textoPagina: string;
  precoVisivel: string | null;
  botaoComprar: { texto: string; top: number } | null;
  textoPertoDoBotao: string;
  buscaVisivelNoTopo: boolean;
  sobreposicoes: number;
  imagensQuebradas: string[];
  dataLayer: string[];
  cmp: string | null;
  botaoRecusarVisivel: boolean;
  plataforma: string | null;
}

/** Resumo do contêiner GTM lido do gtm.js que a própria página baixou (sem pedido extra). */
export type GtmColetado =
  | { id: string; bytes: number; versao: string | null; tags: string[] }
  | { id: string; bytes: number; erro: string };

/** Extrai o objeto "resource" do gtm.js (JSON embutido) por casamento de chaves. */
export function lerContainerGtm(id: string, texto: string): GtmColetado {
  const bytes = Buffer.byteLength(texto);
  const i = texto.indexOf('"resource"');
  const ini = i < 0 ? -1 : texto.indexOf('{', i);
  if (ini < 0) return { id, bytes, erro: 'objeto resource não encontrado' };
  let prof = 0;
  let str = false;
  let esc = false;
  let fim = -1;
  for (let k = ini; k < texto.length; k += 1) {
    const c = texto[k];
    if (str) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') str = false;
      continue;
    }
    if (c === '"') str = true;
    else if (c === '{') prof += 1;
    else if (c === '}' && --prof === 0) {
      fim = k;
      break;
    }
  }
  if (fim < 0) return { id, bytes, erro: 'objeto resource incompleto' };
  try {
    const res = JSON.parse(texto.slice(ini, fim + 1)) as {
      version?: unknown;
      tags?: { function?: unknown }[];
    };
    return {
      id,
      bytes,
      versao: res.version == null ? null : String(res.version),
      tags: (res.tags ?? []).map((t) => String(t.function ?? '?')).slice(0, 2000),
    };
  } catch (e) {
    return {
      id,
      bytes,
      erro: `resource não é JSON (${e instanceof Error ? e.message.slice(0, 80) : 'erro'})`,
    };
  }
}

export interface PaginaColetada {
  pageId: string;
  url: string;
  finalUrl: string | null;
  status: 'carregada' | 'falhou';
  motivo: string | null;
  httpStatus: number | null;
  headers: Record<string, string>;
  dom: DomColetado | null;
  /** Sinais no HTML entregue pelo servidor, antes do JavaScript. */
  htmlBruto: { temH1: boolean; temJsonLd: boolean; temTitulo: boolean } | null;
  cookies: CookieColetado[];
  requisicoes: Requisicao[];
  scripts: string[];
  erros: string[];
  gtm: GtmColetado[];
}

export interface Arquivo {
  status: number | null;
  texto: string | null;
  location: string | null;
}

export interface DnsColetado {
  dominio: string;
  spf: string[] | null;
  dmarc: string[] | null;
  mtaSts: string[] | null;
  tlsRpt: string[] | null;
  caa: string[] | null;
  mx: string[] | null;
  erro: string | null;
}

export interface SiteColetado {
  origin: string;
  host: string;
  robots: Arquivo;
  sitemap: Arquivo;
  llms: Arquivo;
  securityTxt: Arquivo;
  /** Resposta de http://host/ sem seguir redirecionamento (null se o site não é https). */
  httpParaHttps: Arquivo | null;
  /** Status de cada canonical apontado, sem seguir redirecionamento. */
  canonicals: Record<string, number | null>;
  dns: DnsColetado | null;
  certificadoDias: number | null;
}

export interface Resolvedor {
  txt(nome: string): Promise<string[] | null>;
  caa(nome: string): Promise<string[] | null>;
  mx(nome: string): Promise<string[] | null>;
}

const ignorar = (e: unknown) => {
  const code = (e as { code?: string }).code;
  if (code === 'ENODATA' || code === 'ENOTFOUND' || code === 'ENOTIMP') return null;
  throw e;
};

export const resolvedorSistema: Resolvedor = {
  txt: (n) => dnsp.resolveTxt(n).then((r) => r.map((p) => p.join('')), ignorar),
  caa: (n) =>
    dnsp
      .resolveCaa(n)
      .then(
        (r) =>
          r.map((c) => `${c.critical} ${Object.keys(c).filter((k) => k !== 'critical')[0] ?? ''}`),
        ignorar,
      ),
  mx: (n) => dnsp.resolveMx(n).then((r) => r.map((m) => m.exchange), ignorar),
};

/** Domínio para DNS de e-mail: o host sem "www." (sem lista pública de sufixos; ver limitações). */
export function dominioDeEmail(host: string): string {
  return host.replace(/^www\./, '');
}

export function hostLocalOuIp(host: string): boolean {
  return (
    /^(\d{1,3}\.){3}\d{1,3}$/.test(host) ||
    host.startsWith('[') ||
    host === 'localhost' ||
    host.endsWith('.localhost')
  );
}

function semDns(host: string, erro: string): DnsColetado {
  return {
    dominio: dominioDeEmail(host),
    spf: null,
    dmarc: null,
    mtaSts: null,
    tlsRpt: null,
    caa: null,
    mx: null,
    erro,
  };
}

export async function coletarDns(
  host: string,
  r: Resolvedor = resolvedorSistema,
): Promise<DnsColetado> {
  const dominio = dominioDeEmail(host);
  try {
    const [txt, dmarc, mtaSts, tlsRpt, caa, mx] = await Promise.all([
      r.txt(dominio),
      r.txt(`_dmarc.${dominio}`),
      r.txt(`_mta-sts.${dominio}`),
      r.txt(`_smtp._tls.${dominio}`),
      r.caa(dominio),
      r.mx(dominio),
    ]);
    return {
      dominio,
      spf: txt ? txt.filter((t) => /^v=spf1\b/i.test(t)) : null,
      dmarc: dmarc ? dmarc.filter((t) => /^v=DMARC1\b/i.test(t)) : null,
      mtaSts: mtaSts ? mtaSts.filter((t) => /^v=STSv1\b/i.test(t)) : null,
      tlsRpt: tlsRpt ? tlsRpt.filter((t) => /^v=TLSRPTv1\b/i.test(t)) : null,
      caa,
      mx,
      erro: null,
    };
  } catch (e) {
    return {
      dominio,
      spf: null,
      dmarc: null,
      mtaSts: null,
      tlsRpt: null,
      caa: null,
      mx: null,
      erro: e instanceof Error ? e.message : String(e),
    };
  }
}

export function diasDoCertificado(host: string, timeoutMs = 10_000): Promise<number | null> {
  return new Promise((resolve) => {
    const s = tlsConnect({ host, port: 443, servername: host, timeout: timeoutMs }, () => {
      const cert = s.getPeerCertificate();
      s.end();
      resolve(
        cert?.valid_to ? Math.floor((Date.parse(cert.valid_to) - Date.now()) / 86_400_000) : null,
      );
    });
    s.on('error', () => resolve(null));
    s.on('timeout', () => {
      s.destroy();
      resolve(null);
    });
  });
}

/** GET na mesma origem, sem seguir redirecionamento, com corpo limitado. */
export async function buscarArquivo(
  ctx: BrowserContext,
  url: string,
  maxChars = 200_000,
): Promise<Arquivo> {
  try {
    const r = await ctx.request.get(url, {
      maxRedirects: 0,
      timeout: 15_000,
      failOnStatusCode: false,
    });
    const tipo = r.headers()['content-type'] ?? '';
    const texto =
      /text|xml|json/.test(tipo) || tipo === '' ? (await r.text()).slice(0, maxChars) : null;
    return { status: r.status(), texto, location: r.headers()['location'] ?? null };
  } catch {
    return { status: null, texto: null, location: null };
  }
}

/** Extração do DOM depois do load, sem interação. Executa na página (sem eval de dados do site). */
function extrairDom(): DomColetado {
  const vis = (el: Element) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };
  const meta = (sel: string) => document.querySelector(sel)?.getAttribute('content') ?? null;
  // Essência MIME do type: espaços ao redor e parâmetros (charset) não mudam o JSON-LD.
  const scriptsJsonLd = Array.from(document.querySelectorAll('script[type]')).filter(
    (s) =>
      (s.getAttribute('type') ?? '').split(';', 1)[0]?.trim().toLowerCase() ===
      'application/ld+json',
  );
  const og: Record<string, string> = {};
  for (const m of Array.from(document.querySelectorAll('meta[property^="og:"]')).slice(0, 30)) {
    og[m.getAttribute('property') ?? ''] = (m.getAttribute('content') ?? '').slice(0, 300);
  }
  const textoPagina = (document.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 30_000);
  const compra =
    /^(comprar|comprar agora|adicionar( ao carrinho| à sacola)?|add to (cart|bag)|buy( it)? now)$/i;
  const botoes = Array.from(
    document.querySelectorAll('button, input[type=submit], a[role=button], a'),
  ).filter(
    (b) => compra.test(((b as HTMLInputElement).value || b.textContent || '').trim()) && vis(b),
  );
  const botao = botoes[0] ?? null;
  let botaoComprar: DomColetado['botaoComprar'] = null;
  let textoPertoDoBotao = '';
  if (botao) {
    const r = botao.getBoundingClientRect();
    botaoComprar = {
      texto: ((botao as HTMLInputElement).value || botao.textContent || '').trim().slice(0, 80),
      top: Math.round(r.top + scrollY),
    };
    const perto: string[] = [];
    for (const el of Array.from(document.querySelectorAll('p, li, span, div, small, a'))) {
      if (el.children.length > 3 || !vis(el)) continue;
      const er = el.getBoundingClientRect();
      if (Math.abs(er.top - r.top) <= 350) perto.push((el.textContent ?? '').trim());
    }
    textoPertoDoBotao = perto.join(' ').replace(/\s+/g, ' ').slice(0, 6000);
  }
  // Preço do produto, nesta ordem: o valor do JSON-LD (offers.price) quando ele aparece no
  // texto; o primeiro preço perto do botão de comprar; o primeiro preço da página. O primeiro
  // "R$" da página costuma ser de banner (ex.: "frete grátis acima de R$ 99"), não do produto.
  const precoRe = /(R\$|US\$|\$|€|£)\s?\d[\d.,]*/;
  const doLd = (() => {
    for (const sc of scriptsJsonLd) {
      for (const m of (sc.textContent ?? '').matchAll(/"price"\s*:\s*"?(\d+(?:\.\d{1,2})?)/g)) {
        const n = Number(m[1]);
        if (!(n > 0)) continue;
        const br = n.toLocaleString('pt-BR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
        const achado = textoPagina.match(
          new RegExp(`(R\\$|US\\$|\\$|€|£)\\s?${br.replace(/\./g, '\\.')}`),
        );
        if (achado) return achado;
      }
    }
    return null;
  })();
  const preco = doLd ?? textoPertoDoBotao.match(precoRe) ?? textoPagina.match(precoRe);
  const busca = Array.from(
    document.querySelectorAll(
      'input[type=search], input[name=q], [role=search], a[href*="search"], button[aria-label], a[aria-label]',
    ),
  ).some((el) => {
    const t = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('href') ?? ''} ${el.getAttribute('type') ?? ''} ${el.getAttribute('role') ?? ''} ${el.getAttribute('name') ?? ''}`;
    return (
      /busca|buscar|pesquis|search|\bq\b/i.test(t) &&
      vis(el) &&
      el.getBoundingClientRect().top < 140
    );
  });
  const sobreposicoes = Array.from(document.querySelectorAll('body *')).filter((el) => {
    const st = getComputedStyle(el);
    if (st.position !== 'fixed' && !(el instanceof HTMLDialogElement && el.open)) return false;
    const r = el.getBoundingClientRect();
    return vis(el) && (r.width * r.height) / (innerWidth * innerHeight) > 0.3;
  }).length;
  const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer;
  const dataLayer = Array.isArray(dl)
    ? dl
        .map((e) =>
          e && typeof e === 'object' && 'event' in e ? String((e as { event: unknown }).event) : '',
        )
        .filter(Boolean)
        .slice(0, 100)
    : [];
  const w = window as unknown as Record<string, unknown>;
  const html = document.documentElement.outerHTML.slice(0, 400_000);
  const cmp =
    w.OneTrust || document.getElementById('onetrust-banner-sdk')
      ? 'OneTrust'
      : w.Cookiebot
        ? 'Cookiebot'
        : /cookieyes/i.test(html)
          ? 'CookieYes'
          : w.Didomi
            ? 'Didomi'
            : /usercentrics/i.test(html)
              ? 'Usercentrics'
              : null;
  const botaoRecusarVisivel = Array.from(document.querySelectorAll('button, a')).some(
    (b) =>
      /^(rejeitar|recusar|negar|reject( all)?|decline|deny)/i.test((b.textContent ?? '').trim()) &&
      vis(b),
  );
  const plataforma = /cdn\.shopify\.com|Shopify\.theme/.test(html)
    ? 'Shopify'
    : /woocommerce/i.test(html)
      ? 'WooCommerce'
      : /vtex/i.test(html)
        ? 'VTEX'
        : /nuvemshop|tiendanube/i.test(html)
          ? 'Nuvemshop'
          : /demandware\.(static|store)|\/on\/demandware\./.test(html)
            ? 'Salesforce Commerce Cloud'
            : /Magento|mage\/cookies/.test(html)
              ? 'Magento'
              : /wix\.com|wixstatic/i.test(html)
                ? 'Wix'
                : null;
  return {
    lang: document.documentElement.lang || '',
    title: document.title,
    metaDescription: meta('meta[name="description"]'),
    canonical: document.querySelector('link[rel~="canonical" i]')?.getAttribute('href') ?? null,
    robotsMeta: meta('meta[name="robots"]'),
    h1: Array.from(document.querySelectorAll('h1'))
      .map((h) => (h.textContent ?? '').trim().slice(0, 150))
      .slice(0, 10),
    hreflang: Array.from(document.querySelectorAll('link[rel~="alternate" i][hreflang]'))
      .map((l) => l.getAttribute('hreflang') ?? '')
      .slice(0, 50),
    og,
    jsonLd: scriptsJsonLd.map((s) => (s.textContent ?? '').slice(0, 60_000)).slice(0, 20),
    linkPrivacidade: Array.from(document.querySelectorAll('a[href]')).some((a) =>
      /privacidade|privacy/i.test(`${a.textContent ?? ''} ${a.getAttribute('href') ?? ''}`),
    ),
    textoPagina,
    precoVisivel: preco ? preco[0] : null,
    botaoComprar,
    textoPertoDoBotao,
    buscaVisivelNoTopo: busca,
    sobreposicoes,
    imagensQuebradas: Array.from(document.images)
      .filter((i) => {
        // Pixels de rastreamento (invisíveis ou 1×1) não contam como imagem quebrada.
        const r = i.getBoundingClientRect();
        return (
          i.complete &&
          i.naturalWidth === 0 &&
          !!(i.currentSrc || i.src) &&
          vis(i) &&
          r.width > 1 &&
          r.height > 1
        );
      })
      .map((i) => (i.currentSrc || i.src).slice(0, 300))
      .slice(0, 20),
    dataLayer,
    cmp,
    botaoRecusarVisivel,
    plataforma,
  };
}

export interface ColetaOptions {
  userAgent?: string;
  /** Viewport do celular (a maioria das verificações de e-commerce é de celular). */
  viewport?: { width: number; height: number };
  navigationTimeoutMs?: number;
  settleMs?: number;
  /** Só para testes: registra e bloqueia requisições a outras origens (sem rede externa). */
  bloquearTerceiros?: boolean;
}

export async function coletarPagina(
  browser: Browser,
  pageId: string,
  url: string,
  options: ColetaOptions = {},
): Promise<PaginaColetada> {
  const ctx = await browser.newContext({
    viewport: options.viewport ?? { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    ...(options.userAgent ? { userAgent: options.userAgent } : {}),
  });
  const requisicoes: Requisicao[] = [];
  const scripts: string[] = [];
  const erros: string[] = [];
  const gtm: GtmColetado[] = [];
  const origin = new URL(url).origin;
  try {
    // Segurança: nada além de GET/HEAD; navegação só na origem; sem downloads.
    await ctx.route('**/*', (route) => {
      const req = route.request();
      if (!['GET', 'HEAD'].includes(req.method())) {
        // Beacons de analytics (POST) são registrados antes de bloquear: medem o que seria enviado.
        return route.abort();
      }
      if (options.bloquearTerceiros) {
        try {
          if (new URL(req.url()).origin !== origin) return route.abort();
        } catch {
          return route.abort();
        }
      }
      if (req.isNavigationRequest() && req.frame() === req.frame().page().mainFrame()) {
        try {
          if (new URL(req.url()).origin !== origin) return route.abort();
        } catch {
          return route.abort();
        }
      }
      return route.continue();
    });
    const page = await ctx.newPage();
    page.on('request', (r) => {
      if (requisicoes.length < 3000)
        requisicoes.push({
          url: r.url().slice(0, 2000),
          method: r.method(),
          postData: (r.postData() ?? '').slice(0, 4000) || null,
        });
      if (r.resourceType() === 'script' && scripts.length < 1000)
        scripts.push(r.url().slice(0, 500));
    });
    const gtmPend: Promise<void>[] = [];
    page.on('response', (resp) => {
      const gid = resp
        .url()
        .match(/googletagmanager\.com\/gtm\.js\?(?:.*&)?id=(GTM-[A-Z0-9]+)/)?.[1];
      if (!gid || gtm.length >= 5) return;
      gtmPend.push(
        resp
          .text()
          .then((t) => void gtm.push(lerContainerGtm(gid, t.slice(0, 5_000_000))))
          .catch(() => void gtm.push({ id: gid, bytes: 0, erro: 'corpo do gtm.js não lido' })),
      );
    });
    page.on('pageerror', (e) => {
      if (erros.length < 50) erros.push(e.message.split('\n')[0]?.slice(0, 300) ?? 'erro');
    });
    const resp = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: options.navigationTimeoutMs ?? 45_000,
    });
    // load com espera limitada: widgets de terceiros podem nunca deixá-lo disparar.
    await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => undefined);
    const st = resp?.status() ?? 0;
    if (st >= 400) {
      // Página de erro (inclusive recusa do proxy de saída) não é avaliada como página do site.
      throw new Error(
        st === 429
          ? 'HTTP 429: o servidor limitou as requisições (não indica erro do site)'
          : `HTTP ${st}`,
      );
    }
    await page.waitForTimeout(options.settleMs ?? 3000);
    const dom = await page.evaluate(extrairDom);
    await Promise.all(gtmPend);
    const bruto = await buscarArquivo(ctx, url, 2_000_000);
    const raw = bruto.texto ?? '';
    const cookies = (await ctx.cookies()).map((c) => ({
      name: c.name,
      domain: c.domain,
      secure: c.secure,
      httpOnly: c.httpOnly,
      session: c.expires === -1,
    }));
    return {
      pageId,
      url,
      finalUrl: page.url(),
      status: 'carregada',
      motivo: null,
      httpStatus: resp?.status() ?? null,
      headers: resp ? await resp.allHeaders() : {},
      dom,
      htmlBruto:
        bruto.texto === null
          ? null
          : {
              temH1: /<h1[\s>]/i.test(raw),
              temJsonLd: /application\/ld\+json/i.test(raw),
              temTitulo: /<title[\s>]/i.test(raw),
            },
      cookies,
      requisicoes,
      scripts,
      erros,
      gtm,
    };
  } catch (e) {
    return {
      pageId,
      url,
      finalUrl: null,
      status: 'falhou',
      motivo: e instanceof Error ? (e.message.split('\n')[0] ?? 'erro') : String(e),
      httpStatus: null,
      headers: {},
      dom: null,
      htmlBruto: null,
      cookies: [],
      requisicoes,
      scripts,
      erros,
      gtm,
    };
  } finally {
    await ctx.close();
  }
}

export interface SiteOptions {
  dns?: Resolvedor | false;
  certificado?: ((host: string) => Promise<number | null>) | false;
  /** Áreas selecionadas, para não buscar dados de módulos que não serão executados. */
  modulos?: readonly Modulo[];
}

export async function coletarSite(
  browser: Browser,
  origin: string,
  canonicals: readonly string[],
  options: SiteOptions = {},
): Promise<SiteColetado> {
  const ctx = await browser.newContext();
  const u = new URL(origin);
  const modulos = new Set(
    options.modulos ?? ['seguranca', 'email', 'privacidade', 'seo', 'tracking', 'ecommerce'],
  );
  const precisaSeguranca = modulos.has('seguranca');
  const precisaEmail = modulos.has('email');
  const precisaSeo = modulos.has('seo');
  const vazio: Arquivo = { status: null, texto: null, location: null };
  try {
    const robots = precisaSeo ? await buscarArquivo(ctx, `${origin}/robots.txt`) : vazio;
    const sitemap = precisaSeo
      ? await (async () => {
          const sitemapUrl =
            robots.texto?.match(/^\s*sitemap:\s*(\S+)/im)?.[1] ?? `${origin}/sitemap.xml`;
          // Sitemap só na mesma origem.
          return new URL(sitemapUrl, origin).origin === origin
            ? await buscarArquivo(ctx, new URL(sitemapUrl, origin).href, 2_000_000)
            : vazio;
        })()
      : vazio;
    const canon: Record<string, number | null> = {};
    for (const c of (precisaSeo ? canonicals : []).slice(0, 10)) {
      try {
        if (new URL(c).origin !== origin) continue;
      } catch {
        continue;
      }
      canon[c] = (await buscarArquivo(ctx, c, 0)).status;
    }
    return {
      origin,
      host: u.hostname,
      robots,
      sitemap,
      llms: precisaSeo ? await buscarArquivo(ctx, `${origin}/llms.txt`, 20_000) : vazio,
      securityTxt: precisaSeguranca
        ? await buscarArquivo(ctx, `${origin}/.well-known/security.txt`, 20_000)
        : vazio,
      httpParaHttps:
        precisaSeguranca && u.protocol === 'https:'
          ? await buscarArquivo(ctx, `http://${u.host}/`, 0)
          : null,
      canonicals: canon,
      dns:
        !precisaSeguranca && !precisaEmail
          ? null
          : options.dns === false
            ? null
            : hostLocalOuIp(u.hostname)
              ? semDns(u.hostname, 'host é endereço IP ou local: não há domínio para consultar.')
              : await coletarDns(u.hostname, options.dns ?? resolvedorSistema),
      certificadoDias:
        !precisaSeguranca || u.protocol !== 'https:' || options.certificado === false
          ? null
          : await (options.certificado ?? diasDoCertificado)(u.hostname),
    };
  } finally {
    await ctx.close();
  }
}
