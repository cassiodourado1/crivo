/**
 * Prazos efetivos para operações que cercam as regras (caso 03): criar contexto,
 * falar CDP, amostrar prontidão, detectar gatilhos, entrar em estado, capturar
 * evidência e fechar recursos. A regra em si já tinha teto (checkTimeoutMs);
 * sem teto no entorno, um único `await` pendurado congelava a auditoria inteira
 * até o kill externo do servidor, sem estado terminal nem motivo registrado.
 *
 * O prazo é uma corrida (Promise.race): quem chama deixa de esperar e classifica
 * a unidade (not-verified) ou segue para o fechamento. A operação tardia não é
 * cancelada pelo race; por isso todo resultado que chega depois do prazo é
 * descartado por quem chama (contexto/página tardios são fechados com graça) e
 * a rejeição tardia é sempre consumida, nunca vira erro não tratado.
 */

/** Teto padrão de uma operação de entorno (contexto, CDP, gatilhos, estado, captura). */
export const OPERATION_TIMEOUT_MS = 30_000;
/** Graça padrão para fechar página/contexto/navegador; depois disso, segue sem esperar. */
export const CLOSE_GRACE_MS = 5_000;

/** Prazo de uma operação de entorno esgotado (distinguível de erro da página). */
export class PrazoEsgotadoError extends Error {
  readonly operacao: string;
  readonly prazoMs: number;
  constructor(operacao: string, prazoMs: number) {
    super(`Tempo esgotado em ${operacao} (${prazoMs} ms sem resposta).`);
    this.name = 'PrazoEsgotadoError';
    this.operacao = operacao;
    this.prazoMs = prazoMs;
  }
}

/**
 * Espera no máximo `ms` pela operação. Vencido o prazo, rejeita com
 * PrazoEsgotadoError; a promessa original continua em segundo plano e a
 * rejeição tardia dela é consumida aqui.
 */
export async function comPrazo<T>(
  operacao: string,
  ms: number,
  trabalho: Promise<T> | (() => Promise<T>),
): Promise<T> {
  const promessa = typeof trabalho === 'function' ? trabalho() : trabalho;
  promessa.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  const prazo = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new PrazoEsgotadoError(operacao, ms)), Math.max(0, ms));
  });
  try {
    return await Promise.race([promessa, prazo]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fecha um recurso com graça limitada e nunca lança: fechamento pendurado ou
 * com erro não pode impedir o retorno da auditoria nem a persistência do
 * estado terminal. Devolve true se o fechamento assentou dentro da graça.
 */
export async function fecharComGraca(
  fechar: () => Promise<unknown>,
  gracaMs: number = CLOSE_GRACE_MS,
): Promise<boolean> {
  try {
    await comPrazo('fechar recurso', gracaMs, fechar);
    return true;
  } catch {
    return false;
  }
}
