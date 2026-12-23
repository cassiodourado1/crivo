import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publicar } from '../src/comparar.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crivo-publicar-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('publicar (comparação local)', () => {
  it('publica o arquivo completo e não deixa temporário quando a limpeza funciona', async () => {
    const resultado = await publicar(dir, 'conteudo\n');

    expect(resultado).toEqual({ destino: join(dir, 'comparison.json'), avisos: [] });
    expect(await readFile(join(dir, 'comparison.json'), 'utf8')).toBe('conteudo\n');
    expect(await readdir(dir)).toEqual(['comparison.json']);
  });

  it('falha de limpeza não mascara a publicação: o arquivo fica e o aviso é devolvido', async () => {
    const limpar = vi.fn(async () => {
      throw new Error('EBUSY simulado');
    });

    const resultado = await publicar(dir, 'conteudo\n', limpar);

    expect(limpar).toHaveBeenCalledTimes(1);
    expect(await readFile(join(dir, 'comparison.json'), 'utf8')).toBe('conteudo\n');
    expect(resultado.avisos).toHaveLength(1);
    expect(resultado.avisos[0]).toContain('pasta temporária não removida');
  });

  it('destino existente é recusado sem sobrescrever e a limpeza ainda roda', async () => {
    await writeFile(join(dir, 'comparison.json'), 'original\n');
    const limpar = vi.fn(async () => undefined);

    await expect(publicar(dir, 'novo\n', limpar)).rejects.toMatchObject({ code: 'EEXIST' });

    expect(limpar).toHaveBeenCalledTimes(1);
    expect(await readFile(join(dir, 'comparison.json'), 'utf8')).toBe('original\n');
  });

  it('erro de publicação propaga mesmo quando a limpeza também falha', async () => {
    // Um diretório no caminho de destino faz o link falhar com EEXIST.
    await mkdir(join(dir, 'comparison.json'));
    const limpar = vi.fn(async () => {
      throw new Error('falha de limpeza');
    });

    await expect(publicar(dir, 'x\n', limpar)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(limpar).toHaveBeenCalledTimes(1);
  });
});
