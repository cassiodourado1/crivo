// Processo filho da regressão da eleição recuperável: vence a eleição de
// recuperador da trava órfã (mesma função usada por recoverStale), sinaliza
// e fica vivo sem descartar. O teste o encerra entre a eleição e o descarte
// e confere que os próximos concorrentes recuperam a mesma trava órfã com
// as seções críticas serializadas.
import { appendFileSync } from 'node:fs';
import { elegerRecuperador } from '../lib/trava.ts';

const [lockDir, log, staleToken] = process.argv.slice(2) as [string, string, string];
const eleicao = await elegerRecuperador(lockDir, staleToken, { pollMs: 10 });
if (eleicao === null) {
  appendFileSync(log, 'sem-eleicao\n');
  process.exit(2);
}
appendFileSync(log, 'eleito\n');
// Vivo e eleito, sem descartar: quem encerra é o teste.
setInterval(() => undefined, 1_000);
