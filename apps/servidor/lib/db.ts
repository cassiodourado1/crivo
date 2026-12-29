import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ModuloSchema, type Modulo } from '@validador/diagnostico';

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
  diagnosticoModulos: Modulo[];
  /** Autorização explícita do auto-post de pouso (ex.: IntraWeb em outra porta). */
  permitirAutoPostPouso: boolean;
}

const MODULOS_DIAGNOSTICO: Modulo[] = [
  'seguranca',
  'email',
  'privacidade',
  'seo',
  'tracking',
  'ecommerce',
];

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
    CREATE TABLE IF NOT EXISTS contatos (
      id TEXT PRIMARY KEY,
      envio_id TEXT NOT NULL UNIQUE,
      chave_sessao TEXT NOT NULL,
      nome TEXT NOT NULL,
      email TEXT NOT NULL,
      empresa_site TEXT NOT NULL DEFAULT '',
      assunto TEXT NOT NULL,
      mensagem TEXT NOT NULL,
      criada TEXT NOT NULL,
      resolvido_em TEXT
    );
    CREATE INDEX IF NOT EXISTS contatos_criada ON contatos (criada);
    CREATE INDEX IF NOT EXISTS contatos_pendentes ON contatos (resolvido_em, criada);
    CREATE INDEX IF NOT EXISTS contatos_sessao ON contatos (chave_sessao, criada);
    CREATE TABLE IF NOT EXISTS sessoes_contato (
      token_hash TEXT PRIMARY KEY,
      csrf TEXT NOT NULL,
      criada TEXT NOT NULL,
      expira TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessoes_contato_criada ON sessoes_contato (criada);
    CREATE TABLE IF NOT EXISTS notificacoes_contato (
      contato_id TEXT PRIMARY KEY REFERENCES contatos(id) ON DELETE CASCADE,
      tentativas INTEGER NOT NULL DEFAULT 0,
      proxima_tentativa TEXT,
      enviada_em TEXT,
      ultimo_erro TEXT,
      reservada_ate TEXT
    );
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
  const colsNotif = db.prepare('PRAGMA table_info(notificacoes_contato)').all() as {
    name: string;
  }[];
  if (!colsNotif.some((c) => c.name === 'reservada_ate'))
    db.exec('ALTER TABLE notificacoes_contato ADD COLUMN reservada_ate TEXT');
  const cols = db.prepare('PRAGMA table_info(auditorias)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'opcoes')) {
    db.exec("ALTER TABLE auditorias ADD COLUMN opcoes TEXT NOT NULL DEFAULT '{}'");
  }
  // Migração: visitantes sem conta (sessão anônima), sem login possível.
  const cadastro = db.prepare('PRAGMA table_info(usuarios)').all() as { name: string }[];
  if (!cadastro.some((c) => c.name === 'anonimo')) {
    db.exec('ALTER TABLE usuarios ADD COLUMN anonimo INTEGER NOT NULL DEFAULT 0');
  }
  // Migração: instante da primeira análise admitida do visitante anônimo.
  // É o registro da cota global: remover a auditoria não libera a vaga.
  if (!cadastro.some((c) => c.name === 'primeira_analise_admitida_em')) {
    db.exec('ALTER TABLE usuarios ADD COLUMN primeira_analise_admitida_em TEXT');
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
  const solicitados = Array.isArray(o.diagnosticoModulos)
    ? o.diagnosticoModulos.filter(
        (modulo): modulo is Modulo => ModuloSchema.safeParse(modulo).success,
      )
    : [];
  const diagnosticoModulos = [...new Set(solicitados)];
  if (diagnosticoModulos.length === 0 && o.diagnostico === true)
    diagnosticoModulos.push(...MODULOS_DIAGNOSTICO);
  return {
    pacoteEducacao: o.pacoteEducacao === true,
    inspecionarPdf: o.pacoteEducacao === true && o.inspecionarPdf === true,
    instituicaoFederal: o.pacoteEducacao === true && o.instituicaoFederal === true,
    desempenho: o.desempenho === true,
    diagnostico: diagnosticoModulos.length > 0,
    diagnosticoModulos,
    permitirAutoPostPouso: o.permitirAutoPostPouso === true,
  };
}
