import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import type { Browser } from 'playwright';
import {
  BrowserUnavailableError,
  parseAuditRun,
  parseFindingsJson,
  runAudit,
  writeAuditOutput,
  type AssertionCheck,
  type AuditRun,
  type CheckDefinition,
  type InformationalCheck,
} from '@validador/core';
import { assertionMeta, informationalMeta } from './helpers.js';

/* Regras registradas apenas neste teste; não fazem parte do catálogo de produção. */

const viewportCheck: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-viewport' },
  async run(ctx) {
    const width = await ctx.page.evaluate(() => window.innerWidth);
    return {
      status: 'passed',
      reason: 'Largura medida.',
      evidence: [
        {
          measurement: { name: 'innerWidth', value: width, unit: 'px' },
          reproductionStep: 'Ler window.innerWidth.',
        },
      ],
    };
  },
};

const throwingCheck: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-lanca-excecao' },
  run() {
    return Promise.reject(new Error('falha proposital da regra de teste'));
  },
};

const slowCheck: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-lenta' },
  run: () => new Promise(() => undefined),
};

const wrongStatusCheck: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-status-errado' },
  // Uma regra avaliativa devolvendo status informativo deve ser barrada pelo motor.
  run: () =>
    Promise.resolve({ status: 'observed', reason: 'x' } as unknown as Awaited<
      ReturnType<AssertionCheck['run']>
    >),
};

const informationalCheck: InformationalCheck = {
  meta: informationalMeta,
  async run(ctx) {
    const count = await ctx.page.locator('main').count();
    return count > 0
      ? {
          status: 'observed',
          reason: 'Elemento main presente.',
          occurrences: [
            {
              cause: 'main-presente',
              message: 'main encontrado.',
              evidence: { selector: 'main', reproductionStep: 'Buscar main.' },
            },
          ],
        }
      : { status: 'not-observed', reason: 'Sem main.' };
  },
};

const statusOf = (run: AuditRun, checkId: string, pageId = 'p1', viewportId = 'mobile') =>
  run.results.find(
    (r) => r.checkId === checkId && r.pageId === pageId && r.viewportId === viewportId,
  );

let server: FixtureServer;
let run: AuditRun;
/** Informativa que procura algo ausente da home do fixture: exercita not-observed. */
const absentCheck: InformationalCheck = {
  meta: { ...informationalMeta, id: 'teste-informativa-ausente' },
  async run(ctx) {
    const count = await ctx.page.locator('video').count();
    return count === 0
      ? { status: 'not-observed', reason: 'Nenhum elemento video na página.' }
      : {
          status: 'observed',
          reason: 'Há elemento video.',
          occurrences: [
            {
              cause: 'video-presente',
              message: 'video encontrado.',
              evidence: { selector: 'video', reproductionStep: 'Buscar video.' },
            },
          ],
        };
  },
};

const checks: CheckDefinition[] = [
  viewportCheck,
  throwingCheck,
  slowCheck,
  wrongStatusCheck,
  informationalCheck,
  absentCheck,
];

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: [server.url, `${server.url}nao-existe.html`],
    checks,
    limits: { checkTimeoutMs: 500 },
  });
});

afterAll(async () => {
  await server.close();
});

