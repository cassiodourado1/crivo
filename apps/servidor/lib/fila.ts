import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type { Config } from './config.ts';
import { parseOpcoes, type AuditOpcoes, type AuditRow } from './db.ts';
import { log } from './log.ts';
import { startEgressProxy } from './proxy.ts';
import { applyRetention, auditDir } from './servico.ts';
import type { NetworkPolicy } from './ssrf.ts';

export interface Job {
  id: string;
  url: string;
  paginas: number;
  dir: string;
  opcoes: AuditOpcoes;
}
export type Runner = (job: Job) => Promise<{ ok: true } | { ok: false; erro: string }>;

export const WORKER = fileURLToPath(new URL('../scripts/worker.ts', import.meta.url));

/**
 * Executor padrão: processo filho com memória limitada, tempo máximo (mata o grupo de processos,
 * inclusive o Chromium) e ambiente mínimo (sem herdar segredos do servidor).
 */
export function childRunner(cfg: Config, policy: NetworkPolicy): Runner {
  return async (job) => {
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
    const proxy = await startEgressProxy({
      ...basePolicy,
      authorizedHost: hostname,
      authorizedPort: null,
      authorizedPostTargets: new Set<string>(),
      allowPost: job.opcoes.permitirAutoPostPouso === true,
      forbidHttpAuthorizedHost: https,
    });
    try {
      return await new Promise<{ ok: true } | { ok: false; erro: string }>((ok) => {
        const child = spawn(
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
              NODE_NO_WARNINGS: '1',
            },
          },
        );
        let stderr = '';
        child.stderr?.on('data', (c: Buffer) => {
          stderr = (stderr + String(c)).slice(-2000);
        });
        const timer = setTimeout(() => {
          try {
            if (child.pid) process.kill(-child.pid, 'SIGKILL');
          } catch {
            child.kill('SIGKILL');
          }
        }, cfg.timeoutAuditoriaMs);
        child.on('exit', (code, signal) => {
          clearTimeout(timer);
          if (code === 0) ok({ ok: true });
          else
            ok({
              ok: false,
              erro:
                signal === 'SIGKILL'
                  ? 'Tempo máximo da auditoria excedido.'
                  : (stderr
                      .split('\n')
                      .find((l) => l.startsWith('ERRO:'))
                      ?.slice(5)
                      .trim() ?? `Worker terminou com código ${code}.`),
            });
        });
      });
    } finally {
      await proxy.close();
    }
  };
}

/** Fila com concorrência 1 (o gerador de relatório usa uma pasta compartilhada). */
export class Fila {
  private running = 0;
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
      "UPDATE auditorias SET status = 'falhou', erro = 'Interrompida por reinício do servidor.' WHERE status = 'executando'",
    ).run();
  }

  start(intervalMs = 2_000): void {
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()): Promise<void> {
    if (now.getTime() - this.lastRetention > 3_600_000) {
      this.lastRetention = now.getTime();
      const removed = await applyRetention(this.db, this.cfg, now);
      if (removed) log('retencao', { removidas: removed });
    }
    if (this.running >= this.cfg.concorrencia) return;
    const next = this.db
      .prepare("SELECT * FROM auditorias WHERE status = 'fila' ORDER BY criada LIMIT 1")
      .get() as AuditRow | undefined;
    if (!next) return;
    this.running += 1;
    this.db
      .prepare("UPDATE auditorias SET status = 'executando', iniciada = ? WHERE id = ?")
      .run(new Date().toISOString(), next.id);
    log('auditoria_iniciada', { auditoria: next.id });
    try {
      const dir = auditDir(this.cfg, next.id);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const r = await this.runner({
        id: next.id,
        url: next.url,
        paginas: next.paginas,
        dir,
        opcoes: parseOpcoes(next.opcoes),
      });
      this.db
        .prepare('UPDATE auditorias SET status = ?, concluida_em = ?, erro = ? WHERE id = ?')
        .run(
          r.ok ? 'concluida' : 'falhou',
          new Date().toISOString(),
          r.ok ? null : r.erro.slice(0, 300),
          next.id,
        );
      log(r.ok ? 'auditoria_concluida' : 'auditoria_falhou', { auditoria: next.id });
    } finally {
      this.running -= 1;
    }
  }
}
