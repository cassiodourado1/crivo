import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import {
  parseAuditRun,
  parseRobots,
  parseSitemap,
  runAudit,
  templateKey,
  TargetValidationError,
  type AssertionCheck,
  type AuditRun,
} from '@validador/core';
import { assertionMeta } from './helpers.js';
import { discoverPages } from '../src/engine/discovery.js';

describe('robots.txt e sitemap', () => {
  it('lê Disallow do grupo * e linhas Sitemap', () => {
    const r = parseRobots(
      [
        'User-agent: outro-robo',
        'Disallow: /tudo',
        '',
        'User-agent: *',
        'Disallow: /privado/ # comentário',
        'Disallow:',
        'Sitemap: https://exemplo.com.br/sitemap.xml',
      ].join('\n'),
    );
    expect(r).toEqual({
      disallow: ['/privado/'],
      sitemaps: ['https://exemplo.com.br/sitemap.xml'],
    });
  });

  it('lê <loc> com CDATA (WordPress/All in One SEO)', () => {
    expect(
      parseSitemap(
        '<sitemapindex><sitemap><loc><![CDATA[https://e.com/br/page-sitemap.xml]]></loc></sitemap></sitemapindex>',
      ).sitemaps,
    ).toEqual(['https://e.com/br/page-sitemap.xml']);
    expect(
      parseSitemap('<urlset><url><loc><![CDATA[ https://e.com/br/sobre/ ]]></loc></url></urlset>')
        .pages,
    ).toEqual(['https://e.com/br/sobre/']);
  });

  it('home numa seção de idioma (/br): exclui /en/, mantém /blog/, modelo sem o prefixo', async () => {
    const xml: Record<string, string> = {
      'https://e.com/robots.txt': 'Sitemap: https://e.com/sitemap.xml',
      'https://e.com/sitemap.xml':
        '<urlset><url><loc>https://e.com/en/about/</loc></url><url><loc>https://e.com/salvos</loc></url><url><loc>https://e.com/br/sobre/</loc></url><url><loc>https://e.com/blog/post-1/</loc></url><url><loc>https://e.com/br/contato/</loc></url></urlset>',
    };
    const request = {
      get: async (url: string) => ({
        status: () => (xml[url] ? 200 : 404),
        ok: () => Boolean(xml[url]),
        url: () => url,
        body: async () => Buffer.from(xml[url] ?? ''),
      }),
    };
    const { pages, discovery } = await discoverPages({
      home: new URL('https://e.com/br'),
      requestedPages: 3,
      request: request as never,
      menuLinks: [],
    });
    expect(pages.map((p) => p.url)).toEqual([
      'https://e.com/br',
      'https://e.com/br/sobre/',
      'https://e.com/blog/post-1/',
    ]);
    // Área de conta (só tem conteúdo com login): fora da amostra.
    expect(discovery.omitted).toContainEqual({
      url: 'https://e.com/salvos',
      reason: 'fluxo de risco ou área de conta (login, cadastro, compra, salvos)',
    });
    expect(discovery.omitted).toContainEqual({
      url: 'https://e.com/en/about/',
      reason: 'outra seção de idioma (/en/)',
    });
  });

  it('distingue sitemap de índice de sitemaps e decodifica &amp;', () => {
    expect(
      parseSitemap('<urlset><url><loc> https://e.com/a?x=1&amp;y=2 </loc></url></urlset>'),
    ).toEqual({
      pages: ['https://e.com/a?x=1&y=2'],
      sitemaps: [],
    });
    expect(
      parseSitemap(
        '<sitemapindex><sitemap><loc>https://e.com/s1.xml</loc></sitemap></sitemapindex>',
      ),
    ).toEqual({
      pages: [],
      sitemaps: ['https://e.com/s1.xml'],
    });
  });

  it('chave de modelo: primeiro segmento, profundidade e segmentos numéricos', () => {
    const k = (p: string) => templateKey(new URL(p, 'https://e.com'));
    expect(k('/noticias/1.html')).toBe(k('/noticias/2.html'));
    expect(k('/noticias/10/')).toBe(k('/noticias/20/'));
    expect(k('/noticias/')).not.toBe(k('/noticias/1.html'));
    expect(k('/')).toBe('/');
  });
});

