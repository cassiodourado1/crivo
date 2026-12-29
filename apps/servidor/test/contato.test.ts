import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUser } from '../lib/auth.ts';
import { loadConfig, type Config } from '../lib/config.ts';
import {
  chaveSessaoContato,
  limparContatosAntigos,
  listarContatos,
  obterContato,
  registrarContato,
  resolverContato,
  resumoPendentes,
  textoSeguroTerminal,
  validarContato,
} from '../lib/contato.ts';
import { openDb } from '../lib/db.ts';
import { createApp } from '../lib/http.ts';
import { applyRetention } from '../lib/servico.ts';
import { DEFAULT_POLICY } from '../lib/ssrf.ts';

const dir = mkdtempSync(join(tmpdir(), 'contato-'));
let cfg: Config;
let db: DatabaseSync;
let base: string;
let server: ReturnType<typeof createApp>;

interface Visitante {
  cookie: string;
  csrf: string;
  envioId: string;
  html: string;
}

async function req(
  path: string,
  init: RequestInit & { visitante?: Visitante } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.visitante) headers.set('cookie', init.visitante.cookie);
  return fetch(`${base}${path}`, { ...init, headers, redirect: 'manual' });
}

async function novoVisitante(path = '/'): Promise<Visitante> {
  const res = await req(path);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const html = await res.text();
  const formulario = html.slice(html.indexOf('id="form-contato"'));
  return {
    cookie,
    csrf: /name="csrf" value="([^"]+)"/.exec(formulario)?.[1] ?? '',
    envioId: /name="envioId" value="([^"]+)"/.exec(formulario)?.[1] ?? '',
    html,
  };
}

const VALIDO = {
  nome: 'Maria Exemplo',
  email: 'maria@exemplo.com.br',
  empresaSite: 'https://loja.exemplo.com.br',
  assunto: 'consultoria',
  mensagem: 'Quero uma auditoria completa da minha loja e um plano de correção.',
};

async function enviar(
  v: Visitante,
  campos: Record<string, string> = {},
  headers: Record<string, string> = {},
): Promise<Response> {
  return req('/contato', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, ...headers },
    body: new URLSearchParams({
      csrf: v.csrf,
      envioId: v.envioId,
      confirmacaoExtra: '',
      ...VALIDO,
      ...campos,
    }).toString(),
    visitante: v,
  });
}

const contarContatos = () =>
  (db.prepare('SELECT COUNT(*) AS n FROM contatos').get() as { n: number }).n;

