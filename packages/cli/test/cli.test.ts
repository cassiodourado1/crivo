import {
  appendFile,
  copyFile,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { pageLanguageCheck } from '@validador/checks';
import { AuditRunSchemaV020, parseComparacao, parseFindingsJson } from '@validador/core';
import { parseDesempenho, profilesFor } from '@validador/desempenho';
import {
  avisoPrazoProvavelParcial,
  EXIT,
  runCli,
  type CliIo,
  type CliOverrides,
} from '../src/cli.js';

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
    expect(run.schemaVersion).toBe('0.4.0');
    for (const p of run.sampledPages)
      for (const l of p.loads) expect(l.readiness?.status).toBe('ready');
    expect(run.sampledPages).toHaveLength(2);
    expect(run.checks).toHaveLength(42);
    const status = (checkId: string, pageId: string) =>
      run.results.filter((r) => r.checkId === checkId && r.pageId === pageId).map((r) => r.status);
    expect(status('content-page-language', 'p1')).toEqual(['passed', 'passed']);
    expect(status('content-page-language', 'p2')).toEqual(['failed', 'failed']);
    expect(status('axe-wcag', 'p2')).toEqual(['failed', 'failed']);
    const out = io.stdout.join('\n');
    const c = run.coverage.conclusiveAutomatable;
    expect(out).toContain(
      `Cobertura automatizável conclusiva: ${c.numerator}/${c.denominator} unidades`,
    );
    expect(out).toContain(
      'catálogo: 42 regras (14 WCAG conclusivas, 23 WCAG de revisão humana, 2 boa prática, 3 informativa(s))',
    );
    expect(out).toMatch(
      /Não verificadas: \d+ · parciais: \d+ · reprovações em unidades parciais: \d+/,
    );
    expect(out).toContain('Pendências humanas (fora da cobertura)');
    expect(out).toContain(
      'não é nota de acessibilidade, nem cobertura da WCAG, nem percentual de conformidade',
    );
    expect(out).toContain('não declara conformidade com a WCAG');
  }, 180_000); // auditoria real do catálogo completo (janelas de 6 s do M3 + prontidão)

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
    // A mensagem não ecoa a URL bruta (pode trazer credencial/token): só o esquema.
    expect(io.stderr[1]).toBe('- "file:" usa o esquema "file"; apenas http e https são aceitos.');
    expect(io.stderr.join(' ')).not.toContain('/etc/passwd');
  });

  it('--paginas descobre páginas da mesma origem e lista as selecionadas', async () => {
    const io = captureIo();
    const saida = join(dir, 'descoberta');
    expect(await runCli(['auditar', server.url, '--paginas', '3', '--saida', saida], io)).toBe(
      EXIT.ok,
    );
    expect(io.stderr).toEqual([]);
    const run = parseFindingsJson(await readFile(join(saida, 'findings.json'), 'utf8'));
    expect(run.target.discovery.mode).toBe('discovered');
    expect(run.sampledPages.map((p) => p.selection)).toEqual(['home', 'menu', 'menu']);
    const out = io.stdout.join('\n');
    expect(out).toMatch(
      /Descoberta: 3 de 3 página\(s\) pedidas, \d+ candidata\(s\), \d+ omitida\(s\)/,
    );
    expect(out).toContain(`p2 [menu] ${server.url}conteudo.html`);
  }, 180_000); // auditoria real do catálogo completo (janelas de 6 s do M3 + prontidão)

  it('--paginas inválido ou com mais de uma URL: erro de uso', async () => {
    for (const value of ['0', '9', 'abc', '2.5']) {
      const io = captureIo();
      expect(await runCli(['auditar', server.url, '--paginas', value], io)).toBe(EXIT.uso);
      expect(io.stderr[0]).toBe('Erro: --paginas deve ser um inteiro entre 1 e 8.');
    }
    const io = captureIo();
    expect(
      await runCli(['auditar', server.url, `${server.url}conteudo.html`, '--paginas', '3'], io),
    ).toBe(EXIT.uso);
    expect(io.stderr[1]).toBe(
      '- A descoberta de páginas (--paginas maior que 1) exige exatamente uma URL inicial.',
    );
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

describe('validador migrar', () => {
  const legacy = new URL('../../core/test/data/findings-0.1.0.json', import.meta.url);

  it('converte 0.1.0 → 0.4.0 sem alterar o original e grava relatório', async () => {
    const source = join(dir, 'antigo.json');
    await copyFile(legacy, source);
    const before = await readFile(source, 'utf8');
    const io = captureIo();
    expect(await runCli(['migrar', source], io)).toBe(EXIT.ok);
    expect(io.stderr).toEqual([]);
    const migrated = parseFindingsJson(await readFile(join(dir, 'antigo.v0.4.0.json'), 'utf8'));
    expect(migrated.schemaVersion).toBe('0.4.0');
    const report = JSON.parse(
      await readFile(join(dir, 'antigo.v0.4.0.relatorio-migracao.json'), 'utf8'),
    ) as {
      notConverted: string[];
    };
    expect(report.notConverted).toEqual([]);
    expect(await readFile(source, 'utf8')).toBe(before);
  });

  it('converte um findings.json real 0.2.0 → 0.4.0 (análise e prontidão não avaliada)', async () => {
    const source = join(dir, 'exemplo-020.json');
    const current = parseFindingsJson(
      await readFile(
        new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
        'utf8',
      ),
    );
    const { analysis: _analysis, ...withoutAnalysis } = current;
    const v020 = AuditRunSchemaV020.parse({
      ...withoutAnalysis,
      schemaVersion: '0.2.0',
      sampledPages: current.sampledPages.map(({ loads, ...page }) => ({
        ...page,
        loads: loads.map(({ readiness: _readiness, ...load }) => load),
      })),
    });
    await writeFile(source, JSON.stringify(v020));
    const original = JSON.parse(await readFile(source, 'utf8')) as Record<string, unknown>;
    const io = captureIo();
    expect(await runCli(['migrar', source], io)).toBe(EXIT.ok);
    const migrated = parseFindingsJson(
      await readFile(join(dir, 'exemplo-020.v0.4.0.json'), 'utf8'),
    );
    expect(migrated.schemaVersion).toBe('0.4.0');
    expect(migrated.results).toEqual(original.results);
    expect(migrated.coverage).toEqual(original.coverage);
    expect(migrated.analysis.version).toBe('1.1.0');
  });

  it('bloqueia e explica quando há critério removido; não sobrescreve saída existente', async () => {
    const source = join(dir, 'divergente.json');
    const data = JSON.parse(await readFile(legacy, 'utf8')) as { checks: { wcag: string[] }[] };
    data.checks[0]!.wcag = ['4.1.1'];
    await writeFile(source, JSON.stringify(data));
    const io = captureIo();
    expect(await runCli(['migrar', source], io)).toBe(EXIT.erro);
    expect(io.stderr[0]).toMatch(/^Migração bloqueada: nada foi convertido/);
    expect(io.stderr).toContain(
      '- regra content-page-language: critério 4.1.1 removido na WCAG 2.2',
    );

    const again = captureIo();
    await writeFile(join(dir, 'existe.json'), '{}');
    expect(
      await runCli(
        ['migrar', join(dir, 'antigo.json'), '--saida', join(dir, 'existe.json')],
        again,
      ),
    ).toBe(EXIT.uso);
    expect(again.stderr[0]).toMatch(/já existe/);
  });
});

describe('validador desempenho', () => {
  it('mede em laboratório, grava desempenho.json válido e separa da acessibilidade', async () => {
    const io = captureIo();
    const saida = join(dir, 'desempenho');
    const code = await runCli(
      ['desempenho', `${server.url}m5/deslocamento.html`, '--execucoes', '1', '--saida', saida],
      io,
      { desempenho: { profiles: profilesFor(['desktop']) }, env: {} },
    );
    expect(io.stderr).toEqual([]);
    expect(code).toBe(EXIT.ok);
    const run = parseDesempenho(
      JSON.parse(await readFile(join(saida, 'desempenho.json'), 'utf8')) as unknown,
    );
    expect(run.environment.runsPerViewport).toBe(1);
    const out = io.stdout.join('\n');
    expect(out).toMatch(/laboratório desktop: LCP .* CLS .* \(1\/1 medições\)/);
    expect(out).toContain('PageSpeed: não solicitado');
    expect(out).toContain('Campo (CrUX): não solicitado');
    expect(out).toContain('Core Web Vitals não são requisitos da WCAG');
  }, 120_000);

  it('opções inválidas ou fora do comando: erro de uso', async () => {
    for (const v of ['0', '6', 'x']) {
      const io = captureIo();
      expect(await runCli(['desempenho', server.url, '--execucoes', v], io)).toBe(EXIT.uso);
      expect(io.stderr[0]).toBe('Erro: --execucoes deve ser um inteiro entre 1 e 5.');
    }
    const io = captureIo();
    expect(await runCli(['auditar', server.url, '--pagespeed'], io)).toBe(EXIT.uso);
    expect(io.stderr[0]).toMatch(/só se aplicam ao comando desempenho/);
    const bad = captureIo();
    await writeFile(join(dir, 'nao-findings.json'), '{}');
    expect(
      await runCli(['desempenho', server.url, '--findings', join(dir, 'nao-findings.json')], bad),
    ).toBe(EXIT.uso);
    expect(bad.stderr[0]).toMatch(/--findings não é um findings.json válido/);
  });
});

describe('validador auditar --pacote educacao', () => {
  it('acrescenta as regras do pacote; opções do pacote exigem o pacote', async () => {
    const io = captureIo();
    const saida = join(dir, 'educacao');
    const code = await runCli(
      ['auditar', `${server.url}m6/tabelas.html`, '--pacote', 'educacao', '--saida', saida],
      io,
    );
    expect(io.stderr).toEqual([]);
    expect(code).toBe(EXIT.ok);
    const run = parseFindingsJson(await readFile(join(saida, 'findings.json'), 'utf8'));
    expect(run.checks).toHaveLength(48);
    expect(run.results.find((r) => r.checkId === 'edu-tabela-cabecalhos')?.status).toBe('failed');
    const bad = captureIo();
    expect(await runCli(['auditar', server.url, '--inspecionar-pdf'], bad)).toBe(EXIT.uso);
    expect(bad.stderr[0]).toMatch(/exigem --pacote educacao/);
    const unknown = captureIo();
    expect(await runCli(['auditar', server.url, '--pacote', 'ecommerce'], unknown)).toBe(EXIT.uso);
    expect(unknown.stderr[0]).toMatch(/pacote desconhecido "ecommerce"/);
  }, 180_000);
});

describe('falha de inicialização do navegador', () => {
  // Mensagens reais do Playwright 1.65.1 (reproduzidas no macOS e em contêiner Linux).
  const AUSENTE =
    "browserType.launch: Executable doesn't exist at /pasta/vazia/chromium_headless_shell-1255/chrome-headless-shell";
  const SOMENTE_LEITURA =
    "browserType.launch: EROFS: read-only file system, mkdtemp '/tmp/playwright-artifacts-MBSIW1'";

  /** Navegador que abre mas não responde ao primeiro contexto (travamento observado em sandbox). */
  const navegadorTravado = () =>
    Promise.resolve({
      version: () => '1.0',
      newContext: () => new Promise(() => undefined),
      close: async () => undefined,
    } as never);

  async function falhaComo(saida: string, audit: NonNullable<CliOverrides['audit']>) {
    const io = captureIo();
    const code = await runCli(['auditar', server.url, '--saida', join(dir, saida)], io, { audit });
    return { io, code, file: join(dir, saida, 'findings.json') };
  }

  async function expectarFalhaGravada(
    io: ReturnType<typeof captureIo>,
    code: number,
    file: string,
  ) {
    expect(code).toBe(EXIT.erro);
    expect(io.stdout.join('\n')).not.toContain('Auditoria concluída');
    expect(io.stdout.join('\n')).not.toContain('Cobertura automatizável');
    expect(io.stderr[0]).toBe(
      'Erro: o navegador não pôde ser iniciado, então nenhuma verificação foi executada.',
    );
    expect(io.stderr.join('\n')).toContain(`Resultado parcial gravado em ${file}`);
    const run = parseFindingsJson(await readFile(file, 'utf8'));
    expect(run.executionPlan.units.length).toBeGreaterThan(0);
    expect(run.executionPlan.units.every((u) => !u.executed)).toBe(true);
    expect(run.results.every((r) => r.status === 'not-verified')).toBe(true);
    expect(run.summary.units.executed).toBe(0);
    return run;
  }

  it('Chromium ausente: sai com erro, diz como instalar e grava o motivo no findings.json', async () => {
    const { io, code, file } = await falhaComo('ausente', {
      launchBrowser: () => Promise.reject(new Error(AUSENTE)),
    });
    const run = await expectarFalhaGravada(io, code, file);
    expect(io.stderr).toContain(
      'Motivo: o Chromium do Playwright não está instalado neste ambiente.',
    );
    expect(io.stderr.join('\n')).toMatch(/playwright install chromium/);
    expect(run.limitations.at(-1)).toBe(`O navegador não pôde ser iniciado: ${AUSENTE}`);
  });

  it('ambiente restrito (sistema de arquivos somente leitura): explica a causa e sugere tmpfs', async () => {
    const { io, code, file } = await falhaComo('restrito', {
      launchBrowser: () => Promise.reject(new Error(SOMENTE_LEITURA)),
    });
    await expectarFalhaGravada(io, code, file);
    expect(io.stderr.join('\n')).toContain('somente leitura');
    expect(io.stderr.join('\n')).toContain('tmpfs');
  });

  it('navegador que não responde no prazo: sai com erro de tempo, sem travar a CLI', async () => {
    const t0 = Date.now();
    const { io, code, file } = await falhaComo('travado', {
      launchBrowser: navegadorTravado,
      startupTimeoutMs: 300,
    });
    expect(Date.now() - t0).toBeLessThan(20_000);
    const run = await expectarFalhaGravada(io, code, file);
    expect(io.stderr).toContain('Motivo: o navegador não respondeu em 300 ms.');
    expect(run.limitations.at(-1)).toMatch(/^O navegador não pôde ser iniciado: Tempo esgotado/);
  }, 30_000);
});

describe('falha de inicialização nos módulos opcionais', () => {
  const ausente = () =>
    Promise.reject(new Error("browserType.launch: Executable doesn't exist at /cache/chromium"));

  it('desempenho: explica a falha do Chromium e retorna código de erro', async () => {
    const io = captureIo();
    const code = await runCli(['desempenho', server.url], io, {
      desempenho: { launchBrowser: ausente },
    });
    expect(code).toBe(EXIT.erro);
    expect(io.stderr.join('\n')).toContain('o Chromium do Playwright não está instalado');
    expect(io.stderr.join('\n')).toContain('Como resolver:');
    expect(io.stdout.join('\n')).not.toContain('Desempenho concluído');
  });

  it('diagnóstico: explica a falha do Chromium e retorna código de erro', async () => {
    const io = captureIo();
    const code = await runCli(['diagnostico', server.url], io, {
      diagnostico: { launchBrowser: ausente },
    });
    expect(code).toBe(EXIT.erro);
    expect(io.stderr.join('\n')).toContain('o Chromium do Playwright não está instalado');
    expect(io.stderr.join('\n')).toContain('Como resolver:');
    expect(io.stdout.join('\n')).not.toContain('Diagnóstico concluído');
  });

  /** Navegador que abre e nunca responde (travamento observado em sandbox). */
  const travado = () =>
    Promise.resolve({
      version: () => '1.0',
      newPage: () => new Promise(() => undefined),
      newContext: () => new Promise(() => undefined),
      close: async () => undefined,
    } as never);

  it('desempenho: navegador que não responde termina no prazo com erro de tempo', async () => {
    const io = captureIo();
    const t0 = Date.now();
    const code = await runCli(['desempenho', server.url], io, {
      desempenho: { launchBrowser: travado, startupTimeoutMs: 300 },
    });
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(code).toBe(EXIT.erro);
    expect(io.stderr).toContain(
      'Erro: O navegador não pôde ser iniciado: o navegador não respondeu em 300 ms.',
    );
    expect(io.stdout.join('\n')).not.toContain('Desempenho medido');
  }, 30_000);

  it('diagnóstico: navegador que não responde termina no prazo com erro de tempo', async () => {
    const io = captureIo();
    const t0 = Date.now();
    const code = await runCli(['diagnostico', server.url], io, {
      diagnostico: { launchBrowser: travado, startupTimeoutMs: 300 },
    });
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(code).toBe(EXIT.erro);
    expect(io.stderr).toContain(
      'Erro: O navegador não pôde ser iniciado: o navegador não respondeu em 300 ms.',
    );
    expect(io.stdout.join('\n')).not.toContain('Diagnóstico ampliado');
  }, 30_000);
});

describe('integridade na CLI (M9.1): execução sem verificação não parece sucesso', () => {
  // Regra mínima para os casos de integridade: o catálogo completo já é coberto acima.
  const aprova = {
    meta: {
      id: 'teste-cli-integridade',
      kind: 'assertion',
      title: 'Regra de teste da CLI',
      description: 'Usada apenas no teste de integridade da CLI.',
      method: 'Fixo.',
      family: 'content',
      normative: 'wcag',
      wcag: [{ criterion: '3.1.1', level: 'A' }],
      nbr: [],
      severity: 'serious',
      confidence: 'high',
      automationLevel: 'conclusive-capable',
      aggregator: false,
      references: [{ title: 'WCAG', url: 'https://www.w3.org/TR/WCAG22/' }],
      applicability: 'Sempre.',
      version: '1.0.0',
      manualReview: [],
      exceptions: [],
    },
    run: () =>
      Promise.resolve({
        status: 'passed' as const,
        reason: 'Verificação de teste concluída.',
        evidence: [
          { measurement: { name: 'teste', value: 1 }, reproductionStep: 'Executar o teste.' },
        ],
      }),
  } as never;

  it('página 404: não diz "concluída", sai com erro e grava o findings.json com o motivo', async () => {
    const io = captureIo();
    const saida = join(dir, 'integridade-404');
    const code = await runCli(['auditar', `${server.url}nao-existe.html`, '--saida', saida], io, {
      audit: { checks: [aprova] },
    });
    const out = io.stdout.join('\n');
    expect(code).toBe(EXIT.erro);
    expect(out).not.toContain('Auditoria concluída');
    expect(out).toContain('Auditoria NÃO realizada');
    expect(out).toContain('Situação da execução: não auditada.');
    expect(out).toMatch(/p1 \[user-provided\] .*: inacessível — a página respondeu com HTTP 404/);
    expect(io.stderr.join('\n')).toMatch(/Erro: Nenhuma verificação foi concluída: /);
    const gravado = await readFile(join(saida, 'findings.json'), 'utf8');
    expect(gravado).toMatch(/"status": ?"not-verified"/);
    expect(gravado).not.toMatch(/"status": ?"passed"/);
  }, 120_000);

  it('zero verificações planejadas: erro, nunca "concluída"', async () => {
    const io = captureIo();
    const code = await runCli(
      ['auditar', server.url, '--saida', join(dir, 'integridade-zero')],
      io,
      {
        audit: { checks: [] },
      },
    );
    expect(code).toBe(EXIT.erro);
    expect(io.stdout.join('\n')).toContain('Auditoria NÃO realizada');
    expect(io.stdout.join('\n')).not.toContain('Auditoria concluída');
  }, 120_000);

  it('regressão: uma página aprovada e outra só com não aplicáveis: parcial, nunca "concluída"', async () => {
    // Todas as unidades têm veredito (nenhuma not-verified), mas a segunda página não tem avaliação.
    const metaAprova = (aprova as unknown as { meta: Record<string, unknown> }).meta;
    const primeiraAprova = {
      meta: { ...metaAprova, id: 'teste-cli-so-primeira' },
      run: (ctx: { requestedUrl: string }) =>
        Promise.resolve(
          ctx.requestedUrl === server.url
            ? {
                status: 'passed' as const,
                reason: 'Verificação de teste concluída.',
                evidence: [
                  {
                    measurement: { name: 'teste', value: 1 },
                    reproductionStep: 'Executar o teste.',
                  },
                ],
              }
            : { status: 'not-applicable' as const, reason: 'Sem conteúdo para esta regra.' },
        ),
    } as never;
    const io = captureIo();
    const code = await runCli(
      [
        'auditar',
        server.url,
        `${server.url}m1/imagens-sem-alt.html`,
        '--saida',
        join(dir, 'integridade-so-nao-aplicavel'),
      ],
      io,
      { audit: { checks: [primeiraAprova] } },
    );
    const out = io.stdout.join('\n');
    expect(code).toBe(EXIT.ok);
    expect(out).not.toContain('Auditoria concluída');
    expect(out).toMatch(/^Auditoria parcial: /m);
    expect(out).toMatch(/Situação da execução: parcial\./);
    expect(out).toMatch(/p2 \[user-provided\] .*: não auditada/);
  }, 120_000);

  it('uma página aprovada e outra 404: parcial, com a 404 identificada e código de sucesso', async () => {
    const io = captureIo();
    const code = await runCli(
      [
        'auditar',
        server.url,
        `${server.url}nao-existe.html`,
        '--saida',
        join(dir, 'integridade-parcial'),
      ],
      io,
      { audit: { checks: [aprova] } },
    );
    const out = io.stdout.join('\n');
    expect(code).toBe(EXIT.ok);
    expect(out).toMatch(/^Auditoria parcial: /m);
    expect(out).not.toContain('Auditoria concluída');
    expect(out).toMatch(
      /p1 \[user-provided\] .*: auditada — sem problemas nas verificações executadas/,
    );
    expect(out).toMatch(/p2 \[user-provided\] .*: inacessível/);
  }, 120_000);
});

describe('validador auditar --medir-tempos (opt-in)', () => {
  it('sem a opção: não grava tempos.json; com a opção: grava tempos.json que fecha com o total', async () => {
    const semMedir = join(dir, 'sem-medir');
    expect(await runCli(['auditar', server.url, '--saida', semMedir], captureIo())).toBe(EXIT.ok);
    await expect(readFile(join(semMedir, 'tempos.json'), 'utf8')).rejects.toThrow();

    const medido = join(dir, 'medido');
    const io = captureIo();
    expect(await runCli(['auditar', server.url, '--saida', medido, '--medir-tempos'], io)).toBe(
      EXIT.ok,
    );
    expect(io.stdout.join('\n')).toContain('Tempos medidos gravados em');
    const run = parseFindingsJson(await readFile(join(medido, 'findings.json'), 'utf8'));
    const t = JSON.parse(await readFile(join(medido, 'tempos.json'), 'utf8')) as {
      schemaVersion: string;
      runId: string;
      totalParedeMs: number;
      somaNaoAninhadosMs: number;
      residuoNaoAtribuidoMs: number;
      consistente: boolean;
      execucao: { paginas: { pageId: string }[]; unidades: number };
      fases: { chave: string; somaMs: number }[];
      paginas: { chave: string; somaMs: number }[];
      viewports: { chave: string; somaMs: number }[];
      estados: { chave: string; somaMs: number }[];
      regras: { chave: string; somaMs: number }[];
      eventosAninhados: { fase: string }[];
    };
    expect(t.schemaVersion).toBe('0.1.0');
    expect(t.runId).toBe(run.runId);
    expect(t.execucao.paginas.map((p) => p.pageId)).toEqual(['p1']);
    expect(t.execucao.unidades).toBe(run.results.length);
    const fases = t.fases.map((f) => f.chave);
    for (const fase of ['startup', 'navigation', 'readiness', 'check', 'output']) {
      expect(fases).toContain(fase);
    }
    expect(t.consistente).toBe(true);
    expect(t.residuoNaoAtribuidoMs).toBeGreaterThanOrEqual(0);
    // Valores em ms arredondados a 0,001: cada linha pode desviar até 0,001 do total.
    expect(
      Math.abs(t.somaNaoAninhadosMs + t.residuoNaoAtribuidoMs - t.totalParedeMs),
    ).toBeLessThanOrEqual(0.002);
    // Cada tabela por dimensão fecha com o total de parede (resíduo incluso).
    for (const tabela of [t.fases, t.paginas, t.viewports, t.estados, t.regras]) {
      const soma = tabela.reduce((acumulado, l) => acumulado + l.somaMs, 0);
      expect(Math.abs(soma - t.totalParedeMs)).toBeLessThanOrEqual(0.001 * tabela.length);
    }
    // Capturas e passos de regra não entram na soma; aparecem à parte.
    expect(fases).not.toContain('capture');
    expect(fases).not.toContain('rule-step');
    expect(t.eventosAninhados.every((e) => e.fase === 'capture' || e.fase === 'rule-step')).toBe(
      true,
    );
    // O findings.json continua válido e com as mesmas unidades.
    expect(run.results.length).toBeGreaterThan(0);
  }, 300_000);

  it('falha ao gravar tempos.json com a auditoria concluída: aviso, resultado e código de saída preservados', async () => {
    // tempos.json existe como pasta: a gravação do arquivo falha depois de a auditoria concluir.
    const saida = join(dir, 'tempos-bloqueado');
    await mkdir(join(saida, 'tempos.json'), { recursive: true });
    const io = captureIo();
    expect(await runCli(['auditar', server.url, '--saida', saida, '--medir-tempos'], io)).toBe(
      EXIT.ok,
    );
    expect(io.stderr.join('\n')).toMatch(/Aviso: não foi possível gravar tempos\.json/);
    expect(io.stdout.join('\n')).toMatch(/Auditoria (concluída|parcial)/);
    expect(io.stdout.join('\n')).not.toContain('Tempos medidos gravados');
    const run = parseFindingsJson(await readFile(join(saida, 'findings.json'), 'utf8'));
    expect(run.results.length).toBeGreaterThan(0);
  }, 300_000);

  it('navegador indisponível e tempos.json bloqueado: erro de navegador preservado e resultado parcial gravado', async () => {
    const saida = join(dir, 'ausente-tempos-bloqueado');
    await mkdir(join(saida, 'tempos.json'), { recursive: true });
    const io = captureIo();
    const ausente = "browserType.launch: Executable doesn't exist (teste)";
    const code = await runCli(['auditar', server.url, '--saida', saida, '--medir-tempos'], io, {
      audit: { launchBrowser: () => Promise.reject(new Error(ausente)) },
    });
    expect(code).toBe(EXIT.erro);
    expect(io.stderr.join('\n')).toMatch(/Aviso: não foi possível gravar tempos\.json/);
    expect(io.stderr).toContain(
      'Erro: o navegador não pôde ser iniciado, então nenhuma verificação foi executada.',
    );
    const run = parseFindingsJson(await readFile(join(saida, 'findings.json'), 'utf8'));
    expect(run.limitations.at(-1)).toBe(`O navegador não pôde ser iniciado: ${ausente}`);
  }, 60_000);

  it('--medir-tempos fora de auditar: erro de uso; ajuda documenta a opção', async () => {
    const io = captureIo();
    expect(
      await runCli(
        ['comparar', '--base', 'a.json', '--atual', 'b.json', '--saida', dir, '--medir-tempos'],
        io,
      ),
    ).toBe(EXIT.uso);
    const ajuda = captureIo();
    expect(await runCli(['--ajuda'], ajuda)).toBe(EXIT.ok);
    expect(ajuda.stdout.join('\n')).toContain('--medir-tempos');
  });
});

describe('validador auditar --prazo-minutos', () => {
  const AUSENTE =
    "browserType.launch: Executable doesn't exist at /pasta/vazia/chromium_headless_shell-1255/chrome-headless-shell";
  const ausente = () => Promise.reject(new Error(AUSENTE));

  it('aviso prévio: liga sem folga por página/viewport e desliga com folga', () => {
    // Cota do core = 75% da fatia justa por par página/viewport; limiar de aviso: 60 s.
    expect(avisoPrazoProvavelParcial(8, 20)).toContain('pode terminar parcial');
    expect(avisoPrazoProvavelParcial(8, 1)).toContain('aumente --prazo-minutos');
    expect(avisoPrazoProvavelParcial(1, 20)).toBeNull();
    expect(avisoPrazoProvavelParcial(8, 60)).toBeNull();
    expect(avisoPrazoProvavelParcial(3, 8)).toBeNull(); // cota de exatos 60 s: sem aviso
  });

  it('prazo inválido: erro de uso antes de abrir o navegador', async () => {
    for (const value of ['0', '241', 'abc', '2.5', '-5']) {
      const io = captureIo();
      let lancamentos = 0;
      const code = await runCli(['auditar', server.url, `--prazo-minutos=${value}`], io, {
        audit: {
          launchBrowser: () => {
            lancamentos += 1;
            return ausente();
          },
        },
      });
      expect(code).toBe(EXIT.uso);
      expect(io.stderr[0]).toBe('Erro: --prazo-minutos deve ser um inteiro entre 1 e 240.');
      expect(lancamentos).toBe(0);
    }
  });

  it('--prazo-minutos fora de auditar: erro de uso; ajuda documenta a opção', async () => {
    for (const args of [
      ['desempenho', server.url, '--prazo-minutos', '30'],
      ['diagnostico', server.url, '--prazo-minutos', '30'],
      ['migrar', 'findings.json', '--prazo-minutos', '30'],
    ]) {
      const io = captureIo();
      expect(await runCli(args, io)).toBe(EXIT.uso);
      expect(io.stderr[0]).toBe('Erro: --prazo-minutos só se aplica ao comando auditar.');
    }
    const reauditar = captureIo();
    expect(
      await runCli(
        [
          'reauditar',
          '--base',
          'a.json',
          '--url',
          server.url,
          '--saida',
          dir,
          '--prazo-minutos',
          '30',
        ],
        reauditar,
      ),
    ).toBe(EXIT.uso);
    expect(reauditar.stderr[0]).toBe(
      'Erro: --prazo-minutos não se aplica(m) ao comando reauditar.',
    );
    const ajuda = captureIo();
    expect(await runCli(['--ajuda'], ajuda)).toBe(EXIT.ok);
    expect(ajuda.stdout.join('\n')).toContain('--prazo-minutos <n>');
  });

  it('aviso aparece antes do navegador no caso grande e não aparece com folga', async () => {
    const grande = captureIo();
    expect(
      await runCli(
        ['auditar', server.url, '--paginas', '8', '--saida', join(dir, 'prazo-grande')],
        grande,
        {
          audit: { launchBrowser: ausente },
        },
      ),
    ).toBe(EXIT.erro);
    expect(grande.stderr.join('\n')).toContain('Aviso: 8 página(s) × 2 viewports');
    expect(grande.stderr.join('\n')).toContain('pode terminar parcial');

    const folgado = captureIo();
    expect(
      await runCli(
        [
          'auditar',
          server.url,
          '--paginas',
          '8',
          '--prazo-minutos',
          '60',
          '--saida',
          join(dir, 'prazo-folgado'),
        ],
        folgado,
        { audit: { launchBrowser: ausente } },
      ),
    ).toBe(EXIT.erro);
    expect(folgado.stderr.join('\n')).not.toContain('pode terminar parcial');

    const pequeno = captureIo();
    expect(
      await runCli(['auditar', server.url, '--saida', join(dir, 'prazo-pequeno')], pequeno, {
        audit: { launchBrowser: ausente },
      }),
    ).toBe(EXIT.erro);
    expect(pequeno.stderr.join('\n')).not.toContain('pode terminar parcial');
  });

  it('prazo da CLI vence o teto injetado sem apagar os demais limites', async () => {
    // Sem a opção, teto de 1 ms: nenhuma unidade começa.
    const semPrazo = captureIo();
    const saidaSem = join(dir, 'prazo-sem-opcao');
    expect(
      await runCli(['auditar', server.url, '--saida', saidaSem], semPrazo, {
        audit: { checks: [pageLanguageCheck], limits: { runTimeoutMs: 1 } },
      }),
    ).toBe(EXIT.erro);
    const runSem = parseFindingsJson(await readFile(join(saidaSem, 'findings.json'), 'utf8'));
    expect(runSem.summary.units.executed).toBe(0);

    // Com --prazo-minutos 1, o mesmo teto injetado é substituído e a auditoria conclui.
    const comPrazo = captureIo();
    const saidaCom = join(dir, 'prazo-com-opcao');
    expect(
      await runCli(['auditar', server.url, '--prazo-minutos', '1', '--saida', saidaCom], comPrazo, {
        audit: { checks: [pageLanguageCheck], limits: { runTimeoutMs: 1 } },
      }),
    ).toBe(EXIT.ok);
    const runCom = parseFindingsJson(await readFile(join(saidaCom, 'findings.json'), 'utf8'));
    expect(runCom.summary.units.executed).toBeGreaterThan(0);
    expect(runCom.summary.units.notExecuted).toBe(0);

    // Os demais limites injetados sobrevivem: navegação de 1 ms continua valendo.
    const mesclado = captureIo();
    const saidaMesclada = join(dir, 'prazo-mesclado');
    await runCli(
      ['auditar', server.url, '--prazo-minutos', '1', '--saida', saidaMesclada],
      mesclado,
      {
        audit: {
          checks: [pageLanguageCheck],
          limits: { runTimeoutMs: 1, navigationTimeoutMs: 1 },
        },
      },
    );
    const runMesclado = parseFindingsJson(
      await readFile(join(saidaMesclada, 'findings.json'), 'utf8'),
    );
    expect(runMesclado.results.every((r) => r.status === 'not-verified')).toBe(true);
  }, 120_000);
});

describe('validador reauditar', () => {
  // Servidor local cujas páginas podem mudar entre a auditoria base e a reauditoria.
  let paginas: Map<string, string>;
  let servidor: Server;
  let origem: string;
  const HTML_SEM_LANG =
    '<!doctype html><html><head><meta charset="utf-8"><title>Teste</title></head><body><main><h1>Página de teste</h1><p>Texto.</p></main></body></html>';
  const HTML_COM_LANG = HTML_SEM_LANG.replace('<html>', '<html lang="pt-BR">');
  const idioma = { checks: [pageLanguageCheck] };

  // Regra de teste que não conclui: deixa a execução parcial, sem alterar o idioma.
  const naoVerificada = {
    meta: {
      id: 'teste-reauditar-nao-verificada',
      kind: 'assertion',
      title: 'Regra de teste da reauditoria',
      description: 'Usada apenas no teste de execução parcial de reauditar.',
      method: 'Fixo.',
      family: 'content',
      normative: 'wcag',
      wcag: [{ criterion: '3.1.1', level: 'A' }],
      nbr: [],
      severity: 'serious',
      confidence: 'high',
      automationLevel: 'conclusive-capable',
      aggregator: false,
      references: [{ title: 'WCAG', url: 'https://www.w3.org/TR/WCAG22/' }],
      applicability: 'Sempre.',
      version: '1.0.0',
      manualReview: [],
      exceptions: [],
    },
    run: () =>
      Promise.resolve({ status: 'not-verified' as const, reason: 'Teste de parcialidade.' }),
  } as never;

  const pasta = (nome: string) => join(dir, 'reauditar', nome);
  const urlDe = (caminho: string) => `${origem}${caminho}`;

  /**
   * Audita uma página numa pasta própria e devolve a base. Cada teste cria a sua: nenhum depende de
   * base criada por outro teste nem da ordem de execução.
   */
  async function criarBase(nome: string, html: string, audit: CliOverrides['audit'] = idioma) {
    const caminho = `/reauditar/${nome}.html`;
    paginas.set(caminho, html);
    const url = urlDe(caminho);
    const saida = pasta(`${nome}-base`);
    expect(await runCli(['auditar', url, '--saida', saida], captureIo(), { audit })).toBe(EXIT.ok);
    return { url, base: join(saida, 'findings.json') };
  }

  beforeAll(async () => {
    paginas = new Map();
    servidor = createServer((req, res) => {
      const html = paginas.get(new URL(req.url ?? '/', 'http://localhost').pathname);
      if (html === undefined) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('não encontrada');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    origem = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((ok) => servidor.close(() => ok()));
  });

  const existe = (caminho: string) =>
    stat(caminho).then(
      () => true,
      () => false,
    );

  it('correção confirmada: reaudita a URL, grava findings, comparação resolvida nos 2 viewports e relatório', async () => {
    paginas.set('/reauditar/correcao.html', HTML_SEM_LANG);
    const base = pasta('correcao-base');
    expect(
      await runCli(['auditar', urlDe('/reauditar/correcao.html'), '--saida', base], captureIo(), {
        audit: idioma,
      }),
    ).toBe(EXIT.ok);
    paginas.set('/reauditar/correcao.html', HTML_COM_LANG);

    const saida = pasta('correcao-nova');
    const io = captureIo();
    const code = await runCli(
      [
        'reauditar',
        '--base',
        join(base, 'findings.json'),
        '--url',
        urlDe('/reauditar/correcao.html'),
        '--saida',
        saida,
      ],
      io,
      { audit: idioma },
    );
    expect(io.stderr).toEqual([]);
    expect(code).toBe(EXIT.ok);
    const run = parseFindingsJson(await readFile(join(saida, 'findings.json'), 'utf8'));
    expect(run.schemaVersion).toBe('0.4.0');
    expect(run.sampledPages.map((p) => p.requestedUrl)).toEqual([
      urlDe('/reauditar/correcao.html'),
    ]);
    const comparacao = parseComparacao(
      JSON.parse(await readFile(join(saida, 'comparacao', 'comparison.json'), 'utf8')),
    );
    expect(comparacao.resumo.resolvidos).toBe(2);
    expect(comparacao.resumo.novos).toBe(0);
    const resolvidos = comparacao.itens.filter((i) => i.status === 'resolved');
    expect(resolvidos.map((i) => [i.checkId, i.viewportId]).sort()).toEqual([
      ['content-page-language', 'desktop'],
      ['content-page-language', 'mobile'],
    ]);
    expect(await existe(join(saida, 'relatorio-comparativo', 'index.html'))).toBe(true);
    const out = io.stdout.join('\n');
    expect(out).toContain('resolvidos: 2');
    expect(out).toContain(join(saida, 'findings.json'));
    expect(out).toContain(join(saida, 'comparacao', 'comparison.json'));
    expect(out).toContain(join(saida, 'relatorio-comparativo', 'index.html'));
    expect(out).toContain('Reauditoria concluída nesta execução');
    expect(out).not.toContain('Auditoria parcial');
  }, 180_000);

  it('duas reauditorias simultâneas na mesma saída: uma conclui, a outra é recusada antes de auditar e a reserva é liberada', async () => {
    const { url, base } = await criarBase('concorrente', HTML_SEM_LANG);
    paginas.set('/reauditar/concorrente.html', HTML_COM_LANG);
    const saida = pasta('concorrente-saida');
    // Barreira na regra: a vencedora fica dentro da auditoria até a perdedora ser recusada.
    // O contador prova que a perdedora nunca chamou a auditoria.
    let chamadas = 0;
    let entrou!: () => void;
    let liberar!: () => void;
    const entrouNaAuditoria = new Promise<void>((ok) => {
      entrou = ok;
    });
    const barreira = new Promise<void>((ok) => {
      liberar = ok;
    });
    const regraComBarreira = {
      ...pageLanguageCheck,
      run: async (ctx: never) => {
        chamadas += 1;
        if (chamadas === 1) {
          entrou();
          await barreira;
        }
        return pageLanguageCheck.run(ctx);
      },
    } as never;
    const ioA = captureIo();
    const promessaA = runCli(['reauditar', '--base', base, '--url', url, '--saida', saida], ioA, {
      audit: { checks: [regraComBarreira] },
    });
    await entrouNaAuditoria;
    const ioB = captureIo();
    const codigoB = await runCli(
      ['reauditar', '--base', base, '--url', url, '--saida', saida],
      ioB,
      { audit: { checks: [regraComBarreira] } },
    );
    expect(codigoB).toBe(EXIT.uso);
    expect(ioB.stderr[0]).toMatch(/já está reservada por outra reauditoria/);
    expect(chamadas).toBe(1);
    liberar();
    expect(await promessaA).toBe(EXIT.ok);
    expect(await existe(join(saida, '.reauditar-reserva'))).toBe(false);
    const comparacao = parseComparacao(
      JSON.parse(await readFile(join(saida, 'comparacao', 'comparison.json'), 'utf8')),
    );
    expect(comparacao.resumo.resolvidos).toBe(2);
    // Aquisição depois de a vencedora liberar: a revalidação recusa pelo comparison.json
    // existente, sem chamar a auditoria de novo nem sobrescrever findings.json.
    const findingsAntes = await readFile(join(saida, 'findings.json'));
    const chamadasAntes = chamadas;
    const ioC = captureIo();
    expect(
      await runCli(['reauditar', '--base', base, '--url', url, '--saida', saida], ioC, {
        audit: { checks: [regraComBarreira] },
      }),
    ).toBe(EXIT.uso);
    expect(ioC.stderr[0]).toMatch(/comparison\.json já existe/);
    expect(chamadas).toBe(chamadasAntes);
    expect(await readFile(join(saida, 'findings.json'))).toEqual(findingsAntes);
    expect(await existe(join(saida, '.reauditar-reserva'))).toBe(false);
  }, 180_000);

  it('vencedora conclui entre a conferência inicial e a aquisição: revalidação sob reserva recusa sem auditar', async () => {
    const { url, base } = await criarBase('revalidacao', HTML_SEM_LANG);
    const saida = pasta('revalidacao-saida');
    let chamadas = 0;
    const regraContadora = {
      ...pageLanguageCheck,
      run: (ctx: never) => {
        chamadas += 1;
        return pageLanguageCheck.run(ctx);
      },
    } as never;
    const io = captureIo();
    // Barreira determinística: comparison.json só aparece depois da conferência inicial
    // e antes da reserva, então só a revalidação sob reserva pode recusar.
    const codigo = await runCli(['reauditar', '--base', base, '--url', url, '--saida', saida], io, {
      audit: { checks: [regraContadora] },
      antesReservarSaida: async () => {
        await mkdir(join(saida, 'comparacao'), { recursive: true });
        await writeFile(join(saida, 'comparacao', 'comparison.json'), '{}', 'utf8');
      },
    });
    expect(codigo).toBe(EXIT.uso);
    expect(io.stderr[0]).toMatch(/comparison\.json já existe/);
    expect(chamadas).toBe(0);
    expect(await existe(join(saida, '.reauditar-reserva'))).toBe(false);
    expect(await existe(join(saida, 'findings.json'))).toBe(false);
  }, 180_000);

  it('reserva esquecida na saída recusa antes de auditar, sem gravar artefato', async () => {
    const { url, base } = await criarBase('reserva', HTML_SEM_LANG);
    const saida = pasta('reserva-saida');
    await mkdir(saida, { recursive: true });
    await writeFile(join(saida, '.reauditar-reserva'), '999999\n', 'utf8');
    const io = captureIo();
    expect(
      await runCli(['reauditar', '--base', base, '--url', url, '--saida', saida], io, {
        audit: idioma,
      }),
    ).toBe(EXIT.uso);
    expect(io.stderr[0]).toMatch(/já está reservada por outra reauditoria/);
    expect(await existe(join(saida, 'findings.json'))).toBe(false);
    expect(await readdir(saida)).toEqual(['.reauditar-reserva']);
  }, 180_000);

  it('URL ausente da base: erro de uso que lista as URLs da base e não grava nada', async () => {
    const { url, base } = await criarBase('ausente', HTML_SEM_LANG);
    const saida = pasta('ausente-saida');
    const io = captureIo();
    const code = await runCli(
      ['reauditar', '--base', base, '--url', urlDe('/reauditar/outra.html'), '--saida', saida],
      io,
      { audit: idioma },
    );
    expect(code).toBe(EXIT.uso);
    expect(io.stdout).toEqual([]);
    expect(io.stderr[0]).toBe(
      `Erro: a URL ${urlDe('/reauditar/outra.html')} não está na auditoria base. Nada foi auditado nem gravado.`,
    );
    expect(io.stderr).toContain(`- ${url}`);
    expect(await existe(join(saida, 'findings.json'))).toBe(false);
    expect(await existe(join(saida, 'comparacao'))).toBe(false);
  }, 180_000);

  it('execução parcial: gera comparação e relatório, declara parcialidade e resolve só o confirmado', async () => {
    const checks = [pageLanguageCheck, naoVerificada];
    const { url, base } = await criarBase('parcial', HTML_SEM_LANG, { checks });
    paginas.set('/reauditar/parcial.html', HTML_COM_LANG);

    const saida = pasta('parcial-nova');
    const io = captureIo();
    const code = await runCli(['reauditar', '--base', base, '--url', url, '--saida', saida], io, {
      audit: { checks },
    });
    const out = io.stdout.join('\n');
    expect(code).toBe(EXIT.ok);
    expect(out).toMatch(/^Auditoria parcial: /m);
    expect(out).toContain('Reauditoria parcial');
    expect(out).not.toContain('Auditoria concluída');
    expect(out).not.toContain('Reauditoria concluída');
    const comparacao = parseComparacao(
      JSON.parse(await readFile(join(saida, 'comparacao', 'comparison.json'), 'utf8')),
    );
    expect(comparacao.resumo.resolvidos).toBe(2);
    expect(
      comparacao.itens
        .filter((i) => i.status === 'resolved')
        .every((i) => i.checkId === 'content-page-language'),
    ).toBe(true);
    // Lacunas no conteúdo do HTML, não só a existência do arquivo: cada lacuna da comparação
    // aparece com seu motivo, sua execução e sua contagem de unidades.
    expect(comparacao.lacunas.length).toBeGreaterThan(0);
    const html = await readFile(join(saida, 'relatorio-comparativo', 'index.html'), 'utf8');
    expect(html).toContain('<h2 id="titulo-lacunas">Lacunas</h2>');
    expect(html).not.toContain('Nenhuma lacuna registrada.');
    for (const lacuna of comparacao.lacunas) {
      const rotulo = lacuna.lado === 'base' ? 'Execução anterior' : 'Execução posterior';
      expect(html).toContain(`<tr><td>${rotulo}</td><td>`);
      expect(html).toContain(`<code>${lacuna.motivo}</code></td><td>${lacuna.unidades}</td></tr>`);
    }
  }, 180_000);

  it('base acima do teto de 32 MiB: recusada antes da auditoria, nada gravado, base intacta', async () => {
    // JSON válido seguido de espaços: a leitura simples aceitaria, a validada recusa pelo tamanho.
    const { url, base } = await criarBase('teto', HTML_SEM_LANG);
    await appendFile(base, ' '.repeat(33 * 1024 * 1024));
    const antes = await readFile(base);
    const saida = pasta('teto-saida');
    const io = captureIo();
    expect(
      await runCli(['reauditar', '--base', base, '--url', url, '--saida', saida], io, {
        audit: idioma,
      }),
    ).toBe(EXIT.uso);
    expect(io.stderr[0]).toMatch(/^Erro: Orçamento de bytes por arquivo excedido no arquivo base/);
    expect(io.stderr[0]).toContain('Nada foi auditado nem gravado.');
    expect(await existe(saida)).toBe(false);
    expect(await readFile(base)).toEqual(antes);
  }, 180_000);

  it('base que não é arquivo regular: erro de uso pela leitura validada, nada gravado', async () => {
    const naoRegular = pasta('base-diretorio');
    await mkdir(naoRegular, { recursive: true });
    const saida = pasta('base-diretorio-saida');
    const io = captureIo();
    expect(
      await runCli(
        [
          'reauditar',
          '--base',
          naoRegular,
          '--url',
          urlDe('/reauditar/qualquer.html'),
          '--saida',
          saida,
        ],
        io,
        { audit: idioma },
      ),
    ).toBe(EXIT.uso);
    expect(io.stderr).toEqual([
      'Erro: A entrada base deve ser um arquivo regular. Nada foi auditado nem gravado.',
    ]);
    expect(await existe(saida)).toBe(false);
  });

  it('relatório já publicado como link para a base: recusa sem tocar na base, sem auditar nem gravar', async () => {
    const { url, base } = await criarBase('link-base', HTML_SEM_LANG);
    const antes = await readFile(base);
    const saida = pasta('link-base-saida');
    const relatorio = join(saida, 'relatorio-comparativo');
    await mkdir(relatorio, { recursive: true });
    await symlink(base, join(relatorio, 'index.html'));

    const io = captureIo();
    expect(
      await runCli(['reauditar', '--base', base, '--url', url, '--saida', saida], io, {
        audit: idioma,
      }),
    ).toBe(EXIT.uso);
    expect(io.stderr[0]).toMatch(/^Erro: .*já existe e não está vazia/);
    expect(io.stdout).toEqual([]);
    // A base continua byte a byte igual, e nada além do link foi criado na saída.
    expect(await readFile(base)).toEqual(antes);
    expect(await readdir(saida)).toEqual(['relatorio-comparativo']);
    expect(await readdir(relatorio)).toEqual(['index.html']);
    expect(await existe(join(saida, 'findings.json'))).toBe(false);
    expect(await existe(join(saida, 'capturas'))).toBe(false);
    expect(await existe(join(saida, 'comparacao'))).toBe(false);
  }, 180_000);

  // Cada caso prepara a saída de um jeito que a gravação seguiria para outro lugar ou sobrescreveria
  // algo existente. Todos recusam antes da auditoria, com a base intacta.
  const casos: [string, string, (saida: string, base: string) => Promise<void>, RegExp][] = [
    [
      'a pasta de saída é link simbólico',
      'saida-link',
      async (saida) => {
        await mkdir(pasta('saida-link-alvo'), { recursive: true });
        await symlink(pasta('saida-link-alvo'), saida);
      },
      /^Erro: a pasta de saída .* não é uma pasta comum/,
    ],
    [
      'a pasta de saída é um arquivo',
      'saida-arquivo',
      async (saida) => {
        await writeFile(saida, 'x', 'utf8');
      },
      /^Erro: a pasta de saída .* não é uma pasta comum/,
    ],
    [
      'findings.json é link para outro arquivo',
      'findings-link',
      async (saida) => {
        await mkdir(saida, { recursive: true });
        await writeFile(pasta('findings-link-alvo.json'), 'x', 'utf8');
        await symlink(pasta('findings-link-alvo.json'), join(saida, 'findings.json'));
      },
      /^Erro: .*findings.json não é arquivo regular/,
    ],
    [
      'findings.json é link para a base',
      'findings-link-base',
      async (saida, base) => {
        await mkdir(saida, { recursive: true });
        await symlink(base, join(saida, 'findings.json'));
      },
      /^Erro: a pasta de saída contém a base/,
    ],
    [
      'comparacao é arquivo regular',
      'comparacao-arquivo',
      async (saida) => {
        await mkdir(saida, { recursive: true });
        await writeFile(join(saida, 'comparacao'), 'x', 'utf8');
      },
      /^Erro: .*comparacao não é uma pasta comum/,
    ],
    [
      'comparacao é link simbólico para pasta',
      'comparacao-link',
      async (saida) => {
        await mkdir(saida, { recursive: true });
        await mkdir(pasta('comparacao-link-alvo'), { recursive: true });
        await symlink(pasta('comparacao-link-alvo'), join(saida, 'comparacao'));
      },
      /^Erro: .*comparacao não é uma pasta comum/,
    ],
    [
      'comparison.json pendente como link simbólico (destino inexistente)',
      'comparison-link-pendente',
      async (saida) => {
        await mkdir(join(saida, 'comparacao'), { recursive: true });
        await symlink(pasta('nao-existe.json'), join(saida, 'comparacao', 'comparison.json'));
      },
      /^Erro: .*já existe; comparar não sobrescreve/,
    ],
    [
      'comparison.json já existe como arquivo regular',
      'comparison-regular',
      async (saida) => {
        await mkdir(join(saida, 'comparacao'), { recursive: true });
        await writeFile(join(saida, 'comparacao', 'comparison.json'), '{}', 'utf8');
      },
      /^Erro: .*já existe; comparar não sobrescreve/,
    ],
    [
      'relatorio-comparativo é link simbólico',
      'relatorio-link',
      async (saida) => {
        await mkdir(saida, { recursive: true });
        await mkdir(pasta('relatorio-link-alvo'), { recursive: true });
        await symlink(pasta('relatorio-link-alvo'), join(saida, 'relatorio-comparativo'));
      },
      /^Erro: .*relatorio-comparativo não é uma pasta comum/,
    ],
    [
      'relatorio-comparativo não está vazia',
      'relatorio-nao-vazio',
      async (saida) => {
        await mkdir(join(saida, 'relatorio-comparativo'), { recursive: true });
        await writeFile(join(saida, 'relatorio-comparativo', 'antigo.html'), 'x', 'utf8');
      },
      /^Erro: .*já existe e não está vazia/,
    ],
    [
      'capturas é arquivo regular',
      'capturas-arquivo',
      async (saida) => {
        await mkdir(saida, { recursive: true });
        await writeFile(join(saida, 'capturas'), 'x', 'utf8');
      },
      /^Erro: .*capturas não é uma pasta comum/,
    ],
    [
      'capturas contém link simbólico',
      'capturas-link',
      async (saida) => {
        await mkdir(join(saida, 'capturas'), { recursive: true });
        await writeFile(pasta('capturas-link-alvo.png'), 'x', 'utf8');
        await symlink(pasta('capturas-link-alvo.png'), join(saida, 'capturas', 'x.png'));
      },
      /^Erro: .*não é arquivo regular/,
    ],
    [
      'capturas contém link físico para a base',
      'capturas-hardlink-base',
      async (saida, base) => {
        await mkdir(join(saida, 'capturas'), { recursive: true });
        await link(base, join(saida, 'capturas', 'x.png'));
      },
      /^Erro: .*é a própria base/,
    ],
  ];

  it.each(casos)(
    'reauditar recusa antes de auditar: %s',
    async (_rotulo, slug, preparar, mensagem) => {
      const { url, base } = await criarBase(`recusa-${slug}`, HTML_SEM_LANG);
      const antes = await readFile(base);
      const saida = pasta(`recusa-${slug}-saida`);
      await preparar(saida, base);
      const io = captureIo();
      expect(
        await runCli(['reauditar', '--base', base, '--url', url, '--saida', saida], io, {
          audit: idioma,
        }),
      ).toBe(EXIT.uso);
      expect(io.stdout).toEqual([]);
      expect(io.stderr[0]).toMatch(mensagem);
      expect(io.stderr[0]).toContain('Nada foi auditado nem gravado.');
      expect(await readFile(base)).toEqual(antes);
    },
    180_000,
  );

  it('base inválida ou saída igual à base: erro de uso, base intacta e nada gravado', async () => {
    const invalida = pasta('invalida');
    await mkdir(invalida, { recursive: true });
    await writeFile(join(invalida, 'findings.json'), '{"schemaVersion":"0.1.0"}', 'utf8');
    const io = captureIo();
    expect(
      await runCli(
        [
          'reauditar',
          '--base',
          join(invalida, 'findings.json'),
          '--url',
          urlDe('/reauditar/base.html'),
          '--saida',
          pasta('invalida-saida'),
        ],
        io,
        { audit: idioma },
      ),
    ).toBe(EXIT.uso);
    expect(io.stderr[0]).toMatch(/^Erro: --base não é um findings.json válido/);
    expect(await existe(pasta('invalida-saida'))).toBe(false);

    // Saída igual à base: findings.json sobrescreveria a própria base.
    const { url, base } = await criarBase('igual', HTML_SEM_LANG);
    const antes = await readFile(base, 'utf8');
    const io2 = captureIo();
    expect(
      await runCli(
        ['reauditar', '--base', base, '--url', url, '--saida', pasta('igual-base')],
        io2,
        { audit: idioma },
      ),
    ).toBe(EXIT.uso);
    expect(io2.stderr[0]).toMatch(/^Erro: a pasta de saída contém a base/);
    expect(await readFile(base, 'utf8')).toBe(antes);
  }, 180_000);

  it('opções indevidas, URL posicional e ajuda: erro de uso ou ajuda com o comando', async () => {
    // Argumentos são recusados antes de ler a base: o caminho não precisa existir.
    const base = join(dir, 'reauditar', 'nao-lida', 'findings.json');
    const url = urlDe('/reauditar/base.html');
    const uso = async (args: string[]) => {
      const io = captureIo();
      expect(await runCli(args, io)).toBe(EXIT.uso);
      return io;
    };
    expect((await uso(['reauditar', '--base', base, '--saida', dir])).stderr[0]).toMatch(
      /^Uso: validador reauditar/,
    );
    expect((await uso(['reauditar', url, '--base', base, '--saida', dir])).stderr[0]).toMatch(
      /não aceita URL posicional/,
    );
    expect(
      (await uso(['reauditar', '--base', base, '--url', url, '--saida', dir, '--atual', base]))
        .stderr[0],
    ).toBe('Erro: --atual não se aplica(m) ao comando reauditar.');
    expect(
      (await uso(['reauditar', '--base', base, '--url', url, '--saida', dir, '--paginas', '2']))
        .stderr[0],
    ).toBe('Erro: --paginas não se aplica(m) ao comando reauditar.');
    expect(
      (await uso(['reauditar', '--base', base, '--url', url, '--saida', dir, '--medir-tempos']))
        .stderr[0],
    ).toBe('Erro: --medir-tempos não se aplica(m) ao comando reauditar.');
    expect((await uso(['auditar', url, '--url', url])).stderr[0]).toBe(
      'Erro: --url só se aplica ao comando reauditar.',
    );
    // --base vale para comparar e reauditar; --atual só para comparar.
    expect((await uso(['auditar', url, '--base', base])).stderr[0]).toBe(
      'Erro: --base só se aplica aos comandos comparar e reauditar.',
    );
    expect((await uso(['auditar', url, '--atual', base])).stderr[0]).toBe(
      'Erro: --atual só se aplica ao comando comparar.',
    );
    const ajuda = captureIo();
    expect(await runCli(['--ajuda'], ajuda)).toBe(EXIT.ok);
    expect(ajuda.stdout.join('\n')).toContain(
      'validador reauditar --base <findings.json> --url <url> --saida <pasta>',
    );
    const desconhecido = captureIo();
    expect(await runCli(['varrer', url], desconhecido)).toBe(EXIT.uso);
    expect(desconhecido.stderr[0]).toContain('reauditar');
  });
});
