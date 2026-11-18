// Processo filho do teste de trava: entra na seção crítica e registra entrada e saída.
import { appendFileSync } from 'node:fs';
import { withLock } from '../lib/trava.ts';

const [lockDir, log, id] = process.argv.slice(2) as [string, string, string];
await withLock(
  lockDir,
  async () => {
    appendFileSync(log, `entra ${id}\n`);
    await new Promise((r) => setTimeout(r, 40));
    appendFileSync(log, `sai ${id}\n`);
  },
  { pollMs: 10, maxWaitMs: 60_000 },
);