beforeAll(async () => {
  cfg = loadConfig({
    VALIDADOR_DADOS: dir,
    VALIDADOR_COOKIE_INSEGURO: '1',
    VALIDADOR_LIMITE_ANONIMOS_HORA: '1000',
    VALIDADOR_INTERVALO_CONTATO_SEGUNDOS: '0',
  });
  db = openDb(join(dir, 'contato.db'));
  await createUser(db, 'conta@exemplo.com', 'senha-muito-segura-1');
  server = createApp({ db, cfg, policy: DEFAULT_POLICY });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('contato na landing', () => {
  it('mostra formulário acessível, canais claros e nenhum e-mail ou telefone em texto', async () => {
    const v = await novoVisitante();
    const html = v.html;
    expect(html).toContain('id="contato"');
    expect(html).toContain('Fale com especialista');
    expect(html).toContain('Teste o Crivo. Contrate a consultoria se precisar.');
    expect(html).toContain('consultoria em acessibilidade');
    expect(html).toContain('fale com um especialista');
    expect(html).toContain('id="form-contato"');
    expect(html).toContain('action="/contato"');
    for (const id of [
      'contato-nome',
      'contato-email',
      'contato-empresa-site',
      'contato-assunto',
      'contato-mensagem',
    ]) {
      expect(html).toContain(`for="${id}"`);
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('autocomplete="name"');
    expect(html).toContain('autocomplete="email"');
    expect(html).toContain('(obrigatório)');
    expect(html).toContain('(opcional)');
    expect(html).toContain('Consultoria em acessibilidade');
    expect(html).toContain('armazenados por até 90 dias');
    expect(html).toContain('Enviar mensagem');
    expect(html).toContain('href="https://wa.me/5571996090599?text=');
    expect(html).toContain('Fale com especialista pelo WhatsApp');
    expect(html).toContain('aria-label="Outras formas de contato com especialista"');
    expect(html).toContain('aria-label="Formulário de contato com especialista"');
    expect(html).toContain('Seus dados serão usados para responder');
    expect(html).toContain(
      'text=Oi%2C%20quero%20falar%20com%20um%20especialista%20sobre%20a%20consultoria%20em%20acessibilidade%20do%20Crivo.',
    );
    // Copy pública usa especialista, sem nome pessoal nem identificação empresarial.
    expect(html.toLowerCase()).not.toContain('cassio');
    expect(html.toLowerCase()).not.toContain('cássio');
    expect(html.toLowerCase()).not.toContain('golden tech');
    expect(html.toLowerCase()).toContain('especialista');
    expect(html.toLowerCase()).not.toContain('linkedin');
    // Contato é a última seção: a chamada final conduz para ele, sem seção depois do formulário.
    expect(html.indexOf('Quer uma avaliação completa, com prova de correção?')).toBeLessThan(
      html.indexOf('id="contato"'),
    );
    expect(html.indexOf('id="ofertas"')).toBeLessThan(html.indexOf('id="contato"'));
    expect(html).toContain('(abre em nova aba)');
    // Desenho anti-spam: canal principal é o formulário, sem endereço exposto.
    expect(html).not.toContain('@gmail.com');
    expect(html).not.toContain('mailto:');
    // Honeypot fora da ordem de teclado e do preenchimento automático.
    expect(html).toContain('name="confirmacaoExtra"');
    expect(html).toMatch(/name="confirmacaoExtra"[^>]*tabindex="-1"/);
    expect(html).toMatch(/name="confirmacaoExtra"[^>]*autocomplete="off"/);
    expect(v.csrf).not.toBe('');
    expect(v.envioId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('pré-seleciona o assunto vindo das ofertas', async () => {
    const v = await novoVisitante('/?assunto=consultoria');
    expect(v.html).toContain('<option value="consultoria" selected>');
  });

  it('envio válido grava no banco, confirma e pode ser lido e resolvido pelo admin', async () => {
    const v = await novoVisitante();
    const antes = contarContatos();
    const res = await enviar(v);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/?msg=contato');
    expect(contarContatos()).toBe(antes + 1);

    const gravado = listarContatos(db).find((c) => c.email === VALIDO.email);
    expect(gravado).toMatchObject({
      nome: VALIDO.nome,
      empresa_site: VALIDO.empresaSite,
      assunto: 'consultoria',
      mensagem: VALIDO.mensagem,
      resolvido_em: null,
    });
    expect(obterContato(db, gravado!.id)?.id).toBe(gravado!.id);
    expect(resumoPendentes(db).pendentes).toBeGreaterThanOrEqual(1);
    expect(resumoPendentes(db).maisAntigo).not.toBeNull();

    const confirmacao = await (await req('/?msg=contato', { visitante: v })).text();
    expect(confirmacao).toContain(
      'Sua mensagem foi recebida e será analisada por um especialista.',
    );
    expect(confirmacao).toContain('id="contato-sucesso"');
    expect(confirmacao).toMatch(/id="contato-sucesso"[^>]*role="status"/);
    expect(confirmacao).toMatch(/id="contato-sucesso"[^>]*tabindex="-1"/);

    // Clique duplo com o mesmo envio: sucesso de novo, sem gravar outra vez.
    const duplicado = await enviar(v);
    expect(duplicado.status).toBe(303);
    expect(contarContatos()).toBe(antes + 1);

    // Mesmo identificador com conteúdo alterado não confirma o que não gravou.
    const alterado = await enviar(v, {
      mensagem: 'Mensagem alterada depois de voltar pelo navegador, ainda nao gravada.',
    });
    expect(alterado.status).toBe(409);
    const htmlAlterado = await alterado.text();
    expect(htmlAlterado).toContain('a alteração não foi gravada');
    const novoEnvioId = /name="envioId" value="([^"]+)"/.exec(
      htmlAlterado.slice(htmlAlterado.indexOf('id="form-contato"')),
    )?.[1];
    expect(novoEnvioId).toBeDefined();
    expect(novoEnvioId).not.toBe(v.envioId);
    expect(contarContatos()).toBe(antes + 1);

    expect(resolverContato(db, gravado!.id)).toBe(true);
    expect(resolverContato(db, gravado!.id)).toBe(false);
    expect(obterContato(db, gravado!.id)?.resolvido_em).not.toBeNull();
  });

  it('erro de validação volta com resumo focado, erro por campo e valores preservados', async () => {
    const v = await novoVisitante();
    const antes = contarContatos();
    const res = await enviar(v, {
      nome: '<b>Maria</b>',
      email: 'nao-e-email',
      assunto: '',
      mensagem: 'oi',
    });
    const html = await res.text();
    expect(res.status).toBe(400);
    expect(contarContatos()).toBe(antes);
    expect(html).toContain('id="erro-contato"');
    expect(html).toMatch(/id="erro-contato"[^>]*role="alert"/);
    expect(html).toMatch(/id="erro-contato"[^>]*autofocus/);
    expect(html).toContain('href="#contato-email"');
    expect(html).toContain('Informe um e-mail válido para a resposta.');
    expect(html).toContain('Escolha um assunto.');
    expect(html).toMatch(/id="contato-email"[^>]*aria-invalid="true"/);
    expect(html).toContain('aria-describedby="erro-contato-email"');
    expect(html).toContain('value="&lt;b&gt;Maria&lt;/b&gt;"');
    expect(html).not.toContain('value="<b>Maria</b>"');
    expect(html).toContain('>oi</textarea>');
  });

  it('honeypot preenchido não grava e responde como sucesso', async () => {
    const v = await novoVisitante();
    const antes = contarContatos();
    const res = await enviar(v, { confirmacaoExtra: 'spam' });
    expect(res.status).toBe(303);
    expect(contarContatos()).toBe(antes);
  });

  it('recusa sem sessão, com CSRF inválido, origem divergente e corpo grande demais', async () => {
    const semSessao = await req('/contato', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
      body: new URLSearchParams(VALIDO).toString(),
    });
    expect(semSessao.status).toBe(403);
    expect(await semSessao.text()).toContain('Recarregue o formulário de contato');

    const v = await novoVisitante();
    const csrfRuim = await enviar(v, { csrf: 'errado' });
    expect(csrfRuim.status).toBe(403);

    const origemRuim = await enviar(v, {}, { origin: 'https://outro.exemplo.com' });
    expect(origemRuim.status).toBe(403);

    const antesNula = contarContatos();
    const nulaCsrfInvalido = await enviar(v, { csrf: 'errado' }, { origin: 'null' });
    expect(nulaCsrfInvalido.status).toBe(403);
    expect(contarContatos()).toBe(antesNula);

    // Navegador real com Referrer-Policy: no-referrer manda Origin: null no POST
    // do formulário. Isso não é origem divergente: com CSRF válido, aceita.
    const v2 = await novoVisitante();
    const origemNula = await enviar(v2, { email: 'origem.nula@exemplo.com' }, { origin: 'null' });
    expect(origemNula.status).toBe(303);

    const grande = await enviar(v, { mensagem: 'a'.repeat(40_000) });
    expect(grande.status).toBe(413);
  });

  it('limite por sessão responde 429 com orientação e preserva a mensagem', async () => {
    const v = await novoVisitante();
    for (let i = 0; i < 3; i++) {
      const res = await enviar(v, {
        envioId: crypto.randomUUID(),
        email: `limite${i}@exemplo.com`,
      });
      expect(res.status).toBe(303);
    }
    const quarta = await enviar(v, {
      envioId: crypto.randomUUID(),
      email: 'limite4@exemplo.com',
      mensagem: 'Mensagem que precisa continuar no formulário para tentar de novo.',
    });
    const html = await quarta.text();
    expect(quarta.status).toBe(429);
    expect(Number(quarta.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(html).toContain('Limite de mensagens atingido por agora.');
    expect(html).toContain('Mensagem que precisa continuar no formulário');
  });

  it('conta logada acessa o contato, envia e vê a confirmação sem cair no painel', async () => {
    const paginaLogin = await req('/entrar');
    const cookieLogin = (paginaLogin.headers.get('set-cookie') ?? '').split(';')[0] as string;
    const csrfLogin = /name="csrfLogin" value="([^"]+)"/.exec(await paginaLogin.text())?.[1] ?? '';
    const login = await req('/entrar', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: base,
        cookie: cookieLogin,
      },
      body: new URLSearchParams({
        email: 'conta@exemplo.com',
        senha: 'senha-muito-segura-1',
        csrfLogin,
      }).toString(),
    });
    expect(login.status).toBe(303);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] as string;
    const visitante = { cookie, csrf: '', envioId: '', html: '' };

    const raiz = await req('/', { visitante });
    expect(raiz.headers.get('location')).toBe('/painel');

    // Link de ajuda do detalhe: contato explícito não cai no painel.
    const ajuda = await req('/?contato=1', { visitante });
    expect(ajuda.status).toBe(200);
    expect(await ajuda.text()).toContain('id="form-contato"');

    const pagina = await req('/?assunto=correcoes', { visitante });
    expect(pagina.status).toBe(200);
    const html = await pagina.text();
    expect(html).toContain('<option value="correcoes" selected>');
    const formulario = html.slice(html.indexOf('id="form-contato"'));
    visitante.csrf = /name="csrf" value="([^"]+)"/.exec(formulario)?.[1] ?? '';
    visitante.envioId = /name="envioId" value="([^"]+)"/.exec(formulario)?.[1] ?? '';
    visitante.cookie = [
      visitante.cookie,
      ...pagina.headers.getSetCookie().map((c) => c.split(';')[0]),
    ]
      .filter(Boolean)
      .join('; ');

    const envio = await enviar(visitante, {
      email: 'logada@exemplo.com',
      assunto: 'correcoes',
    });
    expect(envio.status).toBe(303);
    const confirmacao = await req('/?msg=contato', { visitante });
    expect(confirmacao.status).toBe(200);
    expect(await confirmacao.text()).toContain('Sua mensagem foi recebida');
  });
  it('sessão anônima de análise sozinha não autoriza contato', async () => {
    const v = await novoVisitante();
    const csrfAnalise = /name="csrf" value="([^"]+)"/.exec(v.html)?.[1] ?? '';
    expect(csrfAnalise).not.toBe('');
    expect(csrfAnalise).not.toBe(v.csrf);
    const antes = contarContatos();
    const res = await req('/contato', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'null' },
      body: new URLSearchParams({
        csrf: csrfAnalise,
        envioId: crypto.randomUUID(),
        confirmacaoExtra: '',
        ...VALIDO,
        email: 'so.analise@exemplo.com',
      }).toString(),
      visitante: {
        ...v,
        cookie: v.cookie
          .split('; ')
          .filter((c) => c.startsWith('sid='))
          .join('; '),
      },
    });
    expect(res.status).toBe(403);
    expect(contarContatos()).toBe(antes);
  });

  it('cota de análise anônima esgotada não derruba o formulário de contato', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'contato-cota-'));
    const cfg2 = loadConfig({
      VALIDADOR_DADOS: dir2,
      VALIDADOR_COOKIE_INSEGURO: '1',
      VALIDADOR_LIMITE_ANONIMOS_HORA: '1',
      VALIDADOR_INTERVALO_CONTATO_SEGUNDOS: '0',
    });
    const db2 = openDb(join(dir2, 'cota.db'));
    const servidor2 = createApp({ db: db2, cfg: cfg2, policy: DEFAULT_POLICY });
    await new Promise<void>((ok) => servidor2.listen(0, '127.0.0.1', ok));
    const base2 = `http://127.0.0.1:${(servidor2.address() as AddressInfo).port}`;
    try {
      // Abrir a landing não consome a cota; a vaga única é ocupada por um
      // pedido admitido anterior (sessão anônima com auditoria nesta hora).
      await fetch(`${base2}/`);
      const anterior = Number(
        db2
          .prepare(
            "INSERT INTO usuarios (email, senha_hash, ativo, criado, anonimo) VALUES (?, 'x', 1, ?, 1)",
          )
          .run('anonimo-anterior@anonimo.invalid', new Date().toISOString()).lastInsertRowid,
      );
      db2
        .prepare(
          `INSERT INTO auditorias (id, user_id, url, origem, paginas, declaracao, status, versao, criada)
           VALUES (?, ?, 'https://exemplo.com/', 'https://exemplo.com', 1, 1, 'concluida', 1, ?)`,
        )
        .run(crypto.randomUUID(), anterior, new Date().toISOString());
      // Visitante seguinte: formulário de análise e de contato seguem na
      // página; o limite aparece só ao pedir a análise, com 429 honesto.
      const res = await fetch(`${base2}/`);
      const cookie = res.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      const html = await res.text();
      expect(html).toContain('id="form-nova-analise"');
      expect(html).not.toContain('Análises gratuitas estão indisponíveis');
      expect(html).not.toContain('disponível nesta página');
      expect(html).toContain('id="form-contato"');
      const csrfAnalise = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';
      const analise = await fetch(`${base2}/analisar`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'null',
          cookie,
        },
        body: new URLSearchParams({
          csrf: csrfAnalise,
          url: 'https://exemplo.com/',
          declaracao: '1',
        }).toString(),
        redirect: 'manual',
      });
      expect(analise.status).toBe(429);
      expect(Number(analise.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(await analise.text()).toContain('O limite de análises gratuitas foi atingido');
      const formulario = html.slice(html.indexOf('id="form-contato"'));
      const csrf = /name="csrf" value="([^"]+)"/.exec(formulario)?.[1] ?? '';
      const envioId = /name="envioId" value="([^"]+)"/.exec(formulario)?.[1] ?? '';
      expect(csrf).not.toBe('');
      const envio = await fetch(`${base2}/contato`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'null',
          cookie,
        },
        body: new URLSearchParams({
          csrf,
          envioId,
          confirmacaoExtra: '',
          ...VALIDO,
          email: 'cota.esgotada@exemplo.com',
        }).toString(),
        redirect: 'manual',
      });
      expect(envio.status).toBe(303);
      expect(listarContatos(db2).map((c) => c.email)).toEqual(['cota.esgotada@exemplo.com']);
    } finally {
      await new Promise<void>((ok) => servidor2.close(() => ok()));
      db2.close();
      rmSync(dir2, { recursive: true, force: true });
    }
  });

  it('admin CLI em processo real lista o contato gravado no mesmo banco', async () => {
    const bancoAdmin = openDb(join(dir, 'servidor.db'));
    registrarContato(bancoAdmin, {
      valores: { ...VALIDO, email: 'cli.processo@exemplo.com' },
      envioId: crypto.randomUUID(),
      chaveSessao: chaveSessaoContato('cli'),
      limites: { porSessaoHora: 3, globalHora: 30, intervaloSegundos: 0 },
    });
    bancoAdmin.close();
    const executar = promisify(execFile);
    const { stdout } = await executar(process.execPath, ['scripts/admin.ts', 'contatos', '5'], {
      cwd: join(import.meta.dirname, '..'),
      env: { ...process.env, VALIDADOR_DADOS: dir },
    });
    expect(stdout).toContain('Contatos pendentes:');
    expect(stdout).toContain('cli.processo@exemplo.com');
  });
});

