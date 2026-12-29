import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUser, hashToken, login } from '../lib/auth.ts';
import { loadConfig, type Config } from '../lib/config.ts';
import { openDb } from '../lib/db.ts';
import { createApp } from '../lib/http.ts';
import { applyRetention, auditDir } from '../lib/servico.ts';
import { DEFAULT_POLICY, type NetworkPolicy } from '../lib/ssrf.ts';

const dir = mkdtempSync(join(tmpdir(), 'anonimo-'));
let cfg: Config;
let db: DatabaseSync;
let base: string;
let server: ReturnType<typeof createApp>;

// Portão do teste de validação pendente: segura a resolução de DNS até o
// teste liberar, para provar que pedido em validação não consome a vaga.
let liberarPendente: (() => void) | null = null;
let pendenteChamado: (() => void) | null = null;

const policy: NetworkPolicy = {
  ...DEFAULT_POLICY,
  resolve: async (h) => {
    if (h === 'pendente.site.exemplo') {
      pendenteChamado?.();
      await new Promise<void>((ok) => {
        liberarPendente = ok;
      });
      throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    }
    if (h === 'falha-dns.site.exemplo')
      throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    if (h === 'instavel.site.exemplo')
      throw Object.assign(new Error('EAI_AGAIN'), { code: 'EAI_AGAIN' });
    if (h === 'reservado.site.exemplo') return ['198.18.178.44'];
    return h.endsWith('site.exemplo') ? ['93.184.216.34'] : [];
  },
};

interface Visitante {
  cookie: string;
  csrf: string;
}

async function req(
  path: string,
  init: RequestInit & { visitante?: Visitante } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.visitante) headers.set('cookie', init.visitante.cookie);
  return fetch(`${base}${path}`, { ...init, headers, redirect: 'manual' });
}

/**
 * Abre a landing sem cookie: o servidor emite só o token CSRF de pré-sessão
 * (e o de contato). A sessão anônima só nasce no POST admitido.
 */
async function novoVisitante(): Promise<Visitante> {
  const res = await req('/');
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const html = await res.text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';
  return { cookie, csrf };
}

/** Mescla Set-Cookie da resposta no jar do visitante, como um navegador. */
function guardarCookies(v: Visitante, res: Response): void {
  const jar = new Map(
    v.cookie
      .split('; ')
      .filter(Boolean)
      .map((c) => [c.split('=')[0] as string, c] as const),
  );
  for (const c of res.headers.getSetCookie()) {
    const par = c.split(';')[0] as string;
    jar.set(par.split('=')[0] as string, par);
  }
  v.cookie = [...jar.values()].join('; ');
}

/** Domínio único por análise: o limite por domínio (3 por dia) não contamina os testes. */
const urlUnica = () => `https://${crypto.randomUUID().replace(/-/g, '')}.site.exemplo/`;

async function pedirAnalise(
  v: Visitante,
  url: string = urlUnica(),
  extras: Record<string, string> = {},
): Promise<Response> {
  const res = await req('/analisar', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: base,
    },
    body: new URLSearchParams({ csrf: v.csrf, url, declaracao: '1', ...extras }).toString(),
    visitante: v,
  });
  guardarCookies(v, res);
  if (res.status === 303) {
    // Com a sessão criada, o próximo formulário usa o CSRF da sessão.
    const html = await (await req('/', { visitante: v })).text();
    v.csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? v.csrf;
  }
  return res;
}

