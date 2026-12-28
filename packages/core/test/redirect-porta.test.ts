import { createServer, type Server, type ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  autoPostOriginAllowed,
  otherPortNavigationAllowed,
  sameHostDowngradeBlocked,
  runAudit,
  type AssertionCheck,
} from '@validador/core';
import { assertionMeta } from './helpers.js';

const sonda: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-redirect-porta' },
  states: ['loaded'],
  async run() {
    // Dá tempo de uma tentativa tardia de auto-post acontecer (e ser barrada)
    // antes de a página fechar.
    await new Promise((ok) => setTimeout(ok, 300));
    return { status: 'passed', reason: 'medido', evidence: [] };
  },
};

let server: Server;
let otherServer: Server;
let thirdServer: Server;
let base: string;
let otherBase: string;
let thirdBase: string;
let posts: string[] = [];
let otherPosts: string[] = [];
let otherHits: string[] = [];
let thirdHits: string[] = [];
let wsHits: string[] = [];
let imgCookies: string[] = [];
let voltaHits = 0;
let temaHits = 0;
let fonteHits: string[] = [];
let logoHits: string[] = [];
let independenteHits: string[] = [];
let menuHits: string[] = [];

// WAV curto gerado no teste: o servidor ignora Range e não manda
// content-length, como o fixture de mídia, para exercitar a entrega da
// guarda ao elemento <audio>/<video>.
const toneWav = (seconds: number): Buffer => {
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
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i += 1) {
    buf[44 + i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * 440 * i) / rate));
  }
  return buf;
};