describe('regras do contato', () => {
  it('configuração padrão segue os limites combinados', () => {
    const padrao = loadConfig({});
    expect(padrao.limiteContatoSessaoHora).toBe(3);
    expect(padrao.limiteContatoGlobalHora).toBe(30);
    expect(padrao.intervaloContatoSegundos).toBe(30);
  });

  it('valida tamanhos, assunto fechado e remove caracteres de controle', () => {
    const { valores, erros } = validarContato({
      nome: '  Ana\u0007 Maria  ',
      email: ' ANA@EXEMPLO.COM ',
      empresaSite: 'x'.repeat(201),
      assunto: 'inventado',
      mensagem: 'curta',
    });
    expect(valores.nome).toBe('Ana Maria');
    expect(valores.email).toBe('ana@exemplo.com');
    expect(erros.empresaSite).toBeDefined();
    expect(erros.assunto).toBeDefined();
    expect(erros.mensagem).toBeDefined();
    expect(textoSeguroTerminal('\u001b[31mvermelho\u001b[0m')).toBe('vermelho');
  });

  it('intervalo, limite global e duplicado são aplicados na gravação', () => {
    const banco = openDb(':memory:');
    const limites = { porSessaoHora: 3, globalHora: 2, intervaloSegundos: 30 };
    const agora = new Date('2026-12-27T22:30:00.000Z');
    const entrada = (envioId: string, sessao: string, quando: Date) => ({
      valores: { ...VALIDO },
      envioId,
      chaveSessao: chaveSessaoContato(sessao),
      limites,
      agora: quando,
    });
    const id1 = crypto.randomUUID();
    expect(registrarContato(banco, entrada(id1, 'a', agora)).ok).toBe(true);
    const duplicado = registrarContato(banco, entrada(id1, 'a', agora));
    expect(duplicado).toMatchObject({ ok: true, duplicado: true });
    const divergente = registrarContato(banco, {
      ...entrada(id1, 'a', agora),
      valores: { ...VALIDO, mensagem: 'Outra mensagem com o mesmo identificador de envio.' },
    });
    expect(divergente).toMatchObject({ ok: false, motivo: 'envio-divergente' });
    const outraSessao = registrarContato(banco, entrada(id1, 'outra', agora));
    expect(outraSessao).toMatchObject({ ok: false, motivo: 'envio-divergente' });
    expect(registrarContato(banco, entrada(crypto.randomUUID(), 'a', agora))).toMatchObject({
      ok: false,
      motivo: 'intervalo',
    });
    const depois = new Date(agora.getTime() + 31_000);
    expect(registrarContato(banco, entrada(crypto.randomUUID(), 'b', depois)).ok).toBe(true);
    expect(registrarContato(banco, entrada(crypto.randomUUID(), 'c', depois))).toMatchObject({
      ok: false,
      motivo: 'limite-global',
    });
    banco.close();
  });

  it('falha do banco não vira sucesso', () => {
    const banco = openDb(':memory:');
    banco.exec('DROP TABLE contatos');
    expect(() =>
      registrarContato(banco, {
        valores: { ...VALIDO },
        envioId: crypto.randomUUID(),
        chaveSessao: chaveSessaoContato('x'),
        limites: { porSessaoHora: 3, globalHora: 30, intervaloSegundos: 0 },
      }),
    ).toThrow();
    banco.close();
  });

  it('retenção apaga contato com mais de 90 dias e não apaga contato recente', async () => {
    const banco = openDb(':memory:');
    const agora = new Date('2026-12-27T22:30:00.000Z');
    const antigo = registrarContato(banco, {
      valores: { ...VALIDO, email: 'antigo@exemplo.com' },
      envioId: crypto.randomUUID(),
      chaveSessao: chaveSessaoContato('antiga'),
      limites: { porSessaoHora: 3, globalHora: 30, intervaloSegundos: 0 },
      agora: new Date(agora.getTime() - 91 * 86_400_000),
    });
    const recente = registrarContato(banco, {
      valores: { ...VALIDO, email: 'recente@exemplo.com' },
      envioId: crypto.randomUUID(),
      chaveSessao: chaveSessaoContato('recente'),
      limites: { porSessaoHora: 3, globalHora: 30, intervaloSegundos: 0 },
      agora,
    });
    expect(antigo.ok && recente.ok).toBe(true);
    expect(limparContatosAntigos(banco, agora)).toBe(1);
    expect(listarContatos(banco).map((c) => c.email)).toEqual(['recente@exemplo.com']);
    // A limpeza geral também aplica a retenção de contatos.
    await applyRetention(banco, cfg, new Date(agora.getTime() + 91 * 86_400_000));
    expect(listarContatos(banco)).toHaveLength(0);
    banco.close();
  });
});
