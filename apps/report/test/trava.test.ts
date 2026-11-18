import { spawn, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readOwner, recoverStale, releaseLock, withLock } from '../lib/trava.ts';

const base = mkdtempSync(join(tmpdir(), 'trava-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** Trava criada à mão, como se um processo a tivesse adquirido. */
function lockOf(dir: string, token: string, idadeMs = 0): void {
  mkdirSync(dir);
  writeFileSync(join(dir, 'dono'), token);
  if (idadeMs) {
    const t = (Date.now() - idadeMs) / 1000;
    utimesSync(dir, t, t);
    utimesSync(join(dir, 'dono'), t, t);
  }
}

/** PID que certamente não existe: de um processo filho já encerrado. */
async function deadPid(): Promise<number> {
  const c = spawn(process.execPath, ['-e', '']);
  await new Promise((r) => c.on('exit', r));
  return c.pid as number;
}

describe('trava da geração do relatório', () => {
  it('serializa gerações simultâneas no mesmo processo', async () => {
    const lock = join(base, 'a');
    let ativos = 0;
    let max = 0;
    const tarefa = () =>
      withLock(
        lock,
        async () => {
          ativos += 1;
          max = Math.max(max, ativos);
          await new Promise((r) => setTimeout(r, 30));
          ativos -= 1;
        },
        { pollMs: 5 },
      );
    await Promise.all([tarefa(), tarefa(), tarefa(), tarefa()]);
    expect(max).toBe(1);
    expect(existsSync(lock)).toBe(false);
  });

  it('dono vivo com trava antiga (1 hora): não é roubada; a espera falha fechada', async () => {
    const lock = join(base, 'b');
    const vivo: ChildProcess = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    try {
      const token = `${vivo.pid}:dono-vivo`;
      lockOf(lock, token, 60 * 60_000);
      let entrou = false;
      await expect(
        withLock(lock, async () => void (entrou = true), { pollMs: 10, maxWaitMs: 300 }),
      ).rejects.toThrow(/A trava não foi removida/);
      expect(entrou).toBe(false);
      expect(await readOwner(lock)).toBe(token);
      // Encerrado o dono, a trava é recuperada.
      vivo.kill();
      await new Promise((r) => vivo.on('exit', r));
      await expect(withLock(lock, async () => 'ok', { pollMs: 10 })).resolves.toBe('ok');
    } finally {
      vivo.kill();
    }
  });

  it('trava de processo encerrado é recuperada', async () => {
    const lock = join(base, 'c');
    lockOf(lock, `${await deadPid()}:morto`);
    await expect(withLock(lock, async () => 'ok', { pollMs: 10 })).resolves.toBe('ok');
    expect(existsSync(lock)).toBe(false);
  });

  it('recuperador atrasado não apaga a trava que outro acabou de adquirir', async () => {
    const lock = join(base, 'd');
    const morto = `${await deadPid()}:morto`;
    // Dois processos viram a trava órfã. O primeiro recupera...
    lockOf(lock, morto);
    expect(await recoverStale(lock, morto)).toBe(true);
    // ...e um terceiro adquire uma trava nova, ativa.
    const ativo = `${process.pid}:ativo`;
    lockOf(lock, ativo);
    // O segundo chega atrasado com o token antigo: não remove a trava ativa.
    expect(await recoverStale(lock, morto)).toBe(false);
    expect(await readOwner(lock)).toBe(ativo);
    // Dois recuperadores do mesmo token: só um vence.
    rmSync(lock, { recursive: true });
    lockOf(lock, morto);
    const r = await Promise.all([recoverStale(lock, morto), recoverStale(lock, morto)]);
    expect(r.filter(Boolean)).toHaveLength(1);
  });

  it('liberação só pelo dono', async () => {
    const lock = join(base, 'e');
    lockOf(lock, `${process.pid}:outro`);
    expect(await releaseLock(lock, `${process.pid}:eu`)).toBe(false);
    expect(await readOwner(lock)).toBe(`${process.pid}:outro`);
  });

  it('libera a trava mesmo quando a geração falha', async () => {
    const lock = join(base, 'f');
    await expect(
      withLock(lock, async () => {
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(existsSync(lock)).toBe(false);
  });

  it('disputa entre processos sobre trava órfã: exclusão mútua e todos concluem', async () => {
    const lock = join(base, 'g');
    const log = join(base, 'g.log');
    lockOf(lock, `${await deadPid()}:morto`);
    const filho = new URL('./trava-filho.ts', import.meta.url).pathname;
    const n = 6;
    const codes = await Promise.all(
      Array.from({ length: n }, (_, i) => {
        const c = spawn(process.execPath, [filho, lock, log, String(i)], { stdio: 'inherit' });
        return new Promise<number | null>((r) => c.on('exit', r));
      }),
    );
    expect(codes).toEqual(Array(n).fill(0));
    const linhas = readFileSync(log, 'utf8').trim().split('\n');
    expect(linhas).toHaveLength(2 * n);
    // Seção crítica nunca sobreposta: cada "entra" é seguido do "sai" do mesmo processo.
    for (let i = 0; i < linhas.length; i += 2) {
      const id = linhas[i]!.split(' ')[1];
      expect(linhas[i]).toBe(`entra ${id}`);
      expect(linhas[i + 1]).toBe(`sai ${id}`);
    }
    expect(existsSync(lock)).toBe(false);
  }, 60_000);
});
