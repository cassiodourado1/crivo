import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Trava entre processos do mesmo host para a geração do relatório (pastas compartilhadas do app
 * Nuxt). Regras:
 * - Aquisição atômica: uma pasta preparada, que já contém o arquivo do dono, é renomeada para o
 *   caminho da trava. `rename` sobre uma pasta existente e não vazia falha, e a trava nunca
 *   existe sem dono.
 * - Uma trava ativa nunca é roubada, qualquer que seja a idade. Só é recuperada se o processo
 *   dono não existe mais (`kill(pid, 0)` com ESRCH) E houver evidência de que as mutações da
 *   geração anterior cessaram: todo escritor externo registrado (subprocesso em grupo próprio,
 *   ex.: o Nuxt e seus descendentes) precisa estar com o grupo extinto. A saída do dono, sozinha,
 *   não é evidência — o worker pode sair pelo prazo absoluto com um descendente ainda escrevendo
 *   em `.output`. Registro pendente (intenção sem PID), ilegível ou com grupo vivo bloqueia a
 *   recuperação: a espera falha fechada dentro do prazo, sem admitir a próxima geração.
 * - A recuperação é eleita por `mkdir` de um marcador com o token da trava órfã, dentro da pasta
 *   da trava. Só um processo vence para aquele token, e ele confere o dono e a evidência de novo
 *   antes de remover. Quem chega atrasado e encontra outra trava (outro token) não a remove.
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
   * prazo por corrida, sem ser cancelada). Contrato do sinal: a promessa
   * devolvida só pode RESOLVER quando houver confirmação de que as mutações
   * cessaram — o produtor da finalização usa `allSettled` sobre as mutações
   * registradas, cuja resolução é exatamente esse sinal (cada mutação
   * assentou, com sucesso ou falha). REJEIÇÃO (ou exceção síncrona ao
   * consultar) significa incerteza sobre a cessação e NÃO libera a trava:
   * ela fica retida e só é recuperada depois que o processo dono sair e a
   * evidência dos escritores externos confirmar o fim. Avaliado ao sair da
   * seção: com promessa pendente, a trava só é liberada depois da resolução
   * — a próxima geração espera na trava em vez de recriar as pastas
   * compartilhadas antes do efeito tardio — mas quem chamou não fica preso
   * esperando: o prazo terminal dele já venceu e a liberação fica agendada
   * em segundo plano. `null` (nada pendente) libera na hora, como sempre.
   */
  settleBeforeRelease?: () => Promise<unknown> | null;
}

/**
 * Escritor externo da seção crítica: subprocesso em grupo de processos
 * próprio (o Nuxt) que pode sobreviver à saída do dono da trava e seguir
 * escrevendo nas pastas compartilhadas. O registro nasce como intenção
 * pendente ANTES do spawn (sem janela sem evidência), é confirmado com o
 * PID do líder do grupo logo após o spawn e só é baixado depois que o
 * grupo está extinto. Se o dono sair no meio (prazo absoluto + exit do
 * worker), o registro fica na trava e a recuperação da próxima geração
 * espera o grupo morrer — ou falha explícita dentro do prazo dela.
 */
export interface EscritorExterno {
  /** Confirma o PID do líder do grupo do escritor, logo após o spawn. */
  confirmar(pid: number): Promise<void>;
  /**
   * Baixa o registro. Só deve ser chamado com evidência de que o grupo do
   * escritor cessou (a promessa do subprocesso assentou após o kill e a
   * confirmação do grupo extinto).
   */
  baixar(): Promise<void>;
}

/** Alça da trava entregue à seção crítica. */
export interface LockHandle {
  /** Registra a intenção de um escritor externo, antes de spawná-lo. */
  registrarEscritorExterno(): Promise<EscritorExterno>;
}

const OWNER = 'dono';
const WRITER_PREFIX = 'escritor-';
const WRITER_PENDING_SUFFIX = '.pendente';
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

/**
 * Grupo de processos ainda existe? O líder pode ter morrido com um
 * descendente vivo no grupo: `kill(-pid, 0)` só dá ESRCH quando o grupo
 * inteiro cessou. Erro desconhecido conta como vivo (falha fechada).
 */
