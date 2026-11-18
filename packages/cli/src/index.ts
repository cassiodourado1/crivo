#!/usr/bin/env node
import { runCli } from './cli.js';

// Rejeições do Playwright depois que um contexto descartável já foi fechado (ex.: requisição em
// voo) não podem derrubar a auditoria inteira: a unidade afetada já termina como not-verified.
// Qualquer outra rejeição sem tratamento continua encerrando o processo.
const CONTEXTO_FECHADO =
  /Failed to find browser context|Target page, context or browser has been closed|Browser has been closed/;
process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason);
  if (CONTEXTO_FECHADO.test(msg)) {
    process.stderr.write(
      `Aviso: requisição de um contexto já fechado ignorada (${msg.slice(0, 120)}).\n`,
    );
    return;
  }
  throw reason;
});

process.exitCode = await runCli(process.argv.slice(2));
