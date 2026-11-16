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
};

/** Arquivos com o marcador {{ORIGIN}} substituído pela origem do servidor (robots, sitemap). */
const TEMPLATED = new Set(['.xml', '.txt']);

export interface FixtureServer {
  /** URL base, terminando em "/". */
  readonly url: string;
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
export async function startFixtureServer(port = 0): Promise<FixtureServer> {
  const root = resolve(PAGES_DIR);
  const server: Server = createServer((req, res) => {
    void (async () => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' }).end();
        return;
      }
      const { pathname } = new URL(req.url ?? '/', 'http://fixture.local');
      const file = await resolveFile(root, pathname);
      if (!file) {
        res
          .writeHead(404, { 'content-type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="pt-BR"><title>Não encontrada</title><h1>404</h1></html>',
          );
        return;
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
    close: () =>
      new Promise<void>((done, fail) => {
        server.closeAllConnections();
        server.close((err) => (err ? fail(err) : done()));
      }),
  };
}
