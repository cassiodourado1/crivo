import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUser, login, verifyPassword, hashPassword } from '../lib/auth.ts';
import { loadConfig, type Config } from '../lib/config.ts';
import { openDb, parseOpcoes } from '../lib/db.ts';
import { childRunner, Fila, type Runner } from '../lib/fila.ts';
import { createApp, esc, REPORT_CSP } from '../lib/http.ts';
import { applyRetention, auditDir, createShare, resolveShare } from '../lib/servico.ts';
import { DEFAULT_POLICY, type NetworkPolicy } from '../lib/ssrf.ts';

const dir = mkdtempSync(join(tmpdir(), 'servidor-'));
let cfg: Config;
let db: DatabaseSync;
let base: string;
let server: ReturnType<typeof createApp>;
let fila: Fila;
const calls: string[] = [];
const jobOpcoes: unknown[] = [];
const logs: string[] = [];
const origWrite = process.stdout.write.bind(process.stdout);

const policy: NetworkPolicy = {
  ...DEFAULT_POLICY,
  resolve: async (h) => (h.endsWith('site.exemplo') ? ['93.184.216.34'] : []),
};

/** Runner simulado: grava um relatório mínimo, sem navegador. */
const fakeRunner: Runner = async (job) => {
  calls.push(job.id);
  jobOpcoes.push(job.opcoes);
  const rel = join(job.dir, 'relatorio');
  await mkdir(rel, { recursive: true });
  await writeFile(
    join(rel, 'index.html'),
    '<!doctype html><title>Relatório</title><p>RELATORIO-OK</p>',
  );
  await writeFile(join(rel, 'relatorio.css'), 'p{}');
  await writeFile(join(rel, 'relatorio-executivo.pdf'), '%PDF-1.4 executivo');
  await writeFile(join(rel, 'relatorio-tecnico.pdf'), '%PDF-1.4 tecnico completo');
  return job.url.includes('falha') ? { ok: false, erro: 'falha simulada' } : { ok: true };
};

interface Client {
  cookie: string;
  csrf: string;
}
async function req(path: string, init: RequestInit & { client?: Client } = {}) {
  const headers = new Headers(init.headers);
  if (init.client?.cookie) headers.set('cookie', init.client.cookie);
  return fetch(`${base}${path}`, { ...init, headers, redirect: 'manual' });
}
async function post(path: string, fields: Record<string, string>, client?: Client) {
  return req(path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
    ...(client ? { client } : {}),
  });
}
/** Login pelo fluxo real: GET emite token de pré-sessão, POST devolve cookie e campo. */
async function entrar(
  fields: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  const pagina = await req('/entrar');
  const cookie = (pagina.headers.get('set-cookie') ?? '').split(';')[0] as string;
  const csrfLogin = /name="csrfLogin" value="([^"]+)"/.exec(await pagina.text())?.[1] ?? '';
  return req('/entrar', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie, ...headers },
    body: new URLSearchParams({ ...fields, csrfLogin }).toString(),
  });
}
async function signIn(email: string, senha: string): Promise<Client> {
  const res = await entrar({ email, senha });
  expect(res.status).toBe(303);
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
  const painel = await (await req('/painel', { client: { cookie, csrf: '' } })).text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(painel)?.[1] ?? '';
  return { cookie, csrf };
}
const auditIds = () =>
  db.prepare('SELECT id, status, versao, url FROM auditorias ORDER BY criada').all() as {
    id: string;
    status: string;
    versao: number;
    url: string;
  }[];

