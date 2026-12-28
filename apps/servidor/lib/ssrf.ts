import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Proteção contra SSRF (M7). Endereços não públicos são recusados na solicitação e em cada
 * conexão do proxy de saída. Faixas documentadas em docs/planejamento/arquitetura-m7.md.
 */

const V4_BLOCKED: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function v4ToInt(ip: string): number {
  return ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

function v4Blocked(ip: string): boolean {
  const n = v4ToInt(ip);
  return V4_BLOCKED.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) === (v4ToInt(base) & mask);
  });
}

/** Expande um IPv6 em 8 grupos de 16 bits (aceita IPv4 embutido no final). */
function v6Groups(ip: string): number[] | null {
  let addr = ip
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .split('%')[0] as string;
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (v4?.[1]) {
    const n = v4ToInt(v4[1]);
    addr = addr.replace(v4[1], `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`);
  }
  const [head, tail] = addr.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  if (addr.split('::').length > 2) return null;
  const fill = tail !== undefined ? 8 - h.length - t.length : 0;
  const groups = [...h, ...Array<string>(Math.max(0, fill)).fill('0'), ...t].map((g) =>
    parseInt(g, 16),
  );
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff)
    ? groups
    : null;
}

function v6Blocked(ip: string): boolean {
  const g = v6Groups(ip);
  if (!g) return true; // não interpretável: recusa
  const [a, b, c, d, e, f, g6, g7] = g as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const embeddedV4 = `${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`;
  if (g.every((x) => x === 0)) return true; // ::
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0 && g6 === 0 && g7 === 1)
    return true; // ::1
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0xffff)
    return v4Blocked(embeddedV4); // ::ffff:v4
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0) return true; // ::v4 (obsoleto)
  if (a === 0x64 && b === 0xff9b && c === 0 && d === 0 && e === 0 && f === 0)
    return v4Blocked(embeddedV4); // NAT64
  if ((a & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA)
  if ((a & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((a & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
  if (a === 0x2001 && b === 0x0db8) return true; // documentação
  if (a === 0x0100 && b === 0 && c === 0 && d === 0) return true; // 100::/64 (descarte)
  return false;
}

/** true quando o IP não é público (ou não é IP válido). */
export function isBlockedIp(ip: string): boolean {
  const kind = isIP(ip.replace(/^\[|\]$/g, ''));
  if (kind === 4) return v4Blocked(ip);
  if (kind === 6) return v6Blocked(ip);
  return true;
}

export const BLOCKED_HOSTNAMES =
  /^(localhost|localhost\.localdomain|ip6-localhost|ip6-loopback)$|\.(localhost|local|internal|intranet|lan|home|corp|arpa)$/i;

export type Resolver = (host: string) => Promise<string[]>;

export const systemResolver: Resolver = async (host) =>
  (await dnsLookup(host, { all: true, verbatim: true })).map((r) => r.address);

export interface NetworkPolicy {
  /** Portas permitidas (padrão 80 e 443). */
  ports: readonly number[];
  /** Só para testes locais: permite endereços não públicos (nunca em produção). */
  allowPrivate: boolean;
  resolve: Resolver;
  /** Classificador de endereço (padrão: isBlockedIp). Substituível só em testes locais. */
  isBlocked?: (ip: string, port: number) => boolean;
  /**
   * Host do destino autorizado nesta execução (só na política do proxy criado
   * para aquela auditoria; nunca na política compartilhada de validação). Só
   * para ele outra porta é aceita, para seguir redirect/meta refresh do próprio
   * destino. IP público continua obrigatório.
   */
  authorizedHost?: string;
  /**
   * Primeira porta não padrão alcançada do host autorizado nesta execução,
   * fixada pelo proxy: uma segunda porta diferente é recusada. Mutável só
   * dentro da política da execução; nasce null a cada auditoria.
   */
  authorizedPort?: number | null;
  /**
   * Destinos de POST já encaminhados nesta execução (host:porta+caminho+
   * query), registrados pelo proxy com teto: cada página auditada pode ter o
   * seu auto-post de pouso no próprio caminho (um por carregamento, como a
   * guarda do core autoriza), mas a lista não cresce sem limite.
   */
  authorizedPostTargets?: Set<string>;
  /** POST só é encaminhado com autorização explícita do auto-post de pouso. */
  allowPost?: boolean;
  /** Destino pedido em https: HTTP claro para o host autorizado é recusado. */
  forbidHttpAuthorizedHost?: boolean;
}

export const DEFAULT_POLICY: NetworkPolicy = {
  ports: [80, 443],
  allowPrivate: false,
  resolve: systemResolver,
};

/**
 * Resolve o host e devolve um endereço permitido para conectar, ou o motivo da recusa. Todos os
 * endereços resolvidos precisam ser públicos (evita alternância entre registros).
 */
export async function resolveAllowed(
  host: string,
  port: number,
  policy: NetworkPolicy,
  options: { allowAuthorizedPort?: boolean } = {},
): Promise<{ ok: true; address: string } | { ok: false; reason: string }> {
  const h = host
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
  if (!policy.ports.includes(port)) {
    // Outra porta só no proxy da execução, só para o host autorizado nela e só
    // a primeira alcançada (fixada aqui, de forma síncrona antes de qualquer
    // await, para conexões concorrentes não fixarem portas diferentes). A
    // validação da solicitação nunca usa esta exceção: a URL pedida continua
    // tendo de estar em porta padrão.
    const authorizedHost = policy.authorizedHost
      ?.replace(/^\[|\]$/g, '')
      .replace(/\.$/, '')
      .toLowerCase();
    if (!options.allowAuthorizedPort || !authorizedHost || h !== authorizedHost) {
      return { ok: false, reason: `porta ${port} não permitida` };
    }
    if (policy.authorizedPort == null) policy.authorizedPort = port;
    else if (policy.authorizedPort !== port) {
      return { ok: false, reason: `porta ${port} não permitida` };
    }
  }
  if (!h) return { ok: false, reason: 'host vazio' };
  if (!policy.allowPrivate && BLOCKED_HOSTNAMES.test(h))
    return { ok: false, reason: `host interno (${h})` };
  let addresses: string[];
  if (isIP(h)) addresses = [h];
  else {
    // Falha temporária do resolvedor (EAI_AGAIN/ESERVFAIL/ETIMEOUT) não é domínio
    // inexistente: tenta de novo uma vez, porque um domínio dinâmico válido pode
    // falhar numa consulta e resolver na seguinte. Todos os endereços da resposta
    // continuam conferidos abaixo, e o proxy resolve de novo a cada conexão.
    const temporaria = (e: unknown) =>
      ['EAI_AGAIN', 'ESERVFAIL', 'ETIMEOUT', 'ECONNREFUSED'].includes(
        (e as { code?: string } | null)?.code ?? '',
      );
    try {
      addresses = await policy.resolve(h);
    } catch (e) {
      if (!temporaria(e)) return { ok: false, reason: 'DNS não resolvido' };
      await new Promise((ok) => setTimeout(ok, 300));
      try {
        addresses = await policy.resolve(h);
      } catch (e2) {
        return {
          ok: false,
          reason: temporaria(e2) ? 'DNS temporariamente indisponível' : 'DNS não resolvido',
        };
      }
    }
  }
  if (addresses.length === 0) return { ok: false, reason: 'DNS sem endereços' };
  if (!policy.allowPrivate) {
    const blockedFn = policy.isBlocked ?? ((ip: string) => isBlockedIp(ip));
    const blocked = addresses.find((a) => blockedFn(a, port));
    if (blocked) return { ok: false, reason: `endereço não público (${blocked})` };
  }
  return { ok: true, address: addresses[0] as string };
}

/** Validação da URL na solicitação de auditoria. */
export async function validateTargetUrl(
  raw: string,
  policy: NetworkPolicy,
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: 'URL inválida.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return { ok: false, reason: 'Apenas http e https são aceitos.' };
  if (url.username || url.password)
    return { ok: false, reason: 'URL com credenciais não é aceita.' };
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  const r = await resolveAllowed(url.hostname, port, policy);
  if (!r.ok) return { ok: false, reason: `Endereço recusado: ${r.reason}.` };
  url.hash = '';
  return { ok: true, url };
}