const listen = async (srv: Server): Promise<string> => {
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  return `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
};

beforeEach(async () => {
  posts = [];
  otherPosts = [];
  otherHits = [];
  thirdHits = [];
  wsHits = [];
  imgCookies = [];
  voltaHits = 0;
  temaHits = 0;
  fonteHits = [];
  logoHits = [];
  independenteHits = [];
  menuHits = [];
  const html = (res: ServerResponse, body: string, status = 200) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="pt-BR"><title>Teste</title><main>${body}</main></html>`);
  };
  // Servidor da outra porta (o destino do meta refresh, ex.: IntraWeb em :8888).
  otherServer = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0] ?? '';
    otherHits.push(`${req.method} ${path}`);
    if (req.method === 'POST') otherPosts.push(path);
    if (path === '/px.png') {
      res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from([0x89]));
      return;
    }
    if (path === '/tom.wav') {
      res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : toneWav(8));
      return;
    }
    if (path === '/outra') {
      return html(res, '<h1>Outra</h1><p>conteúdo final real</p>');
    }
    if (path === '/entrada') {
      res.writeHead(302, { location: '/programacao' }).end();
      return;
    }
    if (path === '/programacao') {
      if (req.method === 'POST') {
        return html(
          res,
          `<h1>Programação</h1><p>conteúdo final real</p><img src="/px.png" alt="">` +
            `<img src="${thirdBase}/px.png" alt="">` +
            `<script>setTimeout(() => { if (location.pathname === '/programacao') location.assign('/outra'); }, 400)</script>`,
        );
      }
      return html(
        res,
        '<h1>Entrando</h1><form method="post" action="/programacao">' +
          '<input type="hidden" name="sessao" value="1"></form>' +
          '<script>document.forms[0].submit()</script>',
      );
    }
    if (path === '/post307') {
      if (req.method === 'POST') {
        // 307 reenviaria o corpo para outro caminho se o navegador seguisse
        // o redirect sem passar pela guarda.
        res.writeHead(307, { location: '/destino307' }).end();
        return;
      }
      return html(
        res,
        '<h1>Entrando</h1><form method="post" action="/post307">' +
          '<input type="hidden" name="sessao" value="1"></form>' +
          '<script>document.forms[0].submit()</script>',
      );
    }
    if (path === '/duplo') {
      // GET se posta (aceito, um por cadeia); a resposta tenta se postar de
      // novo na mesma cadeia (barrado, não chega ao servidor).
      return html(
        res,
        '<h1>Entrando</h1><form method="post" action="/duplo">' +
          '<input type="hidden" name="sessao" value="1"></form>' +
          '<script>document.forms[0].submit()</script>',
      );
    }
    return html(res, '<h1>Outra porta</h1><p>conteúdo</p>');
  });
  otherServer.on('upgrade', (req) => {
    wsHits.push(req.url ?? '');
  });
  otherBase = await listen(otherServer);
  thirdServer = createServer((req, res) => {
    thirdHits.push(`${req.method} ${(req.url ?? '').split('?')[0]}`);
    if ((req.url ?? '').startsWith('/iframe-stream')) {
      res
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(
          '<!doctype html><html lang="pt-BR"><title>Iframe</title><body>' +
            '<script>new EventSource("/stream-redir-outra")</script></body></html>',
        );
      return;
    }
    if ((req.url ?? '').startsWith('/stream-redir-outra')) {
      res.writeHead(302, { location: `${otherBase}/tom.wav` }).end();
      return;
    }
    if ((req.url ?? '').startsWith('/redir-acao')) {
      res.writeHead(302, { location: '/dados-acao', 'access-control-allow-origin': '*' }).end();
      return;
    }
    if ((req.url ?? '').startsWith('/dados-acao')) {
      res
        .writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' })
        .end('final-acao');
      return;
    }
    if ((req.url ?? '').startsWith('/set-cookie-acao')) {
      res
        .writeHead(200, {
          'content-type': 'text/plain',
          'access-control-allow-origin': '*',
          'set-cookie': 'sessao=cross; Path=/',
        })
        .end('criou');
      return;
    }
    if ((req.url ?? '').startsWith('/eco-cookie-acao')) {
      res
        .writeHead(200, {
          'content-type': 'text/plain',
          'access-control-allow-origin': req.headers.origin ?? '*',
          'access-control-allow-credentials': 'true',
        })
        .end(req.headers.cookie || 'sem');
      return;
    }
    if ((req.url ?? '').startsWith('/dados-metadado')) {
      res
        .writeHead(200, {
          'content-type': 'text/plain',
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'x-exposto',
          'x-metadado': 'segredo',
          'x-exposto': 'visivel',
        })
        .end('ok');
      return;
    }
    if ((req.url ?? '').startsWith('/assets/tema-cross.css')) {
      res
        .writeHead(200, { 'content-type': 'text/css', 'access-control-allow-origin': '*' })
        .end(
          "@font-face { font-family: 'Teste'; src: url(/fonte.woff2); } p { font-family: 'Teste'; }",
        );
      return;
    }
    if ((req.url ?? '').startsWith('/fonte.woff2')) {
      fonteHits.push('third:' + (req.url ?? ''));
      res
        .writeHead(200, { 'content-type': 'font/woff2', 'access-control-allow-origin': '*' })
        .end(Buffer.from([0x77]));
      return;
    }
    if ((req.url ?? '').startsWith('/dados')) {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('segredo-sem-acao');
      return;
    }
    res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from([0x89]));
  });
  thirdBase = await listen(thirdServer);

  server = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'POST') posts.push(path ?? '');
    if (path === '/refresh404')
      return html(res, '<meta http-equiv="refresh" content="0; url=/final404"><p>indo</p>');
    if (path === '/final404') return html(res, '<h1>Não encontrado</h1><p>erro</p>', 404);
    if (path === '/refresh-outra-porta')
      return html(
        res,
        `<meta http-equiv="refresh" content="0; url=${otherBase}/programacao"><p>indo</p>`,
      );
    if (path === '/redir302') {
      res.writeHead(302, { location: `${otherBase}/programacao` }).end();
      return;
    }
    if (path === '/img-redir') {
      res.writeHead(302, { location: `${otherBase}/px.png` }).end();
      return;
    }
    if (path === '/pagina-img-redir')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p><img src="/img-redir" alt="">',
      );
    if (path === '/tom.wav') {
      // Ignora Range e não manda content-length de propósito.
      res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : toneWav(8));
      return;
    }
    if (path === '/midia-redir') {
      res.writeHead(302, { location: '/tom.wav' }).end();
      return;
    }
    if (path === '/midia-outra') {
      res.writeHead(302, { location: `${otherBase}/tom.wav` }).end();
      return;
    }
    if (path === '/pagina-midia')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          '<audio id="trilha" src="/midia-redir" autoplay></audio>' +
          '<video id="mudo" src="/tom.wav" autoplay muted width="120" height="60"></video>' +
          '<audio id="outra" src="/midia-outra" preload="auto"></audio>',
      );
    if (path === '/pagina-iframe-stream')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<iframe title="midia" src="${thirdBase.replace('127.0.0.1', 'localhost')}/iframe-stream"></iframe>`,
      );
    if (path === '/post204') {
      if (req.method === 'POST') {
        res.writeHead(204).end();
        return;
      }
      return html(
        res,
        '<h1>Programação</h1><p>conteúdo final real</p>' +
          '<form method="post" action="/post204"><input name="x" value="1"></form>' +
          '<script>document.forms[0].submit()</script>',
      );
    }
    if (path === '/refresh-duplo')
      return html(
        res,
        `<meta http-equiv="refresh" content="0; url=${otherBase}/duplo"><p>indo</p>`,
      );
    if (path === '/refresh307')
      return html(
        res,
        `<meta http-equiv="refresh" content="0; url=${otherBase}/post307"><p>indo</p>`,
      );
    if (path === '/subrecurso-outra-porta')
      return html(
        res,
        `<h1>Página</h1><p>conteúdo real da página auditada</p>` +
          `<img src="${otherBase}/px.png" alt=""><iframe src="${otherBase}/programacao"></iframe>`,
      );
    if (path === '/iframe-post')
      return html(
        res,
        `<h1>Página</h1><p>conteúdo real da página auditada</p><iframe srcdoc="<form method='post' action='${base}/registro-iframe'><script>document.forms[0].submit()</script>"></iframe>`,
      );
    if (path === '/post-outro')
      return html(
        res,
        `<h1>Página</h1><p>conteúdo</p><form method="post" action="/outro-caminho"></form><script>document.forms[0].submit()</script>`,
      );
    if (path === '/self-post') {
      if (req.method === 'POST') return html(res, '<h1>Programação</h1><p>conteúdo final real</p>');
      return html(
        res,
        // Action com a query codificada, como o IntraWeb monta (prm%3D...).
        '<h1>Entrando</h1><form method="post" action="/self-post?x%3D1&y%3D2"></form><script>document.forms[0].submit()</script>',
      );
    }
    if (path === '/fetch-redir') {
      res.writeHead(302, { location: `${otherBase}/dados-fetch` }).end();
      return;
    }
    if (path === '/pagina-fetch-redir')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          "<script>fetch('/fetch-redir').catch(() => {})</script>",
      );
    if (path === '/img-duplo1') {
      res.writeHead(302, { location: '/img-duplo2' }).end();
      return;
    }
    if (path === '/img-duplo2') {
      res.writeHead(302, { location: `${otherBase}/px.png` }).end();
      return;
    }
    if (path === '/pagina-img-duplo')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p><img src="/img-duplo1" alt="">',
      );
    if (path === '/redir-cookie') {
      res.writeHead(302, { location: '/exige-cookie', 'set-cookie': 'sessao=abc; Path=/' }).end();
      return;
    }
    if (path === '/exige-cookie') {
      const ok = (req.headers.cookie ?? '').includes('sessao=abc');
      return html(
        res,
        ok ? '<h1>Programação</h1><p>conteúdo final real</p>' : '<h1>Sem sessão</h1>',
        ok ? 200 : 401,
      );
    }
    if (path === '/img-cookie') {
      res.writeHead(302, { location: '/px-cookie', 'set-cookie': 'sessao=img; Path=/' }).end();
      return;
    }
    if (path === '/px-cookie') {
      imgCookies.push(req.headers.cookie ?? '');
      res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from([0x89]));
      return;
    }
    if (path === '/pagina-img-cookie')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p><img src="/img-cookie" alt="">',
      );
    if (path === '/pagina-fetch-cors')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('${thirdBase.replace('127.0.0.1', 'localhost')}/dados').then((r) => r.text()).then((t) => { document.body.dataset.r = t; }).catch(() => { document.body.dataset.r = 'erro'; })</script>`,
      );
    if (path === '/img-final-cookie') {
      res.writeHead(302, { location: '/px-final-cookie' }).end();
      return;
    }
    if (path === '/px-final-cookie') {
      res
        .writeHead(200, { 'content-type': 'image/png', 'set-cookie': 'sessao=final; Path=/' })
        .end(Buffer.from([0x89]));
      return;
    }
    if (path === '/eco-cookie') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end(req.headers.cookie || 'sem');
      return;
    }
    if (path === '/pagina-img-final-cookie')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p><img src="/img-final-cookie" alt="">' +
          "<script>setTimeout(() => fetch('/eco-cookie').then((r) => r.text()).then((t) => { document.body.dataset.r = t; }), 500)</script>",
      );
    if (path === '/redir-entrada') {
      res.writeHead(302, { location: `${otherBase}/entrada` }).end();
      return;
    }
    if (path === '/fetch-modos-redir') {
      res.writeHead(302, { location: '/fetch-modos-final' }).end();
      return;
    }
    if (path === '/fetch-modos-final') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('final');
      return;
    }
    if (path === '/pagina-fetch-modos')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>window.__out=[]; for (const mode of ['follow','manual','error']) { fetch('/fetch-modos-redir', { redirect: mode }).then(async (r) => { window.__out.push(mode + ':' + r.type + ':' + r.status + ':' + (await r.text()) + ':' + r.redirected + ':' + (r.url ? new URL(r.url).pathname : '-')); document.body.dataset.r = window.__out.join('|'); }).catch(() => { window.__out.push(mode + ':err'); document.body.dataset.r = window.__out.join('|'); }); }</script>`,
      );
    if (path === '/pagina-fetch-abortado')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>const c = new AbortController(); c.abort(); fetch('/fetch-redir', { redirect: 'manual', signal: c.signal }).catch(() => {}); fetch('/fetch-redir').then(() => { document.body.dataset.r = 'ok'; }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/estilo.css') {
      res
        .writeHead(200, { 'content-type': 'text/css', 'content-encoding': 'gzip' })
        .end(gzipSync('p { color: rgb(255, 0, 0); }'));
      return;
    }
    if (path === '/pagina-gzip')
      return html(
        res,
        '<link rel="stylesheet" href="/estilo.css"><h1>Página</h1><p>conteúdo real da página auditada</p>',
      );
    if (path === '/pagina-fetch-adulterado')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>
            try { window.__crivoFetchRedirectModes?.push({ url: location.origin + '/fetch-redir', mode: 'manual' }); } catch {}
            for (const name of Object.getOwnPropertyNames(window)) {
              if (name.startsWith('__crivo')) {
                try { window[name]?.push?.({ url: location.origin + '/fetch-redir', mode: 'manual' }); } catch {}
              }
            }
            fetch('/fetch-redir').then(() => { document.body.dataset.r = 'ok'; }).catch(() => { document.body.dataset.r = 'erro'; });
          </script>`,
      );
    if (path === '/pagina-fetch-prototipo')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>
            Array.prototype.findIndex = () => 0;
            Array.prototype.splice = function () { return [{ url: location.origin + '/fetch-redir', mode: 'manual' }]; };
            fetch('/fetch-redir').then(() => { document.body.dataset.r = 'ok'; }).catch(() => { document.body.dataset.r = 'erro'; });
          </script>`,
      );
    if (path === '/pagina-no-cors')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('${thirdBase.replace('127.0.0.1', 'localhost')}/dados', { mode: 'no-cors' }).then((r) => { const c = r.clone(); document.body.dataset.r = r.type + ':' + r.status + '|' + c.type + ':' + c.status; }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/pagina-navega-pos')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>setTimeout(() => location.assign('/entrada-pos'), 100)</script>`,
      );
    if (path === '/entrada-pos') {
      res.writeHead(302, { location: '/programacao-pos' }).end();
      return;
    }
    if (path === '/programacao-pos')
      return html(res, '<h1>Programação</h1><p>conteúdo final real</p>');
    if (path === '/dados-no-cors') {
      res
        .writeHead(302, {
          location: `${thirdBase.replace('127.0.0.1', 'localhost')}/dados`,
        })
        .end();
      return;
    }
    if (path === '/pagina-no-cors-redir')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('/dados-no-cors', { mode: 'no-cors' }).then((r) => { document.body.dataset.r = r.type + ':' + r.status; }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/app/entrada') {
      res.writeHead(302, { location: '/app/final' }).end();
      return;
    }
    if (path === '/app/final') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('final');
      return;
    }
    if (path === '/pagina-base')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>const b = document.createElement('base'); b.href = '/app/'; document.head.append(b); fetch('entrada', { redirect: 'manual' }).then((r) => { document.body.dataset.r = r.type + ':' + r.status; }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/dados-spoof') {
      res
        .writeHead(200, {
          'content-type': 'text/plain',
          'x-crivo-final-url': 'https://evil.example/x',
          'x-crivo-opaque': '1',
        })
        .end('ok');
      return;
    }
    if (path === '/pagina-spoof')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('/dados-spoof').then(async (r) => { document.body.dataset.r = r.type + ':' + r.status + ':' + r.redirected + ':' + new URL(r.url).pathname + ':' + (await r.text()); }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/dados-same-origin') {
      res
        .writeHead(302, {
          location: `${thirdBase.replace('127.0.0.1', 'localhost')}/dados-acao`,
        })
        .end();
      return;
    }
    if (path === '/pagina-same-origin')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('/dados-same-origin', { mode: 'same-origin' }).then(() => { document.body.dataset.r = 'ok'; }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/pagina-cross-redir')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('${thirdBase.replace('127.0.0.1', 'localhost')}/redir-acao').then(async (r) => { document.body.dataset.r = r.redirected + ':' + new URL(r.url).pathname + ':' + (await r.text()); }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/entrada-omit') {
      res.writeHead(302, { location: '/eco-cookie', 'set-cookie': 'sessao=omit; Path=/' }).end();
      return;
    }
    if (path === '/pagina-omit')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>document.cookie = 'sessao=abc; Path=/'; fetch('/entrada-omit', { credentials: 'omit' }).then((r) => r.text()).then((t1) => fetch('/eco-cookie').then((r) => r.text()).then((t2) => { document.body.dataset.r = t1 + '|' + t2; })).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/volta') {
      voltaHits += 1;
      if (voltaHits % 2 === 1) {
        res.writeHead(302, { location: '/sessao-volta' }).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' }).end('final-volta');
      return;
    }
    if (path === '/sessao-volta') {
      res.writeHead(302, { location: '/volta', 'set-cookie': 'sessao=volta; Path=/' }).end();
      return;
    }
    if (path === '/pagina-volta')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('/volta').then(async (r) => { document.body.dataset.r = r.redirected + ':' + new URL(r.url).pathname + ':' + (await r.text()); }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/entrada-cross-cookie') {
      res
        .writeHead(302, {
          location: `${thirdBase.replace('127.0.0.1', 'localhost')}/set-cookie-acao`,
        })
        .end();
      return;
    }
    if (path === '/pagina-cross-cookie')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('${thirdBase.replace('127.0.0.1', 'localhost')}/set-cookie-acao').then((r) => r.text()).then((t1) => fetch('${thirdBase.replace('127.0.0.1', 'localhost')}/eco-cookie-acao', { credentials: 'include' }).then((r) => r.text()).then((t2) => { document.body.dataset.r = t1 + '|' + t2; })).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/entrada-omit-manual') {
      res.writeHead(302, { location: '/eco-cookie', 'set-cookie': 'sessao=manual; Path=/' }).end();
      return;
    }
    if (path === '/pagina-omit-manual')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('/entrada-omit-manual', { credentials: 'omit', redirect: 'manual' }).then((r) => fetch('/eco-cookie').then((r2) => r2.text()).then((t) => { document.body.dataset.r = r.type + '|' + t; })).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/tema.css') {
      const vermelho = (req.headers.cookie ?? '').includes('tema=vermelho');
      res.writeHead(302, { location: vermelho ? '/tema-vermelho.css' : '/tema-azul.css' }).end();
      return;
    }
    if (path === '/tema-vermelho.css' || path === '/tema-azul.css') {
      res
        .writeHead(200, { 'content-type': 'text/css' })
        .end(
          path.includes('vermelho')
            ? 'p { color: rgb(255, 0, 0); }'
            : 'p { color: rgb(0, 0, 255); }',
        );
      return;
    }
    if (path === '/pagina-tema')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>document.cookie = 'tema=' + (innerWidth < 1000 ? 'vermelho' : 'azul') + '; Path=/'; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/tema.css'; document.head.append(l);</script>`,
      );
    if (path === '/tema-vary.css') {
      const mobile = req.headers['sec-ch-ua-mobile'] === '?1';
      res
        .writeHead(302, {
          location: mobile ? '/tema-vermelho.css' : '/tema-azul.css',
          vary: 'Sec-CH-UA-Mobile',
        })
        .end();
      return;
    }
    if (path === '/pagina-tema-vary')
      return html(
        res,
        '<link rel="stylesheet" href="/tema-vary.css"><h1>Página</h1><p>conteúdo real da página auditada</p>',
      );
    if (path === '/pagina-metadado')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('${thirdBase.replace('127.0.0.1', 'localhost')}/dados-metadado').then(async (r) => { document.body.dataset.r = r.headers.get('x-metadado') + '|' + r.headers.get('x-exposto') + '|' + (await r.text()); }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/tema-nostore.css') {
      temaHits += 1;
      res
        .writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' })
        .end(temaHits % 2 === 1 ? 'p { color: rgb(255, 0, 0); }' : 'p { color: rgb(0, 0, 255); }');
      return;
    }
    if (path === '/pagina-tema-nostore')
      return html(
        res,
        '<link rel="stylesheet" href="/tema-nostore.css"><h1>Página</h1><p>conteúdo real da página auditada</p>',
      );
    if (path === '/pagina-include-acao')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>fetch('${thirdBase.replace('127.0.0.1', 'localhost')}/dados-acao', { credentials: 'include' }).then((r) => r.text()).then((t) => { document.body.dataset.r = t; }).catch(() => { document.body.dataset.r = 'erro'; });</script>`,
      );
    if (path === '/tema-sessao.css') {
      res.writeHead(302, { location: '/sessao/tema.css' }).end();
      return;
    }
    if (path === '/sessao/tema.css') {
      const vermelho = (req.headers.cookie ?? '').includes('tema=vermelho');
      res
        .writeHead(200, { 'content-type': 'text/css' })
        .end(vermelho ? 'p { color: rgb(255, 0, 0); }' : 'p { color: rgb(0, 0, 255); }');
      return;
    }
    if (path === '/pagina-tema-sessao')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>document.cookie = 'tema=' + (innerWidth < 1000 ? 'vermelho' : 'azul') + '; Path=/sessao'; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/tema-sessao.css'; document.head.append(l);</script>`,
      );
    if (path === '/tema-anon.css') {
      res.writeHead(302, { location: '/sessao/tema-anon.css' }).end();
      return;
    }
    if (path === '/sessao/tema-anon.css') {
      const azul = (req.headers.cookie ?? '').includes('tema=azul');
      res
        .writeHead(200, { 'content-type': 'text/css' })
        .end(azul ? 'p { color: rgb(0, 0, 255); }' : 'p { color: rgb(255, 0, 0); }');
      return;
    }
    if (path === '/pagina-tema-anon')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>if (innerWidth >= 1000) document.cookie = 'tema=azul; Path=/sessao'; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/tema-anon.css'; document.head.append(l);</script>`,
      );
    if (path === '/tema-fonte.css') {
      res.writeHead(302, { location: '/assets/tema.css' }).end();
      return;
    }
    if (path === '/assets/tema.css') {
      res
        .writeHead(200, { 'content-type': 'text/css' })
        .end(
          "@font-face { font-family: 'Teste'; src: url('./fonte.woff2'); } p { font-family: 'Teste'; }",
        );
      return;
    }
    if (path === '/assets/fonte.woff2' || path === '/fonte.woff2') {
      fonteHits.push(path);
      res.writeHead(200, { 'content-type': 'font/woff2' }).end(Buffer.from([0x77]));
      return;
    }
    if (path === '/pagina-fonte')
      return html(
        res,
        '<link rel="stylesheet" href="/tema-fonte.css"><h1>Página</h1><p>conteúdo real da página auditada</p>',
      );
    if (path === '/tema-cross.css') {
      res
        .writeHead(302, {
          location: `${thirdBase.replace('127.0.0.1', 'localhost')}/assets/tema-cross.css`,
        })
        .end();
      return;
    }
    if (path === '/pagina-fonte-cross')
      return html(
        res,
        '<link rel="stylesheet" href="/tema-cross.css"><h1>Página</h1><p>conteúdo real da página auditada</p>',
      );
    if (path === '/app.js') {
      res.writeHead(302, { location: '/assets/app.js' }).end();
      return;
    }
    if (path === '/assets/app.js') {
      res
        .writeHead(200, { 'content-type': 'text/javascript' })
        .end("import { valor } from './menu.js'; document.body.dataset.r = valor;");
      return;
    }
    if (path === '/assets/menu.js') {
      menuHits.push(path);
      // Atraso mantém o import em voo enquanto o script independente
      // disputa a mesma URL inicial em paralelo.
      setTimeout(() => {
        res
          .writeHead(200, { 'content-type': 'text/javascript' })
          .end("export const valor = 'menu-ok';");
      }, 300);
      return;
    }
    if (path === '/menu.js') {
      menuHits.push(path);
      res.writeHead(404).end();
      return;
    }
    if (path === '/pagina-modulo')
      return html(
        res,
        '<script type="module" src="/app.js"></script><h1>Página</h1><p>conteúdo real da página auditada</p>',
      );
    if (path === '/assets/config.json') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"valor":"config-ok"}');
      return;
    }
    if (path === '/config.json') {
      res.writeHead(404).end();
      return;
    }
    if (path === '/app-config.js') {
      res.writeHead(302, { location: '/assets/app-config.js' }).end();
      return;
    }
    if (path === '/assets/app-config.js') {
      res
        .writeHead(200, { 'content-type': 'text/javascript' })
        .end(
          "fetch(new URL('./config.json', import.meta.url)).then((r) => r.json()).then((j) => { document.body.dataset.r = j.valor; }).catch(() => { document.body.dataset.r = 'erro'; });",
        );
      return;
    }
    if (path === '/pagina-modulo-config')
      return html(
        res,
        '<script type="module" src="/app-config.js"></script><h1>Página</h1><p>conteúdo real da página auditada</p>',
      );
    if (path === '/app-sri.js') {
      res.writeHead(302, { location: '/assets/app-sri.js' }).end();
      return;
    }
    if (path === '/assets/app-sri.js') {
      res
        .writeHead(200, { 'content-type': 'text/javascript' })
        .end(
          "document.body.dataset.iniciou = '1'; import('./menu.js').then((m) => { document.body.dataset.r = 'sri-ok:' + m.valor + ':' + new URL(import.meta.url).pathname; });",
        );
      return;
    }
    if (path === '/tema-sri.css') {
      res.writeHead(302, { location: '/assets/tema-sri.css' }).end();
      return;
    }
    if (path === '/assets/tema-sri.css') {
      res
        .writeHead(200, { 'content-type': 'text/css' })
        .end(
          "@font-face { font-family: 'SRI'; src: url('./fonte.woff2'); } p { font-family: 'SRI'; }",
        );
      return;
    }
    if (path === '/redir-menu.js') {
      res.writeHead(302, { location: '/menu.js' }).end();
      return;
    }
    if (path === '/independente.js' || path === '/assets/independente.js') {
      independenteHits.push(path);
      res.writeHead(200, { 'content-type': 'text/javascript' }).end('void 0;');
      return;
    }
    if (path === '/pagina-sri') {
      const body =
        "document.body.dataset.iniciou = '1'; import('./menu.js').then((m) => { document.body.dataset.r = 'sri-ok:' + m.valor + ':' + new URL(import.meta.url).pathname; });";
      const hash = createHash('sha384').update(body).digest('base64');
      const css =
        "@font-face { font-family: 'SRI'; src: url('./fonte.woff2'); } p { font-family: 'SRI'; }";
      const cssHash = createHash('sha384').update(css).digest('base64');
      return html(
        res,
        `<link rel="stylesheet" href="/tema-sri.css" integrity="sha384-${cssHash}" referrerpolicy="no-referrer"><script type="module" src="/app-sri.js" integrity="sha384-${hash}" referrerpolicy="no-referrer"></script><script>setTimeout(() => fetch('/config.json').then((r) => { document.body.dataset.fetch = String(r.status); }), 300); const espera = setInterval(() => { if (!document.body.dataset.iniciou) return; clearInterval(espera); const img = document.createElement('img'); img.src = '/logo.png'; img.alt = ''; document.body.append(img); const sc = document.createElement('script'); sc.src = '/independente.js'; document.body.append(sc); const mesmo = document.createElement('script'); mesmo.src = '/menu.js'; document.body.append(mesmo); const redir = document.createElement('script'); redir.src = '/redir-menu.js'; document.body.append(redir); const imgFonte = document.createElement('img'); imgFonte.src = '/fonte.woff2'; imgFonte.alt = ''; document.body.append(imgFonte); }, 50)</script><h1>Página</h1><p>conteúdo real da página auditada</p>`,
      );
    }
    if (path === '/app-literal.js') {
      res.writeHead(302, { location: '/assets/app-literal.js' }).end();
      return;
    }
    if (path === '/assets/app-literal.js') {
      res
        .writeHead(200, { 'content-type': 'text/javascript' })
        .end('const label = "import.meta.url"; document.body.dataset.r = label;');
      return;
    }
    if (path === '/pagina-literal')
      return html(
        res,
        '<script type="module" src="/app-literal.js"></script><h1>Página</h1><p>conteúdo real da página auditada</p>',
      );
    if (path === '/logo.png' || path === '/assets/logo.png') {
      logoHits.push(path);
      res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from([0x89]));
      return;
    }
    if (path === '/redir204') {
      res.writeHead(302, { location: '/destino204' }).end();
      return;
    }
    if (path === '/destino204') {
      res.writeHead(204).end();
      return;
    }
    if (path === '/pagina-ws')
      return html(
        res,
        '<h1>Página</h1><p>conteúdo real da página auditada</p>' +
          `<script>try { new WebSocket('${otherBase.replace('http:', 'ws:')}/ws'); } catch {}</script>`,
      );
    return html(res, '<h1>Ok</h1><p>conteúdo</p>');
  });
  base = await listen(server);
});
afterEach(async () => {
  for (const srv of [server, otherServer, thirdServer]) {
    await new Promise<void>((ok) => srv.close(() => ok()));
  }
});

