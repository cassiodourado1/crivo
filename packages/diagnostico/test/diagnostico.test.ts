import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { chromium } from 'playwright';
import {
  avaliar,
  coletarPagina,
  detectarContexto,
  eventosGa4,
  renderCatalogoDiagnostico,
  coletarDns,
  lerContainerGtm,
  DiagnosticoRunSchema,
  runDiagnostico,
  VERIFICACOES,
  type Coleta,
  type Contexto,
  type DiagnosticoRun,
  type Resolvedor,
  type SiteColetado,
} from '@validador/diagnostico';

const resolvedor = (
  txt: Record<string, string[]>,
  extra: { caa?: string[]; mx?: string[] } = {},
): Resolvedor => ({
  txt: async (n) => txt[n] ?? null,
  caa: async () => extra.caa ?? null,
  mx: async () => extra.mx ?? null,
});

let server: FixtureServer;
let br: DiagnosticoRun;
let eua: DiagnosticoRun;
const status = (run: DiagnosticoRun, id: string, url?: string) => {
  const pageId = url ? run.paginas.find((p) => p.url.endsWith(url))?.pageId : null;
  return run.resultados.find(
    (r) => r.checkId === id && (url ? r.pageId === pageId : r.pageId === null),
  );
};

beforeAll(async () => {
  server = await startFixtureServer();
  const opts = {
    dns: resolvedor({}),
    certificado: false as const,
    coleta: { bloquearTerceiros: true, settleMs: 500 },
  };
  br = await runDiagnostico({
    urls: [`${server.url}m8/produto-ok.html`, `${server.url}m8/produto-ruim.html`],
    ...opts,
  });
  eua = await runDiagnostico({ urls: [`${server.url}m8/produto-eua.html`], ...opts });
}, 180_000);
afterAll(async () => server.close());

