import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAudit } from '@validador/core';
import { createEducacaoChecks, downloadLimited, readPdfSignals } from '@validador/packs';

const marcado = readFileSync(
  new URL('../../../fixtures/site/pages/m6/edital-marcado.pdf', import.meta.url),
);
const MB = 1024 * 1024;

/** PDF mínimo com um fluxo FlateDecode que expande para `size` bytes (compressão expansiva). */
function bomb(size: number): Buffer {
  const data = deflateSync(Buffer.alloc(size, 0x20));
  return Buffer.concat([
    Buffer.from(
      `%PDF-1.4\n1 0 obj\n<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n`,
      'latin1',
    ),
    data,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
}

let site: Server;
let externo: Server;
let base: string;
let externoBase: string;
const hits = new Map<string, number>();
let externoHits = 0;
const written = new Map<string, number>();

beforeAll(async () => {
  externo = createServer((_req, res) => {
    externoHits += 1;
    res.end('externo');
  });
  await new Promise<void>((ok) => externo.listen(0, '127.0.0.1', ok));
  externoBase = `http://127.0.0.1:${(externo.address() as AddressInfo).port}`;
  site = createServer((req, res) => {
    const path = req.url ?? '/';
    hits.set(path, (hits.get(path) ?? 0) + 1);
    const html = (body: string) =>
      res
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(
          `<!doctype html><html lang="pt-BR"><head><title>t</title></head><body><main><h1>t</h1>${body}</main></body></html>`,
        );
    if (path === '/pequeno.pdf') {
      // Sem Content-Length (transferência em partes).
      res.writeHead(200, { 'content-type': 'application/pdf' });
      res.write(marcado.subarray(0, 1000));
      res.end(marcado.subarray(1000));
      return;
    }
    if (path === '/grande-sem-tamanho.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf' });
      const chunk = Buffer.alloc(64 * 1024, 0x41);
      let sent = 0;
      const pump = () => {
        while (sent < 50 * MB) {
          sent += chunk.length;
          written.set(path, sent);
          if (!res.write(chunk)) {
            res.once('drain', pump);
            return;
          }
        }
        res.end();
      };
      res.on('close', () => written.set(path, sent));
      pump();
      return;
    }
    if (path === '/grande-declarado.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': String(50 * MB) });
      res.write(Buffer.alloc(1024, 0x41));
      written.set(path, 1024);
      return; // nunca termina: o cliente deve recusar pelo cabeçalho
    }
    if (path === '/redir-externo.pdf') {
      res.writeHead(302, { location: `${externoBase}/x.pdf` }).end();
      return;
    }
    if (path === '/redir-interno.pdf') {
      res.writeHead(302, { location: '/pequeno.pdf' }).end();
      return;
    }
    if (path === '/a.html' || path === '/b.html') return html('<a href="/pequeno.pdf">Edital</a>');
    if (path === '/varios.html')
      return html(
        '<a href="/pequeno.pdf">1</a><a href="/redir-interno.pdf">2</a><a href="/outro.pdf">3</a>',
      );
    if (path === '/outro.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf' }).end(marcado);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((ok) => site.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});

afterAll(async () => {
  site.closeAllConnections();
  await new Promise<void>((ok) => site.close(() => ok()));
  await new Promise<void>((ok) => externo.close(() => ok()));
});

const opts = () => ({ origin: base, maxBytes: 1 * MB, timeoutMs: 10_000, maxRedirects: 3 });

describe('download limitado de PDF', () => {
  it('resposta sem Content-Length dentro do limite é lida', async () => {
    const r = await downloadLimited(`${base}/pequeno.pdf`, opts());
    expect(r.ok).toBe(true);
    expect(r.ok && r.body.equals(marcado)).toBe(true);
  });

  it('sem Content-Length e acima do limite: interrompe durante a transferência', async () => {
    const r = await downloadLimited(`${base}/grande-sem-tamanho.pdf`, opts());
    expect(r).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/acima do limite.*interrompida/),
    });
    await new Promise((ok) => setTimeout(ok, 200));
    // O servidor não chegou a enviar os 50 MB: a conexão foi cortada logo após o limite.
    expect(written.get('/grande-sem-tamanho.pdf')).toBeLessThan(10 * MB);
  });

  it('Content-Length declarado acima do limite: recusa sem ler o corpo', async () => {
    const r = await downloadLimited(`${base}/grande-declarado.pdf`, opts());
    expect(r).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/declarados, acima do limite \(corpo não lido\)/),
    });
  });

  it('redirecionamento externo é recusado antes de requisitar o destino', async () => {
    const before = externoHits;
    const r = await downloadLimited(`${base}/redir-externo.pdf`, opts());
    expect(r).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/fora da origem.*destino não requisitado/),
    });
    expect(externoHits).toBe(before);
  });

  it('redirecionamento na mesma origem é seguido; URL de outra origem nunca é requisitada', async () => {
    const r = await downloadLimited(`${base}/redir-interno.pdf`, opts());
    expect(r).toMatchObject({ ok: true, redirects: 1 });
    const before = externoHits;
    expect(await downloadLimited(`${externoBase}/x.pdf`, opts())).toMatchObject({
      ok: false,
      requested: false,
    });
    expect(externoHits).toBe(before);
  });

  it('compressão expansiva: a descompressão para no limite imposto pelo zlib', () => {
    const start = Date.now();
    const s = readPdfSignals(bomb(100 * MB));
    expect(s.valid).toBe(true);
    expect(s.limitReached).toMatch(/expande além de/);
    expect(Date.now() - start).toBeLessThan(5_000);
    const small = readPdfSignals(bomb(1024), {
      maxStreamBytes: 512,
      maxTotalBytes: 10_000,
      maxStreams: 10,
      maxMs: 1000,
    });
    expect(small.limitReached).toMatch(/expande além de 512 bytes/);
  });
});

describe('orçamento e deduplicação na regra edu-documento-pdf', () => {
  it('o mesmo PDF em duas páginas é baixado uma vez; as duas unidades registram a ocorrência', async () => {
    hits.delete('/pequeno.pdf');
    const run = await runAudit({
      urls: [`${base}/a.html`, `${base}/b.html`],
      checks: createEducacaoChecks({ inspecionarPdf: true }).filter(
        (c) => c.meta.id === 'edu-documento-pdf',
      ),
    });
    expect(hits.get('/pequeno.pdf')).toBe(1);
    const units = run.results.filter((r) => r.checkId === 'edu-documento-pdf');
    expect(units).toHaveLength(2);
    for (const u of units) {
      expect(u.status).toBe('needs-review');
      expect(u.occurrences).toHaveLength(1);
    }
  });

  it('acima do orçamento por execução, os PDFs restantes não são baixados e o motivo é explícito', async () => {
    hits.delete('/outro.pdf');
    const run = await runAudit({
      urls: [`${base}/varios.html`],
      checks: createEducacaoChecks({
        inspecionarPdf: true,
        pdfLimits: { maxPorExecucao: 2 },
      }).filter((c) => c.meta.id === 'edu-documento-pdf'),
    });
    const u = run.results.find((r) => r.checkId === 'edu-documento-pdf')!;
    expect(u.occurrences).toHaveLength(2);
    expect(u.reason).toMatch(
      /1 não baixado\(s\): orçamento de 2 PDFs únicos por execução esgotado/,
    );
    expect(hits.get('/outro.pdf') ?? 0).toBe(0);
  });
});
