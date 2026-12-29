import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_HOURS = 8;
export const ANONYMOUS_SESSION_HOURS = 24;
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
  /** Visitante sem conta: pode solicitar análises públicas, não acessa o painel. */
  anonimo: boolean;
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
    .prepare('SELECT id, email, senha_hash, ativo, anonimo FROM usuarios WHERE email = ?')
    .get(normalized) as
    { id: number; email: string; senha_hash: string; ativo: number; anonimo: number } | undefined;
  // Mesmo custo para conta inexistente (evita enumeração por tempo).
  const valid = await verifyPassword(
    password,
    user?.senha_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64'),
  );
  if (!user || !valid || !user.ativo || user.anonimo) {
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
  return { ok: true, token, session: { userId: user.id, email: user.email, csrf, anonimo: false } };
}

export function sessionFromToken(
  db: DatabaseSync,
  token: string | undefined,
  now = new Date(),
): Session | null {
  if (!token || token.length > 100) return null;
  const row = db
    .prepare(
      `SELECT s.user_id, s.csrf, s.expira, u.email, u.ativo, u.anonimo FROM sessoes s JOIN usuarios u ON u.id = s.user_id WHERE s.token_hash = ?`,
    )
    .get(hashToken(token)) as
    | {
        user_id: number;
        csrf: string;
        expira: string;
        email: string;
        ativo: number;
        anonimo: number;
      }
    | undefined;
  if (!row || !row.ativo || row.expira < now.toISOString()) return null;
  return { userId: row.user_id, email: row.email, csrf: row.csrf, anonimo: row.anonimo === 1 };
}

/** Hash que nunca confere: visitante anônimo não tem senha (mesmo formato do login). */
const SENHA_INVALIDA = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

/**
 * Unidade da cota global: novas sessões anônimas com a primeira análise
 * admitida por hora, registrada em primeira_analise_admitida_em na mesma
 * transação da admissão (remover a auditoria não libera a vaga). Sessão
 * legada criada só por abrir a landing (sem auditoria) não conta; legada
 * anterior à coluna que já analisou conta pelo criado + auditoria. Pedido
 * com sid existente não consome outra vaga.
 */
const ADMITIDA_NA_HORA = `(primeira_analise_admitida_em >= ?
          OR (primeira_analise_admitida_em IS NULL AND criado >= ?
              AND EXISTS (SELECT 1 FROM auditorias WHERE user_id = usuarios.id)))`;
export function contarSessoesAnonimasAdmitidasHora(db: DatabaseSync, now = new Date()): number {
  const desde = new Date(now.getTime() - 3_600_000).toISOString();
  const { n } = db
    .prepare(
      `SELECT COUNT(*) AS n FROM usuarios
        WHERE anonimo = 1 AND ${ADMITIDA_NA_HORA}`,
    )
    .get(desde, desde) as { n: number };
  return n;
}

/**
 * Insere usuário + sessão anônima sem checar a cota, já registrando a
 * primeira análise admitida. Só deve ser chamada dentro da transação de
 * admissão que grava também a auditoria: se a admissão falhar, o rollback
 * desfaz usuário, sessão e o registro da cota juntos.
 */
export function inserirSessaoAnonima(
  db: DatabaseSync,
  now = new Date(),
): { token: string; session: Session } {
  const email = `anonimo-${randomBytes(16).toString('hex')}@anonimo.invalid`;
  const id = Number(
    db
      .prepare(
        `INSERT INTO usuarios (email, senha_hash, ativo, criado, anonimo, primeira_analise_admitida_em)
         VALUES (?, ?, 1, ?, 1, ?)`,
      )
      .run(email, SENHA_INVALIDA, now.toISOString(), now.toISOString()).lastInsertRowid,
  );
  const { token, hash } = newToken();
  const csrf = randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO sessoes (token_hash, user_id, csrf, expira) VALUES (?, ?, ?, ?)').run(
    hash,
    id,
    csrf,
    new Date(now.getTime() + ANONYMOUS_SESSION_HOURS * 3_600_000).toISOString(),
  );
  return { token, session: { userId: id, email, csrf, anonimo: true } };
}

/**
 * Segundos até abrir vaga na cota global (janela móvel de 1 hora sobre as
 * sessões admitidas), para o Retry-After do 429. Null quando ainda há vaga.
 */
export function segundosParaVagaAnonima(
  db: DatabaseSync,
  limitePorHora: number,
  now = new Date(),
): number | null {
  if (limitePorHora < 1) return 3600;
  const desde = new Date(now.getTime() - 3_600_000).toISOString();
  const linhas = db
    .prepare(
      `SELECT COALESCE(primeira_analise_admitida_em, criado) AS admitida FROM usuarios
        WHERE anonimo = 1 AND ${ADMITIDA_NA_HORA}
        ORDER BY admitida ASC`,
    )
    .all(desde, desde) as { admitida: string }[];
  if (linhas.length < limitePorHora) return null;
  // A vaga abre quando o (n - limite)-ésimo mais antigo sai da janela.
  const alvo = linhas[linhas.length - limitePorHora] as { admitida: string };
  const liberaEm = Date.parse(alvo.admitida) + 3_600_000;
  return Math.max(1, Math.ceil((liberaEm - now.getTime()) / 1000));
}

/** Sessão temporária só para o formulário de contato, fora da cota de análise anônima. */
export const CONTATO_SESSION_HOURS = 2;

export interface SessaoContato {
  csrf: string;
}

export function criarSessaoContato(
  db: DatabaseSync,
  limitePorHora: number,
  now = new Date(),
): { token: string; sessao: SessaoContato } | null {
  const desde = new Date(now.getTime() - 3_600_000).toISOString();
  const { n } = db
    .prepare('SELECT COUNT(*) AS n FROM sessoes_contato WHERE criada >= ?')
    .get(desde) as { n: number };
  if (n >= limitePorHora) return null;
  const { token, hash } = newToken();
  const csrf = randomBytes(24).toString('base64url');
  db.prepare(
    'INSERT INTO sessoes_contato (token_hash, csrf, criada, expira) VALUES (?, ?, ?, ?)',
  ).run(
    hash,
    csrf,
    now.toISOString(),
    new Date(now.getTime() + CONTATO_SESSION_HOURS * 3_600_000).toISOString(),
  );
  return { token, sessao: { csrf } };
}

export function sessaoContatoFromToken(
  db: DatabaseSync,
  token: string | undefined,
  now = new Date(),
): SessaoContato | null {
  if (!token || token.length > 100) return null;
  const row = db
    .prepare('SELECT csrf, expira FROM sessoes_contato WHERE token_hash = ?')
    .get(hashToken(token)) as { csrf: string; expira: string } | undefined;
  if (!row || row.expira < now.toISOString()) return null;
  return { csrf: row.csrf };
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
