import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { productionChecks } from '@validador/checks';
import {
  ANTICIPATED_CHECKS,
  ANTICIPATED_EXCLUDED_CHECKS,
  aceitarAntecipada,
  anticipatedEligibility,
  desarmarVigia,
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

/* IDs dos auxiliares de leitura são IDs da lista explícita (ANTICIPATED_CHECKS): só assim o grupo
 * entra na via antecipada. A lógica da regra é de teste, não de produção. */
const h1Check: AssertionCheck = {
  readOnly: true,
  isolation: 'context',
  meta: { ...assertionMeta, id: 'keyboard-traversal' },
  async run(ctx) {
    const h1 = (await ctx.page.locator('h1').first().textContent()) ?? '(sem h1)';
    return h1.includes('estável')
      ? { status: 'passed', reason: `h1: ${h1}` }
      : reprova('h1-diferente', `h1: ${h1}`);
  },
};

const reprovadaCheck: AssertionCheck = {
  readOnly: true,
  isolation: 'context',
  meta: { ...assertionMeta, id: 'keyboard-focus-order' },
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
  isolation: 'context',
  meta: { ...assertionMeta, id: 'keyboard-traversal' },
  async run(ctx) {
    const n = await ctx.page.locator('a:not([aria-label]):empty').count();
    return n > 0
      ? reprova('link-sem-nome', `links sem nome: ${n}`)
      : { status: 'passed', reason: `links sem nome: ${n}` };
  },
};

const corCheck: AssertionCheck = {
  isolation: 'context',
  meta: { ...assertionMeta, id: 'keyboard-focus-order' },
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
  isolation: 'context',
  meta: { ...assertionMeta, id: 'keyboard-traversal' },
  async run(ctx) {
    await ctx.page.waitForTimeout(2_000);
    const n = await ctx.page.locator('li').count();
    return { status: 'passed', reason: `itens: ${n}` };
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

  it('regras temporais, dependentes de load, que mutam o DOM ou trocam a URL por desenho estão nomeadas e fora', () => {
    expect(Object.keys(ANTICIPATED_EXCLUDED_CHECKS).sort()).toEqual(
      [
        'axe-best-practice',
        'axe-wcag',
        'brasil-libras-presence',
        'brasil-overlay-detection',
        'content-zoom',
        'keyboard-focus-not-obscured',
        'keyboard-focus-visible',
        'dynamic-moving-content',
        'dynamic-status-messages',
        'dynamic-time-limits',
        'keyboard-menu',
        'keyboard-modal',
        'keyboard-skip-link',
        'layout-text-spacing',
        'media-autoplay-audio',
        'media-captions',
      ].sort(),
    );
    for (const id of Object.keys(ANTICIPATED_EXCLUDED_CHECKS)) {
      const r = anticipatedEligibility([comMeta(id)]);
      expect(r).toMatchObject({ ok: false, motivo: 'regra-excluida' });
      expect(ANTICIPATED_EXCLUDED_CHECKS[id]?.length ?? 0).toBeGreaterThan(40);
    }
  });

  it('um grupo que contém uma regra excluída segue inteiro pelo caminho original', () => {
    const r = anticipatedEligibility([
      comMeta('keyboard-focus-order'),
      comMeta('dynamic-time-limits'),
    ]);
    expect(r).toMatchObject({ ok: false, motivo: 'regra-excluida' });
  });

  it('lista explícita: regra fora dela fica fora, mesmo sem condições nem interação; integrante fora da lista derruba o grupo', () => {
    expect(anticipatedEligibility([{ ...botaoCheck }])).toMatchObject({
      ok: false,
      motivo: 'nao-listada',
    });
    expect(anticipatedEligibility([{ ...focoCheck }])).toMatchObject({
      ok: false,
      motivo: 'nao-listada',
    });
    const comCondicao = { ...h1Check, conditions: () => ({ description: 'x' }) };
    expect(anticipatedEligibility([comCondicao as CheckDefinition])).toMatchObject({
      ok: false,
      motivo: 'condicoes',
    });
    expect(anticipatedEligibility([{ ...h1Check }])).toEqual({ ok: true });
    expect(
      anticipatedEligibility([comMeta('keyboard-focus-order'), comMeta('teste-fora-da-lista')]),
    ).toMatchObject({ ok: false, motivo: 'nao-listada' });
  });

  it('a lista explícita aponta só para regras reais do catálogo de produção, sem condições e carregadas no loaded', () => {
    expect(ANTICIPATED_CHECKS.length).toBeGreaterThan(0);
    for (const id of ANTICIPATED_CHECKS) {
      const real = productionChecks.find((c) => c.meta.id === id);
      expect(real, id).toBeDefined();
      expect(real?.conditions, id).toBeUndefined();
      expect(real?.states ?? ['loaded'], id).toContain('loaded');
      expect(ANTICIPATED_EXCLUDED_CHECKS[id], id).toBeUndefined();
    }
    // Regras de interação da lista: entram por entrada de teclado ou ponteiro, sem mutação por desenho.
    for (const id of ['keyboard-traversal', 'keyboard-focus-order', 'pointer-hover-focus']) {
      expect(ANTICIPATED_CHECKS).toContain(id);
    }
  });

  it('regras de teclado e ponteiro da lista entram; as que mutam o DOM por desenho ficam fora', () => {
    for (const id of ANTICIPATED_CHECKS) {
      const r = anticipatedEligibility([{ ...focoCheck, meta: { ...assertionMeta, id } }]);
      expect(r).toEqual({ ok: true });
    }
    expect([...ANTICIPATED_CHECKS].sort()).toEqual(
      ['keyboard-focus-order', 'keyboard-traversal', 'pointer-hover-focus'].sort(),
    );
    for (const id of ['keyboard-menu', 'keyboard-modal', 'dynamic-status-messages']) {
      const r = anticipatedEligibility([{ ...focoCheck, meta: { ...assertionMeta, id } }]);
      expect(r).toMatchObject({ ok: false, motivo: 'regra-excluida' });
    }
    // Link de salto: troca a URL na ativação, então fica fora por exclusão nomeada, não por lista.
    expect(
      anticipatedEligibility([
        { ...focoCheck, meta: { ...assertionMeta, id: 'keyboard-skip-link' } },
      ]),
    ).toMatchObject({ ok: false, motivo: 'regra-excluida' });
    // Interação com condições próprias (orientação) segue como condição, não como interação.
    const orientacao = { ...focoCheck, meta: { ...assertionMeta, id: 'layout-orientation' } };
    expect(
      anticipatedEligibility([
        { ...orientacao, conditions: () => ({ description: 'x' }) } as never,
      ]),
    ).toMatchObject({ ok: false, motivo: 'condicoes' });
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
    expect(unidades(antecipada, 'keyboard-focus-order').every((r) => r.status === 'failed')).toBe(
      true,
    );
    expect(unidades(antecipada, 'keyboard-traversal').every((r) => r.status === 'passed')).toBe(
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
      unidades(run, 'keyboard-focus-order').map(
        (r) => r.occurrences[0]?.evidence.reproduction ?? '',
      );
    expect(reproducao(antecipada).every((t) => t.includes('sem esperar o evento load'))).toBe(true);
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
    expect(unidades(run, 'keyboard-traversal').map((r) => r.status)).toEqual(['failed', 'failed']);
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
    const rs = unidades(run, 'keyboard-traversal');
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
    const rs = unidades(run, 'keyboard-focus-order');
    expect(rs.map((r) => r.status)).toEqual(['failed', 'failed']);
    expect(rs.every((r) => r.reason.includes('rgb(238, 238, 238)'))).toBe(true);
    const c = contadores(run);
    expect(c['retorno:load-venceu'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.aceitas ?? 0).toBe(0);
  }, 240_000);
});

describe('via antecipada: mutação durante a regra', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Regra de leitura (isolada, dedicada) que espera dentro da janela em que a página muda o DOM.
  const checks = [itensCheck];
  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 6_000 });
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

  it('a mutação do DOM durante a regra invalida a tentativa; o grupo repete pelo caminho original, sem duplicar resultados', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(porUnidade(run)).toEqual(porUnidade(original));
    // Uma unidade por viewport: sem resultado provisório duplicado.
    expect(
      unidades(run, 'keyboard-traversal')
        .map((r) => r.viewportId)
        .sort(),
    ).toEqual(['desktop', 'mobile']);
    expect(unidades(run, 'keyboard-traversal').every((r) => r.reason === 'itens: 1')).toBe(true);
    expect(contadores(run)['invalidadas:mutacao'] ?? 0).toBeGreaterThanOrEqual(1);
  }, 300_000);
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
    expect(contadores(run)['nao-elegivel:nao-listada'] ?? 0).toBeGreaterThanOrEqual(1);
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
    // Sem referência, com motivo registrado (sem-referencia:<motivo>).
    expect(Object.keys(c).some((k) => k.startsWith('sem-referencia:'))).toBe(true);
    expect(c.tentativas ?? 0).toBe(0);
    expect(unidades(run, 'keyboard-traversal').every((r) => r.status === 'passed')).toBe(true);
  }, 240_000);
});

