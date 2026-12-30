import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { resolveAllowed, type NetworkPolicy } from './ssrf.ts';

/** Teto de destinos distintos de auto-post por execução (um por página). */
export const MAX_AUTHORIZED_POST_TARGETS = 64;

/**
 * Proxy de saída do worker (M7). Um proxy por execução de auditoria (ver fila.ts),
 * fechado ao fim dela: a autorização de outra porta vale só para o host daquela
 * auditoria, só durante ela e só para a primeira porta alcançada. Todo o tráfego
 * do Chromium e da descoberta passa por aqui: CONNECT (HTTPS) e HTTP em forma
 * absoluta. Cada conexão resolve o DNS, recusa endereço não público e conecta ao
 * **IP verificado** (não ao nome), o que impede DNS rebinding entre a verificação
 * e a conexão. Escuta só no loopback. Não registra URLs: só contadores.
 */
export interface EgressProxy {
  url: string;
  stats: { allowed: number; blocked: number };
  /** Fecha com graça limitada (padrão 5 s): nunca espera para sempre. */
  close(gracaMs?: number): Promise<void>;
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
/** Teto do corpo do único auto-post de pouso encaminhado (ver guarda do core). */
const MAX_POST_BYTES = 1_048_576;

function deny(socket: Socket, status = '403 Forbidden'): void {
  socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
}

export async function startEgressProxy(
  policy: NetworkPolicy,
  timeoutMs = 10_000,
): Promise<EgressProxy> {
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
      // POST só para o host autorizado desta execução (o auto-post de pouso que
      // a guarda do core já estreitou: quadro principal, próprio caminho, uma
      // vez por carregamento). Sem host autorizado, escrita continua recusada.
      const authorizedHost = policy.authorizedHost
        ?.replace(/^\[|\]$/g, '')
        .replace(/\.$/, '')
        .toLowerCase();
      const isPost = req.method === 'POST';
      if (
        (policy.forbidHttpAuthorizedHost === true &&
          authorizedHost !== undefined &&
          target.hostname.toLowerCase().replace(/\.$/, '') === authorizedHost) ||
        target.protocol !== 'http:' ||
        (req.method !== 'GET' && req.method !== 'HEAD' && !isPost) ||
        (isPost &&
          (policy.allowPost !== true ||
            !authorizedHost ||
            target.hostname.toLowerCase().replace(/\.$/, '') !== authorizedHost ||
            !!target.username ||
            !!target.password ||
            !(req.headers['content-type'] ?? '')
              .toLowerCase()
              .startsWith('application/x-www-form-urlencoded')))
      ) {
        stats.blocked += 1;
        res.writeHead(403).end();
        return;
      }
      const port = target.port ? Number(target.port) : 80;
      if (isPost) {
        const postTarget = `${target.hostname.toLowerCase()}:${port}${target.pathname}${target.search}`;
        policy.authorizedPostTargets ??= new Set<string>();
        if (!policy.authorizedPostTargets.has(postTarget)) {
          // Teto de destinos distintos por execução: páginas auditadas têm
          // um auto-post cada; além do teto, POST novo é recusado.
          if (policy.authorizedPostTargets.size >= MAX_AUTHORIZED_POST_TARGETS) {
            stats.blocked += 1;
            res.writeHead(403).end();
            return;
          }
          policy.authorizedPostTargets.add(postTarget);
        }
      }
      const allowed = await resolveAllowed(target.hostname, port, policy, {
        allowAuthorizedPort: true,
      });
      if (!allowed.ok) {
        stats.blocked += 1;
        res.writeHead(403).end();
        return;
      }
      stats.allowed += 1;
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
      if (isPost) {
        // Encaminha o corpo com teto: acima dele, corta dos dois lados sem
        // entregar o excedente ao destino.
        let sent = 0;
        req.on('data', (chunk: Buffer) => {
          sent += chunk.length;
          if (sent > MAX_POST_BYTES) {
            stats.blocked += 1;
            upstream.destroy();
            req.destroy();
            if (!res.headersSent) res.writeHead(413);
            res.end();
            return;
          }
          upstream.write(chunk);
        });
        req.on('end', () => upstream.end());
        req.on('error', () => upstream.destroy());
      } else {
        upstream.end();
      }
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
      const allowed = await resolveAllowed(m[1], port, policy, { allowAuthorizedPort: true });
      if (!allowed.ok) {
        stats.blocked += 1;
        deny(client);
        return;
      }
      stats.allowed += 1;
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

  // Abertura com prazo e erro explícito (caso 03): listen pendurado ou com
  // erro não pode deixar a auditoria sem prazo nem sem estado terminal.
  await new Promise<void>((ok, reject) => {
    const timer = setTimeout(
      () => {
        server.close(() => undefined);
        reject(new Error(`Proxy de saída não abriu em ${timeoutMs} ms.`));
      },
      Math.max(0, timeoutMs),
    );
    server.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.listen(0, '127.0.0.1', () => {
      clearTimeout(timer);
      ok();
    });
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    stats,
    close: (gracaMs = 5_000) =>
      new Promise<void>((ok) => {
        // Graça limitada: conexão que não fecha não segura o terminal; as
        // conexões são derrubadas e o retorno acontece no fim da graça.
        const timer = setTimeout(ok, Math.max(0, gracaMs));
        server.closeAllConnections();
        server.close(() => {
          clearTimeout(timer);
          ok();
        });
      }),
  };
}