describe('diagnóstico ampliado nas fixtures', () => {
  it('contrato válido, catálogo único e sem nota nem horas', () => {
    expect(() => DiagnosticoRunSchema.parse(br)).not.toThrow();
    expect(new Set(VERIFICACOES.map((v) => v.id)).size).toBe(VERIFICACOES.length);
    expect(JSON.stringify(br)).not.toMatch(/"nota"|"horas"|"score"/);
    for (const r of br.resultados)
      expect(
        VERIFICACOES.some((v) => v.id === r.checkId),
        r.checkId,
      ).toBe(true);
  });

  it('contexto: site com pt-BR e R$ é brasileiro; site em inglês com dólar não é', () => {
    expect(br.contexto.pais).toBe('BR');
    expect(eua.contexto.pais).toBe('outro');
    for (const id of ['com-frete', 'com-parcelamento', 'com-pix'])
      expect(status(eua, id, 'produto-eua.html')?.status, id).toBe('nao-aplicavel');
    expect(status(eua, 'com-dados-empresa', 'produto-eua.html')?.status).toBe('nao-aplicavel');
  });

  const casos: [string, string, string][] = [
    // Página boa
    ['com-preco', 'produto-ok.html', 'aprovado'],
    ['com-botao-comprar', 'produto-ok.html', 'aprovado'],
    ['com-confianca-botao', 'produto-ok.html', 'aprovado'],
    ['com-frete', 'produto-ok.html', 'aprovado'],
    ['com-parcelamento', 'produto-ok.html', 'aprovado'],
    ['com-pix', 'produto-ok.html', 'aprovado'],
    ['com-dados-empresa', 'produto-ok.html', 'aprovado'],
    ['com-busca-celular', 'produto-ok.html', 'aprovado'],
    ['seo-dados-estruturados', 'produto-ok.html', 'aprovado'],
    ['seo-h1', 'produto-ok.html', 'aprovado'],
    ['seo-titulo', 'produto-ok.html', 'aprovado'],
    ['seo-descricao', 'produto-ok.html', 'aprovado'],
    ['seo-canonical', 'produto-ok.html', 'aprovado'],
    ['seo-open-graph', 'produto-ok.html', 'aprovado'],
    ['priv-politica', 'produto-ok.html', 'aprovado'],
    ['priv-cookies-sem-consentimento', 'produto-ok.html', 'aprovado'],
    ['com-imagens-quebradas', 'produto-ok.html', 'aprovado'],
    // Página ruim
    ['com-botao-comprar', 'produto-ruim.html', 'revisar'],
    ['com-frete', 'produto-ruim.html', 'revisar'],
    ['com-parcelamento', 'produto-ruim.html', 'revisar'],
    ['com-pix', 'produto-ruim.html', 'revisar'],
    ['com-confianca-botao', 'produto-ruim.html', 'revisar'],
    ['com-imagens-quebradas', 'produto-ruim.html', 'reprovado'],
    ['com-erros-js', 'produto-ruim.html', 'revisar'],
    ['seo-dados-estruturados', 'produto-ruim.html', 'reprovado'],
    ['seo-h1', 'produto-ruim.html', 'revisar'],
    ['seo-descricao', 'produto-ruim.html', 'reprovado'],
    ['seo-canonical', 'produto-ruim.html', 'revisar'],
    ['priv-cookies-sem-consentimento', 'produto-ruim.html', 'revisar'],
    ['priv-consent-mode', 'produto-ruim.html', 'revisar'],
    ['priv-banner', 'produto-ruim.html', 'revisar'],
    ['trk-containers-multiplos', 'produto-ruim.html', 'revisar'],
    ['trk-pageview-duplicado', 'produto-ruim.html', 'revisar'],
    ['trk-view-item', 'produto-ruim.html', 'revisar'],
    ['trk-scripts-duplicados', 'produto-ruim.html', 'revisar'],
    // Ambíguo: texto de botão fora do padrão vai para revisão, nunca para aprovação
    ['com-botao-comprar', 'produto-eua.html', 'revisar'],
  ];
  for (const [id, url, esperado] of casos) {
    it(`${id} em ${url}: ${esperado}`, () => {
      const run = url === 'produto-eua.html' ? eua : br;
      const r = status(run, id, url);
      expect(r?.status, r?.mensagem).toBe(esperado);
    });
  }

  it('preço do produto, não o do banner de frete (JSON-LD e texto perto do botão)', () => {
    expect(status(br, 'com-preco', 'produto-ok.html')?.mensagem).toBe(
      'Preço visível (R$ 2.899,00).',
    );
  });

  it('evidências concretas: IDs de rastreamento, cookies e campos faltantes', () => {
    expect(status(br, 'trk-inventario', 'produto-ruim.html')?.evidencia).toEqual(
      expect.arrayContaining(['GTM GTM-AAAA1', 'GTM GTM-BBBB2', 'GA4 G-TESTE1']),
    );
    expect(
      status(br, 'priv-cookies-sem-consentimento', 'produto-ruim.html')?.evidencia.sort(),
    ).toEqual(['_fbp', '_ga']);
    expect(status(br, 'seo-dados-estruturados', 'produto-ruim.html')?.mensagem).toMatch(
      /offers\.priceCurrency/,
    );
    expect(status(br, 'priv-cookies-sem-consentimento', 'produto-ruim.html')?.severidade).toBe(
      'importante',
    );
  });

  it('imagem quebrada visível conta; pixel de rastreamento invisível não conta', () => {
    const ev = status(br, 'com-imagens-quebradas', 'produto-ruim.html')?.evidencia ?? [];
    expect(ev.some((e) => e.endsWith('/m8/nao-existe.png'))).toBe(true);
    expect(ev.some((e) => /google-analytics/.test(e))).toBe(false);
  });

  it('página com erro HTTP é registrada como falha, sem avaliar a página de erro', async () => {
    const run = await runDiagnostico({
      urls: [`${server.url}m8/nao-existe.html`],
      dns: false,
      certificado: false,
      coleta: { bloquearTerceiros: true, settleMs: 100 },
    });
    expect(run.paginas[0]).toMatchObject({ status: 'falhou', motivo: 'HTTP 404' });
    expect(
      run.resultados.filter((r) => r.pageId === 'p1').every((r) => r.status === 'nao-verificado'),
    ).toBe(true);
  });

  it('coleta hreflang com alternate entre vários tokens de rel', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const pagina = await coletarPagina(browser, 'p-hreflang', `${server.url}m8/produto-ok.html`, {
        bloquearTerceiros: true,
        settleMs: 100,
      });
      expect(pagina.status).toBe('carregada');
      expect(pagina.dom?.hreflang).toContain('en');
    } finally {
      await browser.close();
    }
  });

  it('nenhum pedido além de GET/HEAD chegou ao site; terceiros não foram acessados no teste', () => {
    expect(server.requests.every((q) => q.method === 'GET' || q.method === 'HEAD')).toBe(true);
  });
});