/*
 * Regras de teclado e foco elegíveis (ver ANTICIPATED_INTERACTION_CHECKS). As regras abaixo usam
 * IDs de regras elegíveis para exercer o caminho real; a lógica é de teste e não de produção.
 */

/** Teclado: três Tabs com leitura do elemento focado; sem espera, para o positivo. */
const tabCheck: AssertionCheck = {
  interaction: true,
  meta: { ...assertionMeta, id: 'keyboard-focus-order' },
  async run(ctx) {
    const seq: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      await ctx.page.keyboard.press('Tab');
      seq.push(await ctx.page.evaluate(() => document.activeElement?.localName ?? 'body'));
    }
    return { status: 'passed', reason: `sequência de foco: ${seq.join(' > ')}` };
  },
};

/**
 * Teclado com espera após cada Tab: dá tempo a um temporizador de roubo de foco (fixture) de
 * acontecer dentro da regra, nos dois caminhos, para que o resultado final seja determinístico.
 */
const tabComEsperaCheck: AssertionCheck = {
  interaction: true,
  meta: { ...assertionMeta, id: 'keyboard-traversal' },
  async run(ctx) {
    const seq: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.waitForTimeout(300);
      seq.push(await ctx.page.evaluate(() => document.activeElement?.id || 'body'));
    }
    return { status: 'passed', reason: `foco após Tab: ${seq.join(' > ')}` };
  },
};

