import { randomUUID } from 'node:crypto';
import { readFile, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { hashToken, newToken } from './auth.ts';
import type { Config } from './config.ts';
import { limparContatosAntigos } from './contato.ts';
import type { AuditOpcoes, AuditRow, ShareRow } from './db.ts';
import type { Modulo } from '@validador/diagnostico';
import { validateTargetUrl, type NetworkPolicy } from './ssrf.ts';

/** Pasta da auditoria (findings e relatório). IDs são UUID gerados aqui, nunca vindos do site. */
export const auditDir = (cfg: Config, id: string) => resolve(cfg.dataDir, 'auditorias', id);
export const reportDir = (cfg: Config, id: string) => join(auditDir(cfg, id), 'relatorio');
export const partialReportDir = (cfg: Config, id: string) =>
  join(auditDir(cfg, id), 'relatorio-parcial');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MODULOS_DIAGNOSTICO: Modulo[] = [
  'seguranca',
  'email',
  'privacidade',
  'seo',
  'tracking',
  'ecommerce',
];
const dayAgo = (now: Date) => new Date(now.getTime() - 86_400_000).toISOString();

function mensagemDeUrlRecusada(reason: string): string {
  if (reason === 'Endereço recusado: DNS temporariamente indisponível.') {
    return 'Não foi possível consultar o DNS desse domínio agora: pode ser uma falha temporária do serviço de DNS. Aguarde alguns instantes e tente novamente; se persistir, confira se o endereço público está correto.';
  }
  if (
    reason === 'Endereço recusado: DNS não resolvido.' ||
    reason === 'Endereço recusado: DNS sem endereços.'
  ) {
    return 'Não foi possível localizar esse domínio no DNS. Confira se o endereço público está correto e tente novamente, por exemplo https://www.exemplo.com.br.';
  }
  if (/^Endereço recusado: porta \d+ não permitida\.$/.test(reason)) {
    return 'Este endereço usa uma porta que não é aceita na análise pública. Informe a página no endereço padrão do site, por exemplo https://www.exemplo.com.br.';
  }
  if (
    reason.startsWith('Endereço recusado: host interno') ||
    reason.startsWith('Endereço recusado: endereço não público')
  ) {
    return 'Este endereço resolve para um IP não público (rede local, privada ou faixa reservada, como a usada por alguns proxies e VPNs) e foi bloqueado por segurança. Informe o endereço público de um site acessível pela internet, por exemplo https://www.exemplo.com.br.';
  }
  return reason;
}

export interface AuditoriaPreparada {
  url: string;
  origem: string;
  paginas: number;
  opcoes: AuditOpcoes;
}

export interface PedidoAuditoria {
  url: string;
  paginas: string | undefined;
  declaracao: boolean;
  opcoes?: Partial<AuditOpcoes>;
}

/**
 * Validação assíncrona do pedido (declaração, páginas, opções e URL/DNS),
 * sem tocar o banco. Separada da admissão para a cota global só ser
 * contabilizada quando o pedido válido entra na fila: validação pendente
 * ou recusada não bloqueia outro visitante.
 */
export async function prepararAuditoria(
  cfg: Config,
  policy: NetworkPolicy,
  input: PedidoAuditoria,
): Promise<{ ok: true; preparada: AuditoriaPreparada } | { ok: false; reason: string }> {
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
  const diagnosticoModulos =
    o.diagnosticoModulos !== undefined
      ? [...new Set(o.diagnosticoModulos.filter((modulo) => MODULOS_DIAGNOSTICO.includes(modulo)))]
      : o.diagnostico === true
        ? [...MODULOS_DIAGNOSTICO]
        : [];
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
    diagnostico: diagnosticoModulos.length > 0,
    diagnosticoModulos,
    permitirAutoPostPouso: o.permitirAutoPostPouso === true,
  };
  const valid = await validateTargetUrl(input.url, policy);
  if (!valid.ok) return { ok: false, reason: mensagemDeUrlRecusada(valid.reason) };
  return {
    ok: true,
    preparada: { url: valid.url.href, origem: valid.url.origin, paginas, opcoes },
  };
}

/**
 * Admissão síncrona na fila: limites por usuário/domínio, fila e inserção.
 * Quem chama pode rodar dentro de uma transação maior (sessão anônima nova
 * + auditoria na mesma transação de admissão).
 */
export function admitirAuditoria(
  db: DatabaseSync,
  cfg: Config,
  userId: number,
  preparada: AuditoriaPreparada,
  now = new Date(),
): { ok: true; id: string } | { ok: false; reason: string } {
  const { url, origem, paginas, opcoes } = preparada;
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
  // Nenhuma autorização de porta é registrada aqui: ela nasce e morre com a
  // execução (proxy próprio da auditoria, ver fila.ts), sem vazar para outras
  // auditorias nem valer por prazo compartilhado.
  return { ok: true, id };
}

