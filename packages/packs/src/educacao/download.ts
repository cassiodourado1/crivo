import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect as tlsConnect } from 'node:tls';

/**
 * Download limitado de documentos (regra edu-documento-pdf). Diferente do APIRequestContext do
 * Playwright, que só entrega o corpo inteiro, aqui:
 * - o limite de bytes é imposto DURANTE a transferência (aborta ao exceder), e um
 *   Content-Length declarado acima do limite é recusado antes de ler o corpo;
 * - redirecionamentos não são seguidos automaticamente: cada Location é validado ANTES de
 *   qualquer nova requisição (mesma origem, http/https);
 * - com proxy de saída configurado (servidor do M7), a requisição passa por ele (HTTP em forma
 *   absoluta ou túnel CONNECT para HTTPS), herdando os bloqueios de SSRF do proxy.
 */
export interface DownloadLimits {
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
}

export interface DownloadOptions extends DownloadLimits {
  /** Origem permitida (a da página auditada). */
  origin: string;
  egressProxy?: string | undefined;
  userAgent?: string | undefined;
}

export type DownloadResult =
  | { ok: true; body: Buffer; finalUrl: string; contentType: string; redirects: number }
  | { ok: false; reason: string; requested: boolean };

class Abort extends Error {}

function once(url: URL, opts: DownloadOptions, signal: AbortSignal): Promise<IncomingMessage> {
  const headers = {
    'user-agent': opts.userAgent ?? 'validador-acessibilidade',
    accept: 'application/pdf,*/*;q=0.1',
  };
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  return new Promise((resolve, reject) => {
    const fail = (e: unknown) => reject(e instanceof Error ? e : new Error(String(e)));
    if (!opts.egressProxy) {
      const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
        url,
        { method: 'GET', headers, signal },
        resolve,
      );
      req.on('error', fail);
      req.end();
      return;
    }
    const proxy = new URL(opts.egressProxy);
    if (url.protocol === 'http:') {
      // HTTP pelo proxy: forma absoluta.
      const req = httpRequest(
        {
          host: proxy.hostname,
          port: proxy.port,
          method: 'GET',
          path: url.href,
          headers: { ...headers, host: url.host },
          signal,
        },
        resolve,
      );
      req.on('error', fail);
      req.end();
      return;
    }
    // HTTPS pelo proxy: túnel CONNECT e TLS com verificação do certificado do destino.
    const connect = httpRequest({
      host: proxy.hostname,
      port: proxy.port,
      method: 'CONNECT',
      path: `${url.hostname}:${port}`,
      signal,
    });
    connect.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        fail(new Error(`proxy recusou o destino (HTTP ${res.statusCode})`));
        return;
      }
      const tls = tlsConnect({ socket, servername: url.hostname });
      const req = httpsRequest(
        {
          host: url.hostname,
          port,
          path: `${url.pathname}${url.search}`,
          method: 'GET',
          headers,
          createConnection: () => tls,
          signal,
        },
        resolve,
      );
      req.on('error', fail);
      req.end();
    });
    connect.on('error', fail);
    connect.end();
  });
}

/** Lê o corpo com limite imposto durante a transferência. */
function readLimited(
  res: IncomingMessage,
  maxBytes: number,
  controller: AbortController,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    res.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        controller.abort();
        res.destroy();
        reject(new Abort(`acima do limite de ${maxBytes} bytes (transferência interrompida)`));
        return;
      }
      chunks.push(chunk);
    });
    res.on('end', () => resolve(Buffer.concat(chunks)));
    res.on('error', (e) => reject(e));
  });
}

export async function downloadLimited(raw: string, opts: DownloadOptions): Promise<DownloadResult> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'endereço inválido', requested: false };
  }
  const allowed = (u: URL) =>
    (u.protocol === 'http:' || u.protocol === 'https:') &&
    u.origin === opts.origin &&
    !u.username &&
    !u.password;
  if (!allowed(url)) return { ok: false, reason: 'fora da origem auditada', requested: false };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    for (let hop = 0; ; hop += 1) {
      const res = await once(url, opts, controller.signal);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (hop >= opts.maxRedirects)
          return { ok: false, reason: 'redirecionamentos demais', requested: true };
        let next: URL;
        try {
          next = new URL(res.headers.location, url);
        } catch {
          return { ok: false, reason: 'redirecionamento inválido', requested: true };
        }
        // Validação ANTES de seguir: o destino fora da origem nunca é requisitado.
        if (!allowed(next)) {
          return {
            ok: false,
            reason: `redirecionado para fora da origem (${next.origin}); destino não requisitado`,
            requested: true,
          };
        }
        url = next;
        continue;
      }
      if (status !== 200) {
        res.resume();
        return { ok: false, reason: `HTTP ${status}`, requested: true };
      }
      const declared = Number(res.headers['content-length'] ?? 'NaN');
      if (Number.isFinite(declared) && declared > opts.maxBytes) {
        res.destroy();
        return {
          ok: false,
          reason: `${declared} bytes declarados, acima do limite (corpo não lido)`,
          requested: true,
        };
      }
      const body = await readLimited(res, opts.maxBytes, controller);
      return {
        ok: true,
        body,
        finalUrl: url.href,
        contentType: String(res.headers['content-type'] ?? ''),
        redirects: hop,
      };
    }
  } catch (error) {
    if (error instanceof Abort) return { ok: false, reason: error.message, requested: true };
    const timedOut = controller.signal.aborted;
    return {
      ok: false,
      reason: timedOut
        ? `tempo máximo de ${opts.timeoutMs} ms excedido`
        : error instanceof Error
          ? (error.message.split('\n')[0] ?? 'erro')
          : String(error),
      requested: true,
    };
  } finally {
    clearTimeout(timer);
  }
}
