import { existsSync, mkdtempSync, rmSync } from 'node:fs';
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

const policy: NetworkPolicy = {
  ...DEFAULT_POLICY,
  resolve: async (h) => {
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

/** Abre a landing sem cookie: o servidor cria a sessão anônima e devolve o token no Set-Cookie. */
async function novoVisitante(): Promise<Visitante> {
  const res = await req('/');
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
  const html = await res.text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';
  return { cookie, csrf };
}

/** Domínio único por análise: o limite por domínio (3 por dia) não contamina os testes. */
const urlUnica = () => `https://${crypto.randomUUID().replace(/-/g, '')}.site.exemplo/`;

async function pedirAnalise(
  v: Visitante,
  url: string = urlUnica(),
  extras: Record<string, string> = {},
): Promise<Response> {
  return req('/analisar', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: base,
    },
    body: new URLSearchParams({ csrf: v.csrf, url, declaracao: '1', ...extras }).toString(),
    visitante: v,
  });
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
    expect(html).toContain('Conversar com o especialista pelo WhatsApp');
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

  it('a landing cria sessão com token de 256 bits, cookie HttpOnly, Strict e Secure', async () => {
    const res = await req('/');
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/^sid=[A-Za-z0-9_-]{43};/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Secure');
    // O banco guarda só o hash do token, nunca o token.
    const token = setCookie.split(';')[0]!.slice('sid='.length);
    const guardado = db.prepare('SELECT token_hash FROM sessoes').all() as { token_hash: string }[];
    expect(guardado.some((r) => r.token_hash === token)).toBe(false);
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

  it('limite global por hora: sem sessão nova, a landing mostra a indisponibilidade', async () => {
    const antes = cfg.limiteAnonimosHora;
    cfg.limiteAnonimosHora = 0;
    try {
      const res = await req('/');
      const cookies = res.headers.getSetCookie().join('; ');
      expect(cookies).not.toMatch(/(^|; )sid=/);
      expect(cookies).toContain('contato_sid=');
      const html = await res.text();
      expect(html).toContain('indisponíveis no momento');
      expect(html).toContain('id="form-contato"');
    } finally {
      cfg.limiteAnonimosHora = antes;
    }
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
    const res = await req('/');
    const setCookie = res.headers.get('set-cookie') ?? '';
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
});
