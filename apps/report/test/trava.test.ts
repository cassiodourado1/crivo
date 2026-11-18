import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { withAppLock } from '../lib/generate.ts';

const base = mkdtempSync(join(tmpdir(), 'trava-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('trava da geração do relatório', () => {
  it('serializa gerações simultâneas (nunca duas ao mesmo tempo)', async () => {
    const lock = join(base, 'a');
    let ativos = 0;
    let max = 0;
    const tarefa = () =>
      withAppLock(async () => {
        ativos += 1;
        max = Math.max(max, ativos);
        await new Promise((r) => setTimeout(r, 50));
        ativos -= 1;
      }, lock);
    await Promise.all([tarefa(), tarefa(), tarefa()]);
    expect(max).toBe(1);
  });

  it('remove trava deixada por processo encerrado', async () => {
    const lock = join(base, 'b');
    mkdirSync(lock);
    writeFileSync(join(lock, 'pid'), '999999999');
    await expect(withAppLock(async () => 'ok', lock)).resolves.toBe('ok');
  });

  it('libera a trava mesmo quando a geração falha', async () => {
    const lock = join(base, 'c');
    await expect(
      withAppLock(async () => {
        throw new Error('falhou');
      }, lock),
    ).rejects.toThrow('falhou');
    await expect(withAppLock(async () => 'ok', lock)).resolves.toBe('ok');
  });
});
