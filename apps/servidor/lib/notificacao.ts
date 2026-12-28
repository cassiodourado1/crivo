import type { DatabaseSync } from 'node:sqlite';
import type { Config } from './config.ts';
import { log } from './log.ts';

/**
 * Aviso de novo contato por e-mail, desenho revisado pelo Codex: API transacional
 * HTTPS com fetch (sem dependência nova), fila no SQLite gravada na mesma transação
 * do contato, aviso só com o ID. Nome, e-mail, assunto e mensagem do visitante não
 * saem do banco; o destinatário fica só na configuração do servidor, nunca na
 * landing. Cada aviso é reservado atomicamente antes do envio, então timer, subida
 * e novo contato não duplicam. Falha não derruba o formulário: retry com backoff,
 * teto de tentativas e reativação pelo admin após corrigir a credencial. A chave de
 * idempotência estável por contato cobre queda após o provedor aceitar o envio,
 * dentro do prazo de retenção da chave no provedor.
 */
export const NOTIFICACAO_MAX_TENTATIVAS = 5;
const BACKOFF_SEGUNDOS = [60, 300, 1800, 7200];
const RESERVA_SEGUNDOS = 120;

interface Pendente {
  contato_id: string;
  tentativas: number;
}

export type FetchFn = typeof fetch;

/** Reativa avisos que desistiram, para depois de corrigir token ou provedor. */
export function reativarNotificacoes(db: DatabaseSync, agora = new Date()): number {
  const r = db
    .prepare(
      `UPDATE notificacoes_contato SET tentativas = 0, proxima_tentativa = ?, reservada_ate = NULL
       WHERE enviada_em IS NULL AND proxima_tentativa IS NULL`,
    )
    .run(agora.toISOString());
  return Number(r.changes);
}

/** Envia os avisos vencidos. Retorna quantos saíram. Sem config de e-mail, não faz nada. */
export async function processarNotificacoes(
  db: DatabaseSync,
  cfg: Config,
  agora = new Date(),
  fetchFn: FetchFn = fetch,
): Promise<number> {
  const email = cfg.emailNotificacao;
  if (!email) return 0;
  const candidatos = db
    .prepare(
      `SELECT contato_id, tentativas FROM notificacoes_contato
       WHERE enviada_em IS NULL AND proxima_tentativa IS NOT NULL AND proxima_tentativa <= ?
         AND (reservada_ate IS NULL OR reservada_ate <= ?)
       ORDER BY proxima_tentativa LIMIT 10`,
    )
    .all(agora.toISOString(), agora.toISOString()) as unknown as Pendente[];
  let enviadas = 0;
  for (const p of candidatos) {
    const inicioItem = new Date(Math.max(agora.getTime(), Date.now()));
    const reservaAte = new Date(inicioItem.getTime() + RESERVA_SEGUNDOS * 1000).toISOString();
    const reserva = db
      .prepare(
        `UPDATE notificacoes_contato SET reservada_ate = ?
         WHERE contato_id = ? AND enviada_em IS NULL AND proxima_tentativa IS NOT NULL
           AND proxima_tentativa <= ? AND (reservada_ate IS NULL OR reservada_ate <= ?)`,
      )
      .run(reservaAte, p.contato_id, inicioItem.toISOString(), inicioItem.toISOString());
    if (Number(reserva.changes) === 0) continue;
    let erro: string | null = null;
    let definitivo = false;
    let retryAposSegundos: number | null = null;
    try {
      const res = await fetchFn(email.apiUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          authorization: `Bearer ${email.token}`,
          'content-type': 'application/json',
          'idempotency-key': `contato-${p.contato_id}`,
        },
        body: JSON.stringify({
          from: email.remetente,
          to: [email.destino],
          subject: 'Crivo: nova mensagem de contato',
          text: `Chegou uma nova mensagem pelo formulário de contato do Crivo.\n\nID do contato: ${p.contato_id}\n\nLeia com: node scripts/admin.ts contato ${p.contato_id}`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        erro = `http-${res.status}`;
        definitivo = res.status >= 400 && res.status < 500 && res.status !== 429;
        const retryAfter = Number(res.headers.get('retry-after'));
        if (
          (res.status === 429 || res.status === 503) &&
          Number.isFinite(retryAfter) &&
          retryAfter > 0
        )
          retryAposSegundos = Math.min(retryAfter, 86_400);
      }
    } catch {
      erro = 'rede';
    }
    const fim = new Date();
    const tentativas = p.tentativas + 1;
    if (!erro) {
      const r = db
        .prepare(
          `UPDATE notificacoes_contato SET enviada_em = ?, tentativas = ?, ultimo_erro = NULL, reservada_ate = NULL
           WHERE contato_id = ? AND reservada_ate = ?`,
        )
        .run(fim.toISOString(), tentativas, p.contato_id, reservaAte);
      if (Number(r.changes) > 0) {
        enviadas++;
        log('contato_notificado', { contato: p.contato_id });
      }
    } else {
      const desistir = definitivo || tentativas >= NOTIFICACAO_MAX_TENTATIVAS;
      const espera = Math.max(BACKOFF_SEGUNDOS[tentativas - 1] ?? 7200, retryAposSegundos ?? 0);
      const proxima = desistir ? null : new Date(fim.getTime() + espera * 1000).toISOString();
      db.prepare(
        `UPDATE notificacoes_contato SET tentativas = ?, proxima_tentativa = ?, ultimo_erro = ?, reservada_ate = NULL
         WHERE contato_id = ? AND reservada_ate = ?`,
      ).run(tentativas, proxima, erro, p.contato_id, reservaAte);
      log(desistir ? 'contato_notificacao_falhou' : 'contato_notificacao_retry', {
        contato: p.contato_id,
        status: erro,
      });
    }
  }
  return enviadas;
}
