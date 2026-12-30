import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type { Config } from './config.ts';
import { parseOpcoes, type AuditOpcoes, type AuditRow } from './db.ts';
import { log } from './log.ts';
import { startEgressProxy, type EgressProxy } from './proxy.ts';
import { applyRetention, auditDir } from './servico.ts';
import type { NetworkPolicy } from './ssrf.ts';

export interface Job {
  id: string;
  url: string;
  paginas: number;
  dir: string;
  opcoes: AuditOpcoes;
}
export type RunnerResult = { ok: true } | { ok: false; erro: string };
export type Runner = (job: Job) => Promise<RunnerResult>;

export const WORKER = fileURLToPath(new URL('../scripts/worker.ts', import.meta.url));

/** Motivo terminal único quando o prazo global da auditoria vence. */
export const ERRO_TEMPO_MAXIMO = 'Tempo máximo da auditoria excedido.';

/**
 * Margem além do prazo da auditoria para o watchdog/race da fila: o runner tem
 * o prazo inteiro para encerrar e devolver o resultado; passado prazo+margem
 * sem retorno, a fila grava o terminal e libera a próxima análise mesmo que o
 * runner continue pendurado (o retorno tardio é descartado).
 */
export function margemWatchdogMs(timeoutAuditoriaMs: number): number {
  return Math.min(30_000, Math.max(1_000, Math.round(timeoutAuditoriaMs * 0.02)));
}

/** Reserva no fim do prazo para fechar o proxy e persistir o estado terminal. */
function reservaTerminalMs(timeoutAuditoriaMs: number): number {
  return Math.min(15_000, Math.max(50, Math.round(timeoutAuditoriaMs * 0.05)));
}

