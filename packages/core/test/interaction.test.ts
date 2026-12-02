import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AssertionCheck, type AuditRun } from '@validador/core';
import { assertionMeta } from './helpers.js';

const INTERACTIVE = ['menu-open', 'modal-open', 'form-empty-validated'] as const;

/** Regra de teste: mede armazenamento e cookie da página, em todos os estados. */
const sonda: AssertionCheck = {
  meta: { ...assertionMeta, id: 'teste-sonda-interacao' },
  states: ['loaded', ...INTERACTIVE],
  async run(ctx) {
    const value = await ctx.page.evaluate(() =>
      JSON.stringify({ storage: localStorage.getItem('efeito'), cookie: document.cookie }),
    );
    return {
      status: 'passed',
      reason: 'medido',
      evidence: [
        { measurement: { name: 'efeito', value }, reproductionStep: 'Ler armazenamento.' },
      ],
    };
  },
};

let server: FixtureServer | undefined;
beforeEach(async () => {
  server = await startFixtureServer();
});
afterEach(async () => {
  if (server) await server.close();
  server = undefined;
});

const fixture = (): FixtureServer => {
  if (!server) throw new Error('Servidor fixture não foi iniciado.');
  return server;
};
const audit = (path: string, checks: AssertionCheck[] = [sonda]): Promise<AuditRun> => {
  const current = fixture();
  return runAudit({ urls: [`${current.url}m1/interacao/${path}`], checks });
};
const received = () => fixture().requests.map((r) => `${r.method} ${r.path.split('?')[0]}`);
const measured = (run: AuditRun, stateId: string, viewportId = 'desktop') =>
  run.results.find((r) => r.stateId === stateId && r.viewportId === viewportId)?.evidence[0]
    ?.measurement?.value;
const state = (run: AuditRun, stateId: string, viewportId = 'desktop') =>
  run.sampledPages[0]?.states.find((s) => s.stateId === stateId && s.viewportId === viewportId);

describe('contexto descartável por unidade interativa', () => {
  it('localStorage e cookie gravados no clique do menu não chegam às unidades seguintes', async () => {
    const run = await audit('efeito-armazenamento.html');
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(state(run, 'menu-open')?.status).toBe('reached');
    expect(state(run, 'modal-open')?.status).toBe('reached');
    const clean = JSON.stringify({ storage: null, cookie: '' });
    // O próprio clique do menu grava o efeito na sua unidade...
    expect(measured(run, 'menu-open')).toBe(
      JSON.stringify({ storage: 'menu', cookie: 'efeito=menu' }),
    );
    // ...mas a unidade de modal-open, executada depois, parte de um contexto limpo.
    expect(measured(run, 'modal-open')).toBe(clean);
    expect(measured(run, 'loaded')).toBe(clean);
  });
});

describe('proteções dos cliques (requisições recebidas pelo servidor fixture)', () => {
  it('requisições de mutação disparadas pelo clique não chegam ao servidor', async () => {
    const run = await audit('clique-post.html');
    expect(state(run, 'menu-open')?.status).toBe('reached');
    expect(received()).toContain('GET /m1/interacao/sinal-clique-post'); // o handler rodou
    expect(received()).not.toContain('POST /m1/interacao/registro-post');
    expect(received()).not.toContain('POST /m1/interacao/registro-beacon');
    expect(received().filter((r) => r.startsWith('POST'))).toEqual([]);
  });

  it('navegação disparada pelo clique não chega ao servidor; o estado vira not-verified', async () => {
    const run = await audit('clique-navega.html');
    expect(received()).toContain('GET /m1/interacao/sinal-clique-navega');
    expect(received()).not.toContain('GET /m1/interacao/destino-navegacao.html');
    // A navegação bloqueada troca a página por uma página de erro: o estado não é avaliado.
    expect(state(run, 'menu-open')?.status).toBe('not-reached');
    const unit = run.results.find((r) => r.stateId === 'menu-open');
    expect(unit).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
    expect(unit?.reason).toMatch(
      /tentou navegar para .*destino-navegacao\.html \(navegação bloqueada\)/,
    );
  });

  it('a requisição inicial de uma janela nova não chega ao servidor', async () => {
    const run = await audit('clique-popup.html');
    expect(state(run, 'menu-open')?.status).toBe('reached');
    expect(received()).toContain('GET /m1/interacao/sinal-clique-popup');
    expect(received()).not.toContain('GET /m1/interacao/destino-popup.html');
  });

  it('gatilhos inseguros são recusados: link, botão de formulário, envio e input', async () => {
    const run = await audit('gatilhos-inseguros.html');
    expect(state(run, 'menu-open')).toMatchObject({ status: 'not-detected', trigger: null });
    expect(run.results.some((r) => r.stateId === 'menu-open')).toBe(false);
    expect(received()).not.toContain('GET /m1/interacao/destino-link.html');
    expect(received()).not.toContain('GET /m1/interacao/destino-form.html');
  });
});

