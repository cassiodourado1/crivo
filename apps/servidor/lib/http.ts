import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, normalize, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  criarSessaoAnonima,
  ANONYMOUS_SESSION_HOURS,
  csrfOk,
  login,
  logout,
  SESSION_HOURS,
  sessionFromToken,
} from './auth.ts';
import type { Config } from './config.ts';
import { h, type VNodeChild } from 'vue';
import { Link, Mensagem } from './ui/componentes.ts';
import { DIAGNOSTICO_MODULOS } from './ui/dados.ts';
import { DetalhePagina } from './ui/paginas/detalhe.ts';
import { LandingPagina, NavegacaoLanding } from './ui/paginas/landing.ts';
import { LoginPagina } from './ui/paginas/login.ts';
import { MensagemPagina } from './ui/paginas/mensagem.ts';
import { PainelPagina } from './ui/paginas/painel.ts';
import { renderPagina, type Pagina } from './ui/render.ts';
import { log } from './log.ts';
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

/** Compara a origem com o Host após normalizar caixa e portas padrão. */
function mesmaOrigem(origin: string, host: string | undefined): boolean {
  if (!host) return false;
  try {
    const origem = new URL(origin);
    if (origem.protocol !== 'http:' && origem.protocol !== 'https:') return false;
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

async function form(req: IncomingMessage): Promise<Record<string, string>> {
  const type = req.headers['content-type'] ?? '';
  if (!type.startsWith('application/x-www-form-urlencoded')) return {};
  let body = '';
  for await (const chunk of req) {
    body += String(chunk);
    if (body.length > 10_000) throw new Error('corpo grande demais');
  }
  return Object.fromEntries(new URLSearchParams(body));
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
  return createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://servidor');
      const path = url.pathname;
      const method = req.method ?? 'GET';
      // POST de outra origem (inclui login CSRF): recusado quando o navegador informa Origin.
      if (method === 'POST' && req.headers.origin) {
        if (path !== '/analisar' && !mesmaOrigem(req.headers.origin, req.headers.host)) {
          res.writeHead(403).end();
          return;
        }
      }
      const sid = cookies(req).sid;
      const session = sessionFromToken(db, sid);
      const mensagemSessaoExpirada = () =>
        MensagemPagina({
          titulo: 'Não foi possível validar a análise',
          children: h('p', { class: 'leading-relaxed' }, [
            'A sessão do formulário expirou ou não está mais disponível. ',
            Link({ href: '/#analisar', children: 'Recarregue o formulário de análise' }),
            ' e tente novamente.',
          ]),
        });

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
        if (session && !session.anonimo) return redirect(res, '/painel');
        // Visitante sem sessão recebe uma sessão anônima (limitada por hora) para usar o formulário.
        let sessao = session;
        if (!sessao) {
          const nova = criarSessaoAnonima(db, cfg.limiteAnonimosHora);
          if (nova) {
            sessao = nova.session;
            res.setHeader('Set-Cookie', sidCookie(nova.token, cfg, ANONYMOUS_SESSION_HOURS));
          }
        }
        const auditoriasRecentes = sessao?.anonimo
          ? auditoriasRecentesLanding(db, sessao.userId)
          : [];
        const msg = MSG[url.searchParams.get('msg') ?? ''] ?? null;
        return page(
          res,
          200,
          'Auditoria técnica de sites',
          LandingPagina({
            msg,
            sessao,
            auditoriasRecentes,
            erro: null,
            limitePorDia: cfg.limiteUsuarioDia,
            limitePorDominio: cfg.limiteDominioDia,
          }),
          NavegacaoLanding(),
          'index,follow',
          undefined,
          'seletor',
        );
      }

      if (path === '/entrar' && method === 'GET') {
        if (session && !session.anonimo) return redirect(res, '/painel');
        return page(res, 200, 'Entrar', LoginPagina({ erro: null }));
      }

      if (path === '/entrar' && method === 'POST') {
        const f = await form(req);
        const r = await login(db, f.email ?? '', f.senha ?? '');
        if (!r.ok) {
          return page(res, 401, 'Entrar', LoginPagina({ erro: r.reason }));
        }
        log('login', { usuario: r.session.userId });
        res.setHeader('Set-Cookie', sidCookie(r.token, cfg));
        return redirect(res, '/painel');
      }

      // Daqui em diante, só com sessão.
      if (!session) {
        if (method === 'POST' && path === '/analisar') {
          return page(
            res,
            403,
            'Sessão expirada',
            mensagemSessaoExpirada(),
            NavegacaoLanding(),
            'noindex',
          );
        }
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
        if (!csrfOk(session, f.csrf)) {
          if (path === '/analisar') {
            return page(
              res,
              403,
              'Sessão expirada',
              mensagemSessaoExpirada(),
              NavegacaoLanding(),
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
        if (path === '/analisar') {
          const areaGratuita = AREAS_PUBLICAS.has(f.areaGratuita ?? '')
            ? (f.areaGratuita ?? '')
            : '';
          const modulosGratuitos = DIAGNOSTICO_MODULOS.filter(({ id }) => id === areaGratuita);
          const r = await requestAudit(db, cfg, policy, session.userId, {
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
          });
          if (!r.ok) {
            const auditoriasRecentes = auditoriasRecentesLanding(db, session.userId);
            return page(
              res,
              400,
              'Auditoria técnica de sites',
              LandingPagina({
                msg: null,
                sessao: session,
                auditoriasRecentes,
                erro: r.reason,
                limitePorDia: cfg.limiteUsuarioDia,
                limitePorDominio: cfg.limiteDominioDia,
                urlInicial: f.url ?? '',
                areaInicial: AREAS_PUBLICAS.has(f.areaGratuita ?? '') ? (f.areaGratuita ?? '') : '',
              }),
              NavegacaoLanding(),
              'index,follow',
              undefined,
              'seletor',
            );
          }
          log('analise_publica_solicitada', { auditoria: r.id, usuario: session.userId });
          return redirect(res, `/auditorias/${r.id}`);
        }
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
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
}