/** Espera no máximo `ms`; a promessa tardia é consumida e descartada. */
async function comPrazo<T>(ms: number, trabalho: Promise<T>): Promise<T> {
  trabalho.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      trabalho,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(ERRO_TEMPO_MAXIMO)), Math.max(0, ms));
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Processo filho mínimo do worker (injetável para regressão controlada). */
export interface WorkerProcess {
  pid?: number;
  stderr: NodeJS.ReadableStream | null;
  on(
    evento: 'exit',
    ouvinte: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
  on(evento: 'error', ouvinte: (erro: Error) => void): unknown;
  kill(sinal?: NodeJS.Signals): boolean;
}

export interface ChildRunnerDeps {
  /** Abertura do proxy de saída (padrão: startEgressProxy). */
  startProxy?: (policy: NetworkPolicy, timeoutMs: number) => Promise<EgressProxy>;
  /** Spawn do worker (padrão: processo filho real, grupo próprio). */
  spawnWorker?: (job: Job, proxyUrl: string, prazoRestanteMs: number) => WorkerProcess;
}

/**
 * Grupo de processos do worker ainda existe? O worker pode sair pelo prazo
 * absoluto da finalização com um descendente vivo no grupo escrevendo nas
 * pastas compartilhadas do relatório: `kill(-pid, 0)` só dá ESRCH quando o
 * grupo inteiro cessou. Erro desconhecido conta como vivo (falha fechada).
 */
function grupoWorkerVivo(pid: number): boolean {
  try {
    process.kill(process.platform === 'win32' ? pid : -pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/** Espera o grupo do worker extinguir, no máximo até `prazoFinal`. */
async function confirmarGrupoWorkerMorto(pid: number, prazoFinal: number): Promise<boolean> {
  while (grupoWorkerVivo(pid)) {
    const restante = prazoFinal - Date.now();
    if (restante <= 0) return false;
    await new Promise((r) => setTimeout(r, Math.min(10, restante)));
  }
  return true;
}

/**
 * Executor padrão: processo filho com memória limitada, tempo máximo (mata o grupo de processos,
 * inclusive o Chromium) e ambiente mínimo (sem herdar segredos do servidor).
 *
 * Garantia de terminal (caso 03): o prazo global cobre a preparação anterior
 * ao spawn (abertura do proxy), a execução do worker e o fechamento do proxy,
 * com reserva para persistir o terminal. `error` do spawn, proxy pendurado na
 * abertura ou no fechamento e worker que não emite `exit` mesmo após SIGKILL
 * resolvem como falha explícita; eventos tardios não mudam o resultado.
 *
 * Transição entre workers (rodada 3): a saída do worker não assenta sozinha.
 * `exit`/`error` mata o grupo do worker e só assenta com evidência de que o
 * grupo cessou, dentro da reserva terminal — descendente que sobreviveu à
 * saída (ex.: escritor do relatório) não atravessa para a próxima análise.
 * Sem confirmação dentro do prazo, o resultado vira tempo máximo explícito
 * e a trava do relatório ainda barra a próxima geração até o escritor
 * cessar ou o prazo dela falhar.
 */
export function childRunner(
  cfg: Config,
  policy: NetworkPolicy,
  deps: ChildRunnerDeps = {},
): Runner {
  const startProxy = deps.startProxy ?? startEgressProxy;
  return async (job) => {
    const inicio = Date.now();
    const prazoFinal = inicio + cfg.timeoutAuditoriaMs;
    const reserva = reservaTerminalMs(cfg.timeoutAuditoriaMs);
    const restanteUtil = () => prazoFinal - reserva - Date.now();
    // Proxy próprio desta execução, com o host autorizado sendo só o destino
    // desta auditoria: a exceção de outra porta nasce aqui, fica fixada na
    // primeira porta alcançada e morre com o proxy ao fim do job. Nenhuma
    // outra auditoria (antes, depois ou em paralelo) herda a autorização.
    let hostname: string;
    let https: boolean;
    try {
      const parsed = new URL(job.url);
      hostname = parsed.hostname;
      https = parsed.protocol === 'https:';
    } catch {
      return { ok: false, erro: 'URL da auditoria inválida.' };
    }
    const {
      authorizedHost: _ignorado,
      authorizedPort: _ignorada,
      authorizedPostTargets: _ignoradosPost,
      allowPost: _ignoradoAllowPost,
      forbidHttpAuthorizedHost: _ignoradoHttp,
      ...basePolicy
    } = policy;
    let proxy: EgressProxy;
    try {
      const abertura = startProxy(
        {
          ...basePolicy,
          authorizedHost: hostname,
          authorizedPort: null,
          authorizedPostTargets: new Set<string>(),
          allowPost: job.opcoes.permitirAutoPostPouso === true,
          forbidHttpAuthorizedHost: https,
        },
        Math.max(50, Math.min(10_000, restanteUtil())),
      );
      try {
        proxy = await comPrazo(Math.max(50, Math.min(10_000, restanteUtil())), abertura);
      } catch (error) {
        // Proxy que abrir depois do prazo é fechado ao chegar, com graça.
        abertura.then((tardio) => tardio.close(1_000)).catch(() => undefined);
        throw error;
      }
    } catch (error) {
      return {
        ok: false,
        erro:
          restanteUtil() <= 0 || (error instanceof Error && error.message === ERRO_TEMPO_MAXIMO)
            ? ERRO_TEMPO_MAXIMO
            : `Proxy de saída não iniciou: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]?.slice(0, 200)}`,
      };
    }
    try {
      return await new Promise<RunnerResult>((resolve) => {
        let assentado = false;
        let estourouPrazo = false;
        const assentar = (r: RunnerResult) => {
          if (assentado) return;
          assentado = true;
          clearTimeout(timerKill);
          clearTimeout(timerAssentar);
          resolve(r);
        };
        let child: WorkerProcess;
        try {
          child = deps.spawnWorker
            ? deps.spawnWorker(job, proxy.url, Math.max(0, restanteUtil()))
            : (spawn(
                process.execPath,
                [`--max-old-space-size=${cfg.memoriaWorkerMb}`, WORKER, JSON.stringify(job)],
                {
                  detached: true,
                  stdio: ['ignore', 'ignore', 'pipe'],
                  env: {
                    PATH: process.env.PATH ?? '',
                    HOME: process.env.HOME ?? '',
                    PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? '',
                    VALIDADOR_PROXY_SAIDA: proxy.url,
                    VALIDADOR_PERMITIR_ROOT: cfg.permitirRoot ? '1' : '0',
                    // Orçamento restante do worker (finalização incluída), já
                    // sem a reserva de fechamento/persistência do terminal.
                    VALIDADOR_PRAZO_MS: String(Math.max(0, restanteUtil())),
                    NODE_NO_WARNINGS: '1',
                  },
                },
              ) as unknown as WorkerProcess);
        } catch (error) {
          resolve({
            ok: false,
            erro: `Worker não pôde ser iniciado: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]?.slice(0, 200)}`,
          });
          return;
        }
        let stderr = '';
        child.stderr?.on('data', (c: Buffer) => {
          stderr = (stderr + String(c)).slice(-2000);
        });
        const matarGrupo = () => {
          try {
            if (child.pid) process.kill(-child.pid, 'SIGKILL');
            else child.kill('SIGKILL');
          } catch {
            try {
              child.kill('SIGKILL');
            } catch {
              // processo já encerrado
            }
          }
        };
        // Kill no fim do orçamento útil; se nem o `exit` vier depois do
        // SIGKILL, assenta como tempo máximo na reserva, sem esperar para
        // sempre. O `exit`/`error` tardio cai no guarda de assentamento.
        const timerKill = setTimeout(
          () => {
            estourouPrazo = true;
            matarGrupo();
          },
          Math.max(0, restanteUtil()),
        );
        const timerAssentar = setTimeout(
          () => assentar({ ok: false, erro: ERRO_TEMPO_MAXIMO }),
          Math.max(0, prazoFinal - Date.now()),
        );
        // Saída do worker não é evidência de que as mutações dele cessaram:
        // mata o grupo e confirma o grupo extinto dentro da reserva antes
        // de assentar e admitir a próxima análise. Sem PID (spawn que nem
        // começou) não há grupo a confirmar. Sem confirmação no prazo, o
        // terminal é tempo máximo explícito.
        let finalizando = false;
        const finalizarExecucao = (resultado: RunnerResult): void => {
          if (assentado || finalizando) return;
          finalizando = true;
          matarGrupo();
          if (!child.pid) {
            assentar(resultado);
            return;
          }
          void confirmarGrupoWorkerMorto(child.pid, prazoFinal).then((confirmado) =>
            assentar(confirmado ? resultado : { ok: false, erro: ERRO_TEMPO_MAXIMO }),
          );
        };
        child.on('error', (error) => {
          finalizarExecucao({
            ok: false,
            erro: estourouPrazo
              ? ERRO_TEMPO_MAXIMO
              : `Worker não pôde ser iniciado: ${error.message.split('\n')[0]?.slice(0, 200)}`,
          });
        });
        child.on('exit', (code, signal) => {
          if (code === 0 && !estourouPrazo) finalizarExecucao({ ok: true });
          else
            finalizarExecucao({
              ok: false,
              erro:
                estourouPrazo || signal === 'SIGKILL'
                  ? ERRO_TEMPO_MAXIMO
                  : (stderr
                      .split('\n')
                      .find((l) => l.startsWith('ERRO:'))
                      ?.slice(5)
                      .trim() ?? `Worker terminou com código ${code}.`),
            });
        });
      });
    } finally {
      // Fechamento do proxy com graça dentro da reserva: pendurado, não segura
      // o terminal nem a fila (o proxy tardio morre com o processo servidor).
      const graca = Math.max(50, Math.min(5_000, prazoFinal - Date.now()));
      await comPrazo(graca, proxy.close(graca)).catch(() => undefined);
    }
  };
}

/** Fila com concorrência 1 (o gerador de relatório usa uma pasta compartilhada). */
export class Fila {
  private readonly ativos = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private lastRetention = 0;
  // Sem "parameter properties": o Node executa este arquivo só removendo tipos.
  private readonly db: DatabaseSync;
  private readonly cfg: Config;
  private readonly runner: Runner;
  constructor(db: DatabaseSync, cfg: Config, runner: Runner) {
    this.db = db;
    this.cfg = cfg;
    this.runner = runner;
    // Execuções interrompidas por reinício viram falha explícita.
    db.prepare(
      "UPDATE auditorias SET status = 'falhou', concluida_em = ?, erro = 'Interrompida por reinício do servidor.' WHERE status = 'executando'",
    ).run(new Date().toISOString());
  }

  start(intervalMs = 2_000): void {
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Transição terminal idempotente: só grava se ainda estiver `executando`.
   * Quem chegar depois (retorno tardio do runner, watchdog, exceção do tick)
   * não sobrescreve o terminal já persistido. Devolve true se gravou.
   */
  private finalizar(id: string, resultado: RunnerResult): boolean {
    const r = this.db
      .prepare(
        "UPDATE auditorias SET status = ?, concluida_em = ?, erro = ? WHERE id = ? AND status = 'executando'",
      )
      .run(
        resultado.ok ? 'concluida' : 'falhou',
        new Date().toISOString(),
        resultado.ok ? null : resultado.erro.slice(0, 300),
        id,
      ) as { changes: number | bigint };
    if (Number(r.changes) === 0) return false;
    log(resultado.ok ? 'auditoria_concluida' : 'auditoria_falhou', { auditoria: id });
    return true;
  }

  /**
   * Watchdog: análise `executando` além de prazo+margem vira `falhou` e libera
   * a fila, qualquer que tenha sido o abandono (runner pendurado, exceção,
   * publicação do terminal que falhou). Roda em todo tick, mesmo com a fila
   * ocupada pelo job vencido.
   */
  private recuperarVencidas(now: Date): void {
    const limite = this.cfg.timeoutAuditoriaMs + margemWatchdogMs(this.cfg.timeoutAuditoriaMs);
    const rows = this.db
      .prepare("SELECT id, iniciada, criada FROM auditorias WHERE status = 'executando'")
      .all() as Pick<AuditRow, 'id' | 'iniciada' | 'criada'>[];
    for (const row of rows) {
      const inicio = Date.parse(row.iniciada ?? row.criada);
      if (!Number.isFinite(inicio) || now.getTime() - inicio <= limite) continue;
      try {
        if (this.finalizar(row.id, { ok: false, erro: ERRO_TEMPO_MAXIMO })) {
          log('auditoria_watchdog', { auditoria: row.id });
        }
      } catch {
        // Persistência falhou: o próximo tick tenta de novo; a fila libera já.
      }
      this.ativos.delete(row.id);
    }
  }

  async tick(now = new Date()): Promise<void> {
    if (now.getTime() - this.lastRetention > 3_600_000) {
      this.lastRetention = now.getTime();
      try {
        const removed = await applyRetention(this.db, this.cfg, now);
        if (removed) log('retencao', { removidas: removed });
      } catch {
        log('retencao_falhou', {});
      }
    }
    this.recuperarVencidas(now);
    if (this.ativos.size >= this.cfg.concorrencia) return;
    const next = this.db
      .prepare("SELECT * FROM auditorias WHERE status = 'fila' ORDER BY criada LIMIT 1")
      .get() as AuditRow | undefined;
    if (!next) return;
    // Reivindicação idempotente: ticks concorrentes não executam o mesmo job.
    const reivindicada = this.db
      .prepare(
        "UPDATE auditorias SET status = 'executando', iniciada = ? WHERE id = ? AND status = 'fila'",
      )
      .run(now.toISOString(), next.id) as { changes: number | bigint };
    if (Number(reivindicada.changes) === 0) return;
    this.ativos.add(next.id);
    log('auditoria_iniciada', { auditoria: next.id });
    let resultado: RunnerResult;
    try {
      const dir = auditDir(this.cfg, next.id);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      // Corrida com prazo+margem: runner que nunca assenta não bloqueia a
      // fila; o retorno tardio é descartado e o terminal já gravado prevalece.
      const limite = this.cfg.timeoutAuditoriaMs + margemWatchdogMs(this.cfg.timeoutAuditoriaMs);
      resultado = await comPrazo(
        limite,
        this.runner({
          id: next.id,
          url: next.url,
          paginas: next.paginas,
          dir,
          opcoes: parseOpcoes(next.opcoes),
        }),
      ).catch((error: unknown): RunnerResult => ({
        ok: false,
        erro:
          error instanceof Error && error.message === ERRO_TEMPO_MAXIMO
            ? ERRO_TEMPO_MAXIMO
            : `Falha interna da execução: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]?.slice(0, 200)}`,
      }));
    } catch (error) {
      // Exceção fora do runner (pasta, opções): terminal explícito, fila livre.
      resultado = {
        ok: false,
        erro: `Falha interna da execução: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]?.slice(0, 200)}`,
      };
    }
    try {
      this.finalizar(next.id, resultado);
    } catch {
      // Sem persistir agora, o watchdog recupera a vencida num tick seguinte;
      // a fila não fica refém da falha de publicação do terminal.
      log('auditoria_terminal_falhou', { auditoria: next.id });
    } finally {
      this.ativos.delete(next.id);
    }
  }
}
