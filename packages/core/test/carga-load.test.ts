import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import {
  LEITURA_INTERROMPIDA_SINAL,
  parseAuditRun,
  runAudit,
  type AuditRun,
  type InformationalCheck,
  type TimingEvent,
} from '@validador/core';

/** Regra só de leitura que declara o pré-requisito: não espera o load. */
function estadoDoDom(id: string, dispensa: boolean): InformationalCheck {
  return {
    readOnly: true,
    ...(dispensa ? { loadWait: 'readiness' as const } : {}),
    meta: {
      id,
      kind: 'informational',
      normative: 'best-practice',
      wcag: [],
      title: `Estado do DOM (teste ${id})`,
      description: 'Registra o readyState observado pela regra.',
      method: 'Lê document.readyState.',
      family: 'content',
      nbr: [],
      confidence: 'high',
      references: [{ title: 'Referência', url: 'https://www.w3.org/WAI/' }],
      applicability: 'Sempre.',
      version: '1.0.0',
      exceptions: [],
      manualReview: [],
    },
    async run(ctx) {
      const state = await ctx.page.evaluate(() => document.readyState);
      return { status: 'not-observed', reason: `readyState: ${state}` };
    },
  };
}

describe('separação entre DOMContentLoaded e espera por load (fixture com load tardio)', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let eventos: TimingEvent[];
  let inicio: number;
  let fim: number;

  beforeAll(async () => {
    // CSS com 3 s de atraso: o DOM fica pronto logo, o evento load só depois.
    server = await startFixtureServer(0, { assetLatencyMs: 3_000 });
    eventos = [];
    inicio = performance.now();
    run = await runAudit({
      urls: [`${server.url}prontidao/carga-lenta.html`],
      checks: [
        estadoDoDom('content-test-dom-dispensa', true),
        estadoDoDom('content-test-dom-espera', false),
      ],
      onTiming: (ev) => eventos.push(ev),
      // Sem cache: a segunda página não pode receber o CSS lento já baixado pela sondagem.
      cacheResources: false,
    });
    fim = performance.now();
  }, 180_000);

  afterAll(async () => {
    await server.close();
  });

  it('execução válida e com as duas regras', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
    expect(run.results).toHaveLength(4);
  });

  it('regra com pré-requisito vê o DOM antes do load; a regra sem pré-requisito espera o load', () => {
    const dispensa = run.results.filter((r) => r.checkId === 'content-test-dom-dispensa');
    const espera = run.results.filter((r) => r.checkId === 'content-test-dom-espera');
    for (const r of dispensa) expect(r.reason).toBe('readyState: interactive');
    for (const r of espera) expect(r.reason).toBe('readyState: complete');
  });

  it('o tempo do DOM (navigation) é separado da espera adicional por load (load)', () => {
    const navegacoes = eventos.filter((e) => e.kind === 'navigation');
    const loads = eventos.filter((e) => e.kind === 'load');
    // Por viewport: sondagem + grupo com pré-requisito (sem load) + grupo sem pré-requisito.
    // Sondagem e grupo sem pré-requisito esperam o load; o grupo com pré-requisito não.
    expect(navegacoes).toHaveLength(6);
    expect(loads).toHaveLength(4);
    for (const nav of navegacoes) expect(nav.ms, nav.label).toBeLessThan(2_000);
    for (const load of loads) expect(load.ms, load.label).toBeGreaterThan(1_500);
  });

  it('a espera por load não aparece como tempo de navegação', () => {
    const soma = (kind: TimingEvent['kind']) =>
      eventos.filter((e) => e.kind === kind).reduce((acc, e) => acc + e.ms, 0);
    expect(soma('navigation')).toBeLessThan(soma('load'));
    expect(fim - inicio).toBeGreaterThan(soma('load'));
  });

  it('o grupo com pré-requisito não gera evento load no estado loaded', () => {
    // Sem a dispensa, seriam 3 esperas por viewport (sondagem + 2 grupos): aqui são 2.
    const loadsPorViewport = new Map<string, number>();
    for (const e of eventos.filter((x) => x.kind === 'load')) {
      loadsPorViewport.set(e.viewportId ?? '', (loadsPorViewport.get(e.viewportId ?? '') ?? 0) + 1);
    }
    for (const n of loadsPorViewport.values()) expect(n).toBe(2);
  });
});

