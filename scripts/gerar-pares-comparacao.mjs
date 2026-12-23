// Gera as execuções reais (findings.json 0.4.0) usadas nos testes do comparador (M10.1).
// Uso: pnpm build && node scripts/gerar-pares-comparacao.mjs
// Requer Chromium do Playwright. Cada execução sobe um servidor estático em porta fixa
// (mesma origem entre as execuções) e serve ou a fixture original ou uma cópia em que a
// página idioma/sem-lang.html ganha lang="pt-BR" — a mesma URL com conteúdo corrigido.
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAudit, serializeAuditRun } from '../packages/core/dist/index.js';
import { imageAlternativeCheck, pageLanguageCheck } from '../packages/checks/dist/index.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGES = join(ROOT, 'fixtures', 'site', 'pages');
const SAIDA = join(ROOT, 'packages', 'core', 'test', 'data', 'comparacao');
const PORTA = 4187;
const ORIGEM = `http://127.0.0.1:${PORTA}`;

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/** Servidor estático mínimo, somente leitura, restrito à pasta raiz informada. */
async function servir(raiz) {
  const base = resolve(raiz);
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url ?? '/', ORIGEM);
    let arquivo = resolve(base, `.${decodeURIComponent(pathname)}`);
    if (!arquivo.startsWith(base + sep) && arquivo !== base) {
      res.writeHead(403).end();
      return;
    }
    if (pathname.endsWith('/')) arquivo = join(arquivo, 'index.html');
    try {
      const corpo = await readFile(arquivo);
      res.writeHead(200, { 'content-type': TIPOS[extname(arquivo)] ?? 'application/octet-stream' });
      res.end(corpo);
    } catch {
      res
        .writeHead(404, { 'content-type': 'text/html; charset=utf-8' })
        .end('<!doctype html><html lang="pt-BR"><title>Não encontrada</title><h1>404</h1></html>');
    }
  });
  await new Promise((ok) => server.listen(PORTA, '127.0.0.1', ok));
  return () => new Promise((ok) => server.close(ok));
}

const ORDEM_A = [
  'idioma/sem-lang.html',
  'idioma/lang-ingles.html',
  'prontidao/continua.html',
  'm1/imagens-sem-alt.html',
  'nao-existe.html',
];
const ORDEM_B = [
  'm1/imagens-sem-alt.html',
  'idioma/lang-ingles.html',
  'idioma/sem-lang.html',
  'prontidao/continua.html',
  'nao-existe.html',
];
const AMOSTRA_SEM_DEFEITO = ['idioma/lang-ingles.html', 'prontidao/continua.html'];

/** Execuções na ordem cronológica em que são geradas (createdAt cresce). */
const EXECUCOES = [
  { arquivo: 'idioma-defeito-a.json', raiz: 'original', urls: ORDEM_A },
  { arquivo: 'idioma-corrigido-b.json', raiz: 'corrigida', urls: ORDEM_A },
  { arquivo: 'idioma-defeito-c.json', raiz: 'original', urls: ORDEM_A },
  { arquivo: 'idioma-defeito-d.json', raiz: 'original', urls: ORDEM_B },
  { arquivo: 'idioma-corrigido-e.json', raiz: 'corrigida', urls: ORDEM_B },
  {
    arquivo: 'idioma-defeito-f-amostra-reduzida.json',
    raiz: 'original',
    urls: AMOSTRA_SEM_DEFEITO,
  },
];

async function main() {
  const tmp = await mkdtemp(join(tmpdir(), 'crivo-m101-'));
  try {
    const corrigida = join(tmp, 'corrigida');
    await cp(PAGES, corrigida, { recursive: true });
    const semLang = join(corrigida, 'idioma', 'sem-lang.html');
    const original = await readFile(semLang, 'utf8');
    if (!original.includes('<html>'))
      throw new Error('fixture sem-lang.html mudou: revisar gerador');
    await writeFile(semLang, original.replace('<html>', '<html lang="pt-BR">'));

    const raizes = { original: PAGES, corrigida };
    await mkdir(SAIDA, { recursive: true });
    for (const exec of EXECUCOES) {
      const parar = await servir(raizes[exec.raiz]);
      try {
        const run = await runAudit({
          urls: exec.urls.map((p) => `${ORIGEM}/${p}`),
          checks: [pageLanguageCheck, imageAlternativeCheck],
          limits: { maxPages: exec.urls.length },
        });
        await writeFile(join(SAIDA, exec.arquivo), serializeAuditRun(run));
        const nao = run.executionPlan.units.filter((u) => !u.executed).length;
        console.log(
          `${exec.arquivo}: ${run.results.length} resultados, ${nao} não executadas, ${run.createdAt}`,
        );
      } finally {
        await parar();
      }
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

await main();