/** Ponteiro/teclado: ativa o link de salto com Enter (troca o fragmento da URL). */
const saltoCheck: AssertionCheck = {
  interaction: true,
  meta: { ...assertionMeta, id: 'keyboard-skip-link' },
  async run(ctx) {
    await ctx.page.keyboard.press('Tab');
    await ctx.page.keyboard.press('Enter');
    await ctx.page.waitForTimeout(200);
    const alvo = await ctx.page.evaluate(() => document.activeElement?.id || 'body');
    return { status: 'passed', reason: `após o link de salto, foco em ${alvo}` };
  },
};

describe('regras de teclado: positivo com load atrasado por recurso irrelevante', () => {
  let server: FixtureServer;
  let antecipada: AuditRun;
  let original: AuditRun;
  const checks = [tabCheck, h1Check];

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

  it('a via antecipada é usada sem invalidação e o resultado é igual ao do caminho original', () => {
    expect(() => parseAuditRun(antecipada)).not.toThrow();
    expect(porUnidade(antecipada)).toEqual(porUnidade(original));
    const c = contadores(antecipada);
    expect(c.antecipados ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.aceitas).toBe(c.antecipados);
    expect(Object.keys(c).filter((k) => k.startsWith('invalidadas'))).toEqual([]);
    expect(unidades(antecipada, 'keyboard-focus-order').every((r) => r.status === 'passed')).toBe(
      true,
    );
  }, 300_000);
});

