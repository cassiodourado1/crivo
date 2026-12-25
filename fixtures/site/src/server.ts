import { readFile, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Pasta com as páginas do fixture (válida a partir de src/ e de dist/). */
export const PAGES_DIR = fileURLToPath(new URL('../pages/', import.meta.url));

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.pdf': 'application/pdf',
  '.vtt': 'text/vtt; charset=utf-8',
};

/** Tom senoidal WAV (8 kHz, 8 bits, mono), gerado sob demanda: sem binário no repositório. */
export function toneWav(seconds: number): Buffer {
  const rate = 8000;
  const n = rate * seconds;
  const buf = Buffer.alloc(44 + n);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i += 1) {
    buf[44 + i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * 440 * i) / rate));
  }
  return buf;
}

/** Arquivos com o marcador {{ORIGIN}} substituído pela origem do servidor (robots, sitemap). */
const TEMPLATED = new Set(['.xml', '.txt']);

export interface ReceivedRequest {
  method: string;
  path: string;
}

export interface FixtureServer {
  /** URL base, terminando em "/". */
  readonly url: string;
  /** Requisições efetivamente recebidas pelo servidor, na ordem de chegada. */
  readonly requests: readonly ReceivedRequest[];
  close(): Promise<void>;
}

async function resolveFile(root: string, pathname: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const candidate = resolve(root, `.${normalize(`/${decoded}`)}`);
  if (candidate !== root && !candidate.startsWith(root.endsWith(sep) ? root : root + sep)) {
    return null;
  }
  try {
    const info = await stat(candidate);
    if (info.isDirectory()) return resolveFile(root, join(decoded, 'index.html'));
    return info.isFile() ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Sobe um servidor estático somente leitura em 127.0.0.1. Porta 0 = porta livre
 * escolhida pelo sistema.
 */
export interface FixtureServerOptions {
  /** Atraso artificial antes de responder páginas HTML (simula latência de site real). */
  htmlLatencyMs?: number;
  /** Atraso artificial em scripts, CSS e imagens (simula terceiros e CDN lentos). */
  assetLatencyMs?: number;
  /**
   * Atraso artificial em qualquer resposta de /navegacao/lento/ (documentos de quadros, que não
   * entram no cache de recursos): simula conteúdo de terceiros que segura o evento load.
   */
  caminhoLentoMs?: number;
}

export async function startFixtureServer(
  port = 0,
  options: FixtureServerOptions = {},
): Promise<FixtureServer> {
  const root = resolve(PAGES_DIR);
  const requests: ReceivedRequest[] = [];
  const server: Server = createServer((req, res) => {
    requests.push({ method: req.method ?? '', path: req.url ?? '' });
    void (async () => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' }).end();
        return;
      }
      const { pathname } = new URL(req.url ?? '/', 'http://fixture.local');
      if (options.caminhoLentoMs && pathname.startsWith('/navegacao/lento/')) {
        await new Promise((done) => setTimeout(done, options.caminhoLentoMs));
      }
      if (pathname === '/midia/tom.wav') {
        res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : toneWav(8));
        return;
      }
      const file = await resolveFile(root, pathname);
      if (!file) {
        res
          .writeHead(404, { 'content-type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="pt-BR"><title>Não encontrada</title><h1>404</h1></html>',
          );
        return;
      }
      if (options.htmlLatencyMs && extname(file) === '.html') {
        await new Promise((done) => setTimeout(done, options.htmlLatencyMs));
      }
      if (
        options.assetLatencyMs &&
        ['.js', '.css', '.png', '.jpg', '.svg', '.woff2'].includes(extname(file))
      ) {
        await new Promise((done) => setTimeout(done, options.assetLatencyMs));
      }
      let body: Buffer | string = await readFile(file);
      if (TEMPLATED.has(extname(file))) {
        const host = req.headers.host ?? '127.0.0.1';
        body = body.toString('utf8').replaceAll('{{ORIGIN}}', `http://${host}`);
      }
      res.writeHead(200, {
        'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', done);
  });
  const { port: actual } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${actual}/`,
    requests,
    close: () =>
      new Promise<void>((done, fail) => {
        server.closeAllConnections();
        server.close((err) => (err ? fail(err) : done()));
      }),
  };
}
