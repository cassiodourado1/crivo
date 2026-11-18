import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Banco do servidor (node:sqlite, experimental no Node 22; risco registrado em
 * docs/planejamento/arquitetura-m7.md). Tokens de sessão e de compartilhamento são guardados
 * só como hash SHA-256; senhas, como scrypt com sal.
 */
export type AuditStatus = 'fila' | 'executando' | 'concluida' | 'falhou';

export interface AuditRow {
  id: string;
  user_id: number;
  url: string;
  origem: string;
  paginas: number;
  status: AuditStatus;
  versao: number;
  criada: string;
  iniciada: string | null;
  concluida_em: string | null;
  erro: string | null;
  /** Opções da solicitação (JSON de AuditOptionsInput). */
  opcoes: string;
}

/** Opções da auditoria escolhidas pelo usuário (todas desligadas por padrão). */
export interface AuditOpcoes {
  pacoteEducacao: boolean;
  inspecionarPdf: boolean;
  instituicaoFederal: boolean;
  desempenho: boolean;
  diagnostico: boolean;
}

export interface ShareRow {
  id: string;
  auditoria_id: string;
  criado: string;
  expira: string | null;
  revogado: number;
}

export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  // Só o usuário do serviço lê o banco (sessões, links e URLs auditadas).
  if (path !== ':memory:') chmodSync(path, 0o600);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      senha_hash TEXT NOT NULL,
      ativo INTEGER NOT NULL DEFAULT 1,
      criado TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessoes (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      csrf TEXT NOT NULL,
      expira TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tentativas_login (chave TEXT NOT NULL, em TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS tentativas_chave ON tentativas_login (chave, em);
    CREATE TABLE IF NOT EXISTS auditorias (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      origem TEXT NOT NULL,
      paginas INTEGER NOT NULL,
      declaracao INTEGER NOT NULL,
      status TEXT NOT NULL,
      versao INTEGER NOT NULL,
      criada TEXT NOT NULL,
      iniciada TEXT,
      concluida_em TEXT,
      erro TEXT
    );
    CREATE INDEX IF NOT EXISTS auditorias_status ON auditorias (status, criada);
    CREATE TABLE IF NOT EXISTS compartilhamentos (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      auditoria_id TEXT NOT NULL REFERENCES auditorias(id) ON DELETE CASCADE,
      criado TEXT NOT NULL,
      expira TEXT,
      revogado INTEGER NOT NULL DEFAULT 0
    );
  `);
  // Migração: coluna de opções (bancos criados antes das opções).
  const cols = db.prepare('PRAGMA table_info(auditorias)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'opcoes')) {
    db.exec("ALTER TABLE auditorias ADD COLUMN opcoes TEXT NOT NULL DEFAULT '{}'");
  }
  return db;
}

export function parseOpcoes(raw: string | null | undefined): AuditOpcoes {
  let o: Partial<AuditOpcoes>;
  try {
    o = JSON.parse(raw ?? '{}') as Partial<AuditOpcoes>;
  } catch {
    o = {};
  }
  return {
    pacoteEducacao: o.pacoteEducacao === true,
    inspecionarPdf: o.pacoteEducacao === true && o.inspecionarPdf === true,
    instituicaoFederal: o.pacoteEducacao === true && o.instituicaoFederal === true,
    desempenho: o.desempenho === true,
    diagnostico: o.diagnostico === true,
  };
}
