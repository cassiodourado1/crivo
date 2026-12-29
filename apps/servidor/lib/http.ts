import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, normalize, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  contarSessoesAnonimasAdmitidasHora,
  CONTATO_SESSION_HOURS,
  inserirSessaoAnonima,
  criarSessaoContato,
  ANONYMOUS_SESSION_HOURS,
  csrfOk,
  login,
  logout,
  SESSION_HOURS,
  segundosParaVagaAnonima,
  sessaoContatoFromToken,
  sessionFromToken,
} from './auth.ts';
import type { Config } from './config.ts';
import { assuntoValido, chaveSessaoContato, registrarContato, validarContato } from './contato.ts';
import { h, type VNodeChild } from 'vue';
import { Link, Mensagem } from './ui/componentes.ts';
import { DIAGNOSTICO_MODULOS } from './ui/dados.ts';
import { DetalhePagina } from './ui/paginas/detalhe.ts';
import {
  LandingPagina,
  NavegacaoLanding,
  VALORES_CONTATO_VAZIOS,
  type EstadoContato,
} from './ui/paginas/landing.ts';
import { LoginPagina } from './ui/paginas/login.ts';
import { MensagemPagina } from './ui/paginas/mensagem.ts';
import { PainelPagina } from './ui/paginas/painel.ts';
import { renderPagina, type Pagina } from './ui/render.ts';
import { log } from './log.ts';
import { processarNotificacoes } from './notificacao.ts';
import {
  createShare,
  listAudits,
  listShares,
  ownAudit,
  partialReportDir,
  partialReportExists,
  removeAudit,
  reportDir,
  reportExists,
  admitirAuditoria,
  prepararAuditoria,
  requestAudit,
  lerProgresso,
  lerResumo,
  resolveShare,
  revokeShare,
} from './servico.ts';
import type { NetworkPolicy } from './ssrf.ts';

export const PANEL_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
export const REPORT_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'";
const AREAS_PUBLICAS = new Set([
  'seguranca',
  'privacidade',
  'seo',
  'tracking',
  'ecommerce',
  'desempenho',
  'educacao',
  'emag',
]);

function auditoriasRecentesLanding(db: DatabaseSync, userId: number) {
  return listAudits(db, userId)
    .slice(0, 5)
    .map(({ id, status, criada }) => ({
      id,
      status,
      criada,
    }));
}

const LANDING_IMAGES: Record<string, URL> = {
  '/imagens/crivo-acessibilidade.jpg': new URL(
    '../assets/crivo-acessibilidade.jpg',
    import.meta.url,
  ),
  '/imagens/crivo-mobile.jpg': new URL('../assets/crivo-mobile.jpg', import.meta.url),
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
};

/** Mensagens por código fixo (nunca texto vindo da URL). */
const MSG: Record<string, string> = {
  solicitada: 'Auditoria colocada na fila.',
  removida: 'Auditoria e relatório removidos.',
  revogado: 'Link de compartilhamento revogado.',
  saiu: 'Sessão encerrada.',
};

export { esc } from './html.ts';

function baseHeaders(res: ServerResponse, csp: string): void {
  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cache-Control', 'no-store');
}

/**
 * Compara a origem com o Host após normalizar caixa e portas padrão. Em produção
 * (cookie Secure, HTTPS na frente) a origem precisa ser https, sem aceitar o
 * protocolo que o próprio pedido declarar para rebaixar a checagem.
 */
function mesmaOrigem(origin: string, host: string | undefined, exigirHttps: boolean): boolean {
  if (!host) return false;
  try {
    const origem = new URL(origin);
    if (origem.protocol !== 'http:' && origem.protocol !== 'https:') return false;
    if (exigirHttps && origem.protocol !== 'https:') return false;
    return new URL(`${origem.protocol}//${host}`).origin === origem.origin;
  } catch {
    return false;
  }
}

async function page(
  res: ServerResponse,
  status: number,
  titulo: string,
  corpo: VNodeChild,
  navegacao?: VNodeChild,
  robots: Pagina['robots'] = 'noindex',
  atualizarEm?: number,
  script?: Pagina['script'],
): Promise<void> {
  const html = await renderPagina({
    titulo,
    robots,
    navegacao,
    corpo,
    atualizarEm,
    ...(script ? { script } : {}),
  });
  baseHeaders(res, PANEL_CSP);
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
}