describe('decisão de outra porta (pura)', () => {
  const decide = (over: Partial<Parameters<typeof otherPortNavigationAllowed>[0]> = {}) =>
    otherPortNavigationAllowed({
      base: new URL('https://cine.example.com/'),
      target: new URL('https://cine.example.com:8888/programacao'),
      current: new URL('https://cine.example.com/'),
      pinnedOrigin: null,
      inChain: true,
      crossings: 0,
      ...over,
    });

  it('redirect na cadeia inicial para o mesmo host em outra porta é aceito', () => {
    expect(decide()).toBe(true);
    expect(
      decide({
        base: new URL('http://cine.example.com/'),
        target: new URL('http://cine.example.com:8888/'),
        current: new URL('http://cine.example.com/'),
      }),
    ).toBe(true);
  });

  it('downgrade https -> http é recusado, inclusive após upgrade na cadeia', () => {
    expect(decide({ target: new URL('http://cine.example.com:8888/') })).toBe(false);
    expect(
      decide({
        base: new URL('http://cine.example.com/'),
        current: new URL('https://cine.example.com:8888/'),
        target: new URL('http://cine.example.com:9999/'),
        pinnedOrigin: 'https://cine.example.com:8888',
      }),
    ).toBe(false);
  });

  it('navegação comum fora da cadeia, outra porta após fixar e outro host são recusados', () => {
    expect(decide({ inChain: false })).toBe(false);
    expect(decide({ pinnedOrigin: 'https://cine.example.com:8888' })).toBe(true);
    expect(
      decide({
        target: new URL('https://cine.example.com:9999/'),
        pinnedOrigin: 'https://cine.example.com:8888',
      }),
    ).toBe(false);
    expect(decide({ target: new URL('https://outro.example.com:8888/') })).toBe(false);
    expect(decide({ crossings: 2 })).toBe(false);
    // Porta padrão não é a exceção de outra porta.
    expect(
      decide({
        base: new URL('http://cine.example.com/'),
        target: new URL('https://cine.example.com/'),
        current: new URL('http://cine.example.com/'),
      }),
    ).toBe(false);
  });
});

