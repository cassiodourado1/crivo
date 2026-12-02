// Sobe o painel real em uma porta local temporária e o audita com o catálogo de produção.
// A sessão só é adicionada ao caminho /painel; landing e login continuam sem autenticação.
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { productionChecks } from '@validador/checks';
import { runAudit, writeAuditOutput } from '@validador/core';
import { createUser, login } from '../apps/servidor/lib/auth.ts';
import { loadConfig } from '../apps/servidor/lib/config.ts';
import { openDb } from '../apps/servidor/lib/db.ts';
import { createApp } from '../apps/servidor/lib/http.ts';
import { DEFAULT_POLICY } from '../apps/servidor/lib/ssrf.ts';

const requireFromServer = createRequire(new URL('../apps/servidor/package.json', import.meta.url));
const { chromium } = requireFromServer('playwright');
const requestedOutput = process.argv.indexOf('--saida');
const outputDir = resolve(
  requestedOutput >= 0 && process.argv[requestedOutput + 1]
    ? process.argv[requestedOutput + 1]
    : join('auditoria-painel', new Date().toISOString().replace(/[:.]/g, '-')),
);

const tempDir = await mkdtemp(join(tmpdir(), 'crivo-painel-'));
const db = openDb(join(tempDir, 'painel.db'));
const config = loadConfig({
  VALIDADOR_DADOS: tempDir,
  VALIDADOR_COOKIE_INSEGURO: '1',
  // Cada contexto de auditoria sem cookie abre uma sessão anônima. Com o limite padrão de 30/h,
  // as últimas unidades veem a landing sem formulário e os gatilhos somem ("gatilho não
  // encontrado"). Limite alto só nesta instância temporária; o padrão de produção não muda.
  VALIDADOR_LIMITE_ANONIMOS_HORA: '100000',
});
const app = createApp({ db, cfg: config, policy: DEFAULT_POLICY });
let browser;

try {
  await createUser(db, 'auditoria@crivo.local', 'senha-local-temporaria-segura');
  const auth = await login(db, 'auditoria@crivo.local', 'senha-local-temporaria-segura');
  if (!auth.ok) throw new Error('Não foi possível preparar a sessão temporária do painel.');

  await new Promise((resolveListen, rejectListen) => {
    const onError = (error) => rejectListen(error);
    app.once('error', onError);
    app.listen(0, '127.0.0.1', () => {
      app.off('error', onError);
      resolveListen();
    });
  });
  const address = app.address();
  if (!address || typeof address === 'string')
    throw new Error('Endereço local do painel inválido.');
  const origin = `http://127.0.0.1:${address.port}`;

  browser = await chromium.launch({ headless: true });
  const originalNewContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await originalNewContext(...args);
    await context.addCookies([
      {
        name: 'sid',
        value: auth.token,
        domain: '127.0.0.1',
        path: '/painel',
        httpOnly: true,
        sameSite: 'Strict',
      },
    ]);
    return context;
  };

  const run = await runAudit({
    urls: [`${origin}/`, `${origin}/entrar`, `${origin}/painel`],
    checks: productionChecks,
    cacheResources: false,
    launchBrowser: async () => browser,
  });
  const findingsPath = await writeAuditOutput(run, outputDir);
  const failedChecks = [
    ...new Set(
      run.results.filter((result) => result.status === 'failed').map((result) => result.checkId),
    ),
  ];
  const failedUnits = run.summary.assertion.failed;
  const unverifiedUnits = run.summary.assertion['not-verified'];
  const checksPassed = failedUnits === 0 && unverifiedUnits === 0;

  console.log(`Painel auditado em Chromium: ${origin}`);
  console.log(`findings.json: ${findingsPath}`);
  console.log(`Unidades aprovadas: ${run.summary.assertion.passed}`);
  console.log(`Unidades reprovadas: ${failedUnits}`);
  console.log(`Unidades para revisão: ${run.summary.assertion['needs-review']}`);
  console.log(`Unidades não verificadas: ${unverifiedUnits}`);
  console.log(`Unidades não aplicáveis: ${run.summary.assertion['not-applicable']}`);
  console.log(`Revisões humanas pendentes: ${run.coverage.humanReview.needsReviewUnits}`);
  console.log(`Regras reprovadas: ${failedChecks.length ? failedChecks.join(', ') : 'nenhuma'}`);
  console.log(
    `Resultado automático: ${checksPassed ? 'sem reprovações nem unidades não verificadas' : 'há pendências automáticas a corrigir'}`,
  );
  console.log(
    'Este resultado não é nota nem declaração de conformidade. Revise os itens humanos antes de aprovar a interface.',
  );

  if (!checksPassed) process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
  // O servidor local precisa ser fechado, senão o processo fica vivo após o resultado.
  if (app.listening) await new Promise((resolve) => app.close(() => resolve(undefined)));
  db.close();
  await rm(tempDir, { recursive: true, force: true });
}