/** Cookie de sessão: HttpOnly e SameSite=Strict; Secure conforme a configuração. */
const sidCookie = (token: string, cfg: Config, hours = SESSION_HOURS) =>
  `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${hours * 3600}${cfg.cookieSecure ? '; Secure' : ''}`;

const redirect = (res: ServerResponse, to: string) => {
  baseHeaders(res, PANEL_CSP);
  res.writeHead(303, { location: to }).end();
};

function cookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** Teto do corpo codificado: mensagem de 2.000 caracteres Unicode cabe com folga. */
export const LIMITE_CORPO_BYTES = 32 * 1024;

export class CorpoGrandeError extends Error {
  readonly codigo = 'corpo-grande';
}

async function form(req: IncomingMessage): Promise<Record<string, string>> {
  const type = req.headers['content-type'] ?? '';
  if (!type.startsWith('application/x-www-form-urlencoded')) return {};
  const partes: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.length;
    if (total > LIMITE_CORPO_BYTES) throw new CorpoGrandeError('corpo grande demais');
    partes.push(buf);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(partes).toString('utf8')));
}

const UUID_ENVIO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function estadoContatoPadrao(assunto = ''): EstadoContato {
  return {
    envioId: randomUUID(),
    valores: { ...VALORES_CONTATO_VAZIOS, assunto },
    erros: {},
    erroGeral: null,
    sucesso: false,
  };
}

export interface AppDeps {
  db: DatabaseSync;
  cfg: Config;
  policy: NetworkPolicy;
}

