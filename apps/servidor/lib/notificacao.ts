import type { DatabaseSync } from 'node:sqlite';
import type { Config } from './config.ts';
import { ASSUNTOS_CONTATO } from './contato.ts';
import { log } from './log.ts';

/**
 * Aviso de novo contato por e-mail, desenho revisado pelo Codex: API transacional
 * HTTPS com fetch (sem dependência nova), fila no SQLite gravada na mesma transação
 * do contato, aviso só com o ID e o assunto escolhido. Nome, e-mail e mensagem do
 * visitante não saem do banco; o destinatário fica só na configuração do servidor,
 * nunca na landing. Falha de envio não derruba o formulário: tenta de novo com
 * backoff e desiste após o teto, registrando o erro sem dado pessoal.
 */
export const NOTIFICACAO_MAX_TENTATIVAS = 5;
const BACKOFF_SEGUNDOS = [60, 300, 1800, 7200];

interface Pendente {
  contato_id: string;
  assunto: string;
  tentativas: number;
}

export type FetchFn = typeof fetch;

/** Envia os avisos vencidos. Retorna quantos saíram. Sem config de e-mail, não faz nada. */
export async function processarNotificacoes(
  db: DatabaseSync,
  cfg: Config,
  agora = new Date(),
  fetchFn: FetchFn = fetch,
): Promise<number> {
  const email = cfg.emailNotificacao;
  if (!email) return 0;
  const pendentes = db
    .prepare(
      `SELECT n.contato_id, c.assunto, n.tentativas
       FROM notificacoes_contato n JOIN contatos c ON c.id = n.contato_id
       WHERE n.enviada_em IS NULL AND n.proxima_tentativa IS NOT NULL AND n.proxima_tentativa <= ?
       ORDER BY n.proxima_tentativa LIMIT 10`,
    )
    .all(agora.toISOString()) as unknown as Pendente[];
  let enviadas = 0;
  for (const p of pendentes) {
    const rotulo = ASSUNTOS_CONTATO.find((a) => a.id === p.assunto)?.rotulo ?? 'Outro assunto';
    let erro: string | null = null;
    let definitivo = false;
    try {
      const res = await fetchFn(email.apiUrl, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${email.token}`,
          'content-type': 'application/json',
          'idempotency-key': `contato-${p.contato_id}`,
        },
        body: JSON.stringify({
          from: email.remetente,
          to: [email.destino],
          subject: 'Crivo: nova mensagem de contato',
          text: `Chegou uma nova mensagem pelo formulário de contato do Crivo.\n\nAssunto: ${rotulo}\nID do contato: ${p.contato_id}\n\nLeia com: node scripts/admin.ts contato ${p.contato_id}`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        erro = `http-${res.status}`;
        definitivo = res.status >= 400 && res.status < 500 && res.status !== 429;
      }
    } catch {
      erro = 'rede';
    }
    const tentativas = p.tentativas + 1;
    if (!erro) {
      db.prepare(
        'UPDATE notificacoes_contato SET enviada_em = ?, tentativas = ?, ultimo_erro = NULL WHERE contato_id = ?',
      ).run(agora.toISOString(), tentativas, p.contato_id);
      enviadas++;
      log('contato_notificado', { contato: p.contato_id });
    } else {
      const desistir = definitivo || tentativas >= NOTIFICACAO_MAX_TENTATIVAS;
      const proxima = desistir
        ? null
        : new Date(
            agora.getTime() + (BACKOFF_SEGUNDOS[tentativas - 1] ?? 7200) * 1000,
          ).toISOString();
      db.prepare(
        'UPDATE notificacoes_contato SET tentativas = ?, proxima_tentativa = ?, ultimo_erro = ? WHERE contato_id = ?',
      ).run(tentativas, proxima, erro, p.contato_id);
      log(desistir ? 'contato_notificacao_falhou' : 'contato_notificacao_retry', {
        contato: p.contato_id,
        status: erro,
      });
    }
  }
  return enviadas;
}