describe('motor de execução com Chromium', () => {
  it('produz execução válida pelo contrato', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(run.environment.browser.version).toMatch(/^\d+\./);
    expect(run.environment.userAgent).toContain('ValidadorAcessibilidade/0.1.0');
  });

  it('planeja página × viewport × estado × regra, com estado único "loaded"', () => {
    expect(run.executionPlan.states.map((s) => s.stateId)).toEqual(['loaded']);
    expect(run.executionPlan.units).toHaveLength(2 * 2 * 1 * checks.length);
    expect(run.results).toHaveLength(run.executionPlan.units.length);
  });

  it('usa viewports 390×844 (celular) e 1366×768 (desktop)', () => {
    const width = (viewportId: string) =>
      statusOf(run, 'teste-viewport', 'p1', viewportId)?.evidence[0]?.measurement?.value;
    expect(width('mobile')).toBe(390);
    expect(width('desktop')).toBe(1366);
  });

  it('regra que lança exceção vira not-verified sem derrubar as demais', () => {
    for (const viewportId of ['mobile', 'desktop']) {
      const r = statusOf(run, 'teste-lanca-excecao', 'p1', viewportId);
      expect(r?.status).toBe('not-verified');
      expect(r?.reason).toBe('Erro ao executar a regra: falha proposital da regra de teste');
      expect(statusOf(run, 'teste-viewport', 'p1', viewportId)?.status).toBe('passed');
    }
    const unit = run.executionPlan.units.find(
      (u) => u.checkId === 'teste-lanca-excecao' && u.pageId === 'p1',
    );
    expect(unit?.executed).toBe(true);
  });

  it('regra que excede o tempo limite vira not-verified', () => {
    const r = statusOf(run, 'teste-lenta');
    expect(r?.status).toBe('not-verified');
    expect(r?.reason).toMatch(/^Tempo esgotado: a regra excedeu o tempo limite de 500 ms/);
  });

  it('status incompatível com o tipo da regra vira not-verified', () => {
    const r = statusOf(run, 'teste-status-errado');
    expect(r?.kind).toBe('assertion');
    expect(r?.status).toBe('not-verified');
    expect(r?.reason).toMatch(/resultado inválido para o tipo assertion/);
  });

  it('completude: falha após início é partial; página não carregada é not-executed', () => {
    const thrown = statusOf(run, 'teste-lanca-excecao');
    expect(thrown).toMatchObject({ status: 'not-verified', completeness: 'partial' });
    const notLoaded = run.results.find((r) => r.pageId === 'p2' && r.kind === 'assertion');
    expect(notLoaded).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
    expect(statusOf(run, 'teste-viewport')).toMatchObject({
      status: 'passed',
      completeness: 'complete',
    });
  });

  it('página não carregada gera unidades planejadas, não executadas, com motivo', () => {
    const units = run.executionPlan.units.filter((u) => u.pageId === 'p2');
    expect(units).toHaveLength(2 * checks.length);
    for (const u of units) {
      expect(u.executed).toBe(false);
      expect(u.notExecutedReason).toBe('Página não carregada: a página respondeu com HTTP 404');
      expect(run.results.find((r) => r.unitId === u.unitId)?.status).toBe('not-verified');
    }
    expect(run.sampledPages[1]?.loads.map((l) => l.httpStatus)).toEqual([404, 404]);
  });

  it('informativas ficam fora da cobertura e as não executadas entram no denominador', () => {
    expect(statusOf(run, informationalMeta.id)?.status).toBe('observed');
    // Avaliativas conclusive-capable: 4 regras × 2 viewports × 2 páginas = 16 unidades.
    // Só teste-viewport em p1 (2 unidades) conclui; as outras 14 são not-verified.
    expect(run.coverage.conclusiveAutomatable).toMatchObject({
      numerator: 2,
      denominator: 16,
      notVerifiedUnits: 14,
    });
    expect(run.summary.informational).toEqual({
      observed: 2,
      'not-observed': 2,
      'not-verified': 4,
    });
  });

  it('not-observed ponta a ponta: sem ocorrências e fora da cobertura', () => {
    const r = statusOf(run, 'teste-informativa-ausente');
    expect(r).toMatchObject({ kind: 'informational', status: 'not-observed', occurrences: [] });
    expect(run.coverage.informational).toEqual({
      observed: 2,
      'not-observed': 2,
      'not-verified': 4,
    });
  });

  it('grava findings.json válido na pasta de saída', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'validador-'));
    try {
      const file = await writeAuditOutput(run, join(dir, 'saida'));
      expect(file).toBe(join(dir, 'saida', 'findings.json'));
      expect(parseFindingsJson(await readFile(file, 'utf8'))).toEqual(run);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('falhas de infraestrutura', () => {
  it('requireBrowser: navegador ausente lança BrowserUnavailableError com a execução parcial válida', async () => {
    const error = await runAudit({
      urls: ['http://127.0.0.1:9/'],
      checks: [viewportCheck],
      launchBrowser: () =>
        Promise.reject(
          new Error(
            "browserType.launch: Failed to launch chromium because executable doesn't exist at /x",
          ),
        ),
      requireBrowser: true,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BrowserUnavailableError);
    const unavailable = error as BrowserUnavailableError;
    expect(unavailable.diagnosis.kind).toBe('ausente');
    expect(unavailable.message).toBe(
      'O navegador não pôde ser iniciado: o Chromium do Playwright não está instalado neste ambiente.',
    );
    expect(() => parseAuditRun(unavailable.run)).not.toThrow();
    expect(unavailable.run.executionPlan.units.every((u) => !u.executed)).toBe(true);
    expect(unavailable.run.results.every((u) => u.status === 'not-verified')).toBe(true);
    expect(unavailable.run.limitations.at(-1)).toMatch(
      /^O navegador não pôde ser iniciado: browserType\.launch: Failed to launch/,
    );
  });

  it('requireBrowser: navegador que trava na inicialização vira falha de tempo no prazo configurado', async () => {
    let closed = 0;
    const travado = {
      version: () => '1.0',
      newContext: () => new Promise(() => undefined),
      close: async () => {
        closed += 1;
      },
    } as unknown as Browser;
    const t0 = Date.now();
    const error = await runAudit({
      urls: ['http://127.0.0.1:9/'],
      checks: [viewportCheck],
      launchBrowser: () => Promise.resolve(travado),
      startupTimeoutMs: 200,
      requireBrowser: true,
    }).catch((e: unknown) => e);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(error).toBeInstanceOf(BrowserUnavailableError);
    expect((error as BrowserUnavailableError).diagnosis.kind).toBe('tempo');
    expect(closed).toBe(1);
  });

  it('sem requireBrowser, navegador ausente devolve a execução (comportamento do servidor)', async () => {
    const r = await runAudit({
      urls: ['http://127.0.0.1:9/'],
      checks: [viewportCheck],
      launchBrowser: () => Promise.reject(new Error('sem navegador')),
    });
    expect(r.limitations.at(-1)).toBe('O navegador não pôde ser iniciado: sem navegador');
  });

  it('navegador que não inicia: todas as unidades not-verified, execução válida', async () => {
    const r = await runAudit({
      urls: ['http://127.0.0.1:9/'],
      checks: [viewportCheck],
      launchBrowser: () => Promise.reject(new Error('sem navegador')),
    });
    expect(r.results.every((u) => u.status === 'not-verified')).toBe(true);
    expect(r.executionPlan.units.every((u) => !u.executed)).toBe(true);
    expect(r.limitations.at(-1)).toBe('O navegador não pôde ser iniciado: sem navegador');
    expect(r.environment.browser.version).toBe('indisponível');
  });

  it('servidor inacessível: not-verified com erro de navegação', async () => {
    const closed = await startFixtureServer();
    const url = closed.url;
    await closed.close();
    const r = await runAudit({
      urls: [url],
      checks: [viewportCheck],
      limits: { navigationTimeoutMs: 5_000 },
    });
    expect(r.results.every((u) => u.status === 'not-verified')).toBe(true);
    expect(r.results[0]?.reason).toMatch(/^Página não carregada: erro de navegação/);
  });

  it('recusa regra registrada duas vezes', async () => {
    await expect(
      runAudit({ urls: ['https://exemplo.com.br/'], checks: [viewportCheck, viewportCheck] }),
    ).rejects.toThrow('Regra registrada mais de uma vez: teste-viewport');
  });
});

describe('isolamento entre regras', () => {
  const escreve: AssertionCheck = {
    meta: { ...assertionMeta, id: 'teste-escreve-estado' },
    run(ctx) {
      return ctx.page
        .evaluate(() => {
          (window as unknown as { __marca?: string }).__marca = 'vazou';
        })
        .then(() => ({
          status: 'passed' as const,
          reason: 'Estado gravado na página da regra.',
          evidence: [{ reproductionStep: 'Gravar estado JavaScript.' }],
        }));
    },
  };
  const le: AssertionCheck = {
    meta: { ...assertionMeta, id: 'teste-le-estado' },
    run(ctx) {
      return ctx.page
        .evaluate(() => (window as unknown as { __marca?: string }).__marca ?? null)
        .then((value) => ({
          status: 'passed' as const,
          reason: 'Estado lido.',
          evidence: [
            { measurement: { name: 'marca', value }, reproductionStep: 'Ler estado JavaScript.' },
          ],
        }));
    },
  };

  it('estado JavaScript de uma regra não chega às regras seguintes', async () => {
    const r = await runAudit({ urls: [server.url], checks: [escreve, le] });
    const leituras = r.results.filter((x) => x.checkId === 'teste-le-estado');
    expect(leituras).toHaveLength(2);
    for (const leitura of leituras) {
      expect(leitura.evidence[0]?.measurement?.value).toBeNull();
    }
  });
});

describe('isolamento após tempo esgotado e memo por unidade', () => {
  it('regra que estoura o tempo não consegue agir depois sobre as seguintes', async () => {
    // Sincronização explícita, sem depender de relógio: a regra atrasada só tenta escrever
    // quando a seguinte já começou (portanto depois do estouro e do fechamento da página), e a
    // seguinte só lê depois que essa tentativa terminou. O limite de tempo só precisa ser maior
    // que o trabalho real da leitora, e por isso tem folga contra carga da máquina.
    interface Tentativa {
      liberar: () => void;
      concluida: Promise<'escreveu' | 'falhou'>;
    }
    const pendentes: Tentativa[] = [];
    const tentativas: ('escreveu' | 'falhou')[] = [];
    const atrasada: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-atrasada' },
      // Somente leitura declarada: compartilha a página com a seguinte, e só o fechamento no
      // estouro do tempo a protege (o cenário mais exigente).
      readOnly: true,
      run(ctx) {
        let liberar!: () => void;
        const portao = new Promise<void>((resolve) => (liberar = resolve));
        const concluida = portao.then(() =>
          ctx.page
            .evaluate(() => localStorage.setItem('marca-atrasada', 'vazou'))
            .then(
              () => 'escreveu' as const,
              () => 'falhou' as const,
            ),
        );
        pendentes.push({ liberar, concluida });
        // Nunca resolve antes do estouro: o portão só abre quando a regra seguinte começa.
        return concluida.then(() => ({
          status: 'passed' as const,
          reason: 'não deveria chegar aqui',
          evidence: [{ reproductionStep: 'x' }],
        }));
      },
    };
    const leitora: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitora' },
      readOnly: true,
      async run(ctx) {
        const agora = pendentes.splice(0);
        for (const t of agora) t.liberar();
        for (const t of agora) tentativas.push(await t.concluida);
        const value = await ctx.page.evaluate(() => localStorage.getItem('marca-atrasada'));
        return {
          status: 'passed',
          reason: 'lido',
          evidence: [
            { measurement: { name: 'marca', value }, reproductionStep: 'Ler localStorage.' },
          ],
        };
      },
    };
    const r = await runAudit({
      urls: [server.url],
      checks: [atrasada, leitora],
      limits: { checkTimeoutMs: 2_000 },
    });
    for (const x of r.results.filter((u) => u.checkId === 'teste-atrasada')) {
      expect(x).toMatchObject({ status: 'not-verified', completeness: 'partial' });
    }
    const leituras = r.results.filter((u) => u.checkId === 'teste-leitora');
    expect(leituras).toHaveLength(2);
    for (const x of leituras) {
      expect(x.status).toBe('passed');
      expect(x.evidence[0]?.measurement?.value).toBeNull();
    }
    // Cada regra atrasada tentou agir depois do estouro, e a tentativa falhou (página fechada).
    expect(tentativas).toEqual(['falhou', 'falhou']);
  });

  it('memo compartilha um cálculo entre regras da mesma página × viewport × estado', async () => {
    let calls = 0;
    const usaMemo = (id: string): AssertionCheck => ({
      meta: { ...assertionMeta, id },
      async run(ctx) {
        const value = await ctx.memo('contador', async () => {
          calls += 1;
          return calls;
        });
        return {
          status: 'passed',
          reason: 'memo',
          evidence: [{ measurement: { name: 'valor', value }, reproductionStep: 'memo' }],
        };
      },
    });
    const r = await runAudit({
      urls: [server.url],
      checks: [usaMemo('teste-memo-a'), usaMemo('teste-memo-b')],
    });
    expect(calls).toBe(2); // uma vez por viewport
    const values = r.results.map(
      (x) => `${x.viewportId}:${String(x.evidence[0]?.measurement?.value)}`,
    );
    expect(new Set(values).size).toBe(2);
  });
});