async function serveReport(
  res: ServerResponse,
  cfg: Config,
  auditId: string,
  rest: string,
  shared: boolean,
  reportRoot?: string,
): Promise<void> {
  const root = reportRoot ?? reportDir(cfg, auditId);
  let rel: string;
  try {
    rel = decodeURIComponent(rest || 'index.html');
  } catch {
    res.writeHead(400).end();
    return;
  }
  const file = normalize(resolve(root, rel));
  const ext = extname(file).toLowerCase();
  if (!file.startsWith(root + sep) || !TYPES[ext] || rel.includes('\0')) {
    res.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(file);
    baseHeaders(res, REPORT_CSP);
    if (shared) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.writeHead(200, {
      'content-type': TYPES[ext] as string,
      ...(ext === '.pdf' ? { 'content-disposition': 'inline' } : {}),
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}

export function createApp({ db, cfg, policy }: AppDeps): Server {
  const css = readFile(new URL('./painel.css', import.meta.url), 'utf8');
  // Aviso de contato: tenta na subida e a cada minuto; falha só agenda retry.
  const tentarNotificar = () =>
    void processarNotificacoes(db, cfg).catch(() => log('contato_notificacao_erro'));
  if (cfg.emailNotificacao) {
    tentarNotificar();
    const timer = setInterval(tentarNotificar, 60_000);
    timer.unref();
  }
  return createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://servidor');
      const path = url.pathname;
      const method = req.method ?? 'GET';
      // POST de outra origem (inclui login CSRF): recusado quando o navegador informa Origin.
      // Origin "null" e o que o navegador manda com Referrer-Policy: no-referrer:
      // nao e origem divergente, e ausencia de informacao. So passa em rota com
      // protecao propria: CSRF de sessao no contato e nas acoes, token de
      // pre-sessao no login. Origem divergente explicita continua recusada.
      if (method === 'POST' && req.headers.origin && req.headers.origin !== 'null') {
        // Origem pública configurada (proxy/túnel que reescreve o Host):
        // é ela que valida o Origin, não o formato do Host recebido.
        // Sem configuração, /analisar atrás de proxy com Host interno exato
        // (loopback/privado literal) segue protegido pelo CSRF; nome público
        // que só começa com "localhost" não é interno.
        const hostname = (req.headers.host ?? '')
          .replace(/:\d+$/, '')
          .replace(/^\[(.*)\]$/, '$1')
          .toLowerCase();
        const hostInterno =
          hostname === 'localhost' ||
          hostname === '::1' ||
          /^127\.\d+\.\d+\.\d+$/.test(hostname) ||
          /^10\.\d+\.\d+\.\d+$/.test(hostname) ||
          /^192\.168\.\d+\.\d+$/.test(hostname) ||
          /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(hostname);
        const origemOk = cfg.origemPublica
          ? req.headers.origin === cfg.origemPublica
          : (path === '/analisar' && hostInterno) ||
            mesmaOrigem(req.headers.origin, req.headers.host, cfg.cookieSecure);
        if (!origemOk) {
          res.writeHead(403).end();
          return;
        }
      }
      const sid = cookies(req).sid;
      const session = sessionFromToken(db, sid);
      const sessaoContato = sessaoContatoFromToken(db, cookies(req).contato_sid);
      const segredoConfere = (esperado: string | undefined, enviado: string | undefined) => {
        if (!esperado || !enviado) return false;
        const a = Buffer.from(esperado);
        const b = Buffer.from(enviado);
        return a.length === b.length && timingSafeEqual(a, b);
      };
      const mensagemSessaoExpirada = (formulario: 'analise' | 'contato' = 'analise') =>
        MensagemPagina({
          titulo:
            formulario === 'contato'
              ? 'Não foi possível validar a mensagem'
              : 'Não foi possível validar a análise',
          children: h('p', { class: 'leading-relaxed' }, [
            'A sessão do formulário expirou ou não está mais disponível. ',
            Link({
              href: formulario === 'contato' ? '/#contato' : '/#analisar',
              children:
                formulario === 'contato'
                  ? 'Recarregue o formulário de contato'
                  : 'Recarregue o formulário de análise',
            }),
            ' e tente novamente.',
          ]),
        });
      // Landing em um lugar só: GET, erro de análise e erro ou limite de contato.
      const paginaLanding = (opcoes: {
        status: number;
        sessao: typeof session;
        msg?: string | null;
        erro?: string | null;
        urlInicial?: string;
        areaInicial?: string;
        contato: EstadoContato;
      }) => {
        const acrescentarCookie = (cookie: string) => {
          const existentes = res.getHeader('Set-Cookie');
          res.setHeader(
            'Set-Cookie',
            existentes
              ? [...(Array.isArray(existentes) ? existentes : [String(existentes)]), cookie]
              : cookie,
          );
        };
        // Sem sessão, o formulário de análise usa token CSRF de pré-sessão
        // (cookie próprio, 1 hora): abrir a landing não cria usuário anônimo
        // nem consome a cota global; a sessão só nasce no POST admitido.
        // Token existente bem formado é reaproveitado para não invalidar
        // outra aba aberta da mesma pessoa.
        let csrfAnalise: string | null = null;
        if (!opcoes.sessao) {
          const existente = cookies(req).csrf_analise ?? '';
          if (/^[A-Za-z0-9_-]{32}$/.test(existente)) {
            csrfAnalise = existente;
          } else {
            csrfAnalise = randomBytes(24).toString('base64url');
            acrescentarCookie(
              `csrf_analise=${csrfAnalise}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600${cfg.cookieSecure ? '; Secure' : ''}`,
            );
          }
        }
        // Sessão de contato separada: esgotar a cota de análise anônima não
        // derruba o formulário, que é o canal principal.
        let csrfContato = sessaoContato?.csrf ?? null;
        if (!csrfContato) {
          const nova = criarSessaoContato(db, cfg.limiteSessoesContatoHora);
          if (nova) {
            csrfContato = nova.sessao.csrf;
            acrescentarCookie(
              `contato_sid=${nova.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${CONTATO_SESSION_HOURS * 3600}${cfg.cookieSecure ? '; Secure' : ''}`,
            );
          }
        }
        return page(
          res,
          opcoes.status,
          'Auditoria técnica de sites',
          LandingPagina({
            msg: opcoes.msg ?? null,
            sessao: opcoes.sessao,
            csrfAnalise,
            auditoriasRecentes: opcoes.sessao?.anonimo
              ? auditoriasRecentesLanding(db, opcoes.sessao.userId)
              : [],
            erro: opcoes.erro ?? null,
            limitePorDia: cfg.limiteUsuarioDia,
            limitePorDominio: cfg.limiteDominioDia,
            ...(opcoes.urlInicial !== undefined ? { urlInicial: opcoes.urlInicial } : {}),
            ...(opcoes.areaInicial !== undefined ? { areaInicial: opcoes.areaInicial } : {}),
            contato: opcoes.contato,
            csrfContato,
          }),
          NavegacaoLanding(Boolean(opcoes.sessao && !opcoes.sessao.anonimo)),
          'index,follow',
          undefined,
          'seletor',
        );
      };

      // Pedido de análise pública. A validação assíncrona (URL/DNS) roda
      // antes de qualquer contagem: pedido pendente ou recusado não bloqueia
      // outro visitante. A vaga da cota global só nasce na transação que
      // grava sessão nova + auditoria admitida.
      const prepararAnalisePublica = (f: Record<string, string>) => {
        const areaGratuita = AREAS_PUBLICAS.has(f.areaGratuita ?? '') ? (f.areaGratuita ?? '') : '';
        const modulosGratuitos = DIAGNOSTICO_MODULOS.filter(({ id }) => id === areaGratuita);
        return prepararAuditoria(cfg, policy, {
          url: f.url ?? '',
          paginas: '1',
          declaracao: f.declaracao === '1',
          opcoes: {
            pacoteEducacao: ['educacao', 'emag'].includes(areaGratuita),
            inspecionarPdf: false,
            instituicaoFederal: areaGratuita === 'emag',
            desempenho: areaGratuita === 'desempenho',
            diagnostico: modulosGratuitos.length > 0,
            diagnosticoModulos: modulosGratuitos.map(({ id }) => id),
            permitirAutoPostPouso: false,
          },
        }).then((preparo) => ({ preparo, areaGratuita }));
      };
      const erroAnalisePublica = (
        status: number,
        sessao: typeof session,
        erro: string,
        f: Record<string, string>,
        areaGratuita: string,
      ) =>
        paginaLanding({
          status,
          sessao,
          erro,
          urlInicial: f.url ?? '',
          areaInicial: areaGratuita,
          contato: estadoContatoPadrao(),
        });
      const analisarComSessao = async (
        sessaoEfetiva: NonNullable<typeof session>,
        f: Record<string, string>,
      ) => {
        const { preparo, areaGratuita } = await prepararAnalisePublica(f);
        if (!preparo.ok)
          return erroAnalisePublica(400, sessaoEfetiva, preparo.reason, f, areaGratuita);
        const r = admitirAuditoria(db, cfg, sessaoEfetiva.userId, preparo.preparada);
        if (!r.ok) return erroAnalisePublica(400, sessaoEfetiva, r.reason, f, areaGratuita);
        log('analise_publica_solicitada', { auditoria: r.id, usuario: sessaoEfetiva.userId });
        return redirect(res, `/auditorias/${r.id}`);
      };
      const analisarSemSessao = async (f: Record<string, string>) => {
        const { preparo, areaGratuita } = await prepararAnalisePublica(f);
        if (!preparo.ok) return erroAnalisePublica(400, null, preparo.reason, f, areaGratuita);
        // Admissão atômica: cota, sessão nova e auditoria na mesma transação.
        db.exec('BEGIN IMMEDIATE');
        try {
          if (contarSessoesAnonimasAdmitidasHora(db) >= cfg.limiteAnonimosHora) {
            const segundos = segundosParaVagaAnonima(db, cfg.limiteAnonimosHora) ?? 3600;
            db.exec('ROLLBACK');
            const minutos = Math.max(1, Math.ceil(segundos / 60));
            res.setHeader('Retry-After', String(segundos));
            return erroAnalisePublica(
              429,
              null,
              `O limite de análises gratuitas foi atingido. Tente novamente em cerca de ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`,
              f,
              areaGratuita,
            );
          }
          const nova = inserirSessaoAnonima(db);
          const r = admitirAuditoria(db, cfg, nova.session.userId, preparo.preparada);
          if (!r.ok) {
            db.exec('ROLLBACK');
            return erroAnalisePublica(400, null, r.reason, f, areaGratuita);
          }
          db.exec('COMMIT');
          log('analise_publica_solicitada', { auditoria: r.id, usuario: nova.session.userId });
          res.setHeader('Set-Cookie', sidCookie(nova.token, cfg, ANONYMOUS_SESSION_HOURS));
          return redirect(res, `/auditorias/${r.id}`);
        } catch (e) {
          try {
            db.exec('ROLLBACK');
          } catch {
            // Transação já encerrada; o erro original é o que importa.
          }
          throw e;
        }
      };

      if (path === '/estilo.css' && method === 'GET') {
        baseHeaders(res, PANEL_CSP);
        res.setHeader('Cache-Control', 'no-store');
        res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' }).end(await css);
        return;
      }

      if (path === '/progresso.js' && method === 'GET') {
        baseHeaders(res, PANEL_CSP);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
        res.end(await readFile(new URL('./ui/paginas/progresso.js', import.meta.url)));
        return;
      }

      if (path === '/seletor.js' && method === 'GET') {
        baseHeaders(res, PANEL_CSP);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
        res.end(await readFile(new URL('./ui/paginas/seletor.js', import.meta.url)));
        return;
      }

      const apiProgresso = /^\/auditorias\/([0-9a-f-]{36})\/progresso\.json$/.exec(path);
      if (apiProgresso && method === 'GET') {
        if (!session) {
          baseHeaders(res, PANEL_CSP);
          res.writeHead(404).end();
          return;
        }
        const audit = ownAudit(db, session.userId, apiProgresso[1] as string);
        if (!audit) {
          baseHeaders(res, PANEL_CSP);
          res.writeHead(404).end();
          return;
        }
        const emAndamento = audit.status === 'fila' || audit.status === 'executando';
        const progresso = emAndamento ? await lerProgresso(cfg, audit.id) : null;
        const parcialDisponivel = emAndamento && (await partialReportExists(cfg, audit.id));
        baseHeaders(res, PANEL_CSP);
        res.setHeader('Cache-Control', 'no-store');
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ status: audit.status, progresso, parcialDisponivel }));
        return;
      }

      const landingImage = LANDING_IMAGES[path];
      if (landingImage && method === 'GET') {
        baseHeaders(res, PANEL_CSP);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.writeHead(200, { 'content-type': 'image/jpeg' }).end(await readFile(landingImage));
        return;
      }

      // Link compartilhado: só lê arquivos. Nunca dispara auditoria.
      const share = /^\/r\/([A-Za-z0-9_-]{43})(\/.*)?$/.exec(path);
      if (share) {
        if (method !== 'GET' && method !== 'HEAD') {
          res.writeHead(405, { allow: 'GET, HEAD' }).end();
          return;
        }
        const audit = resolveShare(db, share[1] as string);
        if (!audit || !(await reportExists(cfg, audit.id))) {
          await page(
            res,
            404,
            'Link indisponível',
            MensagemPagina({
              titulo: 'Link indisponível',
              children: h('p', null, 'O link não existe, expirou ou foi revogado.'),
            }),
          );
          return;
        }
        if (!share[2]) {
          redirect(res, `/r/${share[1]}/`);
          return;
        }
        await serveReport(res, cfg, audit.id, share[2].slice(1), true);
        return;
      }

      if (path === '/' && method === 'GET') {
        const assuntoPedido = url.searchParams.get('assunto') ?? '';
        const querContato =
          url.searchParams.get('msg') === 'contato' ||
          url.searchParams.get('contato') === '1' ||
          assuntoValido(assuntoPedido);
        if (session && !session.anonimo && !querContato) return redirect(res, '/painel');
        // Abrir a landing não cria sessão anônima nem consome a cota global:
        // crawler, preview de link e monitor não podem esgotar a análise
        // gratuita de quem vem depois. A sessão nasce no POST /analisar.
        const sessao = session;
        const contato = estadoContatoPadrao(assuntoValido(assuntoPedido) ? assuntoPedido : '');
        contato.sucesso = url.searchParams.get('msg') === 'contato';
        return paginaLanding({
          status: 200,
          sessao,
          msg: MSG[url.searchParams.get('msg') ?? ''] ?? null,
          contato,
        });
      }

      const paginaLogin = (status: number, erro: string | null) => {
        const token = randomBytes(24).toString('base64url');
        res.setHeader(
          'Set-Cookie',
          `csrf_login=${token}; HttpOnly; SameSite=Strict; Path=/entrar; Max-Age=3600${cfg.cookieSecure ? '; Secure' : ''}`,
        );
        return page(res, status, 'Entrar', LoginPagina({ erro, csrfLogin: token }));
      };

      if (path === '/entrar' && method === 'GET') {
        if (session && !session.anonimo) return redirect(res, '/painel');
        return paginaLogin(200, null);
      }

      if (path === '/entrar' && method === 'POST') {
        const f = await form(req);
        // Token de pré-sessão contra login CSRF, inclusive com Origin null.
        if (!segredoConfere(cookies(req).csrf_login, f.csrfLogin)) {
          return paginaLogin(
            403,
            'Não foi possível validar o acesso. Recarregue a página de entrada e tente de novo.',
          );
        }
        const r = await login(db, f.email ?? '', f.senha ?? '');
        if (!r.ok) return paginaLogin(401, r.reason);
        log('login', { usuario: r.session.userId });
        res.setHeader('Set-Cookie', sidCookie(r.token, cfg));
        return redirect(res, '/painel');
      }

      if (path === '/contato' && method === 'POST') {
        const f = await form(req);
        const csrfUsado =
          sessaoContato && segredoConfere(sessaoContato.csrf, f.csrf)
            ? sessaoContato.csrf
            : session && !session.anonimo && csrfOk(session, f.csrf)
              ? session.csrf
              : null;
        if (!csrfUsado) {
          return page(
            res,
            403,
            'Sessão expirada',
            mensagemSessaoExpirada('contato'),
            NavegacaoLanding(Boolean(session && !session.anonimo)),
            'noindex',
          );
        }
        // Honeypot preenchido: robô. Não grava e responde como sucesso.
        if ((f.confirmacaoExtra ?? '').trim() !== '') {
          log('contato_descartado');
          return redirect(res, '/?msg=contato');
        }
        const envioId = UUID_ENVIO.test(f.envioId ?? '') ? (f.envioId as string) : randomUUID();
        const { valores, erros } = validarContato({
          nome: f.nome ?? '',
          email: f.email ?? '',
          empresaSite: f.empresaSite ?? '',
          assunto: f.assunto ?? '',
          mensagem: f.mensagem ?? '',
        });
        if (Object.keys(erros).length > 0) {
          return paginaLanding({
            status: 400,
            sessao: session ?? null,
            contato: { envioId, valores, erros, erroGeral: null, sucesso: false },
          });
        }
        const r = registrarContato(db, {
          valores,
          envioId,
          chaveSessao: chaveSessaoContato(csrfUsado),
          limites: {
            porSessaoHora: cfg.limiteContatoSessaoHora,
            globalHora: cfg.limiteContatoGlobalHora,
            intervaloSegundos: cfg.intervaloContatoSegundos,
          },
          notificar: Boolean(cfg.emailNotificacao),
        });
        if (!r.ok && r.motivo === 'envio-divergente') {
          return paginaLanding({
            status: 409,
            sessao: session ?? null,
            contato: {
              envioId: randomUUID(),
              valores,
              erros: {},
              erroGeral:
                'Esta mensagem já foi enviada com outro conteúdo e a alteração não foi gravada. Confira o texto e envie de novo.',
              sucesso: false,
            },
          });
        }
        if (!r.ok) {
          res.setHeader('Retry-After', String(r.tentarEmSegundos));
          const minutos = Math.ceil(r.tentarEmSegundos / 60);
          return paginaLanding({
            status: 429,
            sessao: session ?? null,
            contato: {
              envioId: randomUUID(),
              valores,
              erros: {},
              erroGeral:
                r.motivo === 'intervalo'
                  ? `Aguarde ${r.tentarEmSegundos} segundos para enviar outra mensagem. Sua mensagem anterior já foi recebida.`
                  : `Limite de mensagens atingido por agora. Tente de novo em cerca de ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} ou fale com um especialista pelo WhatsApp.`,
              sucesso: false,
            },
          });
        }
        if (!r.duplicado) {
          log('contato_recebido', { contato: r.id });
          if (cfg.emailNotificacao) tentarNotificar();
        }
        return redirect(res, '/?msg=contato');
      }

      // Análise pública sem sessão: token de pré-sessão da landing; a
      // sessão anônima só nasce na admissão (analisarSemSessao).
      if (!session && method === 'POST' && path === '/analisar') {
        const f = await form(req);
        if (!segredoConfere(cookies(req).csrf_analise, f.csrf)) {
          return page(
            res,
            403,
            'Sessão expirada',
            mensagemSessaoExpirada('analise'),
            NavegacaoLanding(),
            'noindex',
          );
        }
        return analisarSemSessao(f);
      }

      // Daqui em diante, só com sessão.
      if (!session) {
        if (method === 'GET' && (path === '/painel' || path.startsWith('/auditorias/')))
          return redirect(res, '/');
        // Ações sem sessão: 403. Caminhos desconhecidos: 404 (não revela o que existe).
        const known =
          path === '/sair' ||
          path === '/auditorias' ||
          path.startsWith('/auditorias/') ||
          path.startsWith('/compartilhamentos/');
        res.writeHead(method === 'POST' && known ? 403 : 404).end();
        return;
      }

      if (method === 'POST') {
        const f = await form(req);
        // Segunda aba aberta antes da primeira análise: já há sid, mas o
        // formulário ainda traz o token de pré-sessão. Ele continua valendo
        // só para /analisar, para a pessoa não perder os campos preenchidos.
        const csrfPreSessaoAnalise =
          path === '/analisar' && segredoConfere(cookies(req).csrf_analise, f.csrf);
        if (!csrfOk(session, f.csrf) && !csrfPreSessaoAnalise) {
          if (path === '/analisar') {
            return page(
              res,
              403,
              'Sessão expirada',
              mensagemSessaoExpirada('analise'),
              NavegacaoLanding(Boolean(session && !session.anonimo)),
              'noindex',
            );
          }
          res.writeHead(403).end();
          return;
        }
        if (path === '/sair') {
          logout(db, sid);
          res.setHeader(
            'Set-Cookie',
            `sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${cfg.cookieSecure ? '; Secure' : ''}`,
          );
          return redirect(res, '/?msg=saiu');
        }
        // Visitante anônimo: só solicita análises públicas (página única, acessibilidade).
        if (path === '/analisar') return analisarComSessao(session, f);
        if (path === '/auditorias' && session.anonimo) {
          res.writeHead(403).end();
          return;
        }
        if (path === '/auditorias') {
          const r = await requestAudit(db, cfg, policy, session.userId, {
            url: f.url ?? '',
            paginas: f.paginas,
            declaracao: f.declaracao === '1',
            opcoes: {
              pacoteEducacao:
                f.pacoteEducacao === '1' ||
                f.inspecionarPdf === '1' ||
                f.instituicaoFederal === '1',
              inspecionarPdf: f.inspecionarPdf === '1',
              instituicaoFederal: f.instituicaoFederal === '1',
              desempenho: f.desempenho === '1',
              diagnostico: DIAGNOSTICO_MODULOS.some(({ id }) => f[`diagnostico_${id}`] === '1'),
              diagnosticoModulos: DIAGNOSTICO_MODULOS.filter(
                ({ id }) => f[`diagnostico_${id}`] === '1',
              ).map(({ id }) => id),
              permitirAutoPostPouso: f.permitirAutoPostPouso === '1',
            },
          });
          if (!r.ok)
            return page(
              res,
              400,
              'Painel',
              PainelPagina({
                sessao: session,
                audits: listAudits(db, session.userId),
                msg: null,
                erro: r.reason,
                cfg,
              }),
            );
          log('auditoria_solicitada', { auditoria: r.id, usuario: session.userId });
          return redirect(res, '/painel?msg=solicitada');
        }
        const m = /^\/auditorias\/([0-9a-f-]{36})\/(compartilhar|remover)$/.exec(path);
        if (m) {
          const id = m[1] as string;
          // Visitante anônimo não cria links de compartilhamento.
          if (m[2] === 'compartilhar' && session.anonimo) {
            res.writeHead(403).end();
            return;
          }
          if (m[2] === 'remover') {
            const ok = await removeAudit(db, cfg, session.userId, id);
            if (ok) log('auditoria_removida', { auditoria: id });
            return ok
              ? redirect(res, '/painel?msg=removida')
              : (res.writeHead(404).end(), undefined);
          }
          const r = createShare(db, cfg, session.userId, id, f.dias);
          if (!r.ok) {
            return page(
              res,
              400,
              'Compartilhar',
              MensagemPagina({
                titulo: 'Compartilhar',
                children: [
                  Mensagem({ tipo: 'erro', children: r.reason }),
                  h('p', { class: 'mt-6' }, [
                    Link({ href: `/auditorias/${id}`, children: 'Voltar à análise' }),
                  ]),
                ],
              }),
            );
          }
          log('compartilhamento_criado', { auditoria: id });
          const link = `/r/${r.token}/`;
          return page(
            res,
            200,
            'Link criado',
            MensagemPagina({
              titulo: 'Link de compartilhamento criado',
              children: [
                h(
                  'p',
                  { class: 'mb-4' },
                  'Copie agora: o link não será exibido de novo (só guardamos uma impressão digital dele).',
                ),
                h(
                  'p',
                  {
                    class:
                      'mb-4 break-all rounded-md border border-borda bg-superficie p-3 font-mono text-sm',
                  },
                  [h('code', null, link)],
                ),
                h(
                  'p',
                  { class: 'mb-6' },
                  `${r.expira ? `Expira em ${r.expira.slice(0, 10)}.` : 'Sem expiração (revogue quando não precisar mais).'} Quem tiver o link vê o relatório, sem precisar de conta.`,
                ),
                h('p', null, [Link({ href: `/auditorias/${id}`, children: 'Voltar à análise' })]),
              ],
            }),
          );
        }
        const rv = /^\/compartilhamentos\/([0-9a-f-]{36})\/revogar$/.exec(path);
        if (rv) {
          const ok = revokeShare(db, session.userId, rv[1] as string);
          if (ok) log('compartilhamento_revogado', { compartilhamento: rv[1] as string });
          return ok ? redirect(res, '/painel?msg=revogado') : (res.writeHead(404).end(), undefined);
        }
        res.writeHead(404).end();
        return;
      }

      if (path === '/painel' && method === 'GET') {
        // Painel é só para contas; visitante anônimo volta à página de análise.
        if (session.anonimo) return redirect(res, '/');
        const msg = MSG[url.searchParams.get('msg') ?? ''] ?? null;
        return page(
          res,
          200,
          'Painel',
          PainelPagina({
            sessao: session,
            audits: listAudits(db, session.userId),
            msg,
            erro: null,
            cfg,
          }),
        );
      }

      const rel = /^\/auditorias\/([0-9a-f-]{36})\/relatorio(\/.*)?$/.exec(path);
      if (rel && method === 'GET') {
        const audit = ownAudit(db, session.userId, rel[1] as string);
        if (!audit || audit.status !== 'concluida') {
          res.writeHead(404).end();
          return;
        }
        if (!rel[2]) return redirect(res, `/auditorias/${audit.id}/relatorio/`);
        await serveReport(res, cfg, audit.id, rel[2].slice(1), false);
        return;
      }

      const parcial = /^\/auditorias\/([0-9a-f-]{36})\/parcial(\/.*)?$/.exec(path);
      if (parcial && method === 'GET') {
        const audit = ownAudit(db, session.userId, parcial[1] as string);
        if (
          !audit ||
          (audit.status !== 'fila' && audit.status !== 'executando') ||
          !(await partialReportExists(cfg, audit.id))
        ) {
          res.writeHead(404).end();
          return;
        }
        if (!parcial[2]) return redirect(res, `/auditorias/${audit.id}/parcial/`);
        await serveReport(
          res,
          cfg,
          audit.id,
          parcial[2].slice(1),
          false,
          partialReportDir(cfg, audit.id),
        );
        return;
      }

      const det = /^\/auditorias\/([0-9a-f-]{36})$/.exec(path);
      if (det && method === 'GET') {
        const audit = ownAudit(db, session.userId, det[1] as string);
        if (!audit) {
          res.writeHead(404).end();
          return;
        }
        const shares = listShares(db, session.userId, audit.id);
        const emAndamento = audit.status === 'fila' || audit.status === 'executando';
        const progresso = emAndamento ? await lerProgresso(cfg, audit.id) : null;
        const parcialDisponivel = emAndamento && (await partialReportExists(cfg, audit.id));
        const resumo = audit.status === 'concluida' ? await lerResumo(cfg, audit.id) : null;
        return page(
          res,
          200,
          'Auditoria',
          DetalhePagina({
            session,
            audit,
            shares,
            cfg,
            now: new Date().toISOString(),
            progresso,
            parcialDisponivel,
            resumo,
          }),
          undefined,
          'noindex',
          emAndamento ? 5 : undefined,
          emAndamento ? 'progresso' : undefined,
        );
      }

      res.writeHead(404).end();
    })().catch((error: unknown) => {
      if (!res.headersSent) {
        if (error instanceof CorpoGrandeError) {
          baseHeaders(res, PANEL_CSP);
          res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('Mensagem grande demais. Reduza o texto e envie de novo.');
          return;
        }
        res.writeHead(500);
      }
      res.end();
    });
  });
}