describe('downgrade mesmo host (pura)', () => {
  it('volta https -> http para a origem inicial é barrada', () => {
    const base = new URL('http://cine.example.com/');
    // Carga subiu para https e meta refresh tenta voltar para http (origem inicial).
    expect(
      sameHostDowngradeBlocked(
        base,
        new URL('https://cine.example.com/'),
        new URL('http://cine.example.com/'),
      ),
    ).toBe(true);
    expect(
      sameHostDowngradeBlocked(
        new URL('https://cine.example.com/'),
        null,
        new URL('http://cine.example.com:8888/'),
      ),
    ).toBe(true);
    // Sem https envolvido, http comum segue.
    expect(sameHostDowngradeBlocked(base, base, new URL('http://cine.example.com/x'))).toBe(false);
    // Outro host em http não é downgrade do host auditado.
    expect(
      sameHostDowngradeBlocked(
        base,
        new URL('https://cine.example.com/'),
        new URL('http://outro.example.com/'),
      ),
    ).toBe(false);
  });
});

describe('origem do auto-post de pouso (pura)', () => {
  it('página comum na origem base em porta padrão nunca se autoposta', () => {
    const base = new URL('https://cine.example.com/');
    expect(autoPostOriginAllowed(base, new URL('https://cine.example.com/'), null)).toBe(false);
    expect(
      autoPostOriginAllowed(
        base,
        new URL('https://cine.example.com:8888/'),
        'https://cine.example.com:8888',
      ),
    ).toBe(true);
    // Upgrade comum http:80 -> https:443 fixa origem padrão: não é pouso.
    expect(
      autoPostOriginAllowed(
        new URL('http://cine.example.com/'),
        new URL('https://cine.example.com/'),
        'https://cine.example.com',
      ),
    ).toBe(false);
    const explicit = new URL('http://cine.example.com:8888/');
    expect(autoPostOriginAllowed(explicit, new URL('http://cine.example.com:8888/'), null)).toBe(
      true,
    );
  });
});

