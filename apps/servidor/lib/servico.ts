import { randomUUID } from 'node:crypto';
import { rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { hashToken, newToken } from './auth.ts';
import type { Config } from './config.ts';
import type { AuditOpcoes, AuditRow, ShareRow } from './db.ts';
import { validateTargetUrl, type NetworkPolicy } from './ssrf.ts';

/** Pasta da auditoria (findings e relatório). IDs são UUID gerados aqui, nunca vindos do site. */
export const auditDir = (cfg: Config, id: string) => resolve(cfg.dataDir, 'auditorias', id);
export const reportDir = (cfg: Config, id: string) => join(auditDir(cfg, id), 'relatorio');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dayAgo = (now: Date) => new Date(now.getTime() - 86_400_000).toISOString();

export async function requestAudit(
  db: DatabaseSync,
  cfg: Config,
  policy: NetworkPolicy,
  userId: number,
  input: {
    url: string;
    paginas: string | undefined;
    declaracao: boolean;
    opcoes?: Partial<AuditOpcoes>;
  },
  now = new Date(),
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!input.declaracao) {
    return {
      ok: false,
      reason: 'Confirme que você tem autorização para auditar este domínio.',
    };
  }
  const paginas = input.paginas ? Number(input.paginas) : 1;
  if (!Number.isInteger(paginas) || paginas < 1 || paginas > cfg.maxPaginas) {
    return { ok: false, reason: `Número de páginas deve ser de 1 a ${cfg.maxPaginas}.` };
  }
  const o = input.opcoes ?? {};
  if ((o.inspecionarPdf || o.instituicaoFederal) && !o.pacoteEducacao) {
    return {
      ok: false,
      reason: 'Inspeção de PDF e padrão federal exigem o pacote educacional.',
    };
  }
  const opcoes: AuditOpcoes = {
    pacoteEducacao: o.pacoteEducacao === true,
    inspecionarPdf: o.inspecionarPdf === true,
    instituicaoFederal: o.instituicaoFederal === true,
    desempenho: o.desempenho === true,
    diagnostico: o.diagnostico === true,
  };
  const valid = await validateTargetUrl(input.url, policy);
  if (!valid.ok) return valid;
  const url = valid.url.href;
  const origem = valid.url.origin;
  const since = dayAgo(now);
  const byUser = db
    .prepare('SELECT COUNT(*) AS n FROM auditorias WHERE user_id = ? AND criada >= ?')
    .get(userId, since) as { n: number };
  if (byUser.n >= cfg.limiteUsuarioDia) {
    return {
      ok: false,
      reason: `Limite diário de ${cfg.limiteUsuarioDia} auditorias por usuário atingido.`,
    };
  }
  const byDomain = db
    .prepare('SELECT COUNT(*) AS n FROM auditorias WHERE origem = ? AND criada >= ?')
    .get(origem, since) as { n: number };
  if (byDomain.n >= cfg.limiteDominioDia) {
    return {
      ok: false,
      reason: `Limite diário de ${cfg.limiteDominioDia} auditorias para este domínio atingido.`,
    };
  }
  const queued = db
    .prepare("SELECT COUNT(*) AS n FROM auditorias WHERE status IN ('fila', 'executando')")
    .get() as { n: number };
  if (queued.n >= cfg.filaMax) return { ok: false, reason: 'Fila cheia. Tente mais tarde.' };
  const prev = db
    .prepare('SELECT COALESCE(MAX(versao), 0) AS v FROM auditorias WHERE user_id = ? AND url = ?')
    .get(userId, url) as { v: number };
  const id = randomUUID();
  db.prepare(
    `INSERT INTO auditorias (id, user_id, url, origem, paginas, declaracao, status, versao, criada, opcoes)
     VALUES (?, ?, ?, ?, ?, 1, 'fila', ?, ?, ?)`,
  ).run(id, userId, url, origem, paginas, prev.v + 1, now.toISOString(), JSON.stringify(opcoes));
  return { ok: true, id };
}

export function listAudits(db: DatabaseSync, userId: number): AuditRow[] {
  return db
    .prepare('SELECT * FROM auditorias WHERE user_id = ? ORDER BY criada DESC LIMIT 200')
    .all(userId) as unknown as AuditRow[];
}

