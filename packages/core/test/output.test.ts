import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { criarPastaDeSaida } from '@validador/core';

const base = mkdtempSync(join(tmpdir(), 'crivo-saida-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('criarPastaDeSaida', () => {
  it('cria pasta aninhada e devolve o caminho absoluto', async () => {
    const dir = await criarPastaDeSaida(join(base, 'a', 'b'));
    expect(statSync(dir).isDirectory()).toBe(true);
  });

  it('recusa ancestral que é arquivo, com mensagem clara', async () => {
    const arquivo = join(base, 'arquivo');
    writeFileSync(arquivo, 'x');
    await expect(criarPastaDeSaida(join(arquivo, 'saida'))).rejects.toThrow(/não é uma pasta/);
  });

  it('recusa ancestral sem permissão de escrita sem pendurar', async () => {
    const fechada = join(base, 'fechada');
    await criarPastaDeSaida(fechada);
    chmodSync(fechada, 0o500);
    try {
      await expect(criarPastaDeSaida(join(fechada, 'saida'))).rejects.toThrow(
        /sem permissão de escrita/,
      );
    } finally {
      chmodSync(fechada, 0o700);
    }
  });

  // Regressão da prova de 2026-12-26: mkdir recursivo do Node não retorna em /proc.
  it.runIf(process.platform === 'linux')(
    'recusa saída em /proc rapidamente em vez de travar',
    async () => {
      await expect(criarPastaDeSaida('/proc/crivo-saida-teste')).rejects.toThrow(
        /sem permissão de escrita/,
      );
    },
    5_000,
  );
});