describe('redirect/meta refresh e POST restrito', () => {
  it('meta refresh para página final 404 não é auditado como 200', async () => {
    const run = await runAudit({ urls: [`${base}/refresh404`], checks: [sonda] });
    expect(run.sampledPages[0]?.loads.map((l) => l.httpStatus)).toEqual([404, 404]);
    expect(run.results.every((r) => r.status === 'not-verified')).toBe(true);
  }, 60_000);

  it('redirect real em duas portas: meta refresh + um auto-post conclui na outra porta', async () => {
    const run = await runAudit({
      urls: [`${base}/refresh-outra-porta`],
      checks: [sonda],
      allowLandingAutoPost: true,
    });
    // Dois viewports, um carregamento cada: exatamente um POST por cadeia.
    expect(otherPosts).toEqual(['/programacao', '/programacao']);
    expect(run.sampledPages[0]?.loads.map((l) => l.httpStatus)).toEqual([200, 200]);
    expect(run.sampledPages[0]?.loads.every((l) => l.finalUrl === `${otherBase}/programacao`)).toBe(
      true,
    );
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    // Recurso da própria origem pousada carrega; terceira porta não é herdada.
    expect(otherHits).toContain('GET /px.png');
    expect(thirdHits).toEqual([]);
  }, 60_000);

  it('segundo auto-post na mesma cadeia não chega ao servidor', async () => {
    await runAudit({
      urls: [`${base}/refresh-duplo`],
      checks: [sonda],
      allowLandingAutoPost: true,
    });
    // Um por viewport/cadeia; a tentativa repetida da página de resposta é barrada.
    expect(otherPosts).toEqual(['/duplo', '/duplo']);
  }, 60_000);

  it('redirect 307 do auto-post não reenvia o corpo para outro caminho', async () => {
    await runAudit({
      urls: [`${base}/refresh307`],
      checks: [sonda],
      allowLandingAutoPost: true,
    });
    expect(otherPosts).toContain('/post307');
    expect(otherPosts).not.toContain('/destino307');
    expect(otherHits).not.toContain('POST /destino307');
  }, 60_000);

  it('sem opt-in explícito, o auto-post de pouso não é enviado', async () => {
    await runAudit({ urls: [`${base}/refresh-outra-porta`], checks: [sonda] });
    expect(otherPosts).toEqual([]);
  }, 60_000);

  it('redirect HTTP 302 entre portas é conferido salto a salto e conclui', async () => {
    const run = await runAudit({
      urls: [`${base}/redir302`],
      checks: [sonda],
      allowLandingAutoPost: true,
    });
    expect(otherPosts).toEqual(['/programacao', '/programacao']);
    expect(run.sampledPages[0]?.loads.map((l) => l.httpStatus)).toEqual([200, 200]);
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
  }, 60_000);

  it('imagem da origem base redirecionando para outra porta não é solicitada lá', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-img-redir`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(otherHits).toEqual([]);
  }, 60_000);

  it('mídia com Range carrega pela guarda, autoplay com som bloqueado e outra porta barrada', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-midia' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 1500));
        const value = await ctx.page.evaluate(() =>
          Array.from(document.querySelectorAll('audio, video'))
            .map((m) => {
              const el = m as HTMLMediaElement;
              return `${el.id}:${el.paused}:${el.currentTime.toFixed(2)}:${el.readyState}`;
            })
            .join('|'),
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'midia', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-midia`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toHaveLength(2);
    for (const value of values) {
      const [trilha, mudo] = value.split('|');
      // Autoplay com som continua bloqueado pela política do navegador.
      expect(trilha).toMatch(/^trilha:true:0\.00:[34]$/);
      // Mídia muda carrega e reproduz: a entrega da guarda não trava o
      // elemento esperando um corpo 200 sem content-length.
      expect(mudo).toMatch(/^mudo:false:[1-9]/);
    }
    // Redirect de mídia para outra porta não é solicitado lá.
    expect(otherHits).toEqual([]);
  }, 120_000);

  it('stream em iframe de outra origem não escapa da conferência de redirect', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-iframe-stream`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(thirdHits).toContain('GET /iframe-stream');
    expect(otherHits).toEqual([]);
  }, 60_000);

  it('auto-post 204 não vira o status do documento final', async () => {
    const run = await runAudit({
      urls: [`${base}/post204`],
      checks: [sonda],
      allowLandingAutoPost: true,
    });
    expect(posts).toContain('/post204');
    expect(run.sampledPages[0]?.loads.map((l) => l.httpStatus)).toEqual([200, 200]);
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
  }, 60_000);

  it('sub-recurso e iframe para o host autorizado em outra porta não herdam a autorização', async () => {
    const run = await runAudit({ urls: [`${base}/subrecurso-outra-porta`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(otherHits).toEqual([]);
    expect(otherPosts).toEqual([]);
  }, 60_000);

  it('POST em iframe e POST para outro caminho não chegam ao servidor', async () => {
    await runAudit({ urls: [`${base}/iframe-post`], checks: [sonda] });
    await runAudit({ urls: [`${base}/post-outro`], checks: [sonda] });
    expect(posts).toEqual([]);
  }, 60_000);

  it('auto-post do quadro principal para a própria URL conclui', async () => {
    const run = await runAudit({
      urls: [`${base}/self-post?x=1&y=2`],
      checks: [sonda],
      allowLandingAutoPost: true,
    });
    expect(posts.length).toBeGreaterThan(0);
    expect(posts.every((p) => p === '/self-post')).toBe(true);
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
  }, 60_000);

  it('fetch da página base redirecionando para outra porta não é solicitado lá', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-fetch-redir`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(otherHits).toEqual([]);
  }, 60_000);

  it('imagem com dois redirects até outra porta não é solicitada lá', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-img-duplo`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(otherHits).toEqual([]);
  }, 60_000);

  it('redirect de documento preserva o Set-Cookie da sessão', async () => {
    const run = await runAudit({ urls: [`${base}/redir-cookie`], checks: [sonda] });
    expect(run.sampledPages[0]?.loads.map((l) => l.httpStatus)).toEqual([200, 200]);
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
  }, 60_000);

  it('redirect de sub-recurso leva o cookie criado no salto', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-img-cookie`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(imgCookies.length).toBeGreaterThan(0);
    expect(imgCookies.every((c) => c.includes('sessao=img'))).toBe(true);
  }, 60_000);

  it('fetch cross-origin sem ACAO continua bloqueado para a página', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-cors' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 500));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'fetch', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-fetch-cors`], checks: [leitor] });
    const values = run.results.map((r) => r.evidence[0]?.measurement?.value);
    expect(values).toEqual(['erro', 'erro']);
  }, 60_000);

  it('websocket para o mesmo host em outra porta não conecta', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-ws`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(wsHits).toEqual([]);
  }, 60_000);

  it('redirect para destino 204 não audita o documento sintético como página final', async () => {
    const run = await runAudit({ urls: [`${base}/redir204`], checks: [sonda] });
    expect(run.sampledPages[0]?.loads.map((l) => l.status)).toEqual(['failed', 'failed']);
    expect(run.results.every((r) => r.status === 'not-verified')).toBe(true);
  }, 60_000);

  it('Set-Cookie da resposta final de sub-recurso fica no jar com escopo certo', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-cookie' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'cookie', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-img-final-cookie`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values.every((v) => v.includes('sessao=final'))).toBe(true);
  }, 60_000);

  it('302 para outra porta e depois na própria porta conclui com uma travessia', async () => {
    const run = await runAudit({
      urls: [`${base}/redir-entrada`],
      checks: [sonda],
      allowLandingAutoPost: true,
    });
    expect(run.sampledPages[0]?.loads.map((l) => l.httpStatus)).toEqual([200, 200]);
    expect(run.sampledPages[0]?.loads[0]?.finalUrl).toBe(`${otherBase}/programacao`);
    expect(otherPosts).toEqual(['/programacao', '/programacao']);
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
  }, 60_000);

  it('fetch manual/error não recebe o 200 final seguido pela guarda', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-modos' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'modos', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-fetch-modos`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    for (const value of values) {
      expect(value).toContain('follow:basic:200:final:true:/fetch-modos-final');
      expect(value).toContain('manual:opaqueredirect:0:');
      expect(value).toContain('error:err');
    }
  }, 60_000);

  it('fetch manual abortado não deixa modo órfão para o follow seguinte', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-fetch-abortado`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(otherHits).toEqual([]);
  }, 60_000);

  it('CSS gzip do cache continua aplicando no segundo viewport', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-gzip' },
      states: ['loaded'],
      async run(ctx) {
        const value = await ctx.page.evaluate(
          () => getComputedStyle(document.querySelector('p') as Element).color,
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'cor', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-gzip`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['rgb(255, 0, 0)', 'rgb(255, 0, 0)']);
  }, 60_000);

  it('página não injeta modo manual falso para desativar a validação do fetch', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-fetch-adulterado`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(otherHits).toEqual([]);
  }, 60_000);

  it('adulterar Array.prototype não classifica follow como manual', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-fetch-prototipo`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(otherHits).toEqual([]);
  }, 60_000);

  it('fetch no-cors cross-origin sem ACAO resolve opaco', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-no-cors' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'no-cors', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-no-cors`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['opaque:0|opaque:0', 'opaque:0|opaque:0']);
  }, 60_000);

  it('redirect mesma origem após a carga não é abortado', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-pos' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 1200));
        const value = await ctx.page.evaluate(
          () => location.pathname + '|' + document.body.innerText,
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'pos', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-navega-pos`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values.every((v) => v.startsWith('/programacao-pos|'))).toBe(true);
  }, 60_000);

  it('navegação pós-pouso dentro da outra porta não é bloqueada', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-pos-pouso' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 1500));
        const value = await ctx.page.evaluate(() => location.pathname);
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'pos', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({
      urls: [`${base}/refresh-outra-porta`],
      checks: [leitor],
      allowLandingAutoPost: true,
    });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['/outra', '/outra']);
  }, 60_000);

  it('fetch manual com <base> registra a URL resolvida pela baseURI', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-base' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'base', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-base`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['opaqueredirect:0', 'opaqueredirect:0']);
  }, 60_000);

  it('servidor não forja cabeçalhos internos da guarda', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-spoof' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'spoof', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-spoof`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['basic:200:false:/dados-spoof:ok', 'basic:200:false:/dados-spoof:ok']);
  }, 60_000);

  it('fetch same-origin redirecionando para outra origem não solicita o destino', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-same-origin' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'same-origin', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-same-origin`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['erro', 'erro']);
    expect(thirdHits).not.toContain('GET /dados-acao');
  }, 60_000);

  it('fetch cross-origin com redirect expõe url final e redirected', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-cross-redir' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'cross', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-cross-redir`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['true:/dados-acao:final-acao', 'true:/dados-acao:final-acao']);
  }, 60_000);

  it('fetch credentials omit não envia cookie em nenhum salto', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-omit' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'omit', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-omit`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['sem|sessao=abc', 'sem|sessao=abc']);
  }, 60_000);

  it('redirect que volta para a URL inicial mantém redirected true', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-volta' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'volta', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-volta`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['true:/volta:final-volta', 'true:/volta:final-volta']);
  }, 60_000);

  it('fetch same-origin não grava cookie de salto cross-origin', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-cross-cookie' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'cross-cookie', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-cross-cookie`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['criou|sem', 'criou|sem']);
  }, 60_000);

  it('fetch omit manual não grava cookie do 302 no contexto', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-omit-manual' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'omit-manual', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-omit-manual`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['opaqueredirect|sem', 'opaqueredirect|sem']);
  }, 60_000);

  it('cache não reaproveita CSS conforme cookie de outro viewport', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-tema' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 500));
        const value = await ctx.page.evaluate(
          () => getComputedStyle(document.querySelector('p') as Element).color,
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'tema', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-tema`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(new Set(values)).toEqual(new Set(['rgb(255, 0, 0)', 'rgb(0, 0, 255)']));
  }, 60_000);

  it('cache não reaproveita CSS com Vary no redirect entre viewports', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-tema-vary' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 500));
        const value = await ctx.page.evaluate(
          () => getComputedStyle(document.querySelector('p') as Element).color,
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'tema-vary', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-tema-vary`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(new Set(values)).toEqual(new Set(['rgb(255, 0, 0)', 'rgb(0, 0, 255)']));
  }, 60_000);

  it('fetch CORS cross-origin não expõe cabeçalho fora do expose-headers', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-metadado' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'metadado', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-metadado`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['null|visivel|ok', 'null|visivel|ok']);
  }, 60_000);

  it('cache não reaproveita CSS com Cache-Control no-store', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-nostore' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 500));
        const value = await ctx.page.evaluate(
          () => getComputedStyle(document.querySelector('p') as Element).color,
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'nostore', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-tema-nostore`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(new Set(values)).toEqual(new Set(['rgb(255, 0, 0)', 'rgb(0, 0, 255)']));
  }, 60_000);

  it('fetch include cross-origin com ACAO curinga é rejeitado', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-include' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'include', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-include-acao`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['erro', 'erro']);
  }, 60_000);

  it('cache não reaproveita CSS conforme cookie de salto posterior', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-tema-sessao' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 500));
        const value = await ctx.page.evaluate(
          () => getComputedStyle(document.querySelector('p') as Element).color,
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'tema-sessao', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-tema-sessao`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(new Set(values)).toEqual(new Set(['rgb(255, 0, 0)', 'rgb(0, 0, 255)']));
  }, 60_000);

  it('cache anônimo não é servido a viewport com sessão posterior', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-tema-anon' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 500));
        const value = await ctx.page.evaluate(
          () => getComputedStyle(document.querySelector('p') as Element).color,
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'tema-anon', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-tema-anon`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(new Set(values)).toEqual(new Set(['rgb(255, 0, 0)', 'rgb(0, 0, 255)']));
  }, 60_000);

  it('CSS redirecionado resolve url relativa a partir do destino final', async () => {
    const run = await runAudit({ urls: [`${base}/pagina-fonte`], checks: [sonda] });
    expect(run.results.some((r) => r.status === 'passed')).toBe(true);
    expect(fonteHits.length).toBeGreaterThan(0);
    expect(fonteHits.every((h) => h === '/assets/fonte.woff2')).toBe(true);
  }, 60_000);

  it('módulo redirecionado resolve import relativo do destino final', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-modulo' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'modulo', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-modulo`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['menu-ok', 'menu-ok']);
  }, 60_000);

  it('módulo redirecionado resolve import.meta.url do destino final', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-modulo-config' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'config', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-modulo-config`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['config-ok', 'config-ok']);
  }, 60_000);

  it('módulo com integrity não é reescrito e executa', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-sri' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(
          () => (document.body.dataset.r ?? 'sem') + '|' + (document.body.dataset.fetch ?? 'sem'),
        );
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'sri', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-sri`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['sri-ok:menu-ok:/app-sri.js|404', 'sri-ok:menu-ok:/app-sri.js|404']);
    expect(logoHits.length).toBeGreaterThan(0);
    expect(logoHits.every((h) => h === '/logo.png')).toBe(true);
    // Script independente do mesmo tipo, pedido só depois que o módulo SRI
    // executou (mapeamento já registrado), não é remapeado para /assets.
    expect(independenteHits.length).toBeGreaterThan(0);
    expect(independenteHits.every((h) => h === '/independente.js')).toBe(true);
    // Mesma URL da dependência, pedido independente depois do registro:
    // só o import do módulo SRI vai para /assets/menu.js; o script da
    // página continua em /menu.js.
    expect(menuHits.filter((h) => h === '/assets/menu.js').length).toBe(2);
    expect(menuHits.filter((h) => h === '/menu.js').length).toBe(4);
    // Fonte declarada no CSS SRI resolve no destino final; imagem
    // independente com a mesma URL da fonte não é remapeada.
    expect(fonteHits.filter((h) => h === '/assets/fonte.woff2').length).toBe(2);
    expect(fonteHits.filter((h) => h === '/fonte.woff2').length).toBeGreaterThan(0);
  }, 60_000);

  it('literal import.meta.url em string não é reescrito', async () => {
    const leitor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitor-literal' },
      states: ['loaded'],
      async run(ctx) {
        await new Promise((ok) => setTimeout(ok, 800));
        const value = await ctx.page.evaluate(() => document.body.dataset.r ?? 'sem');
        return {
          status: 'passed',
          reason: 'medido',
          evidence: [{ measurement: { name: 'literal', value }, reproductionStep: 'Ler.' }],
        };
      },
    };
    const run = await runAudit({ urls: [`${base}/pagina-literal`], checks: [leitor] });
    const values = run.results.map((r) => String(r.evidence[0]?.measurement?.value));
    expect(values).toEqual(['import.meta.url', 'import.meta.url']);
  }, 60_000);
});