export async function requestAudit(
  db: DatabaseSync,
  cfg: Config,
  policy: NetworkPolicy,
  userId: number,
  input: PedidoAuditoria,
  now = new Date(),
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const preparo = await prepararAuditoria(cfg, policy, input);
  if (!preparo.ok) return preparo;
  return admitirAuditoria(db, cfg, userId, preparo.preparada, now);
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
  // Visitantes anônimos: sessão expirada e nenhuma análise em curso; some com as análises após 1 dia.
  const anonimos = db
    .prepare(
      "SELECT id FROM usuarios WHERE anonimo = 1 AND criado < ? AND id NOT IN (SELECT user_id FROM auditorias WHERE status IN ('fila', 'executando'))",
    )
    .all(new Date(now.getTime() - 86_400_000).toISOString()) as { id: number }[];
  for (const { id } of anonimos) {
    const dos = db.prepare('SELECT id FROM auditorias WHERE user_id = ?').all(id) as {
      id: string;
    }[];
    for (const a of dos) await rm(auditDir(cfg, a.id), { recursive: true, force: true });
    db.prepare('DELETE FROM usuarios WHERE id = ?').run(id);
  }
  // Contatos da landing: retenção própria de 90 dias, sem ligação com a sessão anônima.
  limparContatosAntigos(db, now);
  db.prepare('DELETE FROM sessoes_contato WHERE expira < ?').run(now.toISOString());
  db.prepare('DELETE FROM sessoes WHERE expira < ?').run(now.toISOString());
  db.prepare('DELETE FROM compartilhamentos WHERE expira IS NOT NULL AND expira < ?').run(
    now.toISOString(),
  );
  return old.length;
}

export async function reportExists(cfg: Config, id: string): Promise<boolean> {
  return !!(await stat(join(reportDir(cfg, id), 'index.html')).catch(() => null));
}

export async function partialReportExists(cfg: Config, id: string): Promise<boolean> {
  return !!(await stat(join(partialReportDir(cfg, id), 'index.html')).catch(() => null));
}

/** Progresso de uma análise em andamento, gravado pelo worker em progresso.json. */
export interface Progresso {
  navegacoes: number;
  verificacoes: number;
  estado: string;
  /** Fase do trabalho (acessibilidade/finalizacao/desempenho/diagnostico/relatorio); null em registros antigos. */
  fase: string | null;
  atualizado: string;
}

/** Lê o progresso com validação: arquivo ausente ou malformado vira null (sem dado inventado). */
export async function lerProgresso(cfg: Config, id: string): Promise<Progresso | null> {
  let v: unknown;
  try {
    v = JSON.parse(await readFile(join(auditDir(cfg, id), 'progresso.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const contagem = (x: unknown) =>
    Number.isSafeInteger(x) && (x as number) >= 0 ? (x as number) : null;
  const navegacoes = contagem(o.navegacoes);
  const verificacoes = contagem(o.verificacoes);
  if (navegacoes === null || verificacoes === null) return null;
  if (typeof o.estado !== 'string' || typeof o.atualizado !== 'string') return null;
  return {
    navegacoes,
    verificacoes,
    estado: o.estado.slice(0, 60),
    fase: typeof o.fase === 'string' ? o.fase.slice(0, 30) : null,
    atualizado: o.atualizado.slice(0, 40),
  };
}

/** Resumo do relatório (gravado pelo gerador em resumo.json), para o cabeçalho do resultado. */
export interface ResumoResultado {
  barreirasConfirmadas: number;
  pontosRevisao: number;
  principais: string[];
}

/**
 * Lê o resumo com validação estrita. Arquivo ausente ou malformado (inclusive relatórios
 * gerados antes deste resumo existir) vira null: a página mostra só os formatos, sem número inventado.
 */
export async function lerResumo(cfg: Config, id: string): Promise<ResumoResultado | null> {
  let v: unknown;
  try {
    v = JSON.parse(await readFile(join(reportDir(cfg, id), 'resumo.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const contagem = (x: unknown) =>
    Number.isSafeInteger(x) && (x as number) >= 0 ? (x as number) : null;
  const barreirasConfirmadas = contagem(o.barreirasConfirmadas);
  const pontosRevisao = contagem(o.pontosRevisao);
  if (o.versao !== 1 || barreirasConfirmadas === null || pontosRevisao === null) return null;
  if (!Array.isArray(o.principais) || o.principais.length > 3) return null;
  if (!o.principais.every((t) => typeof t === 'string' && t.length > 0 && t.length <= 200)) {
    return null;
  }
  return {
    barreirasConfirmadas,
    pontosRevisao,
    principais: (o.principais as string[]).slice(0, 3),
  };
}
