// Piloto controlado da comparação (M10.4): reauditoria antes/depois sobre a fixture do próprio
// repositório, com a CLI real (auditar, comparar) e o relatório (apps/report).
// Uso: pnpm build && node scripts/piloto-comparacao.mjs --saida <pasta-nova>
//
// Só usa fixtures/site/pages, servida em 127.0.0.1 numa porta fixa para que as duas execuções
// tenham a mesma origem. A versão “antes” é a fixture como está (idioma/sem-lang.html sem lang);
// a “depois” é uma cópia temporária em que essa página ganha lang="pt-BR". Uma URL leva um
// parâmetro de query sintético (dado de teste, sem relação com pessoa ou serviço real) para
// exercitar a redação do comparison.json. A pasta de saída não pode existir.
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGES = join(ROOT, 'fixtures', 'site', 'pages');
const CLI = join(ROOT, 'packages', 'cli', 'dist', 'index.js');
const RELATORIO = join(ROOT, 'apps', 'report', 'scripts', 'comparar.ts');
const PORTA = 4188;
const ORIGEM = `http://127.0.0.1:${PORTA}`;
const TOKEN_SINTETICO = 'PILOTO-SINTETICO-0000000000000001';

const URLS = [
  `${ORIGEM}/idioma/sem-lang.html?token=${TOKEN_SINTETICO}&etapa=2#secao-piloto`,
  `${ORIGEM}/idioma/lang-ingles.html`,
  `${ORIGEM}/m1/imagens-sem-alt.html`,
  `${ORIGEM}/prontidao/continua.html`,
  `${ORIGEM}/nao-existe.html`,
];

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/** Servidor estático somente leitura, restrito à raiz informada. */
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
  await new Promise((ok, falha) => {
    server.once('error', falha);
    server.listen(PORTA, '127.0.0.1', ok);
  });
  return () => new Promise((ok) => server.close(ok));
}

/*
 * Execução assíncrona: o servidor da fixture roda neste mesmo processo e precisa atender o
 * navegador enquanto a CLI audita. Com execução síncrona, o Chromium ficaria sem resposta.
 */
function executar(comando, argumentos, rotulo) {
  return new Promise((ok, falha) => {
    execFile(
      process.execPath,
      [comando, ...argumentos],
      { encoding: 'utf8', timeout: 900_000, maxBuffer: 64 * 1024 * 1024 },
      (erro, stdout, stderr) => {
        const codigo = erro && typeof erro.code === 'number' ? erro.code : erro ? 1 : 0;
        process.stdout.write(`[${rotulo}] código ${codigo}\n${stdout}`);
        if (stderr) process.stderr.write(stderr);
        if (erro && codigo !== 0) falha(new Error(`${rotulo} terminou com código ${codigo}`));
        else if (erro) falha(erro);
        else ok();
      },
    );
  });
}

async function main() {
  const { values } = parseArgs({ options: { saida: { type: 'string' } } });
  if (!values.saida) throw new Error('Informe --saida <pasta-nova>.');
  const saida = resolve(values.saida);
  if (
    await access(saida).then(
      () => true,
      () => false,
    )
  ) {
    throw new Error(`A pasta de saída já existe: ${saida}`);
  }
  await access(CLI).catch(() => {
    throw new Error('Compile antes com pnpm build (packages/cli/dist ausente).');
  });

  const tmp = await mkdtemp(join(tmpdir(), 'crivo-piloto-'));
  try {
    const corrigida = join(tmp, 'corrigida');
    await cp(PAGES, corrigida, { recursive: true });
    const semLang = join(corrigida, 'idioma', 'sem-lang.html');
    const original = await readFile(semLang, 'utf8');
    if (!original.includes('<html>'))
      throw new Error('fixture sem-lang.html mudou: revisar o piloto');
    await writeFile(semLang, original.replace('<html>', '<html lang="pt-BR">'));

    const execucoes = [
      { rotulo: 'antes', raiz: PAGES },
      { rotulo: 'depois', raiz: corrigida },
    ];
    for (const { rotulo, raiz } of execucoes) {
      const parar = await servir(raiz);
      try {
        await executar(
          CLI,
          ['auditar', ...URLS, '--saida', join(saida, rotulo)],
          `auditar ${rotulo}`,
        );
      } finally {
        await parar();
      }
    }

    const comparacaoDir = join(saida, 'comparacao');
    await executar(
      CLI,
      [
        'comparar',
        '--base',
        join(saida, 'antes', 'findings.json'),
        '--atual',
        join(saida, 'depois', 'findings.json'),
        '--saida',
        comparacaoDir,
      ],
      'comparar',
    );
    await executar(
      RELATORIO,
      [
        '--comparacao',
        join(comparacaoDir, 'comparison.json'),
        '--base',
        join(saida, 'antes', 'findings.json'),
        '--atual',
        join(saida, 'depois', 'findings.json'),
        '--saida',
        join(saida, 'relatorio'),
      ],
      'relatorio',
    );
    process.stdout.write(
      `Piloto concluído em ${pathToFileURL(saida).pathname}. Verifique antes de compartilhar.\n`,
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

await main();
