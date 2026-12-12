import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startFixtureServer } from '../fixtures/site/dist/server.js';

const root = fileURLToPath(new URL('../', import.meta.url));

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
}

async function main() {
  const outputDir = await mkdtemp(join(tmpdir(), 'crivo-smoke-chromium-'));
  let preserveOutput = false;
  let fixture;
  try {
    fixture = await startFixtureServer();
    const code = await runCli([
      'packages/cli/dist/index.js',
      'auditar',
      fixture.url,
      '--saida',
      outputDir,
    ]);
    const findingsPath = join(outputDir, 'findings.json');
    let executed = 0;
    try {
      const findings = JSON.parse(await readFile(findingsPath, 'utf8'));
      executed = findings.summary?.units?.executed ?? 0;
    } catch {
      preserveOutput = true;
      console.error(`Smoke test sem findings.json legível. Resultado preservado em ${outputDir}`);
      process.exitCode = 1;
      return;
    }

    if (code !== 0 || executed === 0) {
      preserveOutput = true;
      console.error(
        `Smoke test falhou: ${executed} unidade(s) executada(s). Resultado preservado em ${outputDir}`,
      );
      process.exitCode = 1;
      return;
    }

    console.log(`Chromium operacional: ${executed} unidades executadas na fixture local.`);
  } catch (error) {
    preserveOutput = true;
    console.error(`Smoke test falhou: ${error instanceof Error ? error.message : String(error)}`);
    console.error(`Saída preservada em ${outputDir}`);
    process.exitCode = 1;
  } finally {
    await fixture?.close();
    if (!preserveOutput) await rm(outputDir, { recursive: true, force: true });
  }
}

await main();
