import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Trava entre processos do mesmo host para a geração do relatório (pastas compartilhadas do app
 * Nuxt). Regras:
 * - Aquisição atômica: uma pasta preparada, que já contém o arquivo do dono, é renomeada para o
 *   caminho da trava. `rename` sobre uma pasta existente e não vazia falha, e a trava nunca
 *   existe sem dono.
 * - Uma trava ativa nunca é roubada, qualquer que seja a idade. Só é recuperada se o processo
 *   dono não existe mais (`kill(pid, 0)` com ESRCH).
 * - A recuperação é eleita por `mkdir` de um marcador com o token da trava órfã, dentro da pasta
 *   da trava. Só um processo vence para aquele token, e ele confere o dono de novo antes de
 *   remover. Quem chega atrasado e encontra outra trava (outro token) não a remove.
 * - A liberação só remove a trava se o token for o do próprio dono. Com
 *   `settleBeforeRelease` pendente (mutação abandonada pelo prazo, ainda em
 *   curso), a liberação espera o assentamento em segundo plano: a próxima
 *   geração espera na trava e nenhum efeito tardio atinge as pastas dela.
 * - Espera longa demais falha fechada com erro e nunca toma a trava. Isso também cobre o PID
 *   reutilizado e o recuperador que morreu no meio.
 */
export interface LockOptions {
  pollMs?: number;
  maxWaitMs?: number;
  /**
   * Graça para liberar a trava ao fim; liberação pendurada não segura quem
   * gerou. Função é avaliada ao liberar: a finalização passa a fatia do
   * restante do prazo absoluto, calculada naquele momento.
   */
  releaseGraceMs?: number | (() => number);
  /**
   * Assentamento de mutações que o prazo abandonou mas que ainda estão em
   * curso dentro da seção crítica (ex.: gravação em `.gerado` que venceu o
   * prazo por corrida, sem ser cancelada). Avaliado ao sair da seção: se
   * devolver uma promessa, a trava só é liberada depois que ela assenta —
   * a próxima geração espera na trava em vez de recriar as pastas
   * compartilhadas antes do efeito tardio — mas quem chamou não fica preso
   * esperando: o prazo terminal dele já venceu e a liberação fica agendada
   * em segundo plano. `null` (nada pendente) libera na hora, como sempre.
   * Se o processo morrer com a liberação agendada, a trava órfã é
   * recuperada pelo próximo, e a mutação morreu com o processo.
   */
  settleBeforeRelease?: () => Promise<unknown> | null;
}

const OWNER = 'dono';
const isCode = (e: unknown, ...codes: string[]) =>
  codes.includes((e as NodeJS.ErrnoException).code ?? '');

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return isCode(error, 'EPERM');
  }
}

export async function readOwner(lockDir: string): Promise<string | null> {
  try {
    return (await readFile(join(lockDir, OWNER), 'utf8')).trim();
  } catch (error) {
    if (isCode(error, 'ENOENT', 'ENOTDIR')) return null;
    throw error;
  }
}

const ownerPid = (token: string) => Number(token.split(':')[0]);
const marker = (lockDir: string, token: string) =>
  join(lockDir, `recuperando-${createHash('sha256').update(token).digest('hex').slice(0, 16)}`);

async function discard(lockDir: string): Promise<void> {
  const trash = `${lockDir}.lixo-${randomUUID()}`;
  try {
    await rename(lockDir, trash);
  } catch (error) {
    if (isCode(error, 'ENOENT')) return;
    throw error;
  }
  await rm(trash, { recursive: true, force: true });
}

async function tryAcquire(lockDir: string, token: string): Promise<boolean> {
  const prep = `${lockDir}.prep-${randomUUID()}`;
  await mkdir(prep);
  try {
    await writeFile(join(prep, OWNER), token);
    await rename(prep, lockDir);
    return true;
  } catch (error) {
    if (isCode(error, 'EEXIST', 'ENOTEMPTY', 'EPERM', 'EISDIR')) return false;
    throw error;
  } finally {
    await rm(prep, { recursive: true, force: true });
  }
}