beforeAll(async () => {
  process.stdout.write = ((chunk: string | Uint8Array) => {
    logs.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  cfg = {
    ...loadConfig({ VALIDADOR_DADOS: dir, VALIDADOR_COOKIE_INSEGURO: '1' }),
    limiteDominioDia: 3,
  };
  db = openDb(join(dir, 'servidor.db'));
  await createUser(db, 'ana@exemplo.com', 'senha-muito-segura-1');
  await createUser(db, 'bia@exemplo.com', 'senha-muito-segura-2');
  fila = new Fila(db, cfg, fakeRunner);
  server = createApp({ db, cfg, policy });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  process.stdout.write = origWrite;
  await new Promise<void>((ok) => server.close(() => ok()));
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('autenticação', () => {
  it('senha com scrypt; sem cadastro público; sem sessão nada é acessível', async () => {
    const h = await hashPassword('outra-senha-forte');
    expect(h).toMatch(/^scrypt\$/);
    expect(await verifyPassword('outra-senha-forte', h)).toBe(true);
    expect(await verifyPassword('errada', h)).toBe(false);
    await expect(createUser(db, 'x@exemplo.com', 'curta')).rejects.toThrow(/12 caracteres/);
    expect((await req('/painel')).headers.get('location')).toBe('/');
    expect((await post('/auditorias', { url: 'https://site.exemplo/' })).status).toBe(403);
    expect((await req('/cadastro')).status).toBe(404);
  });

  it('POST de outra origem é recusado (login CSRF); mesma origem passa', async () => {
    const cross = await req('/entrar', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://atacante.exemplo',
      },
      body: 'email=ana%40exemplo.com&senha=senha-muito-segura-1',
    });
    expect(cross.status).toBe(403);
    expect(cross.headers.get('set-cookie')).toBeNull();
    const same = await entrar(
      { email: 'ana@exemplo.com', senha: 'senha-muito-segura-1' },
      { origin: base },
    );
    expect(same.status).toBe(303);
    // Origin null sem token de pré-sessão não entra; com token, entra.
    const nulaSemToken = await req('/entrar', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'null' },
      body: 'email=ana%40exemplo.com&senha=senha-muito-segura-1',
    });
    expect(nulaSemToken.status).toBe(403);
    const nulaComToken = await entrar(
      { email: 'ana@exemplo.com', senha: 'senha-muito-segura-1' },
      { origin: 'null' },
    );
    expect(nulaComToken.status).toBe(303);
  });

  it('login: mensagem genérica, cookie HttpOnly e SameSite=Strict, limite de tentativas', async () => {
    const wrong = await entrar({ email: 'ana@exemplo.com', senha: 'errada' });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toContain('E-mail ou senha incorretos.');
    const missing = await entrar({ email: 'ninguem@exemplo.com', senha: 'x' });
    expect(await missing.text()).toContain('E-mail ou senha incorretos.');
    const ok = await entrar({ email: 'ana@exemplo.com', senha: 'senha-muito-segura-1' });
    expect(ok.headers.get('set-cookie')).toMatch(
      /sid=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\//,
    );
    for (let i = 0; i < 5; i += 1) await login(db, 'bloqueio@exemplo.com', 'x');
    expect(await login(db, 'bloqueio@exemplo.com', 'x')).toMatchObject({
      reason: /Muitas tentativas/,
    });
  });
});

