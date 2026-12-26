import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { criarPastaDeSaida, runAudit } from '@validador/core';

const base = mkdtempSync(join(tmpdir(), 'crivo-saida-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const posixSemPrivilegio =
  process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0;

describe('criarPastaDeSaida', () => {
  it('cria pasta aninhada e devolve o caminho absoluto', async () => {
    const dir = await criarPastaDeSaida(join(base, 'a', 'b'));
    expect(statSync(dir).isDirectory()).toBe(true);
  });

  it('duas criações simultâneas da mesma pasta não colidem', async () => {
    const alvo = join(base, 'simultanea', 'x');
    const [um, dois] = await Promise.all([criarPastaDeSaida(alvo), criarPastaDeSaida(alvo)]);
    expect(um).toBe(dois);
    expect(statSync(alvo).isDirectory()).toBe(true);
  });

  it('recusa ancestral que é arquivo, com mensagem clara', async () => {
    const arquivo = join(base, 'arquivo');
    writeFileSync(arquivo, 'x');
    await expect(criarPastaDeSaida(join(arquivo, 'saida'))).rejects.toThrow(/não é uma pasta/);
  });

  it('aceita link simbólico para pasta existente', async () => {
    const real = await criarPastaDeSaida(join(base, 'real'));
    const link = join(base, 'link');
    symlinkSync(real, link, 'dir');
    const dir = await criarPastaDeSaida(join(link, 'saida'));
    expect(statSync(dir).isDirectory()).toBe(true);
  });

  it('recusa link simbólico quebrado como ancestral', async () => {
    const link = join(base, 'link-quebrado');
    symlinkSync(join(base, 'nao-existe'), link, 'dir');
    await expect(criarPastaDeSaida(join(link, 'saida'))).rejects.toThrow(
      /sem permissão|não é uma pasta|não foi possível/,
    );
  });

  it.runIf(posixSemPrivilegio)(
    'recusa ancestral sem permissão de escrita sem pendurar',
    async () => {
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
    },
  );

  it.runIf(process.platform === 'linux')(
    'auditoria com artefatos em /proc falha rápido, antes do navegador',
    async () => {
      await expect(
        runAudit({
          urls: ['http://127.0.0.1:9/'],
          checks: [],
          artifactsDir: '/proc/crivo-saida-teste',
        }),
      ).rejects.toThrow(/sem permissão de escrita/);
    },
    10_000,
  );

  // Regressão da prova de 2026-12-26: mkdir recursivo do Node não retorna em /proc.
  // Subprocesso com prazo externo: o timeout do Vitest não cancela a chamada pendente.
  it.runIf(process.platform === 'linux')(
    'recusa saída em /proc rapidamente em vez de travar',
    () => {
      const modulo = fileURLToPath(new URL('../dist/engine/output.js', import.meta.url));
      const r = spawnSync(
        process.execPath,
        [
          '-e',
          `import(${JSON.stringify(modulo)}).then(m => m.criarPastaDeSaida('/proc/crivo-saida-teste')).then(() => process.exit(0)).catch(e => { console.error(e.message); process.exit(1); })`,
        ],
        { encoding: 'utf8', timeout: 5_000 },
      );
      expect(r.error).toBeUndefined();
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/sem permissão de escrita/);
    },
    10_000,
  );
});
