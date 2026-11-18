import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_HOURS = 8;
export const LOGIN_WINDOW_MIN = 15;
export const LOGIN_MAX_PER_ACCOUNT = 5;
export const LOGIN_MAX_GLOBAL = 100;

/** Token aleatório de 32 bytes (base64url) e seu hash SHA-256 (o que vai ao banco). */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, key] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function validatePassword(password: string): string | null {
  if (password.length < 12) return 'A senha precisa ter ao menos 12 caracteres.';
  if (password.length > 200) return 'Senha longa demais.';
  return null;
}

export async function createUser(
  db: DatabaseSync,
  email: string,
  password: string,
): Promise<number> {
  const problem = validatePassword(password);
  if (problem) throw new Error(problem);
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('E-mail inválido.');
  const r = db
    .prepare('INSERT INTO usuarios (email, senha_hash, criado) VALUES (?, ?, ?)')
    .run(normalized, await hashPassword(password), new Date().toISOString());
  return Number(r.lastInsertRowid);
}

export interface Session {
  userId: number;
  email: string;
  csrf: string;
}

/**
 * Login com limite de tentativas por conta e global (janela de 15 min). A mensagem de erro é a
 * mesma para conta inexistente e senha errada.
 */
export async function login(
  db: DatabaseSync,
  email: string,
  password: string,
  now = new Date(),
): Promise<{ ok: true; token: string; session: Session } | { ok: false; reason: string }> {
  const normalized = email.trim().toLowerCase();
  const since = new Date(now.getTime() - LOGIN_WINDOW_MIN * 60_000).toISOString();
  db.prepare('DELETE FROM tentativas_login WHERE em < ?').run(since);
  const per = db
    .prepare('SELECT COUNT(*) AS n FROM tentativas_login WHERE chave = ?')
    .get(`conta:${hashToken(normalized)}`) as { n: number };
  const all = db.prepare('SELECT COUNT(*) AS n FROM tentativas_login').get() as { n: number };
  if (per.n >= LOGIN_MAX_PER_ACCOUNT || all.n >= LOGIN_MAX_GLOBAL) {
    return { ok: false, reason: 'Muitas tentativas. Aguarde alguns minutos.' };
  }
  const user = db
    .prepare('SELECT id, email, senha_hash, ativo FROM usuarios WHERE email = ?')
    .get(normalized) as
    { id: number; email: string; senha_hash: string; ativo: number } | undefined;
  // Mesmo custo para conta inexistente (evita enumeração por tempo).
  const valid = await verifyPassword(
    password,
    user?.senha_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64'),
  );
  if (!user || !valid || !user.ativo) {
    db.prepare('INSERT INTO tentativas_login (chave, em) VALUES (?, ?)').run(
      `conta:${hashToken(normalized)}`,
      now.toISOString(),
    );
    return { ok: false, reason: 'E-mail ou senha incorretos.' };
  }
  const { token, hash } = newToken();
  const csrf = randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO sessoes (token_hash, user_id, csrf, expira) VALUES (?, ?, ?, ?)').run(
    hash,
    user.id,
    csrf,
    new Date(now.getTime() + SESSION_HOURS * 3_600_000).toISOString(),
  );
  return { ok: true, token, session: { userId: user.id, email: user.email, csrf } };
}

export function sessionFromToken(
  db: DatabaseSync,
  token: string | undefined,
  now = new Date(),
): Session | null {
  if (!token || token.length > 100) return null;
  const row = db
    .prepare(
      `SELECT s.user_id, s.csrf, s.expira, u.email, u.ativo FROM sessoes s JOIN usuarios u ON u.id = s.user_id WHERE s.token_hash = ?`,
    )
    .get(hashToken(token)) as
    { user_id: number; csrf: string; expira: string; email: string; ativo: number } | undefined;
  if (!row || !row.ativo || row.expira < now.toISOString()) return null;
  return { userId: row.user_id, email: row.email, csrf: row.csrf };
}

export function logout(db: DatabaseSync, token: string | undefined): void {
  if (token) db.prepare('DELETE FROM sessoes WHERE token_hash = ?').run(hashToken(token));
}

export function csrfOk(session: Session, sent: string | undefined): boolean {
  if (!sent) return false;
  const a = Buffer.from(session.csrf);
  const b = Buffer.from(sent);
  return a.length === b.length && timingSafeEqual(a, b);
}