describe('regras de teclado: foco roubado por handler de load', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  const checks = [tabComEsperaCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({ urls: [`${server.url}navegacao/foco-roubado-load.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-roubado-load.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('o foco roubado no load não chega à via antecipada: o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    expect(unidades(run, 'keyboard-traversal').every((r) => r.status === 'passed')).toBe(true);
    const c = contadores(run);
    expect(c.antecipados ?? 0).toBe(0);
    expect(
      (c['retorno:load-venceu'] ?? 0) + (c['invalidadas:load-disparado'] ?? 0),
    ).toBeGreaterThanOrEqual(1);
  }, 300_000);
});

describe('regras de teclado: foco roubado durante a regra invalida e repete', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  const checks = [tabComEsperaCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({ urls: [`${server.url}navegacao/foco-roubado-tecla.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-roubado-tecla.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('foco sem entrada na mesma tarefa invalida a tentativa; o grupo repete pelo caminho original com o mesmo resultado', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c.tentativas ?? 0).toBeGreaterThanOrEqual(1);
    expect(c['invalidadas:foco-externo'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
    // Uma unidade por viewport: nenhuma ocorrência ou captura provisória duplicada.
    expect(
      unidades(run, 'keyboard-traversal')
        .map((r) => r.viewportId)
        .sort(),
    ).toEqual(['desktop', 'mobile']);
  }, 300_000);
});

describe('regras de teclado: mutação do DOM durante a regra invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  const checks = [tabCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({ urls: [`${server.url}navegacao/mutacao-com-foco.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/mutacao-com-foco.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('a mutação provocada pelo foco invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:mutacao'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: elemento não focado que muda de layout invalida a tentativa', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  const checks = [tabCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({ urls: [`${server.url}navegacao/foco-layout-vizinho.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-layout-vizinho.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('a geometria do aviso (não focado) muda com o foco: invalida e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:layout'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: link de salto é excluído e segue pelo caminho original', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  const checks = [saltoCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({ urls: [`${server.url}navegacao/link-salto.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/link-salto.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('o grupo do link de salto não entra na via antecipada (regra excluída), sem tentativa, e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['nao-elegivel:regra-excluida'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.tentativas ?? 0).toBe(0);
    expect(c.antecipados ?? 0).toBe(0);
    expect(Object.keys(c).filter((k) => k.startsWith('invalidadas'))).toEqual([]);
  }, 300_000);
});

describe('regras de teclado: mudança do DOM por regra de interação antes do load invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Regra de interação (sem readOnly) que altera o DOM durante a janela antecipada.
  const mutaCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.evaluate(() => {
        const p = document.createElement('p');
        p.textContent = 'aviso inserido pela regra';
        document.body.appendChild(p);
      });
      return { status: 'passed', reason: 'foco inicial' };
    },
  };

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [mutaCheck],
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [mutaCheck],
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('a mutação da própria regra é vista pela validação pós-regra: invalida, repete e iguala o caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:mutacao'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: mudança em elemento que já perdeu o foco invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  const checks = [tabCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({ urls: [`${server.url}navegacao/foco-perdido-layout.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-perdido-layout.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('o primeiro botão muda de layout depois de perder o foco: a comparação completa o pega e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:layout'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de ponteiro: mudança em elemento que já perdeu o ponteiro invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Eventos de ponteiro sintéticos: o alvo muda de elemento sem esperar a estabilidade do Playwright.
  const hoverCheck: AssertionCheck = {
    interaction: true,
    isolation: 'context',
    meta: { ...assertionMeta, id: 'pointer-hover-focus' },
    async run(ctx) {
      await ctx.page.evaluate(() => {
        const primeiro = document.getElementById('primeiro') as HTMLElement;
        const segundo = document.getElementById('segundo') as HTMLElement;
        // Sequência de navegador: cada saída precede a entrada seguinte.
        primeiro.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        primeiro.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
        segundo.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        segundo.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
      });
      return { status: 'passed', reason: 'ponteiro saiu do segundo botão' };
    },
  };

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/foco-perdido-layout.html`],
      checks: [hoverCheck],
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-perdido-layout.html`],
      checks: [hoverCheck],
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('o segundo botão muda de layout ao perder o ponteiro: invalida e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:layout'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: perda de foco por temporizador antes do load invalida e repete', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Depois do Tab, a regra espera 700 ms: o temporizador da página (300 ms) tira o foco antes da validação.
  const tabEsperaCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.waitForTimeout(700);
      return { status: 'passed', reason: 'Tab e espera de 700 ms' };
    },
  };
  const checks = [tabEsperaCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/foco-perdido-temporizador.html`],
      checks,
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-perdido-temporizador.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('perda de foco antes do load, sem mutação do DOM, invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:perda-foco-externa'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: deslocamento transitório na saída do foco invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Tab foca o botão; Escape tira o foco na mesma tarefa (entrada). A saída desloca o botão por 50 ms.
  const escapeCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.keyboard.press('Escape');
      await ctx.page.waitForTimeout(300);
      return { status: 'passed', reason: 'Tab e Escape' };
    },
  };
  const checks = [escapeCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({ urls: [`${server.url}navegacao/foco-saida-transitoria.html`], checks });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-saida-transitoria.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('a amostra feita na saída vê o deslocamento que volta ao normal antes da validação: invalida e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:layout'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('validação que lança vira invalidação', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // A regra simula uma falha de avaliação da validação: precondições passam a lançar nesta página.
  const sabotaCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.evaluate(() => {
        Object.defineProperty(document, 'fonts', {
          configurable: true,
          get() {
            throw new Error('fontes indisponíveis (simulado)');
          },
        });
      });
      return { status: 'passed', reason: 'validação sabotada' };
    },
  };

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [sabotaCheck],
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [sabotaCheck],
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('exceção na avaliação invalida a tentativa (sem derrubar a execução) e repete pelo caminho original', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(porUnidade(run)).toEqual(porUnidade(original));
    expect(contadores(run)['invalidadas:erro-validacao'] ?? 0).toBeGreaterThanOrEqual(1);
  }, 300_000);
});

describe('corrida desligada é registrada como tal', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer(0);
  }, 60_000);
  afterAll(async () => {
    await server.close();
  });

  it('com corridaLoad: false os contadores registram corrida-desligada e nenhum sem-referencia', async () => {
    const run = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [h1Check],
      corridaLoad: false,
    });
    const c = contadores(run);
    expect(c['corrida-desligada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(Object.keys(c).some((k) => k.startsWith('sem-referencia'))).toBe(false);
    expect(c.tentativas ?? 0).toBe(0);
  }, 240_000);
});

describe('modo da corrida e espera do caminho original são descritos com fidelidade', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer(0);
  }, 60_000);
  afterAll(async () => {
    await server.close();
  });

  it('sem nenhum grupo loaded, o resumo ainda declara a corrida ativa', async () => {
    const run = await runAudit({ urls: [`${server.url}navegacao/irrelevante.html`], checks: [] });
    expect(run.limitations.some((l) => l.includes('modo ativa'))).toBe(true);
  }, 240_000);

  it('sem nenhum grupo loaded, o resumo declara a corrida desligada quando configurada assim', async () => {
    const run = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [],
      corridaLoad: false,
    });
    expect(run.limitations.some((l) => l.includes('modo desligada'))).toBe(true);
  }, 240_000);

  it('a evidência do caminho original descreve espera limitada pela graça, sem afirmar que o evento ocorreu', async () => {
    const run = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [reprovadaCheck],
      corridaLoad: false,
    });
    const unidade = run.results.find((r) => r.checkId === 'keyboard-focus-order');
    const texto = unidade?.occurrences[0]?.evidence.reproduction ?? '';
    expect(texto).toContain('com espera limitada até o fim da graça de 15 s');
    expect(texto).not.toContain('aguardar o evento load e');
  }, 240_000);
});