/** Auditoria do próprio usuário (outra pessoa recebe "não encontrada", sem distinção). */
export function ownAudit(db: DatabaseSync, userId: number, id: string): AuditRow | null {
  if (!UUID.test(id)) return null;
  return (
    (db.prepare('SELECT * FROM auditorias WHERE id = ? AND user_id = ?').get(id, userId) as
      AuditRow | undefined) ?? null
  );
}

export function createShare(
  db: DatabaseSync,
  cfg: Config,
  userId: number,
  auditId: string,
  dias: string | undefined,
  now = new Date(),
): { ok: true; token: string; expira: string | null } | { ok: false; reason: string } {
  const audit = ownAudit(db, userId, auditId);
  if (!audit || audit.status !== 'concluida') {
    return { ok: false, reason: 'Só relatórios concluídos podem ser compartilhados.' };
  }
  let expira: string | null = null;
  if (dias !== 'sem') {
    const n = dias ? Number(dias) : cfg.compartilhamentoDiasPadrao;
    if (!Number.isInteger(n) || n < 1 || n > cfg.compartilhamentoDiasMax) {
      return {
        ok: false,
        reason: `Expiração deve ser de 1 a ${cfg.compartilhamentoDiasMax} dias.`,
      };
    }
    expira = new Date(now.getTime() + n * 86_400_000).toISOString();
  }
  const { token, hash } = newToken();
  db.prepare(
    'INSERT INTO compartilhamentos (id, token_hash, auditoria_id, criado, expira) VALUES (?, ?, ?, ?, ?)',
  ).run(randomUUID(), hash, auditId, now.toISOString(), expira);
  return { ok: true, token, expira };
}

export function listShares(db: DatabaseSync, userId: number, auditId: string): ShareRow[] {
  if (!ownAudit(db, userId, auditId)) return [];
  return db
    .prepare(
      'SELECT id, auditoria_id, criado, expira, revogado FROM compartilhamentos WHERE auditoria_id = ? ORDER BY criado DESC',
    )
    .all(auditId) as unknown as ShareRow[];
}

export function revokeShare(db: DatabaseSync, userId: number, shareId: string): boolean {
  if (!UUID.test(shareId)) return false;
  const r = db
    .prepare(
      `UPDATE compartilhamentos SET revogado = 1 WHERE id = ? AND auditoria_id IN (SELECT id FROM auditorias WHERE user_id = ?)`,
    )
    .run(shareId, userId);
  return Number(r.changes) > 0;
}

/** Link compartilhado válido: não revogado, não expirado e relatório concluído. */
export function resolveShare(db: DatabaseSync, token: string, now = new Date()): AuditRow | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const row = db
    .prepare(
      `SELECT a.* FROM compartilhamentos c JOIN auditorias a ON a.id = c.auditoria_id
       WHERE c.token_hash = ? AND c.revogado = 0 AND (c.expira IS NULL OR c.expira > ?) AND a.status = 'concluida'`,
    )
    .get(hashToken(token), now.toISOString()) as AuditRow | undefined;
  return row ?? null;
}

export async function removeAudit(
  db: DatabaseSync,
  cfg: Config,
  userId: number,
  id: string,
): Promise<boolean> {
  const audit = ownAudit(db, userId, id);
  if (!audit || audit.status === 'executando') return false;
  db.prepare('DELETE FROM auditorias WHERE id = ?').run(id);
  await rm(auditDir(cfg, id), { recursive: true, force: true });
  return true;
}

/** Retenção: remove auditorias antigas (com arquivos), sessões e compartilhamentos expirados. */
export async function applyRetention(
  db: DatabaseSync,
  cfg: Config,
  now = new Date(),
): Promise<number> {
  const limit = new Date(now.getTime() - cfg.retencaoDias * 86_400_000).toISOString();
  const old = db
    .prepare("SELECT id FROM auditorias WHERE criada < ? AND status IN ('concluida', 'falhou')")
    .all(limit) as { id: string }[];
  for (const { id } of old) {
    db.prepare('DELETE FROM auditorias WHERE id = ?').run(id);
    await rm(auditDir(cfg, id), { recursive: true, force: true });
  }
  db.prepare('DELETE FROM sessoes WHERE expira < ?').run(now.toISOString());
  db.prepare('DELETE FROM compartilhamentos WHERE expira IS NOT NULL AND expira < ?').run(
    now.toISOString(),
  );
  return old.length;
}

export async function reportExists(cfg: Config, id: string): Promise<boolean> {
  return !!(await stat(join(reportDir(cfg, id), 'index.html')).catch(() => null));
}