describe('solicitação, fila e relatório', () => {
  let ana: Client;
  beforeAll(async () => {
    ana = await signIn('ana@exemplo.com', 'senha-muito-segura-1');
  });

  it('cabeçalhos de segurança no painel', async () => {
    const res = await req('/painel', { client: ana });
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('content-security-policy')).toContain("connect-src 'self'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).not.toMatch(/<script/i);
  });

  it('CSRF, declaração de autorização e SSRF na solicitação', async () => {
    expect((await post('/auditorias', { url: 'https://site.exemplo/' }, ana)).status).toBe(403);
    const semDecl = await post(
      '/auditorias',
      { url: 'https://site.exemplo/', csrf: ana.csrf },
      ana,
    );
    expect(await semDecl.text()).toMatch(/autorização para auditar/);
    for (const url of [
      'http://127.0.0.1/',
      'http://169.254.169.254/',
      'http://localhost:8080/',
      'file:///etc/passwd',
    ]) {
      const r = await post('/auditorias', { url, csrf: ana.csrf, declaracao: '1' }, ana);
      expect(r.status, url).toBe(400);
    }
    for (const extra of [{ inspecionarPdf: '1' }, { instituicaoFederal: '1' }]) {
      const r = await post(
        '/auditorias',
        { url: 'https://site.exemplo/', csrf: ana.csrf, declaracao: '1', ...extra },
        ana,
      );
      // Marcar um extra inclui o pacote educacional (regra da interface do painel).
      expect(r.headers.get('location')).toBe('/painel?msg=solicitada');
    }
    const implicitos = db.prepare('SELECT opcoes FROM auditorias').all() as { opcoes: string }[];
    expect(implicitos.map((r) => parseOpcoes(r.opcoes).pacoteEducacao)).toEqual([true, true]);
    // Limpa as solicitações de teste para não contaminar os testes seguintes.
    db.prepare('DELETE FROM auditorias').run();
    expect(auditIds()).toHaveLength(0);
    const ok = await post(
      '/auditorias',
      { url: 'https://site.exemplo/', csrf: ana.csrf, declaracao: '1' },
      ana,
    );
    expect(ok.headers.get('location')).toBe('/painel?msg=solicitada');
    expect(auditIds()[0]).toMatchObject({ status: 'fila', versao: 1 });
    // Sem opções marcadas: tudo desligado (catálogo de produção).
    const row = db.prepare('SELECT opcoes FROM auditorias').get() as { opcoes: string };
    expect(parseOpcoes(row.opcoes)).toEqual({
      pacoteEducacao: false,
      inspecionarPdf: false,
      instituicaoFederal: false,
      desempenho: false,
      diagnostico: false,
      diagnosticoModulos: [],
      permitirAutoPostPouso: false,
    });
  });

  it('opções: leitura defensiva do banco (legado, inválido, PDF sem pacote)', () => {
    const off = {
      pacoteEducacao: false,
      inspecionarPdf: false,
      instituicaoFederal: false,
      desempenho: false,
      diagnostico: false,
      diagnosticoModulos: [],
      permitirAutoPostPouso: false,
    };
    expect(parseOpcoes('{}')).toEqual(off);
    expect(parseOpcoes('não é json')).toEqual(off);
    expect(parseOpcoes(null)).toEqual(off);
    expect(parseOpcoes('{"inspecionarPdf":true,"instituicaoFederal":true}')).toEqual(off);
    expect(parseOpcoes('{"pacoteEducacao":true,"inspecionarPdf":true,"desempenho":"sim"}')).toEqual(
      {
        ...off,
        pacoteEducacao: true,
        inspecionarPdf: true,
      },
    );
  });

  it('fila executa e versiona; limite por domínio; dado do site escapado no painel', async () => {
    await fila.tick();
    expect(jobOpcoes[0]).toEqual({
      pacoteEducacao: false,
      inspecionarPdf: false,
      instituicaoFederal: false,
      desempenho: false,
      diagnostico: false,
      diagnosticoModulos: [],
      permitirAutoPostPouso: false,
    });
    await post(
      '/auditorias',
      { url: 'https://site.exemplo/', csrf: ana.csrf, declaracao: '1' },
      ana,
    );
    await fila.tick();
    const rows = auditIds();
    expect(rows.map((r) => [r.status, r.versao])).toEqual([
      ['concluida', 1],
      ['concluida', 2],
    ]);
    const third = await post(
      '/auditorias',
      { url: 'https://site.exemplo/"><script>alert(1)</script>', csrf: ana.csrf, declaracao: '1' },
      ana,
    );
    expect(third.status).toBe(303);
    const quarta = await post(
      '/auditorias',
      { url: 'https://site.exemplo/outra', csrf: ana.csrf, declaracao: '1' },
      ana,
    );
    expect(await quarta.text()).toMatch(/Limite diário de 3 auditorias para este domínio/);
    const html = await (await req('/painel', { client: ana })).text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(esc('"><img src=x onerror=alert(1)>')).not.toMatch(/[<>"]/);
  });

  it('relatório do dono: CSP do relatório; outro usuário e travessia de caminho não acessam', async () => {
    const id = auditIds()[0]!.id;
    const andamento = await req(`/auditorias/${id}/progresso.json`, { client: ana });
    expect(andamento.status).toBe(200);
    expect(andamento.headers.get('content-type')).toContain('application/json');
    expect(andamento.headers.get('cache-control')).toBe('no-store');
    expect(await andamento.json()).toMatchObject({
      status: expect.stringMatching(/^(fila|executando|concluida|falhou)$/),
    });
    const res = await req(`/auditorias/${id}/relatorio/`, { client: ana });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe(REPORT_CSP);
    expect(await res.text()).toContain('RELATORIO-OK');
    // Os dois PDFs têm rota própria, do dono; o técnico traz os achados completos.
    const pdfs = ['relatorio-executivo.pdf', 'relatorio-tecnico.pdf'];
    for (const nome of pdfs) {
      const pdf = await req(`/auditorias/${id}/relatorio/${nome}`, { client: ana });
      expect(pdf.status, nome).toBe(200);
      expect(pdf.headers.get('content-type'), nome).toBe('application/pdf');
      expect(await pdf.text(), nome).toMatch(/^%PDF-/);
    }
    for (const p of [
      '..%2F..%2Fservidor.db',
      '..%2Ffindings.json',
      '%2E%2E/%2E%2E/servidor.db',
      'index.html%00.png',
    ]) {
      expect((await req(`/auditorias/${id}/relatorio/${p}`, { client: ana })).status, p).toBe(404);
    }
    const bia = await signIn('bia@exemplo.com', 'senha-muito-segura-2');
    expect(
      (await req(`/auditorias/${id}/relatorio/relatorio-tecnico.pdf`, { client: bia })).status,
    ).toBe(404);
    expect((await req(`/auditorias/${id}/relatorio/`, { client: bia })).status).toBe(404);
    expect((await req(`/auditorias/${id}`, { client: bia })).status).toBe(404);
    expect((await req(`/auditorias/${id}/progresso.json`, { client: bia })).status).toBe(404);
    const rv = await post(`/auditorias/${id}/remover`, { csrf: bia.csrf }, bia);
    expect(rv.status).toBe(404);
  });

  it('compartilhamento: token aleatório só no link, sem auditoria ao abrir, revogável e com expiração', async () => {
    const id = auditIds()[0]!.id;
    const before = calls.length;
    const auditsBefore = auditIds().length;
    const created = await post(
      `/auditorias/${id}/compartilhar`,
      { dias: '7', csrf: ana.csrf },
      ana,
    );
    const link = /<code>(\/r\/[A-Za-z0-9_-]{43}\/)<\/code>/.exec(
      await created.text(),
    )?.[1] as string;
    expect(link).toBeTruthy();
    expect(link).not.toContain('site.exemplo');
    const token = link.slice(3, -1);
    expect(JSON.stringify(db.prepare('SELECT * FROM compartilhamentos').all())).not.toContain(
      token,
    );
    const pub = await req(link);
    expect(pub.status).toBe(200);
    expect(await pub.text()).toContain('RELATORIO-OK');
    expect(pub.headers.get('referrer-policy')).toBe('no-referrer');
    expect(pub.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect((await req(`${link}relatorio.css`)).status).toBe(200);
    expect((await req(link, { method: 'POST' })).status).toBe(405);
    await fila.tick();
    expect(calls.length - before).toBe(1); // só a 3ª auditoria da fila; abrir o link não enfileira
    expect(auditIds().length).toBe(auditsBefore);
    const shareId = (db.prepare('SELECT id FROM compartilhamentos').get() as { id: string }).id;
    await post(`/compartilhamentos/${shareId}/revogar`, { csrf: ana.csrf }, ana);
    expect((await req(link)).status).toBe(404);
    // Expiração: criado com prazo no passado.
    const past = createShare(db, cfg, 1, id, '1', new Date(Date.now() - 3 * 86_400_000));
    expect(past.ok && resolveShare(db, past.token)).toBeNull();
    expect((await req('/r/token-curto/')).status).toBe(404);
  });

  it('remoção apaga arquivos e links; retenção remove auditorias antigas', async () => {
    const [first, second] = auditIds();
    const share = createShare(db, cfg, 1, second!.id, 'sem');
    const rm = await post(`/auditorias/${second!.id}/remover`, { csrf: ana.csrf }, ana);
    expect(rm.headers.get('location')).toBe('/painel?msg=removida');
    expect(existsSync(auditDir(cfg, second!.id))).toBe(false);
    expect(share.ok && resolveShare(db, share.token)).toBeNull();
    const removed = await applyRetention(db, cfg, new Date(Date.now() + 100 * 86_400_000));
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(existsSync(auditDir(cfg, first!.id))).toBe(false);
  });

  it('logs mínimos: sem URL auditada, e-mail, token ou senha', () => {
    const all = logs.join('');
    expect(all).toMatch(/"evento":"auditoria_solicitada"/);
    for (const secret of ['site.exemplo', 'ana@exemplo.com', 'senha-muito-segura', 'sid=']) {
      expect(all).not.toContain(secret);
    }
  });
});

describe('worker real', () => {
  it('URL inválida não executa worker nem cria autorização', async () => {
    const out = mkdtempSync(join(tmpdir(), 'worker-'));
    const r = await childRunner(
      { ...cfg, timeoutAuditoriaMs: 60_000 },
      policy,
    )({
      id: 'x',
      url: 'não é uma url',
      paginas: 1,
      dir: out,
      opcoes: {
        pacoteEducacao: false,
        inspecionarPdf: false,
        instituicaoFederal: false,
        desempenho: false,
        diagnostico: false,
        diagnosticoModulos: [],
        permitirAutoPostPouso: false,
      },
    });
    expect(r).toEqual({ ok: false, erro: 'URL da auditoria inválida.' });
    rmSync(out, { recursive: true, force: true });
  }, 90_000);
});
