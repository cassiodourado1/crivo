// Validação local do fluxo completo do servidor (M7), sem deploy público:
// login -> auditoria (com opções) -> relatório -> link -> acesso anônimo -> revogação.
// Sobe a fixture na porta 80 do loopback (porta permitida pela política de SSRF) e o servidor
// com VALIDADOR_PERMITIR_REDE_PRIVADA=1, configuração exclusiva de teste local. Nada sai da
// máquina: o alvo é a fixture em 127.0.0.1.
//
// Uso: node apps/servidor/scripts/validar-fluxo.ts   (após pnpm build)
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseFindingsJson } from '@validador/core';
import { startFixtureServer } from '@validador/fixture-site';

const ROOT = resolve(import.meta.dirname, '..');
const PORTA = Number(process.env.VALIDADOR_PORTA ?? '18080');
const BASE = `http://127.0.0.1:${PORTA}`;
const dados = mkdtempSync(join(tmpdir(), 'fluxo-servidor-'));
const env = {
  ...process.env,
  VALIDADOR_DADOS: dados,
  VALIDADOR_PORTA: String(PORTA),
  VALIDADOR_COOKIE_INSEGURO: '1',
  VALIDADOR_PERMITIR_REDE_PRIVADA: '1',
  VALIDADOR_MAX_PAGINAS: '1',
};
const EMAIL = 'fluxo@exemplo.invalid';
const SENHA = `senha-local-${Math.random().toString(36).slice(2)}`;

const passos: string[] = [];
function ok(cond: unknown, passo: string): void {
  if (!cond) throw new Error(`FALHOU: ${passo}`);
  passos.push(passo);
  console.log(`ok - ${passo}`);
}

const fixture = await startFixtureServer(80);
const alvo = `${fixture.url}m6/documentos.html`;
const admin = spawnSync(process.execPath, ['scripts/admin.ts', 'criar-usuario', EMAIL], {
  cwd: ROOT,
  env: { ...env, VALIDADOR_SENHA: SENHA },
  encoding: 'utf8',
});
ok(admin.status === 0, 'usuário criado pelo administrador (sem cadastro público)');

const srv = spawn(process.execPath, ['scripts/servidor.ts'], { cwd: ROOT, env, stdio: 'ignore' });

let cookie = '';
async function req(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (cookie) headers.set('cookie', cookie);
  return fetch(`${BASE}${path}`, { ...init, headers, redirect: 'manual' });
}
async function post(path: string, fields: Record<string, string>): Promise<Response> {
  return req(path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: BASE },
    body: new URLSearchParams(fields).toString(),
  });
}
const csrfDe = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';

try {
  for (let i = 0; i < 50; i += 1) {
    try {
      await fetch(`${BASE}/`);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  ok((await req('/painel')).status === 303, 'sem sessão, o painel redireciona ao login');

  const entrar = await post('/entrar', { email: EMAIL, senha: SENHA });
  cookie = (entrar.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  ok(entrar.status === 303 && cookie.startsWith('sid='), 'login com sessão HttpOnly');

  const painel = await (await req('/painel')).text();
  const csrf = csrfDe(painel);
  ok(csrf.length > 10, 'painel com token CSRF');

  const pedido = await post('/auditorias', {
    url: alvo,
    csrf,
    declaracao: '1',
    pacoteEducacao: '1',
    inspecionarPdf: '1',
    desempenho: '1',
  });
  ok(
    pedido.headers.get('location') === '/painel?msg=solicitada',
    'auditoria solicitada com opções',
  );

  let id = '';
  const inicio = Date.now();
  while (Date.now() - inicio < 10 * 60_000) {
    const html = await (await req('/painel')).text();
    id = /\/auditorias\/([0-9a-f-]{36})\/relatorio\//.exec(html)?.[1] ?? '';
    if (id || /Falhou/.test(html)) break;
    await new Promise((r) => setTimeout(r, 2_000));
  }
  ok(id, `auditoria concluída em ${Math.round((Date.now() - inicio) / 1000)} s`);

  const detalhe = await (await req(`/auditorias/${id}`)).text();
  ok(/Opções: pacote educacional, inspeção de PDF, desempenho/.test(detalhe), 'opções no detalhe');

  const rel = await req(`/auditorias/${id}/relatorio/`);
  const relHtml = await rel.text();
  ok(
    rel.status === 200 &&
      /script-src 'none'|default-src 'none'/.test(rel.headers.get('content-security-policy') ?? ''),
    'relatório privado com CSP',
  );
  ok(relHtml.includes('id="desempenho"'), 'relatório com a seção separada de desempenho');
  const run = parseFindingsJson(
    readFileSync(join(dados, 'auditorias', id, 'findings.json'), 'utf8'),
  );
  const pdfUnit = run.results.find((u) => u.checkId === 'edu-documento-pdf');
  ok(
    pdfUnit && pdfUnit.status !== 'not-verified' && pdfUnit.occurrences.length > 0,
    `PDFs inspecionados pelo proxy (${pdfUnit?.occurrences.length ?? 0} ocorrência(s), ${pdfUnit?.status})`,
  );
  const pdf = await req(`/auditorias/${id}/relatorio/relatorio-executivo.pdf`);
  const pdfBuf = Buffer.from(await pdf.arrayBuffer());
  ok(pdf.status === 200 && pdfBuf.subarray(0, 5).toString() === '%PDF-', 'PDF executivo');
  const pdfTecnico = await req(`/auditorias/${id}/relatorio/relatorio-tecnico.pdf`);
  const tecnicoBuf = Buffer.from(await pdfTecnico.arrayBuffer());
  ok(
    pdfTecnico.status === 200 &&
      tecnicoBuf.subarray(0, 5).toString() === '%PDF-' &&
      tecnicoBuf.length > pdfBuf.length,
    'PDF técnico (achados completos) acessível pela rota da auditoria',
  );

  const share = await post(`/auditorias/${id}/compartilhar`, { csrf, dias: '7' });
  const link = /<code>(\/r\/[^<]+)<\/code>/.exec(await share.text())?.[1] ?? '';
  ok(link.startsWith('/r/'), 'link de compartilhamento exibido uma vez');

  const antes = fixture.requests.length;
  const salvo = cookie;
  cookie = '';
  const anonimo = await req(link);
  ok(anonimo.status === 200, 'link abre o relatório sem conta');
  ok(fixture.requests.length === antes, 'abrir o link não dispara auditoria');
  cookie = salvo;

  const det2 = await (await req(`/auditorias/${id}`)).text();
  const shareId = /\/compartilhamentos\/([0-9a-f-]{36})\/revogar/.exec(det2)?.[1] ?? '';
  const revog = await post(`/compartilhamentos/${shareId}/revogar`, { csrf });
  ok(revog.headers.get('location') === '/painel?msg=revogado', 'link revogado');
  cookie = '';
  ok((await req(link)).status === 404, 'link revogado não abre mais');
  console.log(`\n${passos.length} passos ok. Dados temporários removidos.`);
} finally {
  srv.kill('SIGTERM');
  await fixture.close();
  rmSync(dados, { recursive: true, force: true });
}
