import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import {
  ANTICIPATED_EXCLUDED_CHECKS,
  anticipatedEligibility,
  parseAuditRun,
  runAudit,
  type AssertionCheck,
  type AuditRun,
  type CheckDefinition,
} from '@validador/core';
import { assertionMeta } from './helpers.js';

/* Corrida load × prontidão (política 1.2.0): regras de teste, sem depender de regras de produção. */

/** Reprovação exige ao menos uma ocorrência com evidência (contrato do motor). */
const reprova = (cause: string, reason: string) => ({
  status: 'failed' as const,
  reason,
  occurrences: [
    {
      cause,
      message: reason,
      evidence: { selector: 'main', reproductionStep: 'Ler o DOM no momento da regra de teste.' },
    },
  ],
});

const h1Check: AssertionCheck = {
  readOnly: true,
  meta: { ...assertionMeta, id: 'teste-navegacao-h1' },
  async run(ctx) {
    const h1 = (await ctx.page.locator('h1').first().textContent()) ?? '(sem h1)';
    return h1.includes('estável')
      ? { status: 'passed', reason: `h1: ${h1}` }
      : reprova('h1-diferente', `h1: ${h1}`);
  },
};

const reprovadaCheck: AssertionCheck = {
  readOnly: true,
  meta: { ...assertionMeta, id: 'teste-navegacao-reprovada' },
  run: () =>
    Promise.resolve(reprova('reprovacao-esperada', 'reprovação esperada da regra de teste')),
};

const botaoCheck: AssertionCheck = {
  isolation: 'context',
  meta: { ...assertionMeta, id: 'teste-navegacao-botao' },
  async run(ctx) {
    const n = await ctx.page.locator('button').count();
    return { status: n > 0 ? 'passed' : 'failed', reason: `botões: ${n}` };
  },
};

const linkVazioCheck: AssertionCheck = {
  readOnly: true,
  meta: { ...assertionMeta, id: 'teste-navegacao-link-vazio' },
  async run(ctx) {
    const n = await ctx.page.locator('a:not([aria-label]):empty').count();
    return n > 0
      ? reprova('link-sem-nome', `links sem nome: ${n}`)
      : { status: 'passed', reason: `links sem nome: ${n}` };
  },
};

const corCheck: AssertionCheck = {
  isolation: 'context',
  meta: { ...assertionMeta, id: 'teste-navegacao-cor' },
  async run(ctx) {
    const cor = await ctx.page
      .locator('.alvo')
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    return cor === 'rgb(238, 238, 238)'
      ? reprova('contraste-baixo', `cor do texto de apoio: ${cor}`)
      : { status: 'passed', reason: `cor do texto de apoio: ${cor}` };
  },
};

/** Duas regras de leitura no mesmo grupo: a primeira espera e lê o DOM depois da mutação. */
const itensCheck: AssertionCheck = {
  readOnly: true,
  meta: { ...assertionMeta, id: 'teste-navegacao-itens' },
  async run(ctx) {
    await ctx.page.waitForTimeout(2_000);
    const n = await ctx.page.locator('li').count();
    return { status: 'passed', reason: `itens: ${n}` };
  },
};

const h1DepoisCheck: AssertionCheck = {
  readOnly: true,
  meta: { ...assertionMeta, id: 'teste-navegacao-h1-depois' },
  async run(ctx) {
    const h1 = (await ctx.page.locator('h1').first().textContent()) ?? '';
    return { status: 'passed', reason: `h1 depois: ${h1}` };
  },
};

/** Interação (teclado/foco): a regra lê o elemento com foco no momento em que roda. */
const focoCheck: AssertionCheck = {
  interaction: true,
  meta: { ...assertionMeta, id: 'teste-navegacao-foco' },
  async run(ctx) {
    const id = await ctx.page.evaluate(() => document.activeElement?.id || 'body');
    return { status: 'passed', reason: `foco: ${id}` };
  },
};

/** Resultado por unidade, sem tempos, para comparar caminhos. */
function porUnidade(run: AuditRun) {
  return run.results
    .map((r) => ({
      unitId: r.unitId,
      status: r.status,
      completeness: r.kind === 'assertion' ? r.completeness : null,
      reason: r.reason,
      ocorrencias: r.occurrences.length,
      medidas: r.evidence.map((e) => e.measurement?.value ?? null),
    }))
    .sort((a, b) => a.unitId.localeCompare(b.unitId));
}