describe('o pré-requisito só vale para regra de leitura compartilhada', () => {
  it('regra com loadWait mas sem readOnly mantém a espera por load', async () => {
    const server = await startFixtureServer(0, { assetLatencyMs: 2_000 });
    try {
      const eventos: TimingEvent[] = [];
      const naoLeitura: InformationalCheck = {
        ...estadoDoDom('content-test-sem-leitura', false),
        readOnly: false,
        loadWait: 'readiness',
      };
      const run = await runAudit({
        urls: [`${server.url}prontidao/carga-lenta.html`],
        checks: [naoLeitura],
        onTiming: (ev) => eventos.push(ev),
        // Sem cache: a segunda página não pode receber o CSS lento já baixado pela sondagem.
        cacheResources: false,
      });
      expect(run.results.every((r) => r.reason === 'readyState: complete')).toBe(true);
      // Sondagem + grupo próprio da regra: as duas esperam o load.
      expect(eventos.filter((e) => e.kind === 'load')).toHaveLength(4);
    } finally {
      await server.close();
    }
  }, 180_000);
});

describe('leitura travada no navegador (prazo monotônico com limpeza)', () => {
  let server: FixtureServer;
  let run: AuditRun;
  let eventos: TimingEvent[];
  let inicio: number;
  let fim: number;
  const ORCAMENTO_MS = 10_000;
  const LIMITE_MS = 11_000;

  beforeAll(async () => {
    server = await startFixtureServer();
    eventos = [];
    inicio = performance.now();
    run = await runAudit({
      urls: [`${server.url}prontidao/travada.html`],
      checks: [estadoDoDom('content-test-travada', true)],
      limits: { readinessTimeoutMs: ORCAMENTO_MS },
      onTiming: (ev) => eventos.push(ev),
      // Sem cache: a segunda página não pode receber o CSS lento já baixado pela sondagem.
      cacheResources: false,
    });
    fim = performance.now();
  }, 180_000);

  afterAll(async () => {
    await server.close();
  });

  it('cada leitura de prontidão devolve o controle em até 11 s com orçamento de 10 s', () => {
    const leituras = eventos.filter((e) => e.kind === 'readiness');
    expect(leituras.length).toBeGreaterThan(0);
    for (const l of leituras) expect(l.ms, l.label).toBeLessThanOrEqual(LIMITE_MS);
  });

  it('a página travada não é aprovada: not-verified com motivo e sem captura', () => {
    for (const load of run.sampledPages[0]!.loads) {
      expect(load.status).toBe('loaded');
      expect(load.readiness).toMatchObject({ status: 'not-ready', timeoutMs: ORCAMENTO_MS });
      expect(load.readiness!.signals.join(' ')).toContain(LEITURA_INTERROMPIDA_SINAL);
      expect(load.readiness!.screenshot).toBeNull();
    }
    for (const r of run.results) {
      expect(r.status).toBe('not-verified');
      expect(r.reason).toMatch(/Conteúdo não pronto após (9|10)\.\d s/);
    }
  });

  it('a execução inteira (duas janelas de prontidão e limpeza) termina dentro do orçamento', () => {
    const inicializacao = eventos.find((e) => e.kind === 'startup')?.ms ?? 0;
    const decorrido = fim - inicio - inicializacao;
    // Duas janelas (desktop e celular), cada uma com no máximo 11 s, mais folga de limpeza.
    expect(decorrido).toBeLessThan(2 * LIMITE_MS + 5_000);
  });
});
