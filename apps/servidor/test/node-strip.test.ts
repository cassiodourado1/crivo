import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const run = promisify(execFile);
const lib = fileURLToPath(new URL('../lib/', import.meta.url));

/**
 * O servidor roda com o Node removendo tipos (sem transpilar). O Vitest transpila, então um
 * recurso de TypeScript sem suporte no modo de remoção passaria nos testes e quebraria em
 * produção. Aqui cada módulo é carregado pelo próprio Node.
 */
describe('compatibilidade com o Node (remoção de tipos)', () => {
  it('todos os módulos de lib/ carregam no Node sem transpilação', async () => {
    for (const f of readdirSync(lib).filter((x) => x.endsWith('.ts'))) {
      const { stderr } = await run(
        process.execPath,
        ['--input-type=module', '-e', `await import(${JSON.stringify(`${lib}${f}`)})`],
        {
          env: { ...process.env, NODE_NO_WARNINGS: '1' },
        },
      ).catch((e: { stderr: string }) => ({ stderr: e.stderr }));
      expect(stderr, f).toBe('');
    }
  }, 60_000);
});
