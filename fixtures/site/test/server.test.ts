import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';

let server: FixtureServer;

/** Requisição crua, sem normalização de caminho pelo cliente. */
function raw(method: string, path: string): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(server.url);
  return new Promise((done, fail) => {
    const req = request({ hostname, port, path, method }, (res) => {
      let body = '';
      res.on('data', (c: Buffer) => (body += c.toString()));
      res.on('end', () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', fail);
    req.end();
  });
}

beforeAll(async () => {
  server = await startFixtureServer();
});
afterAll(async () => {
  await server.close();
});

describe('servidor estático do fixture', () => {
  it('serve a home em porta livre local', async () => {
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    const res = await raw('GET', '/');
    expect(res.status).toBe(200);
    expect(res.body).toContain('<html lang="pt-BR">');
  });

  it('não sai da pasta de páginas', async () => {
    for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json']) {
      expect((await raw('GET', path)).status, path).toBe(404);
    }
  });

  it('aceita somente GET e HEAD', async () => {
    expect((await raw('POST', '/')).status).toBe(405);
    expect((await raw('HEAD', '/')).status).toBe(200);
  });
});
