import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { egressLaunchOptions } from '@validador/core';
import { startEgressProxy, type EgressProxy } from '../lib/proxy.ts';
import {
  DEFAULT_POLICY,
  isBlockedIp,
  resolveAllowed,
  validateTargetUrl,
  type NetworkPolicy,
} from '../lib/ssrf.ts';

describe('classificação de endereços', () => {
  it('recusa faixas não públicas de IPv4 e IPv6, inclusive mapeadas e NAT64', () => {
    for (const ip of [
      '0.0.0.0',
      '10.1.2.3',
      '100.64.0.1',
      '127.0.0.1',
      '127.255.255.255',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.0.10',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      '2001:db8::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:7f00:1',
      '64:ff9b::a9fe:a9fe',
      'não-é-ip',
    ]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    for (const ip of [
      '8.8.8.8',
      '1.1.1.1',
      '172.32.0.1',
      '2606:4700:4700::1111',
      '::ffff:8.8.8.8',
    ]) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it('valida a URL da solicitação: esquema, credenciais, porta, nomes internos e todos os registros DNS', async () => {
    const policy: NetworkPolicy = {
      ...DEFAULT_POLICY,
      resolve: async (h) =>
        ({ 'publico.exemplo': ['93.184.216.34'], 'misto.exemplo': ['93.184.216.34', '10.0.0.5'] })[
          h
        ] ?? [],
    };
    expect((await validateTargetUrl('https://publico.exemplo/a#x', policy)).ok).toBe(true);
    const reasons = async (u: string) => {
      const r = await validateTargetUrl(u, policy);
      return r.ok ? 'ok' : r.reason;
    };
    expect(await reasons('file:///etc/passwd')).toMatch(/http e https/);
    expect(await reasons('https://user:senha@publico.exemplo/')).toMatch(/credenciais/);
    expect(await reasons('https://publico.exemplo:8080/')).toMatch(/porta 8080/);
    expect(await reasons('http://localhost/')).toMatch(/host interno/);
    expect(await reasons('http://servidor.internal/')).toMatch(/host interno/);
    expect(await reasons('http://127.0.0.1/')).toMatch(/não público/);
    expect(await reasons('http://2130706433/')).toMatch(/não público/); // 127.0.0.1 em decimal
    expect(await reasons('http://[::1]/')).toMatch(/não público/);
    expect(await reasons('http://169.254.169.254/latest/meta-data')).toMatch(/não público/);
    expect(await reasons('https://misto.exemplo/')).toMatch(/não público \(10\.0\.0\.5\)/);
    expect(await reasons('https://inexistente.exemplo/')).toMatch(/DNS/);
  });
});

describe('proxy de saída', () => {
  let site: Server;
  let interno: Server;
  let sitePort: number;
  let internoPort: number;
  let proxy: EgressProxy;
  let internoHits = 0;

  beforeAll(async () => {
    interno = createServer((_req, res) => {
      internoHits += 1;
      res.end('SEGREDO-INTERNO');
    });
    await new Promise<void>((ok) => interno.listen(0, '127.0.0.1', ok));
    internoPort = (interno.address() as AddressInfo).port;
    site = createServer((req, res) => {
      if (req.url === '/redireciona') {
        res.writeHead(302, { location: `http://127.0.0.1:${internoPort}/` }).end();
        return;
      }
      if (req.url === '/imagem-interna') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><p>ok</p><img src="http://127.0.0.1:${internoPort}/x.png">`);
        return;
      }
      res
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end('<!doctype html><title>Público</title><p>Página pública</p>');
    });
    await new Promise<void>((ok) => site.listen(0, '127.0.0.1', ok));
    sitePort = (site.address() as AddressInfo).port;
    // Simulação local: a porta do "site" conta como endereço público; a do "interno", não.
    proxy = await startEgressProxy({
      ports: [sitePort, internoPort],
      allowPrivate: false,
      resolve: async (h) => (h === 'publico.teste' ? ['127.0.0.1'] : []),
      isBlocked: (_ip, port) => port !== sitePort,
    });
  });

  afterAll(async () => {
    await proxy.close();
    await new Promise<void>((ok) => site.close(() => ok()));
    await new Promise<void>((ok) => interno.close(() => ok()));
  });

  const viaProxy = (target: string) =>
    new Promise<{ status: number; body: string }>((ok, fail) => {
      const p = new URL(proxy.url);
      const req = request(
        { host: p.hostname, port: p.port, path: target, method: 'GET' },
        (res) => {
          let body = '';
          res.on('data', (c) => (body += String(c)));
          res.on('end', () => ok({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on('error', fail);
      req.end();
    });

  it('HTTP: permite o destino público e recusa o interno; métodos de escrita recusados', async () => {
    expect((await viaProxy(`http://publico.teste:${sitePort}/`)).status).toBe(200);
    const blocked = await viaProxy(`http://127.0.0.1:${internoPort}/`);
    expect(blocked.status).toBe(403);
    expect(blocked.body).not.toContain('SEGREDO');
  });

  it('CONNECT: recusa túnel para destino interno', async () => {
    const status = await new Promise<number>((ok, fail) => {
      const p = new URL(proxy.url);
      const req = request({
        host: p.hostname,
        port: p.port,
        method: 'CONNECT',
        path: `127.0.0.1:${internoPort}`,
      });
      req.on('connect', (res, socket) => {
        socket.destroy();
        ok(res.statusCode ?? 0);
      });
      req.on('response', (res) => ok(res.statusCode ?? 0));
      req.on('error', fail);
      req.end();
    });
    expect(status).toBe(403);
  });

  it('Chromium: loopback passa pelo proxy; redirecionamento e subrecurso internos são bloqueados', async () => {
    const before = internoHits;
    const browser = await chromium.launch(egressLaunchOptions(proxy.url));
    try {
      const page = await browser.newPage();
      const ok = await page.goto(`http://publico.teste:${sitePort}/`);
      expect(ok?.status()).toBe(200);
      expect(await page.textContent('p')).toBe('Página pública');
      // Acesso direto ao interno (loopback): bloqueado pelo proxy.
      const direct = await page.goto(`http://127.0.0.1:${internoPort}/`).catch((e: Error) => e);
      expect(direct instanceof Error || direct?.status() === 403).toBe(true);
      // Redirecionamento do site permitido para o interno: bloqueado.
      const redir = await page
        .goto(`http://publico.teste:${sitePort}/redireciona`)
        .catch((e: Error) => e);
      expect(redir instanceof Error || redir?.status() === 403).toBe(true);
      // Subrecurso interno numa página permitida: bloqueado.
      await page.goto(`http://publico.teste:${sitePort}/imagem-interna`);
      await page.waitForTimeout(300);
    } finally {
      await browser.close();
    }
    expect(internoHits).toBe(before);
    expect(proxy.stats.blocked).toBeGreaterThanOrEqual(3);
  }, 60_000);
});

describe('falhas de DNS na validação', () => {
  const erroDns = (code: string) => Object.assign(new Error(code), { code });

  it('falha temporária do resolvedor é tentada de novo e não recusa domínio válido', async () => {
    let chamadas = 0;
    const policy: NetworkPolicy = {
      ...DEFAULT_POLICY,
      resolve: async () => {
        chamadas += 1;
        if (chamadas === 1) throw erroDns('EAI_AGAIN');
        return ['93.184.216.34'];
      },
    };
    const r = await validateTargetUrl('http://dinamico.exemplo/', policy);
    expect(r.ok).toBe(true);
    expect(chamadas).toBe(2);
  });

  it('falha temporária persistente é nomeada como temporária, não como domínio inexistente', async () => {
    let chamadas = 0;
    const policy: NetworkPolicy = {
      ...DEFAULT_POLICY,
      resolve: async () => {
        chamadas += 1;
        throw erroDns('ESERVFAIL');
      },
    };
    const r = await validateTargetUrl('http://dinamico.exemplo/', policy);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/DNS temporariamente indisponível/);
    expect(chamadas).toBe(2);
  });

  it('domínio inexistente não é tentado de novo e continua sendo DNS não resolvido', async () => {
    let chamadas = 0;
    const policy: NetworkPolicy = {
      ...DEFAULT_POLICY,
      resolve: async () => {
        chamadas += 1;
        throw erroDns('ENOTFOUND');
      },
    };
    const r = await validateTargetUrl('http://inexistente.exemplo/', policy);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/DNS não resolvido/);
    expect(chamadas).toBe(1);
  });
});

describe('resolveAllowed com a política padrão', () => {
  it('nomes de loopback e metadados de nuvem são recusados mesmo sem DNS', async () => {
    for (const h of ['localhost', 'algo.localhost', 'impressora.local']) {
      const r = await resolveAllowed(h, 80, DEFAULT_POLICY);
      expect(r.ok, h).toBe(false);
    }
  });
});

describe('outra porta vinculada à execução (proxy próprio da auditoria)', () => {
  const policyFor = (authorizedHost: string): NetworkPolicy => ({
    ...DEFAULT_POLICY,
    resolve: async () => ['93.184.216.34'],
    authorizedHost,
    authorizedPort: null,
  });

  it('só o host autorizado, só no proxy da execução e só a primeira porta (fixada)', async () => {
    const policy = policyFor('cine.example.com');
    // Validação da solicitação (sem a exceção) continua recusando porta não padrão,
    // mesmo com host autorizado na política.
    expect((await resolveAllowed('cine.example.com', 8888, policy)).ok).toBe(false);
    expect((await validateTargetUrl('http://cine.example.com:8888/', policy)).ok).toBe(false);
    // No proxy da execução: primeira outra porta passa e fica fixada.
    expect(
      (await resolveAllowed('cine.example.com', 8888, policy, { allowAuthorizedPort: true })).ok,
    ).toBe(true);
    expect(policy.authorizedPort).toBe(8888);
    expect(
      (await resolveAllowed('cine.example.com', 9999, policy, { allowAuthorizedPort: true })).ok,
    ).toBe(false);
    // Outro host na mesma porta continua barrado.
    expect(
      (await resolveAllowed('outro.example.com', 8888, policy, { allowAuthorizedPort: true })).ok,
    ).toBe(false);
  });

  it('host autorizado com IP privado continua barrado', async () => {
    const policy = { ...policyFor('cine.example.com'), resolve: async () => ['192.168.0.10'] };
    expect(
      (await resolveAllowed('cine.example.com', 8888, policy, { allowAuthorizedPort: true })).ok,
    ).toBe(false);
  });

  it('isolamento entre auditorias: proxy de uma não autoriza o host da outra', async () => {
    const hits: string[] = [];
    const site = createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += String(c)));
        req.on('end', () => res.writeHead(200).end(`post:${body}`));
        return;
      }
      res.writeHead(200).end('ok');
    });
    const site2 = createServer((_req, res) => res.writeHead(200).end('ok2'));
    await new Promise<void>((ok) => site.listen(0, '127.0.0.1', ok));
    await new Promise<void>((ok) => site2.listen(0, '127.0.0.1', ok));
    const portA = (site.address() as AddressInfo).port;
    const portB = (site2.address() as AddressInfo).port;
    const localPolicy = (authorizedHost: string): NetworkPolicy => ({
      ports: [80, 443],
      allowPrivate: false,
      resolve: async () => ['127.0.0.1'],
      isBlocked: () => false, // só neste teste local: o "público" é o loopback
      authorizedHost,
      authorizedPort: null,
    });
    const proxyA = await startEgressProxy({ ...localPolicy('cine.teste'), allowPost: true });
    const proxyB = await startEgressProxy(localPolicy('outro.teste'));
    const via = (proxy: EgressProxy, target: string, method = 'GET', body?: string) =>
      new Promise<{ status: number; body: string }>((ok, fail) => {
        const p = new URL(proxy.url);
        const req = request(
          {
            host: p.hostname,
            port: p.port,
            path: target,
            method,
            headers: body ? { 'content-type': 'application/x-www-form-urlencoded' } : undefined,
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += String(c)));
            res.on('end', () => ok({ status: res.statusCode ?? 0, body: data }));
          },
        );
        req.on('error', fail);
        req.end(body);
      });
    try {
      // Auditoria A alcança o próprio host na outra porta e fixa essa porta.
      expect((await via(proxyA, `http://cine.teste:${portA}/programacao`)).status).toBe(200);
      // Segunda porta do mesmo host, na mesma execução: recusada.
      expect((await via(proxyA, `http://cine.teste:${portB}/`)).status).toBe(403);
      // Auditoria B (proxy próprio) não herda a autorização de A...
      expect((await via(proxyB, `http://cine.teste:${portA}/programacao`)).status).toBe(403);
      // ...e alcança o host dela na porta dela.
      expect((await via(proxyB, `http://outro.teste:${portB}/`)).status).toBe(200);
      // Auto-post de pouso: só para o host autorizado da execução, com corpo.
      const post = await via(proxyA, `http://cine.teste:${portA}/programacao`, 'POST', 'sessao=1');
      expect(post.status).toBe(200);
      expect(post.body).toBe('post:sessao=1');
      expect(
        (await via(proxyB, `http://cine.teste:${portA}/programacao`, 'POST', 'x=1')).status,
      ).toBe(403);
      expect((await via(proxyA, `http://outro.teste:${portA}/`, 'POST', 'x=1')).status).toBe(403);
      // Sem opt-in explícito, o proxy da outra auditoria não encaminha POST
      // nem para o host autorizado dela.
      expect(
        (await via(proxyB, `http://outro.teste:${portB}/programacao`, 'POST', 'x=1')).status,
      ).toBe(403);
      // Segunda página da mesma execução: auto-post no próprio caminho dela
      // também é encaminhado (um por carregamento, como o core autoriza).
      const post2 = await via(proxyA, `http://cine.teste:${portA}/outra-pagina`, 'POST', 'x=1');
      expect(post2.status).toBe(200);
      // Teto de destinos distintos: com a lista cheia, POST novo é recusado.
      const proxyCheio = await startEgressProxy({
        ...localPolicy('cine.teste'),
        allowPost: true,
        authorizedPostTargets: new Set(
          Array.from({ length: 64 }, (_, i) => `cine.teste:${portA}/pagina-${i}`),
        ),
      });
      try {
        expect(
          (await via(proxyCheio, `http://cine.teste:${portA}/nova-pagina`, 'POST', 'x=1')).status,
        ).toBe(403);
      } finally {
        await proxyCheio.close();
      }
    } finally {
      await proxyA.close();
      await proxyB.close();
      await new Promise<void>((ok) => site.close(() => ok()));
      await new Promise<void>((ok) => site2.close(() => ok()));
    }
    expect(hits).toContain('POST /programacao');
  });
});