describe('regras de site (DNS, https, certificado, robots, sitemap)', () => {
  const ctx: Contexto = { pais: 'outro', sinais: [], plataforma: null };
  const site = (s: Partial<SiteColetado>): Coleta => ({
    paginas: [],
    site: {
      origin: 'https://loja.exemplo',
      host: 'loja.exemplo',
      robots: { status: 200, texto: 'User-agent: *\nDisallow: /cart\n', location: null },
      sitemap: { status: 404, texto: null, location: null },
      llms: { status: 404, texto: null, location: null },
      securityTxt: { status: 404, texto: null, location: null },
      httpParaHttps: { status: 301, texto: null, location: 'https://loja.exemplo/' },
      canonicals: {},
      dns: null,
      certificadoDias: 90,
      ...s,
    },
  });
  const um = (c: Coleta, id: string) => avaliar(c, ctx).find((r) => r.checkId === id)!;

  it('SPF, DMARC, MTA-STS: aprovado, reprovado e revisão', async () => {
    const bom = await coletarDns(
      'www.loja.exemplo',
      resolvedor(
        {
          'loja.exemplo': ['v=spf1 include:_spf.google.com -all'],
          '_dmarc.loja.exemplo': ['v=DMARC1; p=reject'],
          '_mta-sts.loja.exemplo': ['v=STSv1; id=1'],
          '_smtp._tls.loja.exemplo': ['v=TLSRPTv1; rua=mailto:x@loja.exemplo'],
        },
        { caa: ['0 issue'], mx: ['mx.loja.exemplo'] },
      ),
    );
    expect(bom.dominio).toBe('loja.exemplo');
    for (const id of ['email-spf', 'email-dmarc', 'email-mta-sts', 'email-tls-rpt', 'seg-caa'])
      expect(um(site({ dns: bom }), id).status, id).toBe('aprovado');
    const ruim = await coletarDns(
      'loja.exemplo',
      resolvedor(
        { 'loja.exemplo': ['v=spf1 +all'], '_dmarc.loja.exemplo': ['v=DMARC1; p=none'] },
        { mx: ['mx'] },
      ),
    );
    expect(um(site({ dns: ruim }), 'email-spf').status).toBe('reprovado');
    expect(um(site({ dns: ruim }), 'email-dmarc').status).toBe('revisar');
    expect(um(site({ dns: ruim }), 'email-mta-sts').status).toBe('reprovado');
    const doisSpf = await coletarDns(
      'loja.exemplo',
      resolvedor({ 'loja.exemplo': ['v=spf1 -all', 'v=spf1 ~all'] }),
    );
    expect(um(site({ dns: doisSpf }), 'email-spf').mensagem).toMatch(/Mais de um/);
    // `all` sem qualificador vale +all e o mecanismo não distingue caixa;
    // domínio contendo "+all" não é o mecanismo.
    for (const [registro, status] of [
      ['v=spf1 all', 'reprovado'],
      ['v=spf1 +ALL', 'reprovado'],
      ['v=spf1 ?All', 'revisar'],
      ['v=spf1 include:+all.exemplo.com -all', 'aprovado'],
      ['v=spf1 exists:?all.exemplo.com -all', 'aprovado'],
    ] as const) {
      const dns = await coletarDns(
        'loja.exemplo',
        resolvedor({ 'loja.exemplo': [registro] }, { mx: ['mx'] }),
      );
      expect(um(site({ dns }), 'email-spf').status, registro).toBe(status);
    }
    // DMARC é lido por tags: espaços ao redor do `=` valem, pct abaixo de 100
    // não aprova, tag repetida ou pct inválido não vira aprovação e mais de
    // um registro não aplica política nenhuma.
    for (const [registros, status] of [
      [['v=DMARC1; p=reject'], 'aprovado'],
      [['v=DMARC1; p=quarantine; pct=100'], 'aprovado'],
      [['v=DMARC1; p = reject'], 'aprovado'],
      [['v=DMARC1; P=REJECT'], 'aprovado'],
      [['v=DMARC1; p=none'], 'revisar'],
      [['v=DMARC1; p=reject; pct=0'], 'revisar'],
      [['v=DMARC1; p=reject; pct=50'], 'revisar'],
      [['v=DMARC1; p=quarantine; pct = 0'], 'revisar'],
      [['v=DMARC1; p=reject; pct=101'], 'revisar'],
      [['v=DMARC1; rua=mailto:x@loja.exemplo'], 'revisar'],
      [['v=DMARC1; p=reject; p=none'], 'revisar'],
      // Tag com valor vazio não some: repetida invalida, pct vazio não vale 100.
      [['v=DMARC1; p=reject; p='], 'revisar'],
      [['v=DMARC1; p='], 'revisar'],
      [['v=DMARC1; p=reject; pct='], 'revisar'],
      [['v=DMARC1; p=reject; pct=100; pct='], 'revisar'],
      [['v=DMARC1; p=reject; pct=100; pct=100'], 'revisar'],
      [['v=DMARC1; p=reject', 'v=DMARC1; p=none'], 'reprovado'],
    ] as const) {
      const dns = await coletarDns(
        'loja.exemplo',
        resolvedor({ '_dmarc.loja.exemplo': [...registros] }),
      );
      expect(um(site({ dns }), 'email-dmarc').status, registros.join(' | ')).toBe(status);
    }
    expect(um(site({ dns: doisSpf }), 'email-mta-sts').status).toBe('nao-aplicavel');
    expect(um(site({ dns: null }), 'email-dmarc').status).toBe('nao-verificado');
  });

  it('robots: padrão patológico de curingas encadeados não trava a comparação', () => {
    // Conteúdo não confiável: dezenas de curingas encadeados contra
    // caminho longo sem o fecho. Como regex de .* por curinga, o
    // retrocesso seria exponencial e este teste estouraria o timeout
    // curto; a comparação glob de custo limitado responde na hora e a
    // exceção do Allow sobrevive (o bloqueio patológico exige um b que
    // os candidatos do Allow não têm).
    const robots = (texto: string) =>
      um(site({ robots: { status: 200, texto, location: null } }), 'seo-robots').status;
    const allowLongo = `/${'a'.repeat(60)}`;
    const bloqueioPatologico = `/${'*a'.repeat(30)}*b`;
    expect(
      robots(`User-agent: *\nDisallow: /\nAllow: ${allowLongo}\nDisallow: ${bloqueioPatologico}\n`),
    ).toBe('aprovado');
  }, 5_000);

  it('robots: exceção não é amostragem de candidatos', () => {
    const robots = (texto: string) =>
      um(site({ robots: { status: 200, texto, location: null } }), 'seo-robots').status;
    // Disallow ancorados cobrem exatamente os candidatos que uma
    // amostragem geraria para o Allow: /p, mas /pz continua liberado:
    // falso bloqueio se a decisão fosse só pelos candidatos gerados.
    expect(
      robots(
        'User-agent: *\nDisallow: /\nAllow: /p\nDisallow: /p$\nDisallow: /px$\nDisallow: /pq$\nDisallow: /p0$\nDisallow: /p/x$\nDisallow: /p/q$\n',
      ),
    ).toBe('aprovado');
    // Cobertura de verdade continua bloqueio: /p* casa todo o prefixo
    // permitido e /a/**b$ casa todo o caminho que /a/*b$ libera.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /p\nDisallow: /p*\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a/*b$\nDisallow: /a/**b$\n')).toBe(
      'reprovado',
    );
    // $ terminal do Allow é âncora, não literal: /a está liberado e o
    // $ intermediário do Disallow: /a$* é literal, não casa /a.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a$\nDisallow: /a$*\n')).toBe('aprovado');
  });

  it('robots: entradas grandes patológicas têm teto de trabalho', () => {
    const robots = (texto: string) =>
      um(site({ robots: { status: 200, texto, location: null } }), 'seo-robots').status;
    // Padrão e caminho na casa das dezenas de milhares: comparar por
    // tabela padrão x caminho seria bilhões de iterações. O bloqueio
    // exige um b que o caminho permitido não tem, então a exceção
    // sobrevive e a resposta é rápida.
    const allowLongo = `/${'a'.repeat(50_000)}`;
    const bloqueioLongo = `/${'*a'.repeat(25_000)}*b`;
    expect(
      robots(`User-agent: *\nDisallow: /\nAllow: ${allowLongo}\nDisallow: ${bloqueioLongo}\n`),
    ).toBe('aprovado');
    // Milhares de exceções cobertas uma a uma estouram o teto de
    // trabalho somado: classificação segura é revisão, nunca bloqueio
    // confirmado sem concluir a comparação nem liberação inventada.
    const pares = Array.from(
      { length: 3_000 },
      (_, i) => `Allow: /p${i}$\nDisallow: /p${i}*$`,
    ).join('\n');
    expect(robots(`User-agent: *\nDisallow: /\n${pares}\n`)).toBe('revisar');
  }, 5_000);

  it('robots: sequência longa de espaços internos não trava o aparo', () => {
    const robots = (texto: string) =>
      um(site({ robots: { status: 200, texto, location: null } }), 'seo-robots').status;
    // Espaços internos seguidos de caractere: com aparo por regex
    // (`/^[ \t]+|[ \t]+$/g`) o custo era quadrático na sequência e
    // estourava este timeout curto, antes do teto de trabalho da
    // comparação. O caminho longo com espaços é inválido (RFC 9309),
    // então não vira exceção e o bloqueio total reprova, sem travar;
    // tabulação misturada na sequência idem.
    const espacos = ' '.repeat(100_000);
    expect(robots(`User-agent: *\nDisallow: /\nAllow: /a${espacos}b\n`)).toBe('reprovado');
    expect(robots(`User-agent: *\nDisallow: /\nAllow: /a${' \t'.repeat(50_000)}b\n`)).toBe(
      'reprovado',
    );
    // Correção (RFC 9309): espaço/tabulação internos não são path-char,
    // são o WS da gramática, então `Allow: /a b` e `Allow: /a\tb` são
    // regras inválidas e não contam como exceção ao bloqueio total.
    // A forma codificada é caminho válido e a exceção sobrevive.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a b\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a\tb\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a%20b\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a%09b\n')).toBe('aprovado');
    // Controle literal também está fora da gramática (UTF8-char-noctl
    // exclui %x00-1F): `Allow: /a<U+0001>b` é regra inválida e não
    // esconde o bloqueio total. Só rejeitar espaço/tabulação deixava
    // essa exceção passar. A forma codificada é caminho válido.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a\u0001b\n')).toBe('reprovado');
    for (const controle of ['\u0000', '\u000b', '\u000c', '\u001b', '\u001f']) {
      expect(robots(`User-agent: *\nDisallow: /\nAllow: /a${controle}b\n`)).toBe('reprovado');
    }
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a%01b\n')).toBe('aprovado');
    // Bloqueio com controle literal também não é regra: não cobre a
    // exceção codificada válida; já o bloqueio codificado cobre.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a%01b\nDisallow: /a\u0001b*\n')).toBe(
      'aprovado',
    );
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a%01b\nDisallow: /a%01b*\n')).toBe(
      'reprovado',
    );
    // Bloqueio com caminho inválido também não é regra: não cobre a
    // exceção codificada válida.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a%20b\nDisallow: /a b*\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a  b\nDisallow: /a  b*\n')).toBe(
      'reprovado',
    );
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a b\nDisallow: /a  b*\n')).toBe('reprovado');
    // U+00A0 na ponta do valor não é aparado junto do espaço ASCII e da
    // tabulação seguintes: continua caminho /%C2%A0, exceção mais
    // específica que o bloqueio total /*.
    expect(robots('User-agent: *\nDisallow: /*\nAllow: /\u00A0 \t\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /\u00A0 \t\nDisallow: /%C2%A0*\n')).toBe(
      'reprovado',
    );
  }, 5_000);

  it('https, certificado, robots e sitemap', () => {
    expect(um(site({}), 'seg-https-redirecionamento').status).toBe('aprovado');
    expect(
      um(
        site({ httpParaHttps: { status: 200, texto: '', location: null } }),
        'seg-https-redirecionamento',
      ).status,
    ).toBe('reprovado');
    expect(
      um(
        site({ httpParaHttps: { status: 302, texto: '', location: 'https://loja.exemplo/' } }),
        'seg-https-redirecionamento',
      ).status,
    ).toBe('revisar');
    expect(um(site({ certificadoDias: 5 }), 'seg-certificado').status).toBe('reprovado');
    expect(um(site({ certificadoDias: 20 }), 'seg-certificado').status).toBe('revisar');
    expect(
      um(
        site({ robots: { status: 200, texto: 'User-agent: *\nDisallow: /\n', location: null } }),
        'seo-robots',
      ).status,
    ).toBe('reprovado');
    expect(um(site({}), 'seo-robots').status).toBe('aprovado');
    const robots = (texto: string) =>
      um(site({ robots: { status: 200, texto, location: null } }), 'seo-robots').status;
    // Bloqueio total fora da forma exata continua bloqueio
    expect(robots('User-agent: *\nDisallow: /cart\nUser-agent: *\nDisallow: /\n')).toBe(
      'reprovado',
    );
    expect(robots('User-agent: * # todos\nDisallow: /\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: / # tudo\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /*\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /*$\n')).toBe('reprovado');
    // CR exclusivo separa as linhas como LF e CRLF.
    expect(robots('User-agent: *\rDisallow: /\r')).toBe('reprovado');
    // BOM UTF-8 inicial (U+FEFF) não é caractere da primeira linha:
    // sem removê-lo, o User-agent inicial era ignorado e o bloqueio
    // total passava como aprovado.
    expect(robots('\uFEFFUser-agent: *\nDisallow: /\n')).toBe('reprovado');
    expect(robots('\uFEFFUser-agent: *\r\nDisallow: /\r\n')).toBe('reprovado');
    expect(robots('\uFEFFUser-agent: *\nDisallow: /\nAllow: /publico/\n')).toBe('aprovado');
    expect(robots('\uFEFFUser-agent: Googlebot\nDisallow: /\n')).toBe('aprovado');
    expect(robots('User-agent: *\nUser-agent: Googlebot\nDisallow: /\n')).toBe('reprovado');
    // Allow que cobre tudo libera; bloqueio de outro robô não conta
    expect(robots('User-agent: *\nDisallow: /\nAllow: /\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /*\n')).toBe('aprovado');
    // Exceção parcial mais específica que o bloqueio: /publico/ é
    // rastreável, logo não é bloqueio total.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /publico/\n')).toBe('aprovado');
    // Exceção coberta por bloqueio mais específico não libera nada:
    // /a*/b é mais longo que /a/b e casa todo o caminho permitido.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a/b\nDisallow: /a*/b\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a/b\nDisallow: /a*/b*\n')).toBe('reprovado');
    // Bloqueio concorrente que só cobre o caminho exato deixa o resto do
    // prefixo permitido rastreável (/a/bx), então não é bloqueio total.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a/b\nDisallow: /a/b$\n')).toBe('aprovado');
    // Exceção menos específica que o bloqueio não libera nada: continua total.
    expect(robots('User-agent: *\nDisallow: /*$\nAllow: /a\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /*$\nAllow: /ab\n')).toBe('aprovado');
    // RFC 9309: /é e /%C3%A9 são o mesmo caminho (UTF-8 percent-encoded);
    // o bloqueio mais específico cobre a exceção, que não sobrevive.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /é\nDisallow: /%C3%A9*\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /%c3%a9\nDisallow: /é*\n')).toBe('reprovado');
    // Caractere diferente continua exceção viva: /é não é /%C3%A8 (è).
    expect(robots('User-agent: *\nDisallow: /\nAllow: /é\nDisallow: /%C3%A8*\n')).toBe('aprovado');
    // Percent de ASCII não reservado é o próprio caractere, nos dois
    // sentidos: %61 é "a" tanto no bloqueio quanto na exceção.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a\nDisallow: /%61*\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /%61\nDisallow: /a*\n')).toBe('reprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a~b\nDisallow: /a%7eb*\n')).toBe(
      'reprovado',
    );
    // Reservado não decodifica: %2A continua literal, não vira curinga
    // (decodificado, /a*/b cobriria a exceção /a/b), e %24 continua
    // literal, não vira âncora (decodificado, /a$ cobriria /a).
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a/b\nDisallow: /a%2A/b\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a$\nDisallow: /a%24\n')).toBe('aprovado');
    // Codificação dupla não decodifica duas vezes: %2561 é o literal %61.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a\nDisallow: /%2561*\n')).toBe('aprovado');
    // U+00A0 no fim do caminho é caractere do caminho (/\u00A0 vira
    // /%C2%A0), não espaço de aparo: a exceção é mais específica que o
    // bloqueio total /* e sobrevive, na forma literal e na codificada.
    // Com trim()/\s, o literal virava Allow: / e o /* vencia.
    expect(robots('User-agent: *\nDisallow: /*\nAllow: /\u00A0\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /*\nAllow: /%C2%A0\n')).toBe('aprovado');
    // As duas formas são o mesmo caminho também para cobertura.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /\u00A0\nDisallow: /%C2%A0*\n')).toBe(
      'reprovado',
    );
    expect(robots('User-agent: *\nDisallow: /\nAllow: /%C2%A0\nDisallow: /\u00A0*\n')).toBe(
      'reprovado',
    );
    // Espaço ASCII e tabulação continuam aparados ao redor do valor.
    expect(robots('User-agent: *\nDisallow: /*\nAllow: \t/\u00A0 \t\n')).toBe('aprovado');
    // U+2028/U+2029 literais no caminho são o mesmo caminho que a forma
    // percent-encoded (%E2%80%A8/%E2%80%A9): a captura do valor lê a
    // linha inteira depois da separação por CR/LF, sem descartar do
    // separador de linha Unicode em diante. Com (.*), o literal virava
    // Allow: / e o bloqueio total /* vencia; o codificado sobrevivia.
    expect(robots('User-agent: *\nDisallow: /*\nAllow: /\u2028\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /*\nAllow: /%E2%80%A8\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /*\nAllow: /\u2029\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow: /*\nAllow: /%E2%80%A9\n')).toBe('aprovado');
    // Equivalência também para cobertura, nos dois sentidos e nos dois
    // separadores: o bloqueio mais específico cobre a exceção inteira.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /\u2028\nDisallow: /%E2%80%A8*\n')).toBe(
      'reprovado',
    );
    expect(robots('User-agent: *\nDisallow: /\nAllow: /%E2%80%A8\nDisallow: /\u2028*\n')).toBe(
      'reprovado',
    );
    expect(robots('User-agent: *\nDisallow: /\nAllow: /\u2029\nDisallow: /%E2%80%A9*\n')).toBe(
      'reprovado',
    );
    expect(robots('User-agent: *\nDisallow: /\nAllow: /%E2%80%A9\nDisallow: /\u2029*\n')).toBe(
      'reprovado',
    );
    // No meio do caminho também não descarta o restante.
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a\u2028b\nDisallow: /a%E2%80%A8b*\n')).toBe(
      'reprovado',
    );
    expect(robots('User-agent: *\nDisallow: /\nAllow: /a\u2029b\nDisallow: /a%E2%80%A9b*\n')).toBe(
      'reprovado',
    );
    // Espaço ASCII e tabulação continuam aparados ao redor do valor.
    expect(robots('User-agent: *\nDisallow: /*\nAllow: \t/\u2028 \t\n')).toBe('aprovado');
    expect(robots('User-agent: Googlebot\nDisallow: /\nUser-agent: *\nDisallow: /cart\n')).toBe(
      'aprovado',
    );
    expect(robots('User-agent: *\n# Disallow: /\n')).toBe('aprovado');
    expect(robots('User-agent: *\nDisallow:\n')).toBe('aprovado');
    const urls = Array.from(
      { length: 25 },
      (_, i) =>
        `<url><loc>https://loja.exemplo/${i}</loc><lastmod>2026-11-13T00:00:00Z</lastmod></url>`,
    ).join('');
    expect(
      um(
        site({ sitemap: { status: 200, texto: `<urlset>${urls}</urlset>`, location: null } }),
        'seo-sitemap',
      ).status,
    ).toBe('revisar');
    expect(
      um(site({ sitemap: { status: 429, texto: null, location: null } }), 'seo-sitemap').status,
    ).toBe('nao-verificado');
  });
});

