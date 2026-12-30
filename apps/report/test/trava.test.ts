import { spawn, type ChildProcess } from 'node:child_process';
import {
  appendFileSync,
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

  it('registro de escritor incerto ou vivo bloqueia a recuperação até a evidência cessar', async () => {
    const lock = join(base, 'h');
    const morto = `${await deadPid()}:morto`;
    lockOf(lock, morto);
    // Intenção sem PID confirmado: evidência indisponível, não recupera e a
    // espera falha explícita dentro do prazo, sem admitir a geração.
    writeFileSync(join(lock, 'escritor-teste.pendente'), morto);
    expect(await recoverStale(lock, morto)).toBe(false);
    const t0 = Date.now();
    await expect(
      withLock(lock, async () => 'cedo demais', { pollMs: 10, maxWaitMs: 300 }),
    ).rejects.toThrow(/não há evidência de que as mutações da geração anterior cessaram/);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(await readOwner(lock)).toBe(morto);
    // Escritor confirmado e vivo no grupo próprio: continua bloqueando.
    rmSync(join(lock, 'escritor-teste.pendente'));
    const escritor: ChildProcess = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      detached: true,
      stdio: 'ignore',
    });
    try {
      writeFileSync(join(lock, 'escritor-teste'), `${escritor.pid}\n`);
      expect(await recoverStale(lock, morto)).toBe(false);
      await expect(
        withLock(lock, async () => 'cedo demais', { pollMs: 10, maxWaitMs: 300 }),
      ).rejects.toThrow(/não há evidência/);
      // Grupo do escritor extinto: a evidência aparece e a recuperação volta
      // a ser possível (o marcador das tentativas bloqueadas foi desfeito).
      process.kill(-(escritor.pid as number), 'SIGKILL');
      await new Promise((r) => escritor.on('exit', r));
      expect(await recoverStale(lock, morto)).toBe(true);
      await expect(withLock(lock, async () => 'ok', { pollMs: 10 })).resolves.toBe('ok');
    } finally {
      try {
        process.kill(-(escritor.pid as number), 'SIGKILL');
      } catch {
        escritor.kill();
      }
    }
    // Registro malformado também é incerteza: falha fechada.
    const lockMalformada = join(base, 'h-malformada');
    const morto2 = `${await deadPid()}:morto`;
    lockOf(lockMalformada, morto2);
    writeFileSync(join(lockMalformada, 'escritor-x'), 'não-é-pid\n');
    await expect(
      withLock(lockMalformada, async () => 'cedo demais', { pollMs: 10, maxWaitMs: 300 }),
    ).rejects.toThrow(/não há evidência/);
    expect(await readOwner(lockMalformada)).toBe(morto2);
  });

  it('saída do worker com escritor ativo: segunda geração só entra após o escritor cessar', async () => {
    const lock = join(base, 'i');
    const log = join(base, 'i.log');
    const compartilhado = join(base, 'i-compartilhado.txt');
    writeFileSync(compartilhado, 'ANTIGO\n');
    const filho = new URL('./trava-escritor-filho.ts', import.meta.url).pathname;
    // Worker real: registra o escritor, falha pelo prazo e sai na hora com
    // o escritor ainda ativo em grupo próprio.
    const t0 = Date.now();
    const worker = spawn(process.execPath, [filho, lock, log, compartilhado], {
      stdio: 'inherit',
    });
    const codigo = await new Promise<number | null>((r) => worker.on('exit', r));
    expect(codigo).toBe(1);
    // Teto de resposta do worker: ele não espera o escritor (3 s) para sair.
    expect(Date.now() - t0).toBeLessThan(2_000);
    let linhas = readFileSync(log, 'utf8').trim().split('\n');
    expect(linhas).toContain('worker-saiu');
    expect(linhas).not.toContain('escritor-fim');
    // O PID do dono sumiu, mas isso não admite a segunda geração: com prazo
    // curto ela falha explícita dentro do teto, sem tocar nos dados.
    const t1 = Date.now();
    await expect(
      withLock(
        lock,
        async () => {
          appendFileSync(log, 'segunda-entrou-cedo\n');
          return 'cedo demais';
        },
        { pollMs: 10, maxWaitMs: 300 },
      ),
    ).rejects.toThrow(/não há evidência de que as mutações da geração anterior cessaram/);
    expect(Date.now() - t1).toBeLessThan(2_000);
    expect(readFileSync(compartilhado, 'utf8')).toBe('PRIMEIRA-PARCIAL\n');
    // Com prazo suficiente, a segunda espera o escritor cessar e só então é
    // admitida: ordem provada no log e dados dela íntegros ao fim.
    await expect(
      withLock(
        lock,
        async () => {
          appendFileSync(log, 'segunda-entrou\n');
          writeFileSync(compartilhado, 'SEGUNDA\n');
          return 'ok';
        },
        { pollMs: 10, maxWaitMs: 8_000 },
      ),
    ).resolves.toBe('ok');
    linhas = readFileSync(log, 'utf8').trim().split('\n');
    expect(linhas).not.toContain('segunda-entrou-cedo');
    expect(linhas.indexOf('worker-saiu')).toBeLessThan(linhas.indexOf('escritor-fim'));
    expect(linhas.indexOf('escritor-fim')).toBeLessThan(linhas.indexOf('segunda-entrou'));
    expect(readFileSync(compartilhado, 'utf8')).toBe('SEGUNDA\n');
    expect(existsSync(lock)).toBe(false);
  }, 30_000);
});