export function grupoAlive(pid: number): boolean {
  if (process.platform === 'win32') return pidAlive(pid);
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return !isCode(error, 'ESRCH');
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

/**
 * Evidência de que as mutações da geração dona desta trava cessaram:
 * nenhum registro de escritor externo pendente, ilegível ou com grupo
 * vivo. Intenção sem PID confirmado é evidência indisponível (o dono pode
 * ter saído entre a intenção e o spawn) e bloqueia a recuperação, assim
 * como PID malformado ou leitura que falha. Sem registros, as mutações
 * eram do próprio processo dono e morreram com ele.
 */
export async function mutacoesAnterioresCessaram(lockDir: string): Promise<boolean> {
  let entradas: string[];
  try {
    entradas = await readdir(lockDir);
  } catch (error) {
    // Trava sumiu: nada a recuperar nem escritor registrado nela.
    if (isCode(error, 'ENOENT', 'ENOTDIR')) return true;
    return false;
  }
  const escritores = new Map<string, { pendente: boolean; confirmado: boolean }>();
  for (const entrada of entradas) {
    if (!entrada.startsWith(WRITER_PREFIX)) continue;
    const pendente = entrada.endsWith(WRITER_PENDING_SUFFIX);
    const id = entrada.slice(
      WRITER_PREFIX.length,
      pendente ? -WRITER_PENDING_SUFFIX.length : undefined,
    );
    const registro = escritores.get(id) ?? { pendente: false, confirmado: false };
    if (pendente) registro.pendente = true;
    else registro.confirmado = true;
    escritores.set(id, registro);
  }
  for (const [id, registro] of escritores) {
    // Intenção sem confirmação: sem evidência de cessação, não recupera.
    if (!registro.confirmado) return false;
    let pid: number;
    try {
      pid = Number((await readFile(join(lockDir, `${WRITER_PREFIX}${id}`), 'utf8')).trim());
    } catch {
      return false;
    }
    if (!Number.isInteger(pid) || pid <= 0) return false;
    if (pidAlive(pid) || grupoAlive(pid)) return false;
  }
  return true;
}

async function registrarEscritorExterno(lockDir: string, token: string): Promise<EscritorExterno> {
  if ((await readOwner(lockDir)) !== token) {
    throw new Error('Trava não pertence mais a esta geração: escritor externo não registrado.');
  }
  const id = randomUUID();
  const pendente = join(lockDir, `${WRITER_PREFIX}${id}${WRITER_PENDING_SUFFIX}`);
  const confirmado = join(lockDir, `${WRITER_PREFIX}${id}`);
  await writeFile(pendente, token, { flag: 'wx' });
  let confirmacao: Promise<void> | null = null;
  return {
    confirmar(pid: number): Promise<void> {
      confirmacao ??= (async () => {
        await writeFile(confirmado, `${pid}\n`);
        await rm(pendente, { force: true });
      })();
      return confirmacao;
    },
    async baixar(): Promise<void> {
      // Espera a confirmação assentar para não recriar o registro depois
      // da baixa; confirmação que falhou deixa a intenção, removida aqui —
      // a baixa só acontece com o grupo já extinto.
      await confirmacao?.catch(() => undefined);
      await rm(confirmado, { force: true });
      await rm(pendente, { force: true });
    },
  };
}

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
 * Remove a trava somente se ela ainda pertence a `staleToken`, este processo venceu a eleição
 * de recuperação desse token e há evidência de que as mutações da geração anterior cessaram
 * (nenhum escritor externo pendente ou com grupo vivo). Devolve true se removeu. Sem evidência,
 * desfaz o próprio marcador para a recuperação poder ser tentada de novo quando o escritor
 * cessar.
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
  if (!(await mutacoesAnterioresCessaram(lockDir))) {
    // Dono saiu, mas um escritor da geração anterior pode ainda mutar as
    // pastas compartilhadas (ou o registro é incerto): não recupera.
    await rmdir(m).catch(() => undefined);
    return false;
  }
  // Somos o único recuperador deste token, o dono está morto e as mutações
  // dele cessaram: ninguém mais remove esta pasta.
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
  fn: (trava: LockHandle) => Promise<T>,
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
    let semEvidencia = false;
    if (Number.isInteger(pid) && pid > 0 && !pidAlive(pid)) {
      // Dono morto não basta: a recuperação depende da evidência de que as
      // mutações da geração anterior cessaram, inclusive escritores que
      // sobreviveram à saída do worker. Sem evidência, espera — e falha
      // explícita no fim do prazo, sem admitir esta geração.
      semEvidencia = !(await mutacoesAnterioresCessaram(lockDir));
      if (!semEvidencia && (await recoverStale(lockDir, owner))) continue;
    }
    const restante = maxWaitMs - (Date.now() - start);
    if (restante <= 0) {
      throw new Error(
        semEvidencia
          ? `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir} (dono ${owner}). A trava não foi removida: o dono saiu, mas não há evidência de que as mutações da geração anterior cessaram (escritor externo ativo ou registro incerto).`
          : `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir} (dono ${owner}). A trava não foi removida: confira se o processo dono ainda existe.`,
      );
    }
    // Espera limitada ao restante: o prazo de espera não estoura pelo poll.
    await new Promise((r) => setTimeout(r, Math.min(pollMs, restante)));
  }
  try {
    return await fn({
      registrarEscritorExterno: () => registrarEscritorExterno(lockDir, token),
    });
  } finally {
    // Liberação com graça: sistema de arquivos pendurado não segura o
    // terminal de quem já gerou (a trava órfã é recuperada pelo próximo,
    // com a evidência dos escritores externos).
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
      // (recuperada quando o processo morrer, com a evidência dos
      // escritores), em vez de arriscar o efeito tardio na próxima geração.
      assentamento = new Promise<never>(() => undefined);
    }
    if (assentamento) {
      // Mutação tardia ainda em curso: a trava continua nossa até o sinal
      // de cessação (resolução da promessa). Quem chamou já estourou o
      // prazo dele e sai agora; a liberação acontece em segundo plano, só
      // pelo dono (token). Rejeição é incerteza sobre a cessação e retém
      // a trava, como a exceção síncrona acima.
      void Promise.resolve(assentamento).then(liberar, () => undefined);
    } else {
      await liberar();
    }
  }
}