describe('capturas provisórias de tentativas', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    // Janela de carregamento longa: a captura (tela) precisa caber antes do evento load.
    server = await startFixtureServer(0, { caminhoLentoMs: 8_000 });
  }, 60_000);
  afterAll(async () => {
    await server.close();
  });

  // Captura numa regra de teclado, só no desktop. Antes do load, a captura espera os recursos
  // pendentes da página (medido na fixture), então o desfecho (aceita ou invalidada) varia com o
  // tempo; os invariantes abaixo valem nos dois desfechos.
  const capturaCheck: AssertionCheck = {
    interaction: true,
    viewports: ['desktop'],
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.capture({ name: 'foco' });
      return { status: 'passed', reason: 'captura do foco' };
    },
  };

  it('capturas de tentativa: nenhuma pasta provisória sobra e só nomes definitivos são publicados', async () => {
    const artifactsDir = await mkdtemp(join(tmpdir(), 'nav-capturas-'));
    const run = await runAudit({
      urls: [`${server.url}navegacao/irrelevante.html`],
      checks: [capturaCheck],
      artifactsDir,
    });
    expect(() => parseAuditRun(run)).not.toThrow();
    const raiz = await readdir(artifactsDir);
    expect(raiz.filter((n) => n.startsWith('.tentativa'))).toEqual([]);
    const capturas = await readdir(join(artifactsDir, 'capturas')).catch(() => [] as string[]);
    expect(capturas.every((n) => n.endsWith('-foco.png') && !n.startsWith('.'))).toBe(true);
  }, 300_000);

  it('capturas de tentativa invalidada por mutação: pasta provisória removida e nenhum nome provisório publicado', async () => {
    const artifactsDir = await mkdtemp(join(tmpdir(), 'nav-capturas-inv-'));
    const run = await runAudit({
      urls: [`${server.url}navegacao/mutacao-com-foco.html`],
      checks: [capturaCheck],
      artifactsDir,
    });
    expect(() => parseAuditRun(run)).not.toThrow();
    const raiz = await readdir(artifactsDir);
    expect(raiz.filter((n) => n.startsWith('.tentativa'))).toEqual([]);
    const capturas = await readdir(join(artifactsDir, 'capturas')).catch(() => [] as string[]);
    expect(capturas.every((n) => n.endsWith('-foco.png') && !n.startsWith('.'))).toBe(true);
  }, 300_000);
});