it('docs/catalogo-diagnostico.md está atualizado (pnpm docs:gerar)', async () => {
  const doc = await readFile(
    new URL('../../../docs/catalogo-diagnostico.md', import.meta.url),
    'utf8',
  );
  expect(doc).toBe(renderCatalogoDiagnostico());
});

describe('contêiner GTM', () => {
  const js = (tags: string[]) =>
    `(function(){var data = {"resource": {"version":"76","macros":[{"function":"__e"}],"tags":[${tags.map((t) => `{"function":"${t}","vtp_html":"<script>a{b}\\"c</script>"}`).join(',')}],"predicates":[]},"runtime":[]};})();`;
  it('lê versão e tipos de tag; chaves e aspas dentro de strings não quebram a leitura', () => {
    const g = lerContainerGtm('GTM-X', js(['__html', '__gaawe', '__paused', '__cvt_123']));
    expect(g).toMatchObject({
      id: 'GTM-X',
      versao: '76',
      tags: ['__html', '__gaawe', '__paused', '__cvt_123'],
    });
  });
  it('arquivo sem resource fica não verificado', () => {
    expect(lerContainerGtm('GTM-X', 'var x=1;')).toMatchObject({
      erro: expect.stringMatching(/não encontrado/),
    });
  });
  it('regras: pausadas e tamanho', () => {
    const base = (gtm: ReturnType<typeof lerContainerGtm>[]) =>
      avaliar(
        {
          site: {
            origin: 'https://l.ex',
            host: 'l.ex',
            robots: { status: 404, texto: null, location: null },
            sitemap: { status: 404, texto: null, location: null },
            llms: { status: 404, texto: null, location: null },
            securityTxt: { status: 404, texto: null, location: null },
            httpParaHttps: null,
            canonicals: {},
            dns: null,
            certificadoDias: null,
          },
          paginas: [
            {
              pageId: 'p1',
              url: 'https://l.ex/',
              finalUrl: 'https://l.ex/',
              status: 'carregada',
              motivo: null,
              httpStatus: 200,
              headers: {},
              dom: {
                lang: 'en',
                title: 'Loja de exemplo',
                metaDescription: null,
                canonical: null,
                robotsMeta: null,
                h1: ['x'],
                hreflang: [],
                og: {},
                jsonLd: [],
                linkPrivacidade: true,
                textoPagina: '',
                precoVisivel: null,
                botaoComprar: null,
                textoPertoDoBotao: '',
                buscaVisivelNoTopo: true,
                sobreposicoes: 0,
                imagensQuebradas: [],
                dataLayer: [],
                cmp: null,
                botaoRecusarVisivel: false,
                plataforma: null,
              },
              htmlBruto: null,
              cookies: [],
              requisicoes: [],
              scripts: [],
              erros: [],
              gtm,
            },
          ],
        },
        { pais: 'outro', sinais: [], plataforma: null },
      );
    const muitas = base([
      lerContainerGtm('GTM-A', js([...Array<string>(85).fill('__html'), '__paused'])),
    ]);
    expect(muitas.find((r) => r.checkId === 'trk-gtm-pausadas')?.status).toBe('revisar');
    expect(muitas.find((r) => r.checkId === 'trk-gtm-tamanho')?.status).toBe('revisar');
    expect(muitas.find((r) => r.checkId === 'trk-gtm-conteudo')?.evidencia).toContain(
      'HTML personalizado: 85',
    );
    const poucas = base([lerContainerGtm('GTM-B', js(['__gaawe']))]);
    expect(poucas.find((r) => r.checkId === 'trk-gtm-pausadas')?.status).toBe('aprovado');
    expect(poucas.find((r) => r.checkId === 'trk-gtm-tamanho')?.status).toBe('aprovado');
  });
});

describe('contexto brasileiro', () => {
  it('seção /br na URL conta como sinal, mesmo sem DOM (domínio fora de .br)', () => {
    const pagina = { url: 'https://www.exemplo.me/br', dom: null } as never;
    const ctx = detectarContexto([pagina], 'https://www.exemplo.me');
    expect(ctx.pais).toBe('BR');
    expect(ctx.sinais).toContain('seção /br na URL');
    const fora = detectarContexto(
      [{ url: 'https://www.exemplo.me/en/brand', dom: null } as never],
      'https://www.exemplo.me',
    );
    expect(fora.pais).toBe('outro');
  });
});

describe('eventos GA4', () => {
  it('nome de evento com percent-encoding malformado não derruba a leitura', () => {
    const req = (en: string) =>
      ({ url: `https://www.google-analytics.com/g/collect?tid=G-ABC123&en=${en}` }) as never;
    const ga4 = eventosGa4([req('100%'), req('page_view'), req('compra%20concluida')]);
    expect(ga4.get('G-ABC123')).toEqual(['100%', 'page_view', 'compra concluida']);
  });
});
