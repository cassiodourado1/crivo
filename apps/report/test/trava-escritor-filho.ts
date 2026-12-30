// Processo filho da regressão da rodada 3 (PR #104): simula o worker que
// devolve erro pelo prazo absoluto com um escritor externo ainda ativo e
// sai na hora (`process.exit(1)`), sem matar o grupo do escritor. A trava
// fica órfã com o registro do escritor; a próxima geração só pode ser
// admitida depois que o escritor cessar.
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { withLock } from '../lib/trava.ts';

const [lockDir, log, compartilhado] = process.argv.slice(2) as [string, string, string];

const escritorScript = [
  "const { appendFileSync, writeFileSync } = require('node:fs');",
  `appendFileSync(${JSON.stringify(log)}, 'escritor-ativo\\n');`,
  'setTimeout(() => {',
  `  writeFileSync(${JSON.stringify(compartilhado)}, 'PRIMEIRA\\n');`,
  `  appendFileSync(${JSON.stringify(log)}, 'escritor-fim\\n');`,
  '}, 3_000);',
].join('\n');

try {
  await withLock(
    lockDir,
    async (trava) => {
      // Intenção registrada antes do spawn, PID do grupo confirmado depois:
      // é o registro que a recuperação da próxima geração vai conferir.
      const escritor = await trava.registrarEscritorExterno();
      const filho = spawn(process.execPath, ['-e', escritorScript], {
        detached: true,
        stdio: 'ignore',
      });
      filho.unref();
      await escritor.confirmar(filho.pid as number);
      appendFileSync(log, 'worker-pronto\n');
      writeFileSync(compartilhado, 'PRIMEIRA-PARCIAL\n');
      throw new Error('prazo absoluto vencido com o escritor ainda ativo');
    },
    {
      pollMs: 10,
      maxWaitMs: 5_000,
      // Mutação pendente que nunca assenta neste processo: a liberação fica
      // agendada em segundo plano e o worker sai sem esperar, como no
      // caminho real do prazo absoluto.
      settleBeforeRelease: () => new Promise<never>(() => undefined),
    },
  );
} catch {
  appendFileSync(log, 'worker-saiu\n');
  process.exit(1);
}
