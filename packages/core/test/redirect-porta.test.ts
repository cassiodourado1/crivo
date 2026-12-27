import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runAudit, type AssertionCheck } from '@validador/core';
import { assertionMeta } from './helpers.js';

const sonda: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-redirect-porta' },
  states: ['loaded'],
  async run() {
    return { status: 'passed', reason: 'medido', evidence: [] };
  },
};

let server: Server;
let base: string;
let posts: string[] = [];

beforeEach(async () => {
  posts = [];
  server = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'POST') posts.push(path ?? '');
    const html = (body: string, status = 200) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html lang="pt-BR"><title>Teste</title><main>${body}</main></html>`);
    };
    if (path === '/refresh404')
      return html('<meta http-equiv="refresh" content="0; url=/final404"><p>indo</p>');
    if (path === '/final404') return html('<h1>Não encontrado</h1><p>erro</p>', 404);
    if (path === '/iframe-post')
      return html(
        `<h1>Página</h1><p>conteúdo real da página auditada</p><iframe srcdoc="<form method='post' action='${base}/registro-iframe'><script>document.forms[0].submit()</script>"></iframe>`,
      );
    if (path === '/post-outro')
      return html(
        `<h1>Página</h1><p>conteúdo</p><form method="post" action="/outro-caminho"></form><script>document.forms[0].submit()</script>`,
      );
    if (path === '/self-post') {
      if (req.method === 'POST') return html('<h1>Programação</h1><p>conteúdo final real</p>');
      return html(
        '<h1>Entrando</h1><form method="post" action="/self-post"></form><script>document.forms[0].submit()</script>',
      );
    }
    return html('<h1>Ok</h1><p>conteúdo</p>');
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
});

describe('redirect/meta refresh e POST restrito', () => {
  it('meta refresh para página final 404 não é auditado como 200', async () => {
    const run = await runAudit({ urls: [`${base}/refresh404`], checks: [sonda] });
    expect(run.sampledPages[0]?.loads.map((l) => l.httpStatus)).toEqual([404, 404]);
    expect(run.results.every((r) => r.status === 'not-verified')).toBe(true);
  }, 60_000);

  it('POST em iframe e POST para outro caminho não chegam ao servidor', async () => {
    await runAudit({ urls: [`${base}/iframe-post`], checks: [sonda] });
    await runAudit({ urls: [`${base}/post-outro`], checks: [sonda] });
    expect(posts).toEqual([]);
  }, 60_000);

  it('auto-post do quadro principal para a própria URL conclui', async () => {
    const run = await runAudit({ urls: [`${base}/self-post`], checks: [sonda] });
    expect(posts.length).toBeGreaterThan(0);
    expect(posts.every((p) => p === '/self-post')).toBe(true);
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
  }, 60_000);
});
