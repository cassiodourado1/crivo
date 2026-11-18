import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, normalize, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { csrfOk, login, logout, sessionFromToken, type Session } from './auth.ts';
import type { Config } from './config.ts';
import { parseOpcoes, type AuditRow } from './db.ts';
import { log } from './log.ts';
import {
  createShare,
  listAudits,
  listShares,
  ownAudit,
  removeAudit,
  reportDir,
  reportExists,
  requestAudit,
  resolveShare,
  revokeShare,
} from './servico.ts';
import type { NetworkPolicy } from './ssrf.ts';

export const PANEL_CSP =
  "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
export const REPORT_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'";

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

export function esc(v: unknown): string {
  return String(v).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
}

const STATUS_LABEL: Record<AuditRow['status'], string> = {
  fila: 'Na fila',
  executando: 'Executando',
  concluida: 'Concluída',
  falhou: 'Falhou',
};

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

function page(res: ServerResponse, status: number, title: string, body: string): void {
  baseHeaders(res, PANEL_CSP);
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  res.end(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · CRIVO</title><link rel="stylesheet" href="/estilo.css"></head><body><a class="pular" href="#conteudo">Pular para o conteúdo</a><header><p class="marca">CRIVO</p></header><main id="conteudo">${body}</main></body></html>`,
  );
}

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

const csrfField = (s: Session) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;

function panel(
  s: Session,
  audits: AuditRow[],
  msg: string | null,
  erro: string | null,
  cfg: Config,
): string {
  const rows = audits
    .map((a) => {
      const actions =
        a.status === 'concluida'
          ? `<a href="/auditorias/${esc(a.id)}/relatorio/">Abrir relatório</a>
             <a href="/auditorias/${esc(a.id)}">Compartilhar e detalhes</a>`
          : `<a href="/auditorias/${esc(a.id)}">Detalhes</a>`;
      return `<tr><td class="quebra">${esc(a.url)}</td><td>${esc(a.versao)}</td><td>${esc(STATUS_LABEL[a.status])}${a.erro ? `<br><span class="erro">${esc(a.erro)}</span>` : ''}</td><td>${esc(a.criada.slice(0, 16).replace('T', ' '))} UTC</td><td>${actions}</td></tr>`;
    })
    .join('');
  return `
    <h1>Painel de auditorias</h1>
    <div class="sessao">Conectado como ${esc(s.email)}. <form class="inline" method="post" action="/sair">${csrfField(s)}<button type="submit">Sair</button></form></div>
    ${msg ? `<p class="ok" role="status">${esc(msg)}</p>` : ''}
    ${erro ? `<p class="erro" role="alert">${esc(erro)}</p>` : ''}
    <section aria-labelledby="t-nova"><h2 id="t-nova">Nova auditoria</h2>
      <form method="post" action="/auditorias">${csrfField(s)}
        <label for="url">Endereço (http ou https)</label>
        <input id="url" name="url" type="url" required maxlength="2000" autocomplete="url">
        <label for="paginas">Páginas (1 a ${cfg.maxPaginas})</label>
        <input id="paginas" name="paginas" type="number" min="1" max="${cfg.maxPaginas}" value="1">
        <fieldset class="opcoes"><legend>Opções (desligadas por padrão)</legend>
          <p><input id="pacote" name="pacoteEducacao" type="checkbox" value="1">
          <label class="inline" for="pacote">Pacote educacional (PDFs, inscrição, vídeos, tabelas; referências eMAG 3.1)</label></p>
          <p><input id="pdf" name="inspecionarPdf" type="checkbox" value="1">
          <label class="inline" for="pdf">Inspecionar PDFs da mesma origem (exige o pacote; até 10 por auditoria, 10 MB cada, em memória e pelo proxy de saída; só sinais estruturais)</label></p>
          <p><input id="federal" name="instituicaoFederal" type="checkbox" value="1">
          <label class="inline" for="federal">Instituição pública federal (exige o pacote; inclui o padrão federal do eMAG)</label></p>
          <p><input id="desempenho" name="desempenho" type="checkbox" value="1">
          <label class="inline" for="desempenho">Medir desempenho em laboratório (seção separada; não altera a avaliação de acessibilidade; sem PageSpeed)</label></p>
          <p><input id="diagnostico" name="diagnostico" type="checkbox" value="1">
          <label class="inline" for="diagnostico">Diagnóstico ampliado: segurança, privacidade, SEO, tracking e e-commerce (seção separada; sem nota; DNS e certificado não são consultados no servidor)</label></p>
        </fieldset>
        <p><input id="declaracao" name="declaracao" type="checkbox" value="1" required>
        <label class="inline" for="declaracao">Declaro que tenho autorização do responsável pelo site para auditá-lo e para tratar o relatório. A auditoria acessa só páginas públicas, sem login nem envio de formulários.</label></p>
        <button type="submit">Solicitar auditoria</button>
      </form>
      <p class="nota">Limites: ${cfg.limiteUsuarioDia} por usuário e ${cfg.limiteDominioDia} por domínio a cada 24 h. Relatórios são privados e mantidos por ${cfg.retencaoDias} dias.</p>
    </section>
    <section aria-labelledby="t-lista"><h2 id="t-lista">Suas auditorias</h2>
      ${audits.length ? `<table><caption class="vh">Auditorias, versão, situação e ações</caption><thead><tr><th scope="col">Endereço</th><th scope="col">Versão</th><th scope="col">Situação</th><th scope="col">Solicitada</th><th scope="col">Ações</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>Nenhuma auditoria ainda.</p>'}
    </section>`;
}

function opcoesTexto(raw: string): string {
  const o = parseOpcoes(raw);
  const on = [
    o.pacoteEducacao ? 'pacote educacional' : '',
    o.inspecionarPdf ? 'inspeção de PDF' : '',
    o.instituicaoFederal ? 'padrão federal' : '',
    o.desempenho ? 'desempenho' : '',
    o.diagnostico ? 'diagnóstico ampliado' : '',
  ].filter(Boolean);
  return on.length ? on.join(', ') : 'nenhuma (catálogo de produção)';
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
): Promise<void> {
  const root = reportDir(cfg, auditId);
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
        let sameOrigin: boolean;
        try {
          sameOrigin = new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) {
          res.writeHead(403).end();
          return;
        }
      }
      const sid = cookies(req).sid;
      const session = sessionFromToken(db, sid);

      if (path === '/estilo.css' && method === 'GET') {
        baseHeaders(res, PANEL_CSP);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' }).end(await css);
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
          page(
            res,
            404,
            'Link indisponível',
            '<h1>Link indisponível</h1><p>O link não existe, expirou ou foi revogado.</p>',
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
        if (session) return redirect(res, '/painel');
        const msg = MSG[url.searchParams.get('msg') ?? ''] ?? null;
        return page(
          res,
          200,
          'Entrar',
          `<h1>Entrar</h1>${msg ? `<p class="ok" role="status">${esc(msg)}</p>` : ''}
          <form method="post" action="/entrar">
            <label for="email">E-mail</label><input id="email" name="email" type="email" autocomplete="username" required>
            <label for="senha">Senha</label><input id="senha" name="senha" type="password" autocomplete="current-password" required>
            <button type="submit">Entrar</button>
          </form>
          <p class="nota">Contas são criadas pelo administrador. Não há cadastro público.</p>`,
        );
      }

      if (path === '/entrar' && method === 'POST') {
        const f = await form(req);
        const r = await login(db, f.email ?? '', f.senha ?? '');
        if (!r.ok) {
          return page(
            res,
            401,
            'Entrar',
            `<h1>Entrar</h1><p class="erro" role="alert">${esc(r.reason)}</p><p><a href="/">Tentar novamente</a></p>`,
          );
        }
        log('login', { usuario: r.session.userId });
        res.setHeader(
          'Set-Cookie',
          `sid=${r.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${8 * 3600}${cfg.cookieSecure ? '; Secure' : ''}`,
        );
        return redirect(res, '/painel');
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
        if (!csrfOk(session, f.csrf)) {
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
        if (path === '/auditorias') {
          const r = await requestAudit(db, cfg, policy, session.userId, {
            url: f.url ?? '',
            paginas: f.paginas,
            declaracao: f.declaracao === '1',
            opcoes: {
              pacoteEducacao: f.pacoteEducacao === '1',
              inspecionarPdf: f.inspecionarPdf === '1',
              instituicaoFederal: f.instituicaoFederal === '1',
              desempenho: f.desempenho === '1',
              diagnostico: f.diagnostico === '1',
            },
          });
          if (!r.ok)
            return page(
              res,
              400,
              'Painel',
              panel(session, listAudits(db, session.userId), null, r.reason, cfg),
            );
          log('auditoria_solicitada', { auditoria: r.id, usuario: session.userId });
          return redirect(res, '/painel?msg=solicitada');
        }
        const m = /^\/auditorias\/([0-9a-f-]{36})\/(compartilhar|remover)$/.exec(path);
        if (m) {
          const id = m[1] as string;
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
              `<h1>Compartilhar</h1><p class="erro" role="alert">${esc(r.reason)}</p><p><a href="/auditorias/${esc(id)}">Voltar</a></p>`,
            );
          }
          log('compartilhamento_criado', { auditoria: id });
          const link = `/r/${r.token}/`;
          return page(
            res,
            200,
            'Link criado',
            `<h1>Link de compartilhamento criado</h1>
            <p>Copie agora: o link não será exibido de novo (só guardamos uma impressão digital dele).</p>
            <p class="quebra"><code>${esc(link)}</code></p>
            <p>${r.expira ? `Expira em ${esc(r.expira.slice(0, 10))}.` : 'Sem expiração (revogue quando não precisar mais).'} Quem tiver o link vê o relatório, sem precisar de conta.</p>
            <p><a href="/auditorias/${esc(id)}">Voltar à auditoria</a></p>`,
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
        const msg = MSG[url.searchParams.get('msg') ?? ''] ?? null;
        return page(
          res,
          200,
          'Painel',
          panel(session, listAudits(db, session.userId), msg, null, cfg),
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

      const det = /^\/auditorias\/([0-9a-f-]{36})$/.exec(path);
      if (det && method === 'GET') {
        const audit = ownAudit(db, session.userId, det[1] as string);
        if (!audit) {
          res.writeHead(404).end();
          return;
        }
        const shares = listShares(db, session.userId, audit.id);
        const now = new Date().toISOString();
        const shareRows = shares
          .map((sh) => {
            const state = sh.revogado
              ? 'Revogado'
              : sh.expira && sh.expira < now
                ? 'Expirado'
                : 'Ativo';
            return `<li>Criado em ${esc(sh.criado.slice(0, 10))} · ${sh.expira ? `expira em ${esc(sh.expira.slice(0, 10))}` : 'sem expiração'} · ${state}${state === 'Ativo' ? ` <form class="inline" method="post" action="/compartilhamentos/${esc(sh.id)}/revogar">${csrfField(session)}<button type="submit">Revogar</button></form>` : ''}</li>`;
          })
          .join('');
        return page(
          res,
          200,
          'Auditoria',
          `<h1>Auditoria</h1>
          <p class="quebra">${esc(audit.url)} · versão ${esc(audit.versao)} · ${esc(STATUS_LABEL[audit.status])}</p>
          <p class="nota">Opções: ${esc(opcoesTexto(audit.opcoes))}</p>
          ${
            audit.status === 'concluida'
              ? `<p><a href="/auditorias/${esc(audit.id)}/relatorio/">Abrir relatório</a> · <a href="/auditorias/${esc(audit.id)}/relatorio/relatorio-executivo.pdf">PDF executivo</a></p>
          <section aria-labelledby="t-comp"><h2 id="t-comp">Compartilhamento</h2>
            <p>O relatório é privado. Um link individual dá acesso de leitura a quem o receber, até ser revogado ou expirar.</p>
            <form method="post" action="/auditorias/${esc(audit.id)}/compartilhar">${csrfField(session)}
              <label for="dias">Expiração</label>
              <select id="dias" name="dias"><option value="7">7 dias</option><option value="${cfg.compartilhamentoDiasPadrao}" selected>${cfg.compartilhamentoDiasPadrao} dias</option><option value="90">90 dias</option><option value="sem">Sem expiração</option></select>
              <button type="submit">Criar link</button>
            </form>
            ${shares.length ? `<ul>${shareRows}</ul>` : '<p>Nenhum link criado.</p>'}
          </section>`
              : ''
          }
          <section aria-labelledby="t-rem"><h2 id="t-rem">Remover</h2>
            <form method="post" action="/auditorias/${esc(audit.id)}/remover">${csrfField(session)}<button type="submit">Remover auditoria, relatório e links</button></form>
          </section>
          <p><a href="/painel">Voltar ao painel</a></p>`,
        );
      }

      res.writeHead(404).end();
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
}