/** Contadores da corrida, lidos da limitação de resumo (sem depender da ordem). */
function contadores(run: AuditRun): Record<string, number> {
  const linha = run.limitations.find((l) => l.includes('contadores desta execução'));
  const corpo = linha?.split('contadores desta execução: ')[1] ?? '';
  const mapa: Record<string, number> = {};
  for (const parte of corpo.split('; ')) {
    const m = /^(.+)=(\d+)\.?$/.exec(parte.trim());
    if (m) mapa[m[1] as string] = Number(m[2]);
  }
  return mapa;
}

function unidades(run: AuditRun, checkId: string) {
  return run.results.filter((r) => r.checkId === checkId);
}

describe('elegibilidade por grupo (unitário)', () => {
  const comMeta = (id: string): CheckDefinition =>
    ({
      meta: { ...assertionMeta, id },
      readOnly: true,
      run: () => Promise.resolve({ status: 'passed', reason: 'x' }),
    }) as unknown as CheckDefinition;

  it('regras temporais e dependentes de inicialização em load estão nomeadas e fora', () => {
    expect(Object.keys(ANTICIPATED_EXCLUDED_CHECKS).sort()).toEqual(
      [
        'brasil-libras-presence',
        'brasil-overlay-detection',
        'dynamic-moving-content',
        'dynamic-time-limits',
        'media-autoplay-audio',
        'media-captions',
      ].sort(),
    );
    for (const id of Object.keys(ANTICIPATED_EXCLUDED_CHECKS)) {
      const r = anticipatedEligibility([comMeta(id)]);
      expect(r).toMatchObject({ ok: false, motivo: 'regra-excluida' });
    }
  });

  it('um grupo que contém uma regra excluída segue inteiro pelo caminho original', () => {
    const r = anticipatedEligibility([comMeta('teste-ok'), comMeta('dynamic-time-limits')]);
    expect(r).toMatchObject({ ok: false, motivo: 'regra-excluida' });
  });

  it('interação e condições próprias ficam fora; regra comum entra', () => {
    expect(anticipatedEligibility([{ ...focoCheck }])).toMatchObject({
      ok: false,
      motivo: 'interacao',
    });
    const comCondicao = { ...botaoCheck, conditions: () => ({ description: 'x' }) };
    expect(anticipatedEligibility([comCondicao as CheckDefinition])).toMatchObject({
      ok: false,
      motivo: 'condicoes',
    });
    expect(anticipatedEligibility([{ ...botaoCheck }])).toEqual({ ok: true });
    expect(anticipatedEligibility([{ ...h1Check }, { ...reprovadaCheck }])).toEqual({ ok: true });
  });
});