describe('liberação recusada: a página só segue se a vigia foi desarmada (sem navegador)', () => {
  type Pagina = Parameters<typeof aceitarAntecipada>[0];
  // Página falsa: toda leitura devolve URL diferente da referência (recusa imediata). O desarme falha
  // quando pedido, para simular a vigia que não pode ser desligada.
  const paginaFalsa = (desarmeFalha: boolean): Pagina =>
    ({
      evaluate: (fn: unknown) => {
        if (typeof fn === 'string') {
          return Promise.resolve({
            url: 'http://outra.exemplo/',
            estado: {
              mutacoes: 0,
              mesmoDocumento: true,
              carregou: false,
              focoExterno: 0,
              rolagemExterna: 0,
            },
            amostra: { signals: [], textLength: 1, semantic: 1, fingerprint: 'f', layout: 'l' },
            precondicoes: { ok: true, pendencias: [] },
            base: null,
          });
        }
        if (fn === desarmarVigia && desarmeFalha) {
          return Promise.reject(new Error('desarme falhou (simulado)'));
        }
        return Promise.resolve(true);
      },
      waitForTimeout: () => Promise.resolve(),
    }) as unknown as Pagina;
  const referencia = { fingerprint: 'f', layout: 'l', finalUrl: 'http://ref.exemplo/' };
  // Prazo calculado em cada teste: a suíte demora minutos entre a coleta e este bloco.
  const opcoes = () => ({
    loadFired: () => false,
    deadlineAt: performance.now() + 60_000,
    graceMs: 15_000,
  });

  it('recusa com a vigia desarmada: a página pode seguir pelo caminho original', async () => {
    const r = await aceitarAntecipada(paginaFalsa(false), referencia, opcoes());
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.motivo).toBe('navegacao');
    expect(r.ok === false && r.vigiaDesarmada).toBe(true);
  });

  it('recusa com falha ao desarmar a vigia: a página não é reutilizável (vigiaDesarmada false)', async () => {
    const r = await aceitarAntecipada(paginaFalsa(true), referencia, opcoes());
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.vigiaDesarmada).toBe(false);
  });
});

