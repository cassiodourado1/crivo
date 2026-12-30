// Processo filho concorrente da regressão da eleição recuperável: espera a
// barreira do teste (os dois concorrentes prontos, trava ainda órfã), disputa
// a eleição de recuperador da mesma trava órfã e só depois recupera e entra
// na seção crítica. Quem vence a eleição segura a exclusão até o slot do
// outro concorrente existir na trava órfã — prova de que os dois disputaram
// a mesma trava ao mesmo tempo, e não em sequência — e registra os PIDs dos
// slots antes de abandonar a eleição e recuperar via recoverStale.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { elegerRecuperador, recoverStale, withLock } from '../lib/trava.ts';

const [lockDir, log, id, staleToken, barreira] = process.argv.slice(2) as [
  string,
  string,
  string,
  string,
  string,
];

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Barreira: sinaliza que está pronto e só disputa quando o teste libera,
// com os dois concorrentes vivos e a trava ainda órfã.
appendFileSync(log, `pronto ${id}\n`);
const limiteBarreira = Date.now() + 10_000;
while (!existsSync(join(barreira, 'vai'))) {
  if (Date.now() > limiteBarreira) throw new Error(`concorrente ${id} preso na barreira`);
  await esperar(5);
}

const eleicao = await elegerRecuperador(lockDir, staleToken, { pollMs: 10 });
if (eleicao === null) {
  // A trava deixou de pertencer ao token órfão enquanto este concorrente
  // disputava a eleição: o outro recuperou.
  appendFileSync(log, `recuperou ${id} false\n`);
} else {
  // Eleito: segura a exclusão até os três slots existirem na trava órfã (o
  // do recuperador morto e os dos dois concorrentes). Enquanto segura,
  // ninguém descarta a trava, então o slot do outro só aparece se ele
  // também estiver disputando esta mesma trava órfã.
  const limiteDisputa = Date.now() + 10_000;
  for (;;) {
    const slots = readdirSync(lockDir).filter((entrada) => entrada.startsWith('recuperando-'));
    if (slots.length >= 3) {
      const pids = slots
        .map((slot) => readFileSync(join(lockDir, slot, 'recuperador'), 'utf8').split(':')[0])
        .sort();
      appendFileSync(log, `disputa ${id} pids=${pids.join(',')}\n`);
      break;
    }
    if (Date.now() > limiteDisputa) {
      throw new Error(`concorrente ${id} eleito sem o outro disputar a trava órfã`);
    }
    await esperar(5);
  }
  // Abandona a eleição de prova e recupera pelo caminho real
  // (recoverStale sobre o mesmo token órfão): só um dos dois descarta a
  // trava, o outro encontra o token já recuperado.
  await eleicao.abandonar();
  const recuperou = await recoverStale(lockDir, staleToken, { pollMs: 10 });
  appendFileSync(log, `recuperou ${id} ${recuperou}\n`);
}

await withLock(
  lockDir,
  async () => {
    appendFileSync(log, `entra ${id}\n`);
    await esperar(40);
    appendFileSync(log, `sai ${id}\n`);
  },
  { pollMs: 10, maxWaitMs: 60_000 },
);