beforeAll(async () => {
  cfg = loadConfig({ VALIDADOR_DADOS: dir });
  db = openDb(join(dir, 'anonimo.db'));
  await createUser(db, 'ana@exemplo.com', 'senha-muito-segura-1');
  server = createApp({ db, cfg, policy });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('sessão anônima', () => {
  it('landing mostra fluxo guiado acessível, com módulos explicados em linguagem simples', async () => {
    const res = await req('/');
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('Exemplo de relatório do Crivo');
    expect(html).toContain('Foco do teclado encoberto');
    expect(html).toContain('/seletor.js');
    expect(html).toContain('id="erros-formulario"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('(obrigatório)');
    expect(html).toContain('id="form-nova-analise"');
    expect(html).toContain('name="url"');
    expect(html).toContain('name="areaGratuita"');
    expect(html).toContain('name="declaracao"');
    expect(html).toContain('data-wizard-panel="0"');
    expect(html).toContain('data-wizard-panel="1"');
    expect(html).toContain('data-wizard-panel="2"');
    expect(html).toContain('O que quer verificar?');
    expect(html).toContain('página por vez');
    expect(html).toContain('Acessibilidade está incluída');
    expect(html).toContain('Iniciar análise gratuita');
    expect(html).toContain('Aparecer em buscas');
    expect(html).toContain('E-mail e domínio');
    expect(html).toContain('Área extra (opcional)');
    expect(html).toContain('Padrão eMAG — órgão público federal');
    expect(html).toContain('Transforme barreiras do seu site em');
    expect(html).toContain('Saiba onde olhar e o que ainda precisa de avaliação.');
    expect(html).toContain('Confira a evidência de cada achado');
    expect(html).toContain('Entenda os limites da automação');
    expect(html).toContain('Não é um selo nem uma declaração de conformidade com a WCAG');
    expect(html).toContain('href="/entrar"');
    expect(html).toContain('Salve o relatório enquanto a sessão estiver ativa');
    expect(html).not.toContain('value="email"');
    expect(html).toContain('Exemplo do site de testes do projeto');
    expect(html).toContain('Este é um exemplo de teste do repositório');
    expect(html).toContain('m2/teclado/foco-encoberto.html');
    expect(html).toContain('a barra fixa da parte inferior o cobre');
    expect(html).toContain('Fale com especialista pelo WhatsApp');
  });

  it('o seletor explica o que a área selecionada verifica', async () => {
    const js = await (await req('/seletor.js')).text();
    expect(js).toContain('HTTPS, cabeçalhos de segurança');
    expect(js).toContain('E-mail e domínio ainda não estão disponíveis');
    expect(js).toContain('jornada de compra');
    expect(js).toContain('páginas de órgãos públicos federais');
    // Erro devolvido pelo servidor: o script leva foco e rolagem ao banner do formulário,
    // em vez de deixar a pessoa no topo da landing como se nada tivesse acontecido.
    expect(js).toContain('data-erro-servidor');
  });

  it('serve a imagem editorial do hero pela mesma origem', async () => {
    const image = await req('/imagens/crivo-acessibilidade.jpg');
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/jpeg');
    expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(50_000);
  });

  it('abrir a landing não cria sessão: só token CSRF de pré-sessão HttpOnly, Lax e Secure', async () => {
    const anonimosAntes = (
      db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE anonimo = 1').get() as { n: number }
    ).n;
    const res = await req('/');
    expect(res.status).toBe(200);
    const cookies = res.headers.getSetCookie();
    expect(cookies.join('; ')).not.toMatch(/(^|; )sid=/);
    const preSessao = cookies.find((c) => c.startsWith('csrf_analise=')) ?? '';
    expect(preSessao).toMatch(/^csrf_analise=[A-Za-z0-9_-]{32};/);
    expect(preSessao).toContain('HttpOnly');
    expect(preSessao).toContain('SameSite=Lax');
    expect(preSessao).toContain('Secure');
    expect(preSessao).toContain('Max-Age=3600');
    const html = await res.text();
    expect(html).toContain('id="form-nova-analise"');
    expect(html).not.toContain('disponível nesta página');
    expect(html).not.toContain('indisponíveis no momento');
    const anonimosDepois = (
      db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE anonimo = 1').get() as { n: number }
    ).n;
    expect(anonimosDepois).toBe(anonimosAntes);
  });

  it('o POST admitido cria a sessão com token de 256 bits, cookie HttpOnly, Strict e Secure', async () => {
    const v = await novoVisitante();
    const res = await pedirAnalise(v);
    expect(res.status).toBe(303);
    const sid = res.headers.getSetCookie().find((c) => c.startsWith('sid=')) ?? '';
    expect(sid).toMatch(/^sid=[A-Za-z0-9_-]{43};/);
    expect(sid).toContain('HttpOnly');
    expect(sid).toContain('SameSite=Strict');
    expect(sid).toContain('Secure');
    // O banco guarda só o hash do token, nunca o token.
    const token = sid.split(';')[0]!.slice('sid='.length);
    const guardado = db.prepare('SELECT token_hash FROM sessoes').all() as { token_hash: string }[];
    expect(guardado.some((r) => r.token_hash === token)).toBe(false);
    expect(guardado.some((r) => r.token_hash === hashToken(token))).toBe(true);
  });

  it('a análise pública cria uma auditoria de uma página, só com acessibilidade, e redireciona para ela', async () => {
    const v = await novoVisitante();
    const res = await pedirAnalise(v);
    expect(res.status).toBe(303);
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(res.headers.get('location') ?? '')?.[1];
    expect(id).toBeDefined();
    const linha = db
      .prepare(
        'SELECT a.status, a.paginas, a.opcoes, u.anonimo FROM auditorias a JOIN usuarios u ON u.id = a.user_id WHERE a.id = ?',
      )
      .get(id as string) as { status: string; paginas: number; opcoes: string; anonimo: number };
    expect(linha).toMatchObject({ status: 'fila', paginas: 1, anonimo: 1 });
    expect(JSON.parse(linha.opcoes)).toMatchObject({ diagnostico: false, desempenho: false });
    const historico = await (await req('/', { visitante: v })).text();
    expect(historico).toContain('Análises recentes nesta sessão');
    expect(historico).toContain(`href="/auditorias/${id}"`);
  });

  it('explica DNS sem resolução e endereço local sem enfileirar uma análise', async () => {
    const countBefore = db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number };
    const dnsVisitante = await novoVisitante();
    const semDns = await pedirAnalise(dnsVisitante, 'https://falha-dns.site.exemplo/', {
      areaGratuita: 'seguranca',
    });
    const dnsHtml = await semDns.text();
    expect(semDns.status).toBe(400);
    expect(dnsHtml).toContain('Não foi possível localizar esse domínio no DNS');
    expect(dnsHtml).toContain('Confira se o endereço público está correto');
    expect(dnsHtml).toContain('value="https://falha-dns.site.exemplo/"');
    expect(dnsHtml).toContain('<option value="seguranca" selected>');

    const localVisitante = await novoVisitante();
    const local = await pedirAnalise(localVisitante, 'http://localhost/');
    const localHtml = await local.text();
    expect(local.status).toBe(400);
    expect(localHtml).toContain('IP não público');
    expect(localHtml).toContain('foi bloqueado por segurança');
    // O banner de erro é o alvo de foco/rolagem ao recarregar a landing com erro:
    // sem isso a página abre no topo e parece que o envio não fez nada.
    expect(localHtml).toContain('id="erro-analise"');
    expect(localHtml).toContain('data-erro-servidor');
    expect(localHtml).toMatch(/id="erro-analise"[^>]*tabindex="-1"/);
    expect(localHtml).toMatch(/id="erro-analise"[^>]*autofocus/);

    // Falha temporária do resolvedor não é domínio inexistente: a mensagem diz para
    // tentar de novo, sem acusar o endereço informado.
    const instavelVisitante = await novoVisitante();
    const instavel = await pedirAnalise(instavelVisitante, 'http://instavel.site.exemplo/');
    const instavelHtml = await instavel.text();
    expect(instavel.status).toBe(400);
    expect(instavelHtml).toContain('falha temporária');
    expect(instavelHtml).not.toContain('Não foi possível localizar esse domínio');

    // IP reservado (ex.: 198.18.0.0/15, faixa de fake-IP de proxy/VPN) não é erro de DNS:
    // a mensagem nomeia o IP não público, sem dizer que o domínio não foi localizado.
    const reservadoVisitante = await novoVisitante();
    const reservado = await pedirAnalise(reservadoVisitante, 'http://reservado.site.exemplo/');
    const reservadoHtml = await reservado.text();
    expect(reservado.status).toBe(400);
    expect(reservadoHtml).toContain('IP não público');
    expect(reservadoHtml).toContain('faixa reservada');
    expect(reservadoHtml).not.toContain('Não foi possível localizar esse domínio');
    expect(db.prepare('SELECT COUNT(*) AS n FROM auditorias').get()).toEqual(countBefore);
  });

  it('token CSRF expirado no formulário público mostra como recuperar a sessão', async () => {
    const visitante = await novoVisitante();
    const res = await req('/analisar', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://publico.exemplo',
      },
      body: new URLSearchParams({
        csrf: 'token-expirado',
        url: urlUnica(),
        declaracao: '1',
      }),
      visitante,
    });
    const html = await res.text();
    expect(res.status).toBe(403);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(html).toContain('Recarregue o formulário de análise');
    expect(html).toContain('href="/#analisar"');
  });

  it('aceita origem pública divergente apenas com sessão e CSRF válidos', async () => {
    const visitante = await novoVisitante();
    const res = await req('/analisar', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://publico.exemplo',
      },
      body: new URLSearchParams({
        csrf: visitante.csrf,
        url: urlUnica(),
        declaracao: '1',
      }),
      visitante,
    });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toMatch(/^\/auditorias\/[0-9a-f-]{36}$/);
  });

  it('mantém o bloqueio de origem divergente nas outras ações POST', async () => {
    const visitante = await novoVisitante();
    const res = await req('/auditorias', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://outro.exemplo',
      },
      body: new URLSearchParams({ csrf: visitante.csrf }),
      visitante,
    });
    expect(res.status).toBe(403);
  });

  it('a análise pública limita a uma área extra e ignora campos antigos enviados à força', async () => {
    const v = await novoVisitante();
    const res = await pedirAnalise(v, urlUnica(), {
      areaGratuita: 'seo',
      diagnostico_ecommerce: '1',
      desempenho: '1',
      inspecionarPdf: '1',
    });
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(res.headers.get('location') ?? '')?.[1];
    const linha = db.prepare('SELECT opcoes FROM auditorias WHERE id = ?').get(id as string) as {
      opcoes: string;
    };
    expect(JSON.parse(linha.opcoes)).toMatchObject({
      diagnostico: true,
      diagnosticoModulos: ['seo'],
      desempenho: false,
      pacoteEducacao: false,
      inspecionarPdf: false,
      instituicaoFederal: false,
    });
  });

  it('não inicia o módulo de e-mail na análise pública enquanto consultas DNS não estão disponíveis', async () => {
    const v = await novoVisitante();
    const res = await pedirAnalise(v, urlUnica(), { areaGratuita: 'email' });
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(res.headers.get('location') ?? '')?.[1];
    const linha = db.prepare('SELECT opcoes FROM auditorias WHERE id = ?').get(id as string) as {
      opcoes: string;
    };
    expect(JSON.parse(linha.opcoes)).toMatchObject({ diagnostico: false, diagnosticoModulos: [] });
  });

  it('a opção eMAG inclui o pacote educacional e a referência federal', async () => {
    const v = await novoVisitante();
    const res = await pedirAnalise(v, urlUnica(), { areaGratuita: 'emag' });
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(res.headers.get('location') ?? '')?.[1];
    const linha = db.prepare('SELECT opcoes FROM auditorias WHERE id = ?').get(id as string) as {
      opcoes: string;
    };
    expect(JSON.parse(linha.opcoes)).toMatchObject({
      diagnostico: false,
      desempenho: false,
      pacoteEducacao: true,
      instituicaoFederal: true,
      inspecionarPdf: false,
    });
  });

  it('visitante anônimo não acessa o painel nem cria análise pelo formulário de conta', async () => {
    const v = await novoVisitante();
    const painel = await req('/painel', { visitante: v });
    expect(painel.status).toBe(303);
    expect(painel.headers.get('location')).toBe('/');
    const criar = await req('/auditorias', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: v.csrf, url: 'https://site.exemplo/', declaracao: '1' }),
      visitante: v,
    });
    expect(criar.status).toBe(403);
  });

  it('o login do painel não aceita visitante anônimo, mesmo com o e-mail gerado', async () => {
    const v = await novoVisitante();
    const email = (
      db
        .prepare(
          'SELECT u.email FROM sessoes s JOIN usuarios u ON u.id = s.user_id WHERE u.anonimo = 1 ORDER BY s.rowid DESC LIMIT 1',
        )
        .get() as {
        email: string;
      }
    ).email;
    expect(v.cookie.length).toBeGreaterThan(10);
    const r = await login(db, email, 'qualquer-senha-tentada');
    expect(r.ok).toBe(false);
  });

  it('a auditoria é visível só para o dono: outro visitante recebe 404', async () => {
    const dono = await novoVisitante();
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(
      (await pedirAnalise(dono)).headers.get('location') ?? '',
    )?.[1];
    const outro = await novoVisitante();
    await pedirAnalise(outro);
    expect((await req(`/auditorias/${id}`, { visitante: outro })).status).toBe(404);
    expect((await req(`/auditorias/${id}`, { visitante: dono })).status).toBe(200);
  });

  it('enquanto a análise está na fila, a página mostra o andamento e se atualiza sozinha', async () => {
    const v = await novoVisitante();
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(
      (await pedirAnalise(v)).headers.get('location') ?? '',
    )?.[1] as string;
    const html = await (await req(`/auditorias/${id}`, { visitante: v })).text();
    expect(html).toContain('Sua análise está na fila');
    expect(html).toContain('Etapa 1 de 4: Pedido recebido');
    // Atualização sem recarregar: script próprio e recarga só como fallback sem JavaScript.
    expect(html).toContain('/progresso.js');
    expect(html).toMatch(/data-progresso-url="\/auditorias\/[0-9a-f-]{36}\/progresso\.json"/);
    expect(html).toMatch(/<noscript><meta http-equiv="refresh" content="5"><\/noscript>/);
  });

  it('o progresso gravado pelo worker aparece na página; arquivo malformado não quebra', async () => {
    const v = await novoVisitante();
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(
      (await pedirAnalise(v)).headers.get('location') ?? '',
    )?.[1] as string;
    const pasta = auditDir(cfg, id);
    await mkdir(pasta, { recursive: true });
    await writeFile(
      join(pasta, 'progresso.json'),
      JSON.stringify({
        navegacoes: 4,
        verificacoes: 137,
        estado: 'loaded',
        atualizado: '2026-11-30T12:00:00.000Z',
      }),
    );
    const bom = await (await req(`/auditorias/${id}`, { visitante: v })).text();
    expect(bom).toContain('>137<');
    expect(bom).toContain('data-iso="2026-11-30T12:00:00.000Z"');
    expect(bom).toContain('>4<');
    await writeFile(join(pasta, 'progresso.json'), '{não é json');
    const ruim = await req(`/auditorias/${id}`, { visitante: v });
    expect(ruim.status).toBe(200);
    expect(await ruim.text()).toContain('Ainda sem registros de atividade.');
  });

  it('mostra o resultado parcial somente ao dono enquanto os módulos opcionais rodam', async () => {
    const dono = await novoVisitante();
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(
      (await pedirAnalise(dono, urlUnica(), { desempenho: '1' })).headers.get('location') ?? '',
    )?.[1] as string;
    const parcial = join(auditDir(cfg, id), 'relatorio-parcial');
    await mkdir(parcial, { recursive: true });
    await writeFile(join(parcial, 'index.html'), '<main>Resultado parcial</main>');
    const detalhe = await (await req(`/auditorias/${id}`, { visitante: dono })).text();
    expect(detalhe).toContain('Ver resultado parcial');
    const resultado = await req(`/auditorias/${id}/parcial/`, { visitante: dono });
    expect(resultado.status).toBe(200);
    expect(await resultado.text()).toContain('Resultado parcial');
    const outro = await novoVisitante();
    await pedirAnalise(outro);
    expect((await req(`/auditorias/${id}/parcial/`, { visitante: outro })).status).toBe(404);
  });

  it('visitante anônimo não cria links de compartilhamento', async () => {
    const v = await novoVisitante();
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(
      (await pedirAnalise(v)).headers.get('location') ?? '',
    )?.[1] as string;
    const res = await req(`/auditorias/${id}/compartilhar`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: v.csrf, dias: '7' }),
      visitante: v,
    });
    expect(res.status).toBe(403);
  });

  it('limite global por hora: GET segue com formulário e o POST recebe 429 honesto com Retry-After', async () => {
    const antes = cfg.limiteAnonimosHora;
    cfg.limiteAnonimosHora = 0;
    try {
      const v = await novoVisitante();
      const landing = await req('/', { visitante: v });
      const landingHtml = await landing.text();
      expect(landing.status).toBe(200);
      expect(landingHtml).toContain('id="form-nova-analise"');
      expect(landingHtml).toContain('id="form-contato"');
      expect(landingHtml).not.toContain('indisponíveis no momento');
      expect(landingHtml).not.toContain('disponível nesta página');
      const auditoriasAntes = (
        db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number }
      ).n;
      const url = urlUnica();
      const res = await pedirAnalise(v, url, { areaGratuita: 'seo' });
      expect(res.status).toBe(429);
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(res.headers.getSetCookie().join('; ')).not.toMatch(/(^|; )sid=/);
      const html = await res.text();
      expect(html).toContain('O limite de análises gratuitas foi atingido');
      expect(html).toContain(`value="${url}"`);
      expect(html).toContain('<option value="seo" selected>');
      expect(html).toContain('id="form-contato"');
      expect((db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number }).n).toBe(
        auditoriasAntes,
      );
    } finally {
      cfg.limiteAnonimosHora = antes;
    }
  });

  it('aberturas repetidas da landing não consomem a cota: só o pedido admitido conta', async () => {
    const antes = cfg.limiteAnonimosHora;
    // Uma única vaga: se GET consumisse, a primeira abertura já esgotaria.
    const criadosNaHora = (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM usuarios WHERE anonimo = 1 AND criado >= datetime('now', '-1 hour')",
        )
        .get() as { n: number }
    ).n;
    cfg.limiteAnonimosHora = criadosNaHora + 1;
    try {
      for (let i = 0; i < 5; i++) {
        const res = await req('/');
        expect(res.status).toBe(200);
        await res.text();
      }
      const v = await novoVisitante();
      const res = await pedirAnalise(v);
      expect(res.status).toBe(303);
    } finally {
      cfg.limiteAnonimosHora = antes;
    }
  });

  it('pedido recusado não consome a cota: corrigir e reenviar funciona', async () => {
    const antes = cfg.limiteAnonimosHora;
    const criadosNaHora = (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM usuarios WHERE anonimo = 1 AND criado >= datetime('now', '-1 hour')",
        )
        .get() as { n: number }
    ).n;
    cfg.limiteAnonimosHora = criadosNaHora + 1;
    try {
      const v = await novoVisitante();
      const recusado = await pedirAnalise(v, 'http://localhost/');
      expect(recusado.status).toBe(400);
      await recusado.text();
      const admitido = await pedirAnalise(v);
      expect(admitido.status).toBe(303);
    } finally {
      cfg.limiteAnonimosHora = antes;
    }
  });

  it('CSRF de pré-sessão ausente ou inválido não cria sessão nem auditoria', async () => {
    const anonimosAntes = (
      db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE anonimo = 1').get() as { n: number }
    ).n;
    const auditoriasAntes = (
      db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number }
    ).n;
    for (const cookie of [undefined, 'csrf_analise=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA']) {
      const res = await req('/analisar', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'null',
          ...(cookie ? { cookie } : {}),
        },
        body: new URLSearchParams({
          csrf: 'token-que-nao-confere',
          url: urlUnica(),
          declaracao: '1',
        }).toString(),
      });
      expect(res.status).toBe(403);
      await res.text();
    }
    expect(
      (db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE anonimo = 1').get() as { n: number }).n,
    ).toBe(anonimosAntes);
    expect((db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number }).n).toBe(
      auditoriasAntes,
    );
  });

  it('dois POSTs concorrentes disputando a última vaga: um entra, o outro recebe 429', async () => {
    const antes = cfg.limiteAnonimosHora;
    const criadosNaHora = (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM usuarios WHERE anonimo = 1 AND criado >= datetime('now', '-1 hour')",
        )
        .get() as { n: number }
    ).n;
    cfg.limiteAnonimosHora = criadosNaHora + 1;
    try {
      const [a, b] = await Promise.all([novoVisitante(), novoVisitante()]);
      const auditoriasAntes = (
        db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number }
      ).n;
      const [ra, rb] = await Promise.all([pedirAnalise(a), pedirAnalise(b)]);
      expect([ra.status, rb.status].sort()).toEqual([303, 429]);
      expect((db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number }).n).toBe(
        auditoriasAntes + 1,
      );
    } finally {
      cfg.limiteAnonimosHora = antes;
    }
  });

  it('origem divergente com Host público é recusada no POST de análise', async () => {
    const v = await novoVisitante();
    const porta = Number(new URL(base).port);
    const corpo = new URLSearchParams({
      csrf: v.csrf,
      url: urlUnica(),
      declaracao: '1',
    }).toString();
    const status = await new Promise<number>((resolve, reject) => {
      const r = httpRequest(
        {
          host: '127.0.0.1',
          port: porta,
          path: '/analisar',
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'content-length': Buffer.byteLength(corpo),
            host: 'crivo.exemplo',
            origin: 'https://atacante.exemplo',
            cookie: v.cookie,
          },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode ?? 0));
        },
      );
      r.on('error', reject);
      r.end(corpo);
    });
    expect(status).toBe(403);
  });

  it('contas com convite continuam indo ao painel ao abrir a landing', async () => {
    const login1 = await login(db, 'ana@exemplo.com', 'senha-muito-segura-1');
    expect(login1.ok).toBe(true);
    const res = await req('/', {
      headers: { cookie: `sid=${(login1 as { token: string }).token}` },
    });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/painel');
  });

  it('retenção remove visitante anônimo antigo, sem análise em curso, e os arquivos dele', async () => {
    const v = await novoVisitante();
    const id = /^\/auditorias\/([0-9a-f-]{36})$/.exec(
      (await pedirAnalise(v)).headers.get('location') ?? '',
    )?.[1] as string;
    // Envelhece só este visitante e a análise (concluída, sem worker).
    const uid = (
      db.prepare('SELECT user_id FROM auditorias WHERE id = ?').get(id) as { user_id: number }
    ).user_id;
    const antigo = new Date(Date.now() - 3 * 86_400_000).toISOString();
    db.prepare('UPDATE usuarios SET criado = ? WHERE id = ?').run(antigo, uid);
    db.prepare("UPDATE auditorias SET criada = ?, status = 'concluida' WHERE id = ?").run(
      antigo,
      id,
    );
    await mkdir(auditDir(cfg, id), { recursive: true });
    await writeFile(join(auditDir(cfg, id), 'findings.json'), '{}');
    await applyRetention(db, cfg, new Date());
    expect(db.prepare('SELECT id FROM auditorias WHERE id = ?').get(id)).toBeUndefined();
    expect(db.prepare('SELECT id FROM usuarios WHERE id = ?').get(uid)).toBeUndefined();
    expect(existsSync(auditDir(cfg, id))).toBe(false);
  });
  it('sessão anônima expira em 24 horas: cookie e registro no banco', async () => {
    const antes = Date.now();
    const v = await novoVisitante();
    const res = await pedirAnalise(v);
    expect(res.status).toBe(303);
    const setCookie = res.headers.getSetCookie().find((c) => c.startsWith('sid=')) ?? '';
    expect(setCookie).toContain('Max-Age=86400');
    const token = setCookie.split(';')[0]!.slice('sid='.length);
    const linha = db
      .prepare('SELECT expira FROM sessoes WHERE token_hash = ?')
      .get(hashToken(token)) as { expira: string } | undefined;
    expect(linha).toBeDefined();
    const restanteMs = Date.parse(linha!.expira) - antes;
    // 24 h, com folga de alguns minutos para o tempo de execução do teste.
    expect(restanteMs).toBeGreaterThan(24 * 3_600_000 - 60_000);
    expect(restanteMs).toBeLessThanOrEqual(24 * 3_600_000 + 60_000);
  });

  it('formulário sem JS: controles e botão de envio ficam visíveis no HTML', async () => {
    const v = await novoVisitante();
    const res = await req('/', { visitante: v });
    const html = await res.text();
    const controles = /<div[^>]*data-wizard-controls[^>]*>/.exec(html)?.[0] ?? '';
    const envio = /<button[^>]*data-wizard-submit[^>]*>/.exec(html)?.[0] ?? '';
    expect(controles).not.toBe('');
    expect(controles).not.toMatch(/\shidden[\s>]/);
    expect(envio).not.toBe('');
    expect(envio).toMatch(/type="submit"/);
    expect(envio).not.toMatch(/\shidden[\s>]/);
    expect(html).toMatch(/<input[^>]*name="url"[^>]*required/);
    expect(html).toMatch(/<input[^>]*name="declaracao"[^>]*required/);
  });

  it('POST sem declaração de autorização é recusado e não cria auditoria', async () => {
    const v = await novoVisitante();
    const antes = (db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number }).n;
    const res = await req('/analisar', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
      body: new URLSearchParams({
        csrf: v.csrf,
        url: urlUnica(),
        areaGratuita: 'seguranca',
      }).toString(),
      visitante: v,
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Confirme que você tem autorização');
    expect((db.prepare('SELECT COUNT(*) AS n FROM auditorias').get() as { n: number }).n).toBe(
      antes,
    );
  });

  /** Sessões anônimas admitidas na última hora (unidade da cota global). */
  const contarAdmitidas = () =>
    (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM usuarios
            WHERE anonimo = 1
              AND (primeira_analise_admitida_em >= ?
                OR (primeira_analise_admitida_em IS NULL AND criado >= ?
                    AND EXISTS (SELECT 1 FROM auditorias WHERE user_id = usuarios.id)))`,
        )
        .get(
          new Date(Date.now() - 3_600_000).toISOString(),
          new Date(Date.now() - 3_600_000).toISOString(),
        ) as { n: number }
    ).n;

  it('validação pendente que termina em recusa não bloqueia a última vaga', async () => {
    const limiteAnterior = cfg.limiteAnonimosHora;
    cfg.limiteAnonimosHora = contarAdmitidas() + 1;
    try {
      const vPendente = await novoVisitante();
      const chamou = new Promise<void>((ok) => {
        pendenteChamado = ok;
      });
      const pedidoPendente = pedirAnalise(vPendente, 'https://pendente.site.exemplo/');
      await chamou;
      // Com uma vaga restante e a validação do primeiro ainda pendente, o
      // segundo pedido válido é admitido (a vaga só nasce na admissão).
      const vValido = await novoVisitante();
      const resValido = await pedirAnalise(vValido);
      expect(resValido.status).toBe(303);
      liberarPendente?.();
      const resPendente = await pedidoPendente;
      expect(resPendente.status).toBe(400);
    } finally {
      liberarPendente?.();
      cfg.limiteAnonimosHora = limiteAnterior;
    }
  });

  it('sessão legada criada só por abrir a landing não conta na cota', async () => {
    // Fluxo anterior ao conserto: GET / criava usuário anônimo sem auditoria.
    db.prepare(
      "INSERT INTO usuarios (email, senha_hash, ativo, criado, anonimo) VALUES (?, 'x', 1, ?, 1)",
    ).run(`legado-${crypto.randomUUID()}@anonimo.invalid`, new Date().toISOString());
    const limiteAnterior = cfg.limiteAnonimosHora;
    cfg.limiteAnonimosHora = contarAdmitidas() + 1;
    try {
      const v = await novoVisitante();
      const res = await pedirAnalise(v);
      expect(res.status).toBe(303);
    } finally {
      cfg.limiteAnonimosHora = limiteAnterior;
    }
  });

  it('sessão legada que já fez análise conta na cota', async () => {
    const id = Number(
      db
        .prepare(
          "INSERT INTO usuarios (email, senha_hash, ativo, criado, anonimo) VALUES (?, 'x', 1, ?, 1)",
        )
        .run(`legado-${crypto.randomUUID()}@anonimo.invalid`, new Date().toISOString())
        .lastInsertRowid,
    );
    db.prepare(
      `INSERT INTO auditorias (id, user_id, url, origem, paginas, declaracao, status, versao, criada)
       VALUES (?, ?, 'https://legado.site.exemplo/', 'https://legado.site.exemplo', 1, 1, 'concluida', 1, ?)`,
    ).run(crypto.randomUUID(), id, new Date().toISOString());
    const limiteAnterior = cfg.limiteAnonimosHora;
    cfg.limiteAnonimosHora = contarAdmitidas();
    try {
      const v = await novoVisitante();
      const res = await pedirAnalise(v);
      expect(res.status).toBe(429);
    } finally {
      cfg.limiteAnonimosHora = limiteAnterior;
    }
  });

  it('segunda aba com token de pré-sessão envia depois que a primeira cria o sid', async () => {
    const v = await novoVisitante();
    const csrfPreSessao = v.csrf;
    const primeira = await pedirAnalise(v);
    expect(primeira.status).toBe(303);
    // Aba antiga: mesmo jar de cookies (já com sid), formulário com o token
    // de pré-sessão. Não pode cair em 403 de sessão expirada.
    const abaAntiga: Visitante = { cookie: v.cookie, csrf: csrfPreSessao };
    const res = await req('/analisar', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
      body: new URLSearchParams({
        csrf: abaAntiga.csrf,
        url: urlUnica(),
        declaracao: '1',
      }).toString(),
      visitante: abaAntiga,
    });
    expect(res.status).toBe(303);
  });

  it('origem pública configurada valida o Origin com Host reescrito pelo proxy', async () => {
    const anterior = cfg.origemPublica;
    cfg.origemPublica = 'https://crivo.exemplo.com.br';
    try {
      const v = await novoVisitante();
      const legitima = await req('/analisar', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://crivo.exemplo.com.br',
        },
        body: new URLSearchParams({ csrf: v.csrf, url: urlUnica(), declaracao: '1' }).toString(),
        visitante: v,
      });
      expect(legitima.status).toBe(303);
      guardarCookies(v, legitima);
      const v2 = await novoVisitante();
      const divergente = await req('/analisar', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://outro.exemplo.com.br',
        },
        body: new URLSearchParams({ csrf: v2.csrf, url: urlUnica(), declaracao: '1' }).toString(),
        visitante: v2,
      });
      expect(divergente.status).toBe(403);
    } finally {
      cfg.origemPublica = anterior;
    }
  });

  it('remover a única auditoria não libera a vaga da cota', async () => {
    const limiteAnterior = cfg.limiteAnonimosHora;
    cfg.limiteAnonimosHora = contarAdmitidas() + 1;
    try {
      const v = await novoVisitante();
      const admitida = await pedirAnalise(v);
      expect(admitida.status).toBe(303);
      const id = (admitida.headers.get('location') ?? '').split('/').pop() ?? '';
      expect(id).not.toBe('');
      // CSRF da sessão, como no formulário de remoção da página da auditoria.
      const detalhe = await (await req(`/auditorias/${id}`, { visitante: v })).text();
      const csrfSessao =
        new RegExp(`action="/auditorias/${id}/remover"[\\s\\S]*?name="csrf" value="([^"]+)"`).exec(
          detalhe,
        )?.[1] ?? '';
      expect(csrfSessao).not.toBe('');
      const remocao = await req(`/auditorias/${id}/remover`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          // cookieSecure ligado neste arquivo: a origem do POST é https.
          origin: base.replace('http://', 'https://'),
        },
        body: new URLSearchParams({ csrf: csrfSessao }).toString(),
        visitante: v,
      });
      expect(remocao.status).toBe(303);
      // A vaga continua ocupada pelo registro da primeira admissão.
      const v2 = await novoVisitante();
      const res = await pedirAnalise(v2);
      expect(res.status).toBe(429);
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    } finally {
      cfg.limiteAnonimosHora = limiteAnterior;
    }
  });
});