describe('regras de teclado: blur enfileirado por captura no window antes da limpeza de turno invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // O Tab foca o primeiro botão; o temporizador da captura no window tira o foco na tarefa seguinte, com o
  // turno da entrada ainda ativo. Esse blur não é da entrada e precisa invalidar.
  const tabEsperaCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.waitForTimeout(700);
      return { status: 'passed', reason: 'Tab e espera de 700 ms' };
    },
  };
  const checks = [tabEsperaCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/foco-blur-enfileirado-captura.html`],
      checks,
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-blur-enfileirado-captura.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('o blur do temporizador enfileirado na captura invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:perda-foco-externa'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: saída de foco com propagação interrompida invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Tab foca o primeiro botão e outro Tab move o foco para o segundo: a saída do primeiro não chega ao
  // document (o handler interrompe a propagação), então a amostra não é feita e a tentativa invalida.
  const doisTabsCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.keyboard.press('Tab');
      await ctx.page.waitForTimeout(200);
      return { status: 'passed', reason: 'dois Tabs' };
    },
  };
  const checks = [doisTabsCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/saida-sem-propagacao-foco.html`],
      checks,
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/saida-sem-propagacao-foco.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('focusout com propagação interrompida invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:saida-nao-observada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de ponteiro: saída de ponteiro com propagação interrompida invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Eventos de ponteiro sintéticos: o primeiro botão recebe o ponteiro e o perde; o handler interrompe a
  // propagação da saída, então a amostra não é feita e a tentativa invalida.
  const hoverCheck: AssertionCheck = {
    interaction: true,
    isolation: 'context',
    meta: { ...assertionMeta, id: 'pointer-hover-focus' },
    async run(ctx) {
      await ctx.page.evaluate(() => {
        const primeiro = document.getElementById('primeiro') as HTMLElement;
        primeiro.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        primeiro.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
      });
      return { status: 'passed', reason: 'ponteiro saiu do primeiro botão' };
    },
  };

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/saida-sem-propagacao-ponteiro.html`],
      checks: [hoverCheck],
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/saida-sem-propagacao-ponteiro.html`],
      checks: [hoverCheck],
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('pointerout com propagação interrompida invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:saida-nao-observada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: Tab cancelado com foco agendado pela página invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // O primeiro botão tem foco antes da vigia. O Tab é cancelado por handler de captura no window, que agenda
  // o foco para o segundo por temporizador. A perda do primeiro não é ação padrão da entrada: invalida.
  const tabCanceladoCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.waitForTimeout(700);
      return { status: 'passed', reason: 'Tab cancelado e espera de 700 ms' };
    },
  };
  const checks = [tabCanceladoCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/tab-cancelado-foco-timer.html`],
      checks,
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/tab-cancelado-foco-timer.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('perda de foco de um Tab cancelado, seguida de foco por temporizador, invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    // Foco de chegada e perda são ambos externos aqui; a checagem de foco externo vem antes na ordem.
    expect(
      (c['invalidadas:foco-externo'] ?? 0) + (c['invalidadas:perda-foco-externa'] ?? 0),
    ).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: saída de foco interrompida em captura no window invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Dois Tabs: o primeiro foca o botão; o segundo move o foco, e a saída do primeiro é interrompida por handler
  // de captura no window, antes da captura do document. Sem registro, a tentativa seria aceita.
  const doisTabsCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.keyboard.press('Tab');
      await ctx.page.waitForTimeout(200);
      return { status: 'passed', reason: 'dois Tabs' };
    },
  };
  const checks = [doisTabsCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/saida-captura-window-foco.html`],
      checks,
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/saida-captura-window-foco.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('focusout interrompido antes da captura do document invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:saida-nao-observada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: mudança de foco não observada pela vigia invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // O focusout é bloqueado por stopImmediatePropagation antes da vigia; o blur() da regra tira o foco sem
  // nenhum evento registrado. A checagem de coerência do foco precisa invalidar.
  const blurNaoObservadoCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await ctx.page.waitForTimeout(200);
      return { status: 'passed', reason: 'foco removido por script' };
    },
  };
  const checks = [blurNaoObservadoCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/foco-bloqueado-captura-window.html`],
      checks,
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/foco-bloqueado-captura-window.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('perda de foco que a vigia não viu invalida a tentativa pela coerência do foco e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:saida-nao-observada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de teclado: saída de foco interrompida antes da vigia, com entrada de foco visível, invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // O focusout do primeiro botão é bloqueado por stopImmediatePropagation antes da vigia; o focusin do segundo
  // é visível. O foco final é coerente, então só a checagem de entrada sem saída registrada invalida.
  const doisTabsCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.keyboard.press('Tab');
      await ctx.page.waitForTimeout(200);
      return { status: 'passed', reason: 'dois Tabs' };
    },
  };
  const checks = [doisTabsCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/saida-imediata-foco-visivel.html`],
      checks,
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/saida-imediata-foco-visivel.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('saída não observada seguida de foco visível invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:saida-nao-observada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de ponteiro: saída de ponteiro interrompida antes da vigia, com entrada visível, invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // O pointerout do primeiro botão é bloqueado antes da vigia; o pointerover do segundo é visível. Sem a saída
  // registrada, a entrada no segundo não pode ser aceita como coerente.
  const hoverCheck: AssertionCheck = {
    interaction: true,
    isolation: 'context',
    meta: { ...assertionMeta, id: 'pointer-hover-focus' },
    async run(ctx) {
      await ctx.page.evaluate(() => {
        const primeiro = document.getElementById('primeiro') as HTMLElement;
        const segundo = document.getElementById('segundo') as HTMLElement;
        primeiro.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        primeiro.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
        segundo.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        segundo.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
      });
      return { status: 'passed', reason: 'ponteiro passou pelos dois botões' };
    },
  };

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/saida-imediata-ponteiro.html`],
      checks: [hoverCheck],
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/saida-imediata-ponteiro.html`],
      checks: [hoverCheck],
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('saída de ponteiro não observada seguida de entrada visível invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:saida-nao-observada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de foco: volta ao mesmo elemento com saída bloqueada invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // Tab leva ao primeiro botão (visível). Depois o blur() tem o focusout bloqueado antes da vigia, e o focus()
  // devolve o foco ao mesmo botão. O foco final coincide com o registrado: só a entrada sem saída invalida.
  const voltaMesmoElementoCheck: AssertionCheck = {
    interaction: true,
    meta: { ...assertionMeta, id: 'keyboard-focus-order' },
    async run(ctx) {
      await ctx.page.keyboard.press('Tab');
      await ctx.page.evaluate(() => {
        const primeiro = document.getElementById('primeiro') as HTMLElement;
        primeiro.blur();
        primeiro.focus();
      });
      await ctx.page.waitForTimeout(200);
      return { status: 'passed', reason: 'foco voltou ao mesmo botão' };
    },
  };
  const checks = [voltaMesmoElementoCheck];

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/saida-imediata-foco-visivel.html`],
      checks,
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/saida-imediata-foco-visivel.html`],
      checks,
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('foco de volta ao mesmo elemento após saída bloqueada invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:saida-nao-observada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});

describe('regras de ponteiro: volta ao mesmo elemento com saída bloqueada invalida', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let original: AuditRun;
  // O pointerout do primeiro botão é bloqueado antes da vigia e o ponteiro volta ao mesmo botão. Sem a saída
  // registrada, a entrada não pode ser aceita só porque o alvo coincide com o elemento apontado.
  const voltaMesmoElementoCheck: AssertionCheck = {
    interaction: true,
    isolation: 'context',
    meta: { ...assertionMeta, id: 'pointer-hover-focus' },
    async run(ctx) {
      await ctx.page.evaluate(() => {
        const primeiro = document.getElementById('primeiro') as HTMLElement;
        primeiro.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        primeiro.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
        primeiro.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      });
      return { status: 'passed', reason: 'ponteiro voltou ao mesmo botão' };
    },
  };

  beforeAll(async () => {
    server = await startFixtureServer(0, { caminhoLentoMs: 3_000 });
    run = await runAudit({
      urls: [`${server.url}navegacao/saida-imediata-ponteiro.html`],
      checks: [voltaMesmoElementoCheck],
    });
    original = await runAudit({
      urls: [`${server.url}navegacao/saida-imediata-ponteiro.html`],
      checks: [voltaMesmoElementoCheck],
      corridaLoad: false,
    });
  }, 300_000);
  afterAll(async () => {
    await server.close();
  });

  it('ponteiro de volta ao mesmo elemento após saída bloqueada invalida a tentativa e o resultado é o do caminho original', () => {
    expect(porUnidade(run)).toEqual(porUnidade(original));
    const c = contadores(run);
    expect(c['invalidadas:saida-nao-observada'] ?? 0).toBeGreaterThanOrEqual(1);
    expect(c.antecipados ?? 0).toBe(0);
  }, 300_000);
});