const probe: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-sonda' },
  run: () =>
    Promise.resolve({ status: 'passed', reason: 'ok', evidence: [{ reproductionStep: 'Nada.' }] }),
};

describe('descoberta de páginas no fixture', () => {
  let server: FixtureServer;
  let run: AuditRun;
  beforeAll(async () => {
    server = await startFixtureServer();
    run = await runAudit({ urls: [server.url], checks: [probe], pages: 8 });
  });
  afterAll(async () => {
    await server.close();
  });
  const path = (u: string) => u.replace(server.url.replace(/\/$/, ''), '');
  const omittedReason = (p: string) =>
    run.target.discovery.omitted.find((o) => path(o.url) === p)?.reason;

  it('execução válida, modo discovered, com fontes registradas', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    const d = run.target.discovery;
    expect(d.mode).toBe('discovered');
    expect(d.requestedPages).toBe(8);
    expect(d.sources.map((s) => [s.kind, path(s.url), s.status])).toEqual([
      ['robots', '/robots.txt', 'ok'],
      ['sitemap', '/sitemap.xml', 'ok'],
      ['menu', '/', 'ok'],
    ]);
    expect(d.sources.find((s) => s.kind === 'menu')?.detail).toBe('6 links em nav/header');
  });

  it('seleciona a home e uma página por modelo, menu antes do sitemap', () => {
    expect(run.sampledPages.map((p) => [p.pageId, p.selection, path(p.requestedUrl)])).toEqual([
      ['p1', 'home', '/'],
      ['p2', 'menu', '/conteudo.html'],
      ['p3', 'menu', '/formulario.html'],
      ['p4', 'menu', '/modal.html'],
      ['p5', 'menu', '/noticias/1.html'],
    ]);
  });

  it('registra páginas omitidas com motivo', () => {
    expect(omittedReason('/entrar.html')).toBe(
      'fluxo de risco ou área de conta (login, cadastro, compra, salvos)',
    );
    expect(omittedReason('/login.html')).toBe(
      'fluxo de risco ou área de conta (login, cadastro, compra, salvos)',
    );
    expect(omittedReason('/privado/interno.html')).toBe('bloqueado por robots.txt');
    expect(omittedReason('/arquivo.pdf')).toBe('arquivo não HTML');
    expect(omittedReason('/noticias/2.html')).toBe(
      'mesmo modelo de URL de uma página já selecionada',
    );
    expect(
      run.target.discovery.omitted.find((o) => o.url.startsWith('https://outro.exemplo'))?.reason,
    ).toBe('outra origem');
  });

  it('menos candidatos que o pedido: limitação explícita, sem inventar páginas', () => {
    expect(run.limitations).toContain(
      'Foram selecionadas 5 de 8 páginas pedidas: não havia candidatos suficientes de modelos distintos.',
    );
    expect(run.executionPlan.units).toHaveLength(5 * 2);
  });

  it('respeita o limite pedido e registra o excedente', async () => {
    const r = await runAudit({ urls: [server.url], checks: [probe], pages: 3 });
    expect(r.sampledPages.map((p) => path(p.requestedUrl))).toEqual([
      '/',
      '/conteudo.html',
      '/formulario.html',
    ]);
    expect(r.target.discovery.omitted.find((o) => path(o.url) === '/modal.html')?.reason).toBe(
      'limite de páginas atingido',
    );
  });

  it('home inacessível: fonte de menu registrada como falha', async () => {
    const closed = await startFixtureServer();
    const url = closed.url;
    await closed.close();
    const r = await runAudit({
      urls: [url],
      checks: [probe],
      pages: 3,
      limits: { navigationTimeoutMs: 5_000 },
    });
    expect(r.target.discovery.sources.find((s) => s.kind === 'menu')?.status).toBe('failed');
    expect(r.sampledPages).toHaveLength(1);
  });
});

describe('validação das opções de descoberta', () => {
  it('exige uma única URL inicial e limita a 8 páginas', async () => {
    await expect(
      runAudit({ urls: ['https://e.com.br/', 'https://e.com.br/a'], checks: [probe], pages: 3 }),
    ).rejects.toThrow(TargetValidationError);
    for (const pages of [0, 9, 2.5]) {
      await expect(
        runAudit({ urls: ['https://e.com.br/'], checks: [probe], pages }),
      ).rejects.toThrow(/entre 1 e 8/);
    }
  });
});