/**
 * Remove a trava somente se ela ainda pertence a `staleToken` e este processo venceu a eleição
 * de recuperação desse token. Devolve true se removeu.
 */
export async function recoverStale(lockDir: string, staleToken: string): Promise<boolean> {
  const m = marker(lockDir, staleToken);
  try {
    await mkdir(m);
  } catch (error) {
    // EEXIST: outro processo já recupera este token. ENOENT/ENOTDIR: a trava sumiu.
    if (isCode(error, 'EEXIST', 'ENOENT', 'ENOTDIR')) return false;
    throw error;
  }
  if ((await readOwner(lockDir)) !== staleToken) {
    // O marcador caiu dentro de outra trava (ativa): só desfaz o próprio marcador.
    await rmdir(m).catch(() => undefined);
    return false;
  }
  // Somos o único recuperador deste token, e o dono está morto: ninguém mais remove esta pasta.
  await discard(lockDir);
  return true;
}

/** Libera somente se a trava pertence a `token`. Devolve true se liberou. */
export async function releaseLock(lockDir: string, token: string): Promise<boolean> {
  if ((await readOwner(lockDir)) !== token) return false;
  await discard(lockDir);
  return true;
}

export async function withLock<T>(
  lockDir: string,
  fn: () => Promise<T>,
  options: LockOptions = {},
): Promise<T> {
  const pollMs = options.pollMs ?? 200;
  const maxWaitMs = options.maxWaitMs ?? 30 * 60_000;
  const token = `${process.pid}:${randomUUID()}`;
  const start = Date.now();
  while (!(await tryAcquire(lockDir, token))) {
    const owner = await readOwner(lockDir);
    if (owner === null) continue; // liberada entre as duas operações: tenta de novo
    const pid = ownerPid(owner);
    if (Number.isInteger(pid) && pid > 0 && !pidAlive(pid)) {
      if (await recoverStale(lockDir, owner)) continue;
    }
    const restante = maxWaitMs - (Date.now() - start);
    if (restante <= 0) {
      throw new Error(
        `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir} (dono ${owner}). A trava não foi removida: confira se o processo dono ainda existe.`,
      );
    }
    // Espera limitada ao restante: o prazo de espera não estoura pelo poll.
    await new Promise((r) => setTimeout(r, Math.min(pollMs, restante)));
  }
  try {
    return await fn();
  } finally {
    // Liberação com graça: sistema de arquivos pendurado não segura o
    // terminal de quem já gerou (a trava órfã é recuperada pelo próximo).
    let graca = 5_000;
    try {
      graca =
        typeof options.releaseGraceMs === 'function'
          ? options.releaseGraceMs()
          : (options.releaseGraceMs ?? 5_000);
    } catch {
      graca = 0;
    }
    const liberar = async (): Promise<void> => {
      await Promise.race([
        releaseLock(lockDir, token).catch(() => false),
        new Promise((r) => setTimeout(r, Math.max(0, graca))),
      ]);
    };
    let assentamento: Promise<unknown> | null;
    try {
      assentamento = options.settleBeforeRelease?.() ?? null;
    } catch {
      // Sem saber se há mutação viva, falha fechada: a trava não é liberada
      // (recuperada quando o processo morrer), em vez de arriscar o efeito
      // tardio na próxima geração.
      assentamento = new Promise<never>(() => undefined);
    }
    if (assentamento) {
      // Mutação tardia ainda em curso: a trava continua nossa até ela
      // assentar, para o efeito dela nunca cair nas pastas que a próxima
      // geração recriar. Quem chamou já estourou o prazo dele e sai agora;
      // a liberação acontece em segundo plano, só pelo dono (token).
      void Promise.resolve(assentamento).then(liberar, liberar);
    } else {
      await liberar();
    }
  }
}