describe('form-empty-validated', () => {
  it('efeitos dos eventos invalid: mutação, beacon, pop-up, navegação e envio não chegam ao servidor', async () => {
    const run = await audit('formulario-validacao.html');
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(run.executionPlan.states.map((s) => s.stateId)).toContain('form-empty-validated');
    const got = received();
    expect(got).toContain('GET /m1/interacao/sinal-invalid'); // o evento invalid disparou
    for (const forbidden of [
      'POST /m1/interacao/registro-invalid',
      'POST /m1/interacao/beacon-invalid',
      'GET /m1/interacao/popup-invalid.html',
      'GET /m1/interacao/destino-invalid.html',
      'GET /m1/interacao/form-enviado.html',
      'POST /m1/interacao/form-enviado.html',
      'GET /m1/interacao/submit-disparado',
    ]) {
      expect(got, forbidden).not.toContain(forbidden);
    }
    // O handler tenta navegar: bloqueado, e o estado fica not-verified com motivo.
    expect(state(run, 'form-empty-validated')?.status).toBe('not-reached');
    const unit = run.results.find((r) => r.stateId === 'form-empty-validated');
    expect(unit).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
    expect(unit?.reason).toMatch(/tentou navegar/);
  });

  it('estado alcançado e observável pelas regras (aria-invalid e mensagem), sem envio', async () => {
    const leitura: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-leitura-form' },
      states: ['form-empty-validated'],
      async run(ctx) {
        const value = await ctx.page.evaluate(() =>
          JSON.stringify({
            invalid: document.getElementById('email')?.getAttribute('aria-invalid'),
            erro: document.getElementById('erro')?.textContent,
          }),
        );
        return {
          status: 'passed',
          reason: 'lido',
          evidence: [{ measurement: { name: 'form', value }, reproductionStep: 'x' }],
        };
      },
    };
    const run = await audit('formulario-observavel.html', [leitura]);
    expect(state(run, 'form-empty-validated')).toMatchObject({
      status: 'reached',
      trigger: '#contato',
    });
    expect(run.results.find((r) => r.stateId === 'form-empty-validated')).toMatchObject({
      status: 'passed',
      completeness: 'complete',
    });
    expect(measured(run, 'form-empty-validated')).toBe(
      JSON.stringify({ invalid: 'true', erro: 'Informe o e-mail.' }),
    );
    expect(received()).toContain('GET /m1/interacao/sinal-invalid');
    expect(
      received().some((r) => r.includes('form-enviado') || r.includes('submit-disparado')),
    ).toBe(false);
  });

  it('formulário sem restrição violada: estado planejado, unidades not-verified com motivo', async () => {
    const run = await audit('formulario-sem-restricao.html');
    expect(state(run, 'form-empty-validated')?.status).toBe('not-reached');
    const unit = run.results.find((r) => r.stateId === 'form-empty-validated');
    expect(unit).toMatchObject({ status: 'not-verified', completeness: 'not-executed' });
    expect(unit?.reason).toMatch(/não produziu campo inválido/);
    expect(received().some((r) => r.includes('form-enviado'))).toBe(false);
  });

  it('página sem formulário: estado registrado como not-detected', async () => {
    const run = await audit('clique-post.html');
    expect(state(run, 'form-empty-validated')?.status).toBe('not-detected');
  });
});

describe('axe nos estados interativos', () => {
  it('axe-wcag e axe-best-practice compartilham uma única observação por unidade', async () => {
    let calls = 0;
    const par = (id: string): AssertionCheck => ({
      meta: { ...assertionMeta, id },
      engine: { name: 'axe-core', version: 'teste' },
      states: ['loaded', 'menu-open'],
      async run(ctx) {
        const value = await ctx.memo('observacao', async () => {
          calls += 1;
          return calls;
        });
        return {
          status: 'passed',
          reason: 'ok',
          evidence: [{ measurement: { name: 'obs', value }, reproductionStep: 'x' }],
        };
      },
    });
    const run = await audit('clique-post.html', [par('teste-par-a'), par('teste-par-b')]);
    // 2 viewports × 2 estados = 4 observações para as 2 regras.
    expect(calls).toBe(4);
    for (const st of ['loaded', 'menu-open']) {
      const values = run.results
        .filter((r) => r.stateId === st && r.viewportId === 'desktop')
        .map((r) => r.evidence[0]?.measurement?.value);
      expect(values[0]).toBe(values[1]);
    }
  });
});

