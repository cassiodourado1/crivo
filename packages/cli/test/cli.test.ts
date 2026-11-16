import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseFindingsJson } from '@validador/core';
import { EXIT, runCli, type CliIo } from '../src/cli.js';

function captureIo(): CliIo & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return { stdout, stderr, out: (l) => stdout.push(l), err: (l) => stderr.push(l) };
}

let server: FixtureServer;
let dir: string;

beforeAll(async () => {
  server = await startFixtureServer();
  dir = await mkdtemp(join(tmpdir(), 'validador-cli-'));
});

afterAll(async () => {
  await server.close();
  await rm(dir, { recursive: true, force: true });
});

describe('validador auditar', () => {
  it('audita várias URLs da mesma origem e grava findings.json validado', async () => {
    const io = captureIo();
    const saida = join(dir, 'saida');
    const code = await runCli(
      ['auditar', server.url, `${server.url}idioma/sem-lang.html`, '--saida', saida],
      io,
    );
    expect(io.stderr).toEqual([]);
    expect(code).toBe(EXIT.ok);
    const run = parseFindingsJson(await readFile(join(saida, 'findings.json'), 'utf8'));
    expect(run.sampledPages).toHaveLength(2);
    expect(run.summary.assertion).toMatchObject({ passed: 2, failed: 2 });
    expect(io.stdout.join('\n')).toContain('não declara conformidade com a WCAG');
  });

  it('recusa URLs de origens diferentes com mensagem clara', async () => {
    const io = captureIo();
    const code = await runCli(['auditar', server.url, 'https://exemplo.com.br/'], io);
    expect(code).toBe(EXIT.uso);
    expect(io.stderr).toEqual([
      'Erro: URLs recusadas.',
      `- Todas as URLs devem ter a mesma origem (esquema, domínio e porta). Origens recebidas: ${new URL(server.url).origin}, https://exemplo.com.br.`,
    ]);
  });

  it('recusa esquema diferente de http/https', async () => {
    const io = captureIo();
    expect(await runCli(['auditar', 'file:///etc/passwd'], io)).toBe(EXIT.uso);
    expect(io.stderr[1]).toBe(
      '- "file:///etc/passwd" usa o esquema "file"; apenas http e https são aceitos.',
    );
  });

  it('--paginas não existe no M0', async () => {
    const io = captureIo();
    expect(await runCli(['auditar', server.url, '--paginas', '3'], io)).toBe(EXIT.uso);
    expect(io.stderr[0]).toBe('Erro: opção não reconhecida: --paginas.');
  });

  it('sem URL, sem comando ou comando desconhecido: erro de uso', async () => {
    expect(await runCli(['auditar'], captureIo())).toBe(EXIT.uso);
    expect(await runCli([], captureIo())).toBe(EXIT.uso);
    expect(await runCli(['varrer', server.url], captureIo())).toBe(EXIT.uso);
    expect(await runCli(['auditar', server.url, '--saida'], captureIo())).toBe(EXIT.uso);
  });

  it('--ajuda mostra o uso em português', async () => {
    const io = captureIo();
    expect(await runCli(['--ajuda'], io)).toBe(EXIT.ok);
    expect(io.stdout[0]).toContain('validador auditar <url...> [--saida <pasta>]');
  });
});