describe('via antecipada: positivo (recurso irrelevante atrasa o load)', () => {
  let server: FixtureServer;
  let antecipada: AuditRun;
  let original: AuditRun;
  const checks = [h1Check, reprovadaCheck, botaoCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    antecipada = await runAudit({ urls: [`${server.url}navegacao/irrelevante.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('execução válida; aprovados e reprovados iguais ao caminho original, unidade a unidade', () => {
    expect(() => parseAuditRun(antecipada)).not.toThrow();
    expect(porUnidade(antecipada)).toEqual(porUnidade(original));
    expect(
      unidades(antecipada, 'teste-navegacao-reprovada').every((r) => r.status === 'failed'),
    ).toBe(true);
    expect(unidades(antecipada, 'teste-navegacao-h1').every((r) => r.status === 'passed')).toBe(
      true,
    );
  });

  it('a via antecipada é usada: contadores e evidência descrevem o caminho antecipado', () => {
    const c = contadores(antecipada);
    expect(c.aceitas ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.aceitas).toBe(c.antecipados);
    // Reprovações carregam evidência; a reprodução descreve o caminho realmente usado.
    const reproducao = (run: AuditRun) =>
      unidades(run, 'teste-navegacao-reprovada').map(
        (r) => r.occurrences[0]?.evidence.reproduction ?? '',
      );
    expect(reproducao(antecipada).every((t) => t.includes('prontidão antecipada'))).toBe(true);
    // O caminho original não ganha o texto da antecipação.
    expect(reproducao(original).every((t) => !t.includes('antecipada'))).toBe(true);
  });

  it('o resumo de contadores sempre entra nas limitações, antes das de navegador', () => {
    expect(antecipada.limitations.some((l) => l.includes('contadores desta execução'))).toBe(true);
    expect(original.limitations.some((l) => l.includes('contadores desta execução'))).toBe(true);
  });
});

describe('via antecipada: negativo, conteúdo tardio', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer(0);
  }, 60_000);
  afterAll(async () => {
    await server.close();
  });

  it('elemento inserido por handler de load muda a conclusão; a recarga antecipada não o vê e o caminho original preserva a reprovação', async () => {
    const run = await runAudit({
      urls: [`${server.url}navegacao/conteudo-tardio-load.html`],
      checks: [linkVazioCheck],
    });
    expect(unidades(run, 'teste-navegacao-link-vazio').map((r) => r.status)).toEqual([
      'failed',
      'failed',
    ]);
    const c = contadores(run);
    expect(c['retorno:load-venceu'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.aceitas ?? 0).toBe(0);
  }, 240_000);

  it('sem evidência suficiente: carregamento que volta a ficar não pronto termina not-verified, sem via antecipada', async () => {
    const run = await runAudit({
      urls: [`${server.url}navegacao/conteudo-tardio-sem-prontidao.html`],
      checks: [h1Check],
      limits: { readinessTimeoutMs: 3_000 },
    });
    const rs = unidades(run, 'teste-navegacao-h1');
    expect(rs.length).toBe(2);
    expect(rs.every((r) => r.status === 'not-verified')).toBe(true);
    expect(rs.every((r) => r.reason.includes('Conteúdo não pronto'))).toBe(true);
    // Sondagem não pronta: as unidades nem chegam aos grupos, então não há tentativa.
    expect(contadores(run).tentativas ?? 0).toBe(0);
  }, 240_000);
});

describe('via antecipada: negativo, layout tardio sem mutação do DOM', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer(0, { assetLatencyMs: 3_000 });
  }, 60_000);
  afterAll(async () => {
    await server.close();
  });

  it('folha de estilo tardia altera o contraste; a liberação é bloqueada e a regra vê o estilo final', async () => {
    // Sem cache de recursos: a recarga também recebe a folha tardia (com o cache, a sondagem já a teria).
    const run = await runAudit({
      urls: [`${server.url}navegacao/layout-tardio.html`],
      checks: [corCheck],
      cacheResources: false,
    });
    const rs = unidades(run, 'teste-navegacao-cor');
    expect(rs.map((r) => r.status)).toEqual(['failed', 'failed']);
    expect(rs.every((r) => r.reason.includes('rgb(238, 238, 238)'))).toBe(true);
    const c = contadores(run);
    expect(c['retorno:load-venceu'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.aceitas ?? 0).toBe(0);
  }, 240_000);
});

describe('via antecipada: mutação entre regras do mesmo grupo', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 6_000 });
    const checks = [itensCheck, h1DepoisCheck];
    run = await runAudit({ urls: [`${server.url}navegacao/mutacao-entre-regras.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/mutacao-entre-regras.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('o descarte repete o grupo pelo caminho original, sem duplicar resultados e com o mesmo resultado', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(porUnidade(run)).toEqual(porUnidade(original));
    for (const id of ['teste-navegacao-itens', 'teste-navegacao-h1-depois']) {
      // Uma unidade por viewport: sem resultado provisório duplicado.
      const porVp = unidades(run, id).map((r) => r.viewportId);
      expect(porVp.sort()).toEqual(['desktop', 'mobile']);
    }
    expect(unidades(run, 'teste-navegacao-itens').every((r) => r.reason === 'itens: 1')).toBe(true);
  }, 300_000);

  it('a mutação entre regras invalida a tentativa antecipada e aparece nos contadores', () => {
    const c = contadores(run);
    expect(c.tentativas ?? 0).toBeGreaterThanOrEqual(1);
    expect(c['invalidadas:mutacao'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  });
});

describe('grupos fora da via antecipada seguem o caminho original', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer(0);
  }, 60_000);
  afterAll(async () => {
    await server.close();
  });

  it('grupo de interação (teclado/foco) não entra na via antecipada e mantém o resultado do caminho original', async () => {
    const run = await runAudit({
      urls: [`${server.url}navegacao/foco-roubado.html`],
      checks: [focoCheck],
    });
    const rs = unidades(run, 'teste-navegacao-foco');
    expect(rs.every((r) => r.status === 'passed' && r.reason === 'foco: body')).toBe(true);
    expect(contadores(run)['nao-elegivel:interacao'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(contadores(run).tentativas ?? 0).toBe(0);
  }, 240_000);
});

describe('sondagem sem load observado não antecipa', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 20_000 });
  }, 60_000);
  afterAll(async () => {
    await server.close();
  });

  it('a graça estoura na sondagem: sem referência, nenhuma tentativa antecipada', async () => {
    const run = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [h1Check],
      limits: { navigationTimeoutMs: 3_000 },
    });
    const c = contadores(run);
    expect(c['sem-referencia'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.tentativas ?? 0).toBe(0);
    expect(unidades(run, 'teste-navegacao-h1').every((r) => r.status === 'passed')).toBe(true);
  }, 240_000);
});
