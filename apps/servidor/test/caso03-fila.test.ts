import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, type Config } from '../lib/config.ts';
import { openDb, parseOpcoes } from '../lib/db.ts';
import {
  childRunner,
  ERRO_TEMPO_MAXIMO,
  Fila,
  type Job,
  type Runner,
  type WorkerProcess,
} from '../lib/fila.ts';
import type { EgressProxy } from '../lib/proxy.ts';
import { DEFAULT_POLICY } from '../lib/ssrf.ts';

/**
 * Regressões do caso 03 (garantia de terminal): nenhum abandono do executor
 * pode deixar a análise em `executando` para sempre nem bloquear a fila.
 * Tudo local e controlado, sem navegador e sem rede externa.
 */

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function cenario(timeoutAuditoriaMs = 60_000) {
  const dir = mkdtempSync(join(tmpdir(), 'caso03-fila-'));
  dirs.push(dir);
  const cfg: Config = {
    ...loadConfig({ VALIDADOR_DADOS: dir, VALIDADOR_COOKIE_INSEGURO: '1' }),
    timeoutAuditoriaMs,
  };
  const db = openDb(':memory:');
  db.prepare(
    "INSERT INTO usuarios (email, senha_hash, criado) VALUES ('a@exemplo.com', 'x', ?)",
  ).run(new Date().toISOString());
  let seq = 0;
  const inserir = (status = 'fila', iniciada: string | null = null) => {
    seq += 1;
    const id = `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
    db.prepare(
      `INSERT INTO auditorias (id, user_id, url, origem, paginas, declaracao, status, versao, criada, iniciada, opcoes)
       VALUES (?, 1, 'https://site.exemplo/', 'https://site.exemplo', 1, 1, ?, 1, ?, ?, '{}')`,
    ).run(id, status, new Date(Date.now() + seq).toISOString(), iniciada);
    return id;
  };
  const linha = (id: string) =>
    db.prepare('SELECT status, erro, concluida_em FROM auditorias WHERE id = ?').get(id) as {
      status: string;
      erro: string | null;
      concluida_em: string | null;
    };
  return { dir, cfg, db, inserir, linha };
}

const job = (dir: string): Job => ({
  id: 'job-teste',
  url: 'https://site.exemplo/',
  paginas: 1,
  dir,
  opcoes: parseOpcoes('{}'),
});

function filhoFalso() {
  const emissor = new EventEmitter();
  const kill = vi.fn(() => true);
  const filho = Object.assign(emissor, {
    pid: undefined,
    stderr: null,
    kill,
  }) as unknown as WorkerProcess;
  return { filho, emissor, kill };
}

const proxyOk = (close: EgressProxy['close'] = async () => undefined): EgressProxy => ({
  url: 'http://127.0.0.1:9',
  stats: { allowed: 0, blocked: 0 },
  close,
});

describe('fila: garantia de terminal (caso 03)', () => {
  it('runner que nunca assenta vira falhou no prazo e a próxima análise avança', async () => {
    const { cfg, db, inserir, linha } = cenario(100);
    const primeira = inserir();
    const segunda = inserir();
    let liberarPrimeira!: (r: { ok: true }) => void;
    const runner: Runner = (j) =>
      j.id === primeira
        ? new Promise((ok) => {
            liberarPrimeira = ok;
          })
        : Promise.resolve({ ok: true });
    const fila = new Fila(db, cfg, runner);
    const t0 = Date.now();
    await fila.tick();
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(linha(primeira)).toMatchObject({ status: 'falhou', erro: ERRO_TEMPO_MAXIMO });
    expect(linha(primeira).concluida_em).not.toBeNull();
    await fila.tick();
    expect(linha(segunda).status).toBe('concluida');
    // Retorno tardio do runner pendurado não sobrescreve o terminal.
    liberarPrimeira({ ok: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(linha(primeira)).toMatchObject({ status: 'falhou', erro: ERRO_TEMPO_MAXIMO });
    db.close();
  });

  it('runner que lança exceção vira falhou explícito e libera a fila', async () => {
    const { cfg, db, inserir, linha } = cenario();
    const primeira = inserir();
    const segunda = inserir();
    let chamadas = 0;
    const runner: Runner = async () => {
      chamadas += 1;
      if (chamadas === 1) throw new Error('explodiu no runner');
      return { ok: true };
    };
    const fila = new Fila(db, cfg, runner);
    await fila.tick();
    expect(linha(primeira).status).toBe('falhou');
    expect(linha(primeira).erro).toContain('explodiu no runner');
    await fila.tick();
    expect(linha(segunda).status).toBe('concluida');
    db.close();
  });

  it('exceção fora do runner (pasta impossível) grava terminal, sem rejeição do tick', async () => {
    const { dir, cfg, db, inserir, linha } = cenario();
    const arquivo = join(dir, 'arquivo');
    writeFileSync(arquivo, 'x');
    const id = inserir();
    const fila = new Fila(db, { ...cfg, dataDir: arquivo }, async () => ({ ok: true }));
    await expect(fila.tick()).resolves.toBeUndefined();
    expect(linha(id).status).toBe('falhou');
    expect(linha(id).erro).toContain('Falha interna');
    db.close();
  });

  it('watchdog recupera executando vencida e avança a fila no mesmo tick', async () => {
    const { cfg, db, inserir, linha } = cenario(1_000);
    const vencida = inserir('executando', new Date(Date.now() - 120_000).toISOString());
    const proxima = inserir();
    const fila = new Fila(db, cfg, async () => ({ ok: true }));
    // O construtor marca executando de reinício; recoloca como vencida em execução.
    db.prepare("UPDATE auditorias SET status = 'executando', erro = NULL WHERE id = ?").run(
      vencida,
    );
    await fila.tick();
    expect(linha(vencida)).toMatchObject({ status: 'falhou', erro: ERRO_TEMPO_MAXIMO });
    expect(linha(proxima).status).toBe('concluida');
    db.close();
  });

  it('corrida watchdog x retorno tardio: um único terminal, fila liberada', async () => {
    const { cfg, db, inserir, linha } = cenario(60_000);
    const primeira = inserir();
    const segunda = inserir();
    let liberar!: (r: { ok: true }) => void;
    const runner: Runner = (j) =>
      j.id === primeira
        ? new Promise((ok) => {
            liberar = ok;
          })
        : Promise.resolve({ ok: true });
    const fila = new Fila(db, cfg, runner);
    const tickLongo = fila.tick();
    await new Promise((r) => setTimeout(r, 20));
    expect(linha(primeira).status).toBe('executando');
    // Tick futuro: watchdog vence a primeira e executa a segunda.
    await fila.tick(new Date(Date.now() + 180_000));
    expect(linha(primeira)).toMatchObject({ status: 'falhou', erro: ERRO_TEMPO_MAXIMO });
    expect(linha(segunda).status).toBe('concluida');
    liberar({ ok: true });
    await tickLongo;
    expect(linha(primeira)).toMatchObject({ status: 'falhou', erro: ERRO_TEMPO_MAXIMO });
    db.close();
  });
});

describe('childRunner: prazos de preparação, spawn e fechamento (caso 03)', () => {
  it('proxy pendurado antes do spawn: prazo global cobre a preparação', async () => {
    const { dir, cfg } = cenario(300);
    let spawnChamado = false;
    let fecharTardio = false;
    let liberarProxy!: (p: EgressProxy) => void;
    const runner = childRunner(cfg, DEFAULT_POLICY, {
      startProxy: () =>
        new Promise((ok) => {
          liberarProxy = ok;
        }),
      spawnWorker: () => {
        spawnChamado = true;
        return filhoFalso().filho;
      },
    });
    const t0 = Date.now();
    const r = await runner(job(dir));
    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(r).toEqual({ ok: false, erro: ERRO_TEMPO_MAXIMO });
    expect(spawnChamado).toBe(false);
    liberarProxy(
      proxyOk(async () => {
        fecharTardio = true;
      }),
    );
    await new Promise((res) => setTimeout(res, 20));
    expect(fecharTardio).toBe(true);
  });

  it('erro ao abrir o proxy vira falha explícita', async () => {
    const { dir, cfg } = cenario(5_000);
    const runner = childRunner(cfg, DEFAULT_POLICY, {
      startProxy: async () => {
        throw new Error('listen recusado');
      },
    });
    const r = await runner(job(dir));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toContain('Proxy de saída não iniciou');
  });

  it('spawn error resolve como falha, sem esperar exit', async () => {
    const { dir, cfg } = cenario(5_000);
    const { filho, emissor } = filhoFalso();
    const runner = childRunner(cfg, DEFAULT_POLICY, {
      startProxy: async () => proxyOk(),
      spawnWorker: () => {
        setTimeout(() => emissor.emit('error', new Error('executável inacessível')), 10);
        return filho;
      },
    });
    const r = await runner(job(dir));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toContain('Worker não pôde ser iniciado');
  });

  it('proxy.close pendurado não segura o resultado nem o terminal', async () => {
    const { dir, cfg } = cenario(500);
    const { filho, emissor } = filhoFalso();
    const runner = childRunner(cfg, DEFAULT_POLICY, {
      startProxy: async () => proxyOk(() => new Promise<void>(() => undefined)),
      spawnWorker: () => {
        setTimeout(() => emissor.emit('exit', 0, null), 10);
        return filho;
      },
    });
    const t0 = Date.now();
    const r = await runner(job(dir));
    expect(r).toEqual({ ok: true });
    expect(Date.now() - t0).toBeLessThan(3_000);
  });

  it('worker sem exit após o prazo: kill, terminal por tempo máximo, exit tardio ignorado', async () => {
    const { dir, cfg } = cenario(300);
    const { filho, emissor, kill } = filhoFalso();
    const runner = childRunner(cfg, DEFAULT_POLICY, {
      startProxy: async () => proxyOk(),
      spawnWorker: () => filho,
    });
    const t0 = Date.now();
    const r = await runner(job(dir));
    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(r).toEqual({ ok: false, erro: ERRO_TEMPO_MAXIMO });
    expect(kill).toHaveBeenCalledWith('SIGKILL');
    emissor.emit('exit', 0, null);
    await new Promise((res) => setTimeout(res, 20));
    expect(r).toEqual({ ok: false, erro: ERRO_TEMPO_MAXIMO });
  });

  it('exit 0 dentro do prazo conclui; exit com ERRO: preserva o motivo', async () => {
    const { dir, cfg } = cenario(5_000);
    const okFilho = filhoFalso();
    const runnerOk = childRunner(cfg, DEFAULT_POLICY, {
      startProxy: async () => proxyOk(),
      spawnWorker: () => {
        setTimeout(() => okFilho.emissor.emit('exit', 0, null), 10);
        return okFilho.filho;
      },
    });
    await expect(runnerOk(job(dir))).resolves.toEqual({ ok: true });

    const erroFilho = filhoFalso();
    const stderr = new EventEmitter();
    Object.assign(erroFilho.filho, { stderr });
    const runnerErro = childRunner(cfg, DEFAULT_POLICY, {
      startProxy: async () => proxyOk(),
      spawnWorker: () => {
        setTimeout(() => {
          stderr.emit('data', Buffer.from('ERRO: motivo controlado\n'));
          erroFilho.emissor.emit('exit', 1, null);
        }, 10);
        return erroFilho.filho;
      },
    });
    await expect(runnerErro(job(dir))).resolves.toEqual({
      ok: false,
      erro: 'motivo controlado',
    });
  });

  it('exit do worker com escritor ativo no grupo: mata o grupo antes de assentar', async () => {
    const { dir, cfg } = cenario(5_000);
    const efeito = join(dir, 'efeito-escritor.txt');
    const log = join(dir, 'escritor.log');
    // Worker real em grupo próprio: spawna um escritor no mesmo grupo, que
    // só produziria efeito depois, e sai com erro na hora — o caminho do
    // prazo absoluto da finalização. Sem matar o grupo no exit, o escritor
    // atravessaria para a próxima análise.
    const escritorScript = [
      "const { writeFileSync } = require('node:fs');",
      'setTimeout(() => {',
      `  writeFileSync(${JSON.stringify(efeito)}, 'tarde demais\\n');`,
      '}, 600);',
    ].join('\n');
    const workerScript = [
      "const { spawn } = require('node:child_process');",
      "const { appendFileSync } = require('node:fs');",
      `appendFileSync(${JSON.stringify(log)}, 'escritor-ativo\\n');`,
      `spawn(process.execPath, ['-e', ${JSON.stringify(escritorScript)}], { stdio: 'ignore' });`,
      "process.stderr.write('ERRO: prazo do relatório\\n');",
      'process.exit(1);',
    ].join('\n');
    const runner = childRunner(cfg, DEFAULT_POLICY, {
      startProxy: async () => proxyOk(),
      spawnWorker: () =>
        spawn(process.execPath, ['-e', workerScript], {
          detached: true,
          stdio: ['ignore', 'ignore', 'pipe'],
        }) as unknown as WorkerProcess,
    });
    const t0 = Date.now();
    const r = await runner(job(dir));
    // Motivo do worker preservado e teto de resposta respeitado: assentar
    // espera a evidência do grupo extinto, não o efeito do escritor.
    expect(r).toEqual({ ok: false, erro: 'prazo do relatório' });
    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(readFileSync(log, 'utf8')).toContain('escritor-ativo');
    // Passado o momento do efeito, nada foi escrito: o grupo foi morto na
    // saída do worker, antes de a próxima análise ser admitida.
    await new Promise((res) => setTimeout(res, 900));
    expect(existsSync(efeito)).toBe(false);
  });
});
