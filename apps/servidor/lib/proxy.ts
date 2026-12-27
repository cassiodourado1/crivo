import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { resolveAllowed, type NetworkPolicy } from './ssrf.ts';

/**
 * Proxy de saída do worker (M7). Todo o tráfego do Chromium e da descoberta passa por aqui:
 * CONNECT (HTTPS) e HTTP em forma absoluta. Cada conexão resolve o DNS, recusa endereço não
 * público e conecta ao **IP verificado** (não ao nome), o que impede DNS rebinding entre a
 * verificação e a conexão. Escuta só no loopback. Não registra URLs: só contadores.
 */
export interface EgressProxy {
  url: string;
  stats: { allowed: number; blocked: number };
  close(): Promise<void>;
}

const HOP_BY_HOP = [
  'proxy-connection',
  'proxy-authorization',
  'connection',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];
const TIMEOUT_MS = 30_000;

function deny(socket: Socket, status = '403 Forbidden'): void {
  socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
}

export async function startEgressProxy(policy: NetworkPolicy): Promise<EgressProxy> {
  policy.authorizedHosts ??= new Set<string>();
  const stats = { allowed: 0, blocked: 0 };
  const server: Server = createServer((req, res) => {
    // HTTP em forma absoluta (http://host/caminho). Só GET e HEAD.
    void (async () => {
      let target: URL;
      try {
        target = new URL(req.url ?? '');
      } catch {
        res.writeHead(400).end();
        return;
      }
      if (target.protocol !== 'http:' || (req.method !== 'GET' && req.method !== 'HEAD')) {
        stats.blocked += 1;
        res.writeHead(403).end();
        return;
      }
      const port = target.port ? Number(target.port) : 80;
      const allowed = await resolveAllowed(target.hostname, port, policy);
      if (!allowed.ok) {
        stats.blocked += 1;
        res.writeHead(403).end();
        return;
      }
      stats.allowed += 1;
      if (policy.ports.includes(port))
        policy.authorizedHosts?.add(target.hostname.toLowerCase().replace(/\.$/, ''));
      const headers: Record<string, string | string[]> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined && !HOP_BY_HOP.includes(k.toLowerCase())) headers[k] = v;
      }
      headers.host = target.host;
      const upstream = httpRequest(
        {
          host: allowed.address,
          port,
          method: req.method,
          path: `${target.pathname}${target.search}`,
          headers,
          timeout: TIMEOUT_MS,
        },
        (up: IncomingMessage) => {
          const out: Record<string, string | string[]> = {};
          for (const [k, v] of Object.entries(up.headers)) {
            if (v !== undefined && !HOP_BY_HOP.includes(k.toLowerCase())) out[k] = v;
          }
          res.writeHead(up.statusCode ?? 502, out);
          up.pipe(res);
        },
      );
      upstream.on('timeout', () => upstream.destroy());
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      upstream.end();
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  server.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => {
    void (async () => {
      const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(req.url ?? '');
      if (!m?.[1] || !m[2]) {
        stats.blocked += 1;
        deny(client, '400 Bad Request');
        return;
      }
      const port = Number(m[2]);
      const allowed = await resolveAllowed(m[1], port, policy);
      if (!allowed.ok) {
        stats.blocked += 1;
        deny(client);
        return;
      }
      stats.allowed += 1;
      if (policy.ports.includes(port))
        policy.authorizedHosts?.add(m[1].toLowerCase().replace(/\.$/, ''));
      const upstream = connect({ host: allowed.address, port, timeout: TIMEOUT_MS }, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      const close = () => {
        upstream.destroy();
        client.destroy();
      };
      upstream.on('timeout', close);
      upstream.on('error', () => (client.writable ? deny(client, '502 Bad Gateway') : close()));
      client.on('error', close);
    })().catch(() => client.destroy());
  });

  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    stats,
    close: () =>
      new Promise<void>((ok) => {
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}