describe('regras interativas e somente leitura no estado loaded', () => {
  it('interaction: true arma a trava — Enter num link não navega e o servidor não recebe o destino', async () => {
    const tecla: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-tecla' },
      interaction: true,
      async run(ctx) {
        await ctx.page.keyboard.press('Tab');
        await ctx.page.keyboard.press('Enter');
        await ctx.page.waitForTimeout(300);
        return {
          status: 'passed',
          reason: 'ok',
          evidence: [
            { measurement: { name: 'url', value: ctx.page.url() }, reproductionStep: 'x' },
          ],
        };
      },
    };
    const run = await runAudit({
      urls: [`${fixture().url}m1/interacao/link-unico.html`],
      checks: [tecla],
    });
    expect(received()).not.toContain('GET /m1/interacao/destino-tecla.html');
    expect(run.results.every((r) => r.status === 'passed')).toBe(true);
  });

  it('regras somente leitura compartilham a página; após tempo esgotado, a seguinte recebe página nova', async () => {
    const marca: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-marca' },
      readOnly: true,
      async run(ctx) {
        // Lê um identificador por página (atribuído na primeira leitura desta página).
        const id = await ctx.page.evaluate(() => {
          const w = window as unknown as { __pagina?: number };
          w.__pagina ??= Math.random();
          return w.__pagina;
        });
        return {
          status: 'passed',
          reason: 'ok',
          evidence: [{ measurement: { name: 'pagina', value: id }, reproductionStep: 'x' }],
        };
      },
    };
    const lenta: AssertionCheck = {
      meta: { ...assertionMeta, id: 'teste-lenta-ro' },
      readOnly: true,
      run: () => new Promise(() => undefined),
    };
    const run = await runAudit({
      urls: [`${fixture().url}m1/interacao/link-unico.html`],
      checks: [
        marca,
        { ...marca, meta: { ...marca.meta, id: 'teste-marca-2' } },
        lenta,
        { ...marca, meta: { ...marca.meta, id: 'teste-marca-3' } },
      ],
      limits: { checkTimeoutMs: 400 },
    });
    const value = (id: string) =>
      run.results.find((r) => r.checkId === id && r.viewportId === 'desktop')?.evidence[0]
        ?.measurement?.value;
    expect(value('teste-marca')).toBe(value('teste-marca-2')); // mesma página compartilhada
    expect(
      run.results.find((r) => r.checkId === 'teste-lenta-ro' && r.viewportId === 'desktop')?.status,
    ).toBe('not-verified');
    expect(value('teste-marca-3')).not.toBe(value('teste-marca')); // página nova após o tempo esgotado
  });

  it('capturas de evidência são gravadas na pasta de saída e limitadas por unidade', async () => {
    const { mkdtemp, readdir, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = await mkdtemp(join(tmpdir(), 'validador-capturas-'));
    try {
      const fotos: AssertionCheck = {
        meta: { ...assertionMeta, id: 'teste-fotos' },
        async run(ctx) {
          const shots = [];
          for (let i = 0; i < 25; i += 1) shots.push(await ctx.capture());
          const kept = shots.filter((x) => x !== null);
          return {
            status: 'passed',
            reason: 'ok',
            evidence: [
              {
                measurement: { name: 'capturas', value: kept.length },
                reproductionStep: 'x',
                ...(kept[0] ? { screenshot: kept[0] } : {}),
              },
            ],
          };
        },
      };
      const run = await runAudit({
        urls: [`${fixture().url}m1/interacao/link-unico.html`],
        checks: [fotos],
        artifactsDir: dir,
      });
      const unit = run.results.find((r) => r.viewportId === 'desktop');
      expect(unit?.evidence[0]?.measurement?.value).toBe(20);
      expect(unit?.evidence[0]?.screenshot?.path).toMatch(/^capturas\/.+\.png$/);
      expect((await readdir(join(dir, 'capturas'))).length).toBe(40); // 20 por unidade × 2 viewports
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