describe('reaproveitamento da página da sondagem e grupo de observação', () => {
  // Servidor próprio contando requisições do documento: cada carga da página é 1.
  const startCountingServer = async () => {
    let documents = 0;
    const srv = createServer((req, res) => {
      if (req.url === '/') documents += 1;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html lang="pt-BR"><head><title>Página de teste</title></head>' +
          '<body><main><h1>Página de teste</h1><p>Conteúdo visível suficiente para a prontidão.</p></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const address = srv.address() as { port: number };
    return {
      url: `http://127.0.0.1:${address.port}/`,
      documents: () => documents,
      close: () => new Promise<void>((resolve) => srv.close(() => resolve())),
    };
  };
  const passed = (reason: string) => ({
    status: 'passed' as const,
    reason,
    evidence: [{ reproductionStep: 'Observar a página.' }],
  });

  it('sondagem + somente leitura + motor externo = uma carga por viewport, motor por último', async () => {
    const counting = await startCountingServer();
    const ordem: string[] = [];
    try {
      const motor: AssertionCheck = {
        meta: { ...assertionMeta, id: 'teste-motor' },
        engine: { name: 'axe-core', version: '0.0.0-teste' },
        async run(ctx) {
          ordem.push('motor');
          // Marcador deixado pela regra somente de leitura prova a mesma página.
          const marca = await ctx.page.evaluate(
            () => (window as unknown as { __marca?: string }).__marca ?? null,
          );
          expect(marca).toBe('observacao');
          return passed('motor');
        },
      };
      const leitura: AssertionCheck = {
        meta: { ...assertionMeta, id: 'teste-somente-leitura' },
        readOnly: true,
        async run(ctx) {
          ordem.push('leitura');
          await ctx.page.evaluate(() => {
            (window as unknown as { __marca?: string }).__marca = 'observacao';
          });
          return passed('leitura');
        },
      };
      // Motor listado primeiro de propósito: no grupo, ele roda depois da leitura.
      const r = await runAudit({ urls: [counting.url], checks: [motor, leitura] });
      expect(r.results.every((x) => x.status === 'passed')).toBe(true);
      expect(ordem).toEqual(['leitura', 'motor', 'leitura', 'motor']);
      // Sem reaproveitamento seriam 3 cargas por viewport (sondagem, motor, leitura).
      expect(counting.documents()).toBe(2);
    } finally {
      await counting.close();
    }
  });

  it('primeiro grupo com contexto dedicado não reaproveita a sondagem nos grupos seguintes', async () => {
    const counting = await startCountingServer();
    try {
      const dedicado: AssertionCheck = {
        meta: { ...assertionMeta, id: 'teste-dedicado' },
        isolation: 'context',
        run: () => Promise.resolve(passed('dedicado')),
      };
      const leitura: AssertionCheck = {
        meta: { ...assertionMeta, id: 'teste-somente-leitura-2' },
        readOnly: true,
        run: () => Promise.resolve(passed('leitura')),
      };
      const r = await runAudit({ urls: [counting.url], checks: [dedicado, leitura] });
      expect(r.results.every((x) => x.status === 'passed')).toBe(true);
      // Por viewport: sondagem (descartada) + grupo dedicado + grupo de observação.
      expect(counting.documents()).toBe(6);
    } finally {
      await counting.close();
    }
  });

  it('prazo conferido antes de cada unidade: leitura consome o saldo e o motor não começa', async () => {
    // Margens largas contra carga da máquina: o grupo entra com folga no
    // prazo de 8 s (inicialização + sondagem), a leitura espera 9 s e vence
    // o prazo dentro do grupo; as unidades restantes do grupo, o motor
    // externo (axe) incluído, não podem começar depois do vencimento.
    const ordem: string[] = [];
    const motor: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-motor-prazo' },
      engine: { name: 'axe-core', version: '0.0.0-teste' },
      run() {
        ordem.push('motor');
        return Promise.resolve(passed('motor'));
      },
    };
    const leitura: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitura-prazo' },
      readOnly: true,
      async run(ctx) {
        ordem.push('leitura');
        await ctx.page.waitForTimeout(9_000);
        return passed('leitura');
      },
    };
    const outra: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-outra-prazo' },
      readOnly: true,
      run() {
        ordem.push('outra');
        return Promise.resolve(passed('outra'));
      },
    };
    const r = await runAudit({
      urls: [server.url],
      checks: [motor, leitura, outra],
      limits: { runTimeoutMs: 8_000 },
    });
    expect(ordem).toEqual(['leitura']);
    const porRegra = (id: string) => r.results.filter((x) => x.checkId === id);
    expect(
      porRegra('teste-leitura-prazo')
        .map((x) => x.status)
        .sort(),
    ).toEqual(['not-verified', 'passed']);
    for (const id of ['teste-outra-prazo', 'teste-motor-prazo']) {
      expect(porRegra(id)).toHaveLength(2);
      for (const x of porRegra(id))
        expect(x).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
    }
  }, 60_000);

  it('prazo revalidado após recriar a página: recriação consome o saldo e a próxima não começa', async () => {
    // A primeira regra estoura o tempo da regra e a página é fechada; a
    // recriação da página para a seguinte demora 10 s e vence o prazo de
    // 8 s da execução. Sem revalidar após preparePage, a seguinte começaria
    // depois do vencimento.
    let atrasarProxima = false;
    const srv = createServer((req, res) => {
      const responder = () => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(
          '<!doctype html><html lang="pt-BR"><head><title>Página de teste</title></head>' +
            '<body><main><h1>Página de teste</h1><p>Conteúdo visível suficiente para a prontidão.</p></main></body></html>',
        );
      };
      if (req.url === '/' && atrasarProxima) {
        atrasarProxima = false;
        setTimeout(responder, 10_000);
      } else responder();
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const address = srv.address() as { port: number };
    const ordem: string[] = [];
    const lenta: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-lenta-recriacao' },
      readOnly: true,
      run() {
        ordem.push('lenta');
        atrasarProxima = true;
        return new Promise(() => undefined);
      },
    };
    const seguinte: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-seguinte-recriacao' },
      readOnly: true,
      run() {
        ordem.push('seguinte');
        return Promise.resolve(passed('seguinte'));
      },
    };
    try {
      const r = await runAudit({
        urls: [`http://127.0.0.1:${address.port}/`],
        checks: [lenta, seguinte],
        limits: { runTimeoutMs: 8_000, checkTimeoutMs: 500 },
      });
      expect(ordem).toEqual(['lenta']);
      const porRegra = (id: string) => r.results.filter((x) => x.checkId === id);
      expect(porRegra('teste-seguinte-recriacao')).toHaveLength(2);
      for (const x of porRegra('teste-seguinte-recriacao'))
        expect(x).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }, 60_000);

  it('prazo revalidado após recriação malsucedida: falha depois do vencimento deixa pendentes not-verified pelo prazo', async () => {
    // A primeira regra estoura o tempo da regra e a página é fechada; a
    // recriação para a seguinte demora 10 s (vencendo o prazo de 8 s da
    // execução) e ainda falha com HTTP 500. Sem revalidar o prazo nesse
    // caminho, a seguinte ficaria not-verified pelo motivo da falha de
    // carregamento, não pelo prazo, e o corte poderia nem ser registrado.
    let falharProxima = false;
    const srv = createServer((req, res) => {
      if (req.url === '/' && falharProxima) {
        falharProxima = false;
        setTimeout(() => {
          res.writeHead(500, { 'content-type': 'text/html; charset=utf-8' });
          res.end('<!doctype html><html lang="pt-BR"><body>erro</body></html>');
        }, 10_000);
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html lang="pt-BR"><head><title>Página de teste</title></head>' +
          '<body><main><h1>Página de teste</h1><p>Conteúdo visível suficiente para a prontidão.</p></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const address = srv.address() as { port: number };
    const ordem: string[] = [];
    const lenta: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-lenta-recriacao-falha' },
      readOnly: true,
      run() {
        ordem.push('lenta');
        falharProxima = true;
        return new Promise(() => undefined);
      },
    };
    const seguinte: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-seguinte-recriacao-falha' },
      readOnly: true,
      run() {
        ordem.push('seguinte');
        return Promise.resolve(passed('seguinte'));
      },
    };
    const terceira: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-terceira-recriacao-falha' },
      readOnly: true,
      run() {
        ordem.push('terceira');
        return Promise.resolve(passed('terceira'));
      },
    };
    try {
      const r = await runAudit({
        urls: [`http://127.0.0.1:${address.port}/`],
        checks: [lenta, seguinte, terceira],
        limits: { runTimeoutMs: 8_000, checkTimeoutMs: 500 },
      });
      expect(ordem).toEqual(['lenta']);
      const porRegra = (id: string) => r.results.filter((x) => x.checkId === id);
      for (const id of ['teste-seguinte-recriacao-falha', 'teste-terceira-recriacao-falha']) {
        expect(porRegra(id)).toHaveLength(2);
        for (const x of porRegra(id)) {
          expect(x).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
          expect(x.reason).toMatch(/Orçamento de tempo da execução \(8000 ms\) esgotado/);
        }
      }
      expect(
        r.limitations.some((l) => l.includes('prazo da execução esgotou com trabalho pendente')),
      ).toBe(true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }, 60_000);

  it('cota conferida após recriação malsucedida: falha consome a cota e as restantes são retomadas', async () => {
    // A primeira regra estoura o tempo da regra e a página é fechada; a
    // recriação para a seguinte demora 11 s e falha com HTTP 500. A cota
    // local do par é 9 s (75% da fatia justa do prazo de 24 s entre os
    // dois viewports), então a falha consome a cota com saldo do prazo
    // global: esta unidade e a terceira são adiadas para a retomada
    // (fase 3), onde o servidor já responde, e passam. Sem conferir a
    // cota nesse caminho, a seguinte ficaria not-verified pela falha e
    // só a terceira seria retomada. A falha é armada uma vez só (primeiro
    // viewport); no segundo, a recriação sucede e as regras passam já na
    // fase 1.
    let falharProxima = false;
    let armou = false;
    const srv = createServer((req, res) => {
      if (req.url === '/' && falharProxima) {
        falharProxima = false;
        setTimeout(() => {
          res.writeHead(500, { 'content-type': 'text/html; charset=utf-8' });
          res.end('<!doctype html><html lang="pt-BR"><body>erro</body></html>');
        }, 11_000);
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html lang="pt-BR"><head><title>Página de teste</title></head>' +
          '<body><main><h1>Página de teste</h1><p>Conteúdo visível suficiente para a prontidão.</p></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const address = srv.address() as { port: number };
    const ordem: string[] = [];
    const lenta: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-lenta-cota-recriacao-falha' },
      readOnly: true,
      run() {
        ordem.push('lenta');
        if (!armou) {
          armou = true;
          falharProxima = true;
        }
        return new Promise(() => undefined);
      },
    };
    const seguinte: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-seguinte-cota-recriacao-falha' },
      readOnly: true,
      run() {
        ordem.push('seguinte');
        return Promise.resolve(passed('seguinte'));
      },
    };
    const terceira: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-terceira-cota-recriacao-falha' },
      readOnly: true,
      run() {
        ordem.push('terceira');
        return Promise.resolve(passed('terceira'));
      },
    };
    try {
      const r = await runAudit({
        urls: [`http://127.0.0.1:${address.port}/`],
        checks: [lenta, seguinte, terceira],
        limits: { runTimeoutMs: 24_000, checkTimeoutMs: 500 },
      });
      // Fase 1 nos dois viewports, depois a retomada do par adiado.
      expect(ordem).toEqual(['lenta', 'lenta', 'seguinte', 'terceira', 'seguinte', 'terceira']);
      const porRegra = (id: string) => r.results.filter((x) => x.checkId === id);
      for (const id of [
        'teste-seguinte-cota-recriacao-falha',
        'teste-terceira-cota-recriacao-falha',
      ]) {
        expect(porRegra(id)).toHaveLength(2);
        for (const x of porRegra(id)) expect(x.status).toBe('passed');
      }
      expect(r.limitations.some((l) => l.includes('cota local'))).toBe(true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }, 90_000);
  it('cota conferida após preparo inicial malsucedido: grupo posterior é retomado', async () => {
    // Sondagem ok e grupo de observação reaproveita a página; o grupo
    // posterior, com contexto dedicado, demora 11 s no preparo inicial e
    // falha com HTTP 500 uma única vez. A cota local do par é 9 s (75% da
    // fatia justa do prazo de 24 s entre os dois viewports), então a falha
    // consome a cota com saldo do prazo global: o grupo inteiro é adiado
    // para a retomada (fase 3), onde o servidor já responde, e passa. Sem
    // conferir a cota nesse caminho, o grupo ficaria not-verified fora da
    // fase 3. No segundo viewport o preparo sucede já na fase 1.
    let documentos = 0;
    const srv = createServer((req, res) => {
      if (req.url === '/') {
        documentos += 1;
        // 1ª carga: sondagem do primeiro viewport. 2ª: preparo inicial do
        // grupo dedicado desse viewport, que falha depois de consumir a cota.
        if (documentos === 2) {
          setTimeout(() => {
            res.writeHead(500, { 'content-type': 'text/html; charset=utf-8' });
            res.end('<!doctype html><html lang="pt-BR"><body>erro</body></html>');
          }, 11_000);
          return;
        }
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html lang="pt-BR"><head><title>Página de teste</title></head>' +
          '<body><main><h1>Página de teste</h1><p>Conteúdo visível suficiente para a prontidão.</p></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const address = srv.address() as { port: number };
    const ordem: string[] = [];
    const leitura: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitura-cota-preparo-falha' },
      readOnly: true,
      run() {
        ordem.push('leitura');
        return Promise.resolve(passed('leitura'));
      },
    };
    const dedicado: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-dedicado-cota-preparo-falha' },
      isolation: 'context',
      run() {
        ordem.push('dedicado');
        return Promise.resolve(passed('dedicado'));
      },
    };
    try {
      const r = await runAudit({
        urls: [`http://127.0.0.1:${address.port}/`],
        checks: [leitura, dedicado],
        limits: { runTimeoutMs: 24_000 },
      });
      // Fase 1 nos dois viewports (dedicado só roda no segundo), depois a
      // retomada do grupo adiado do primeiro viewport.
      expect(ordem).toEqual(['leitura', 'leitura', 'dedicado', 'dedicado']);
      const porRegra = (id: string) => r.results.filter((x) => x.checkId === id);
      for (const id of ['teste-leitura-cota-preparo-falha', 'teste-dedicado-cota-preparo-falha']) {
        expect(porRegra(id)).toHaveLength(2);
        for (const x of porRegra(id)) expect(x.status).toBe('passed');
      }
      expect(r.limitations.some((l) => l.includes('cota local'))).toBe(true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }, 90_000);
});
