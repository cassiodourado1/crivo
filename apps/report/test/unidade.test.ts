import { buildApresentacaoHtml } from '../lib/apresentacao.ts';
import { caminhoDoUsuario } from '../lib/caminhos.ts';
import { buildDiagnosticoView } from '../lib/diagnostico-view.ts';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { AuditRunSchema, type AuditRun } from '@validador/core';
import { postprocessHtml, REPORT_CSP, securityProblems } from '../lib/postprocess.ts';
import { contrastRatio, pngSize, safeCapturePath, safeHref } from '../lib/safe.ts';
import { buildReportView, resolveBranding } from '../lib/view-model.ts';
import { textoApresentado } from '../lib/comparacao/html.ts';
import { plainFor, verifyTitle } from '../lib/linguagem.ts';
import { cssString } from '../lib/generate.ts';
import { serveDirectory } from '../lib/static-server.ts';
import { request } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('saneamento', () => {
  it('safeHref: só http(s) vira link; javascript:, data:, credenciais e lixo viram texto', () => {
    expect(safeHref('https://exemplo.com.br/a?b=1')).toBe('https://exemplo.com.br/a?b=1');
    for (const bad of [
      'javascript:alert(1)',
      ' JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'https://user:senha@exemplo.com.br/',
      'não é url',
      '',
      null,
    ]) {
      expect(safeHref(bad), String(bad)).toBeNull();
    }
  });

  it('caminhos de captura: só capturas/<nome>.png, sem travessia nem esquema', () => {
    expect(safeCapturePath('capturas/a-b_c.1.png')).toBe('capturas/a-b_c.1.png');
    for (const bad of [
      '../capturas/a.png',
      'capturas/../../etc/passwd.png',
      'capturas/sub/a.png',
      '/capturas/a.png',
      'https://x/a.png',
      'capturas/a.svg',
      'capturas/"onerror=x.png',
    ]) {
      expect(safeCapturePath(bad), bad).toBeNull();
    }
  });

  it('marca: cor sem contraste 4,5:1 com o fundo claro ou fora de #rrggbb é recusada', () => {
    expect(resolveBranding({}).branding).toMatchObject({ nome: 'CRIVO' });
    expect(resolveBranding({ nome: 'Agência', corPrimaria: '#888888' }).branding).toMatchObject({
      nome: 'Agência',
      corPrimaria: '#4a35c9',
    });
    const fraca = resolveBranding({ corPrimaria: '#bbbbbb' });
    expect(fraca.branding.corPrimaria).toBe('#4a35c9');
    expect(fraca.warnings[0]).toMatch(/contraste/);
    const injecao = resolveBranding({ corDestaque: 'red;}body{display:none' });
    expect(injecao.branding.corDestaque).toBe('#1d5c3a');
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
  });

  it('pngSize lê o IHDR e recusa o que não é PNG', () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 0, 0, 0,
      0, 200,
    ]);
    expect(pngSize(png)).toEqual({ width: 256, height: 200 });
    expect(pngSize(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
  });

  it('pós-processamento remove scripts do Nuxt e o verificador acusa injeções em tags', () => {
    const html = postprocessHtml(
      '<html><head><script type="module" src="/_nuxt/a.js"></script><link rel="modulepreload" href="/_nuxt/a.js"></head><body><p>&lt;script&gt;texto&lt;/script&gt;</p><script>window.__NUXT__={}</script></body></html>',
    );
    expect(securityProblems(html)).toEqual([]);
    expect(html).toContain(REPORT_CSP);
    expect(html).not.toContain('_nuxt');
    for (const bad of [
      '<img src="x" onerror="alert(1)">',
      '<a href="javascript:alert(1)">x</a>',
      '<p style="color:red">x</p>',
      '<iframe src="https://x"></iframe>',
    ]) {
      expect(securityProblems(html.replace('<p>', `${bad}<p>`)).length, bad).toBeGreaterThan(0);
    }
  });
});

describe('linguagem e marca', () => {
  it('indícios recebem título condicional que nunca afirma o problema', () => {
    expect(verifyTitle(plainFor('drag-candidate', 'pointer', 'x'))).toBe(
      'Verificar alternativa para arrastar',
    );
    const causes = [
      'link-empty-name',
      'axe:color-contrast:incomplete',
      'form-missing-name',
      'focus-visible-none',
      'reflow-review',
      'nontext-contrast-review',
      'auto-advancing-carousel',
      'status-change-outside-live-region',
      'hover-focus-review',
      'form-captcha-signal',
      'causa-desconhecida',
    ];
    for (const c of causes) {
      const t = verifyTitle(plainFor(c, 'content', 'Regra X (revisão)'));
      expect(t, c).toMatch(/^(Verificar|Completar)/);
      expect(t, c).not.toMatch(/\bsem\b|ausente|inválid|quebrad|bloquead/i);
    }
  });

  it('cssString escapa aspas e barras e remove quebras e sinais de tag', () => {
    expect(cssString('CRIVO')).toBe('"CRIVO"');
    expect(cssString('a"}body{display:none\\\n<b>')).toBe('"a\\"}body{display:none\\\\ b"');
  });
});

describe('modelo de visualização (findings.json do contrato atual)', () => {
  it('execução sem verificação concluída: não diz "sem barreiras", não usa tom de sucesso (M9.1)', async () => {
    const data = JSON.parse(
      await readFile(
        new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
        'utf8',
      ),
    ) as unknown;
    const original = AuditRunSchema.parse(data);
    // Mesma página, mas nada foi verificado: HTTP 404 em todas as unidades.
    const run = {
      ...original,
      sampledPages: original.sampledPages.map((p) => ({
        ...p,
        loads: p.loads.map((l) => ({
          ...l,
          status: 'failed',
          httpStatus: 404,
          finalUrl: null,
          error: 'a página respondeu com HTTP 404',
          readiness: null,
        })),
      })),
      results: original.results.map((r) => ({
        ...r,
        status: 'not-verified',
        occurrences: [],
        evidence: [],
        ...(r.kind === 'assertion' ? { completeness: 'partial', subResults: undefined } : {}),
      })),
      executionPlan: {
        ...original.executionPlan,
        units: original.executionPlan.units.map((u) => ({
          ...u,
          executed: false,
          notExecutedReason: 'Página não carregada: a página respondeu com HTTP 404',
        })),
      },
      analysis: { ...original.analysis, issues: [] },
    } as unknown as typeof original;
    const view = buildReportView(run);
    expect(view.summary.situacao.codigo).toBe('nao-auditada');
    expect(view.summary.situacao.paginas[0]?.rotulo).toBe('inacessível');
    expect(view.summary.conclusion).toMatch(/^Análise não realizada/);
    expect(view.summary.conclusion).not.toMatch(/Nenhuma barreira foi confirmada/);
    expect(view.summary.execution.text).toMatch(/Nenhuma verificação foi concluída/);
    const html = buildApresentacaoHtml(view);
    expect(html).toContain('Esta análise não foi realizada');
    expect(html).not.toMatch(/tipos? de barreiras? (encontrad|confirmad)/);
    expect(html).not.toContain('class="numero ok"');
  });

  it('inventário (só "existe na página") vira checklist na apresentação, não indício', async () => {
    const data = JSON.parse(
      await readFile(
        new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
        'utf8',
      ),
    ) as unknown;
    const run = AuditRunSchema.parse(data);
    const base = buildReportView(run);
    expect(base.barriers.filter((b) => b.group === 'revisao').every((b) => !b.inventario)).toBe(
      true,
    );
    for (const i of run.analysis.issues)
      if (i.sourceStatus === 'needs-review') i.cause = 'form-password-field';
    const view = buildReportView(run);
    const rev = view.barriers.filter((b) => b.group === 'revisao');
    expect(rev.length).toBeGreaterThan(0);
    expect(rev.every((b) => b.inventario)).toBe(true);
    const html = buildApresentacaoHtml(view);
    expect(html).not.toContain('O que a revisão humana precisa conferir');
  });

  it('separa falhas, revisão e boa prática; principais barreiras só com falhas; itens da NBR quando relacionados', async () => {
    const data = JSON.parse(
      await readFile(
        new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
        'utf8',
      ),
    ) as unknown;
    const run = AuditRunSchema.parse(data);
    const view = buildReportView(run);
    expect(view.totals.issues).toBe(run.analysis.issues.length);
    expect(
      view.totals.byGroup.falha + view.totals.byGroup.revisao + view.totals.byGroup['boa-pratica'],
    ).toBe(view.totals.issues);
    for (const key of view.topBarriers) {
      expect(view.barriers.find((b) => b.key === key)?.group).toBe('falha');
    }
    expect(view.topBarriers.length).toBeLessThanOrEqual(5);
    // Barreiras somam todos os problemas; títulos em português, sem mensagens brutas do axe.
    expect(view.barriers.reduce((n, b) => n + b.elements, 0)).toBe(view.totals.issues);
    for (const b of view.barriers) expect(b.title).not.toMatch(/axe-core|Fix (any|all)|WCAG A\/AA/);
    for (const i of view.issues.filter((x) => x.checkId.startsWith('axe'))) {
      expect(i.message).not.toMatch(/Fix (any|all) of the following/);
      expect(i.technical.find((t) => t.label === 'Mensagem da regra')?.value).toBeTruthy();
    }
    // Síntese factual: números da execução, sem nota, horas, preço, receita ou risco jurídico.
    const capa = [view.summary.conclusion, view.summary.primeiraAcao, view.summary.method].join(
      ' ',
    );
    expect(capa).not.toMatch(/nota|R\$|receita|multa|processo|risco legal|\d+\s?h\b/i);
    expect(view.summary.indicators.map((i) => i.label)).toEqual([
      'barreiras confirmadas',
      'elementos reprovados',
      'pontos em revisão humana',
    ]);
    expect(view.verificacaoManual.titulo).toMatch(/Testes manuais/);
    for (const i of view.issues) {
      // Exemplo antigo: nenhuma regra tinha item da NBR registrado.
      expect(i.nbr).toBe(
        'Sem item da ABNT NBR 17225:2025 relacionado a esta regra nesta execução.',
      );
      if (i.group === 'boa-pratica') expect(i.priority).not.toBe('alta');
      for (const w of i.wcag) expect(w.href).toMatch(/^https:\/\/www\.w3\.org\/TR\/WCAG22\/#/);
    }
    // Com itens da NBR nos metadados da regra, o relatório os lista, sem afirmar conformidade.
    const alvo = view.issues[0]!.checkId;
    const comNbr = buildReportView({
      ...run!,
      checks: run!.checks.map((c) => (c.id === alvo ? { ...c, nbr: ['5.3.1', '5.3.2'] } : c)),
    });
    expect(comNbr.issues.find((i) => i.checkId === alvo)!.nbr).toMatch(
      /^Itens relacionados da ABNT NBR 17225:2025: 5\.3\.1, 5\.3\.2\. .*não é verificação completa/,
    );
    // Contadores dos filtros consistentes com a lista.
    const sum = (xs: { count: number }[]) => xs.reduce((n, x) => n + x.count, 0);
    // Filtros contam cartões (ocorrências), não achados agrupados.
    const cartoes = view.issues.reduce((n, i) => n + i.ocorrencias.length, 0);
    expect(sum(view.filters.priority)).toBe(cartoes);
    expect(sum(view.filters.group)).toBe(cartoes);
    expect(sum(view.filters.family)).toBe(cartoes);
    expect(sum(view.filters.criterio)).toBeGreaterThan(0);
    // Sem frases de certificação; limitações do arquivo migrado preservadas.
    expect(view.disclaimers.join(' ')).toMatch(/Não é certificação/);
    expect(view.limitations.some((l) => /Prontidão de conteúdo não avaliada/.test(l))).toBe(true);
    expect(view.site.pages[0]!.loads[0]!.status).toBe('carregada (prontidão não avaliada)');
    // LBI só como contexto legal, nunca como verificação de cumprimento.
    expect(view.legalContext.text).toMatch(/art\. 63/);
    expect(view.legalContext.text).toMatch(/não verifica o cumprimento da lei/);
    expect(view.legalContext.source.href).toMatch(/^https:\/\/www\.planalto\.gov\.br\//);
    // Fixture local: identificada como demonstração de teste, não cliente real.
    expect(view.summary.notice).toMatch(/Demonstração de teste/);
    for (const i of view.issues.filter((x) => x.group === 'revisao')) {
      expect(i.title, i.id).toMatch(/^(Verificar|Completar)/);
    }
  });
});

describe('servidor estático local', () => {
  const get = (url: string, path: string) =>
    new Promise<number>((ok, fail) => {
      const u = new URL(url);
      const req = request({ host: u.hostname, port: u.port, path, method: 'GET' }, (res) => {
        res.resume();
        ok(res.statusCode ?? 0);
      });
      req.on('error', fail);
      req.end();
    });

  it('URL malformada responde 400 sem derrubar o servidor; travessia é recusada', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'servidor-'));
    writeFileSync(join(dir, 'index.html'), '<p>ok</p>');
    const server = await serveDirectory(dir);
    try {
      expect(await get(server.url, '/%E0%A4%A')).toBe(400);
      expect(await get(server.url, '/%')).toBe(400);
      expect(await get(server.url, '/..%2F..%2Fetc%2Fpasswd')).toBe(403);
      expect(await get(server.url, '/')).toBe(200);
      expect(await get(server.url, '/nao-existe.png')).toBe(404);
    } finally {
      await server.close();
    }
  });
});

describe('execução parcial', () => {
  it('unidades não executadas tornam a execução parcial explícita na capa e nos limites', async () => {
    const data = JSON.parse(
      await readFile(
        new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
        'utf8',
      ),
    ) as unknown;
    const parsed = AuditRunSchema.parse(data);
    // Linha de base completa: sem resultados "não verificados" (o fixture tem alguns, e eles
    // tornam a execução parcial pela integridade), todas as unidades restantes executadas.
    const semNaoVerificadas = new Set(
      parsed.results.filter((r) => r.status === 'not-verified').map((r) => r.unitId),
    );
    const original = {
      ...parsed,
      results: parsed.results.filter((r) => !semNaoVerificadas.has(r.unitId)),
      executionPlan: {
        ...parsed.executionPlan,
        units: parsed.executionPlan.units
          .filter((u) => !semNaoVerificadas.has(u.unitId))
          .map(({ notExecutedReason: _r, ...u }) => ({ ...u, executed: true })),
      },
    };
    const run = {
      ...original,
      summary: {
        ...parsed.summary,
        units: {
          ...parsed.summary.units,
          planned: original.executionPlan.units.length,
          executed: original.executionPlan.units.length,
          notExecuted: 0,
        },
      },
    } as typeof original;
    expect(buildReportView(run).summary.execution.partial).toBe(false);
    const naoExecutadas = new Set(run.executionPlan.units.slice(0, 2).map((u) => u.unitId));
    const units = run.executionPlan.units.map((u) =>
      naoExecutadas.has(u.unitId)
        ? { ...u, executed: false, notExecutedReason: 'Página não carregada: tempo esgotado.' }
        : u,
    );
    const partial = {
      ...run,
      executionPlan: { ...run.executionPlan, units },
      results: run.results.filter((r) => !naoExecutadas.has(r.unitId)),
      summary: {
        ...run.summary,
        units: { ...run.summary.units, executed: run.summary.units.planned - 2, notExecuted: 2 },
      },
    };
    const view = buildReportView(partial as typeof run);
    expect(view.summary.execution.partial).toBe(true);
    expect(view.summary.execution.text).toMatch(
      /^Execução parcial: \d+ de \d+ verificações foram executadas; 2 não puderam ser feitas porque a página demorou demais para carregar\. Elas não são aprovações\./,
    );
    expect(view.keyLimits[0]).toBe(view.summary.execution.text);
  });
});

describe('tela de resultados: capa, numeração e escala (Lote 1)', () => {
  async function fixtureRun() {
    const data = JSON.parse(
      await readFile(
        new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
        'utf8',
      ),
    ) as unknown;
    return AuditRunSchema.parse(data);
  }

  it('primeira ação nomeada: derivada da barreira nº 1, com escala; nunca o texto genérico antigo', async () => {
    const view = buildReportView(await fixtureRun());
    const b1 = view.barriers.find((b) => b.numero === 1)!;
    expect(b1).toBeDefined();
    expect(view.summary.primeiraAcao).toContain(b1.title);
    expect(view.summary.primeiraAcao).toContain(
      `${b1.elements} ${b1.elements === 1 ? 'elemento' : 'elementos'} em ${b1.pages.length} ${b1.pages.length === 1 ? 'página' : 'páginas'}`,
    );
    if (b1.group === 'falha') expect(view.summary.primeiraAcao).toMatch(/^Comece por: /);
    else expect(view.summary.primeiraAcao).toMatch(/^Confirme o indício nº 1: /);
    expect(view.summary.primeiraAcao).not.toMatch(/Próximo passo|Começar pela correção/);
  });

  it('numeração única: número e âncora de cada barreira são estáveis e sequenciais', async () => {
    const view = buildReportView(await fixtureRun());
    view.barriers.forEach((b, n) => {
      expect(b.numero).toBe(n + 1);
      expect(b.key).toBe(`b-${n + 1}`);
    });
    // Barreiras confirmadas vêm antes; dentro delas, por alcance (ocorrências × páginas) decrescente.
    const falhas = view.barriers.filter((b) => b.group === 'falha');
    for (let n = 1; n < falhas.length; n += 1) {
      expect(falhas[n - 1]!.alcance).toBeGreaterThanOrEqual(falhas[n]!.alcance);
    }
    expect(view.barriers.slice(0, falhas.length).every((b) => b.group === 'falha')).toBe(true);
    expect(view.topBarriers).toEqual(falhas.slice(0, 5).map((b) => b.key));
  });

  it('cobertura só como X de Y: sem campo de percentual e sem percentual nos limites', async () => {
    const view = buildReportView(await fixtureRun());
    expect(view.coverage).not.toHaveProperty('percent');
    expect(view.keyLimits.join(' ')).not.toMatch(/\d\s?%/);
    expect(view.keyLimits.join(' ')).toMatch(
      new RegExp(`${view.coverage.numerator} de ${view.coverage.denominator}`),
    );
  });
});

describe('seção de desempenho (modelo)', () => {
  it('formata mediana e variação; INP e PageSpeed não solicitados ficam explícitos', async () => {
    const { buildDesempenhoView } = await import('../lib/desempenho-view.ts');
    const v = buildDesempenhoView({
      schemaVersion: 'desempenho-0.1.0',
      runId: '00000000-0000-4000-8000-000000000000',
      createdAt: '2026-11-17T12:00:00.000Z',
      target: { origin: 'https://exemplo.com.br', urls: ['https://exemplo.com.br/'] },
      environment: {
        tool: { name: 't', version: '0' },
        node: 'v22',
        browser: 'chromium',
        runsPerViewport: 3,
      },
      pages: [
        {
          pageId: 'p1',
          url: 'https://exemplo.com.br/',
          lab: [
            {
              viewportId: 'mobile',
              conditions: 'Celular limitado',
              runs: [{ run: 1, status: 'not-verified', reason: 'x' }],
              summary: {
                measuredRuns: 2,
                lcpMs: { min: 1000, max: 1400, median: 1200 },
                cls: { min: 0.1, max: 0.1, median: 0.1 },
                fcpMs: null,
                ttfbMs: { min: 150, max: 160, median: 155 },
                transferBytes: { min: 1, max: 1, median: 1 },
              },
              inp: { status: 'not-verified', reason: 'INP exige interação.' },
            },
          ],
          pagespeed: [{ status: 'not-requested', reason: 'x' }],
          field: { status: 'not-requested', reason: 'x' },
        },
      ],
      observations: [],
      limitations: ['l'],
    });
    const perfil = v.paginas[0]!.perfis[0]!;
    expect(perfil.lcp).toBe('1.200 ms (de 1.000 a 1.400)');
    expect(perfil.cls).toBe('0,1');
    expect(perfil.fcp).toBe('não medido');
    expect(perfil.medicoes).toBe('2 de 1 (mediana)');
    expect(v.paginas[0]!.inp).toBe('INP exige interação.');
    expect(v.paginas[0]!.pagespeed[0]).toMatch(/não solicitado/);
    expect(v.aviso).toMatch(/não alteram a cobertura/);
  });
});

describe('caminhos da linha de comando', () => {
  it('relativos partem da pasta onde o pnpm foi chamado (INIT_CWD), não de apps/report', () => {
    expect(caminhoDoUsuario('auditoria/findings.json', { INIT_CWD: '/projeto' })).toBe(
      '/projeto/auditoria/findings.json',
    );
    expect(caminhoDoUsuario('/abs/findings.json', { INIT_CWD: '/projeto' })).toBe(
      '/abs/findings.json',
    );
    expect(caminhoDoUsuario('x.json', {})).toBe(`${process.cwd()}/x.json`);
  });
});

describe('seção do diagnóstico ampliado', () => {
  it('agrupa por módulo, problemas primeiro, sem nota nem horas', async () => {
    const run = {
      schemaVersion: 'diagnostico-0.1.0',
      runId: 'r',
      createdAt: '2026-11-18T00:00:00.000Z',
      tool: { name: 't', version: '0', browser: 'c' },
      target: { origin: 'https://loja.exemplo' },
      contexto: { pais: 'outro', sinais: [], plataforma: null },
      paginas: [
        {
          pageId: 'p1',
          url: 'https://loja.exemplo/',
          finalUrl: null,
          status: 'carregada',
          motivo: null,
          tipo: 'outra',
        },
      ],
      verificacoes: [
        {
          id: 'seg-hsts',
          modulo: 'seguranca',
          titulo: 'HSTS',
          metodo: 'm',
          impacto: 'Por que importa.',
          versao: '0.1.0',
          somenteBrasil: false,
          referencias: [],
        },
      ],
      resultados: [
        {
          checkId: 'seg-hsts',
          modulo: 'seguranca',
          pageId: 'p1',
          status: 'reprovado',
          severidade: 'a-melhorar',
          confianca: 'confirmado',
          mensagem: 'Sem HSTS. <script>alert(1)</script><img src=x onerror=alert(1)>',
          evidencia: [],
          sugestao: 'Enviar HSTS.',
        },
        {
          checkId: 'seg-hsts',
          modulo: 'seguranca',
          pageId: null,
          status: 'aprovado',
          severidade: 'informativo',
          confianca: 'confirmado',
          mensagem: 'ok',
          evidencia: [],
          sugestao: null,
        },
      ],
      limitacoes: ['l'],
    } as const;
    const v = buildDiagnosticoView(run as never);
    const seg = v.modulos.find((m) => m.id === 'seguranca')!;
    expect(seg.problemas.map((p) => p.mensagem)).toEqual([
      'Sem HSTS. <script>alert(1)</script><img src=x onerror=alert(1)>',
    ]);
    expect(seg.problemas[0]?.impacto).toBe('Por que importa.');

    // Apresentação para o cliente: dados do site só como texto escapado, sem script.
    const data = JSON.parse(
      await readFile(
        new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
        'utf8',
      ),
    ) as unknown;
    const view = buildReportView(AuditRunSchema.parse(data));
    seg.problemas[0]!.titulo = 'HSTS <img src=x onerror=alert(1)><script>x</script>';
    view.diagnostico = v;
    const html = buildApresentacaoHtml(view);
    expect(html).not.toMatch(/<script|<img src=x/i);
    expect(html).toContain('&lt;img src=x onerror');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('Por que importa.');
    expect(html).not.toMatch(/nota \d|\d+\s*h(oras)?\b/i);
    for (const m of html.matchAll(/<img src="([^"]+)"/g)) expect(m[1]).toMatch(/^capturas\//);
    expect(seg.demais).toHaveLength(1);
    expect(v.contexto).toMatch(/não foram aplicados/);
    expect(Object.keys(v).sort()).toEqual([
      'aviso',
      'contexto',
      'limitacoes',
      'medidoEm',
      'modulos',
    ]);
  });
});

describe('estados dos módulos do diagnóstico ampliado', () => {
  interface Check {
    id: string;
    modulo: string;
  }
  interface Res {
    checkId: string;
    modulo: string;
    pageId: string | null;
    status: string;
    severidade: string;
    confianca: string;
    mensagem: string;
    evidencia: string[];
    sugestao: string | null;
  }
  const verif = (id: string, modulo: string) => ({
    id,
    modulo,
    titulo: `Título ${id}`,
    metodo: 'm',
    impacto: 'i',
    versao: '0.1.0',
    somenteBrasil: false,
    referencias: [],
  });
  const res = (
    checkId: string,
    modulo: string,
    status: string,
    mensagem = 'msg',
    pageId = 'p1',
  ): Res => ({
    checkId,
    modulo,
    pageId,
    status,
    severidade: status === 'reprovado' ? 'importante' : 'informativo',
    confianca: 'confirmado',
    mensagem,
    evidencia: [],
    sugestao: null,
  });
  const run = (
    verificacoes: Check[],
    resultados: Res[],
    paginas: { status: string; motivo: string | null }[] = [],
  ) =>
    ({
      schemaVersion: 'diagnostico-0.1.0',
      runId: 'r',
      createdAt: '2026-12-02T00:00:00.000Z',
      tool: { name: 't', version: '0', browser: 'c' },
      target: { origin: 'https://site.exemplo' },
      contexto: { pais: 'outro', sinais: [], plataforma: null },
      paginas: paginas.length
        ? paginas.map((p, i) => ({
            pageId: `p${i + 1}`,
            url: 'https://site.exemplo/',
            finalUrl: null,
            status: p.status,
            motivo: p.motivo,
            tipo: 'outra',
          }))
        : [
            {
              pageId: 'p1',
              url: 'https://site.exemplo/',
              finalUrl: null,
              status: 'carregada',
              motivo: null,
              tipo: 'outra',
            },
          ],
      verificacoes: verificacoes.map((v) => verif(v.id, v.modulo)),
      resultados,
      limitacoes: ['l'],
    }) as never;

  it('não lista módulo não solicitado, mesmo que o catálogo tenha outros', () => {
    const v = buildDiagnosticoView(
      run([{ id: 'seo-title', modulo: 'seo' }], [res('seo-title', 'seo', 'aprovado')]),
    );
    expect(v.modulos.map((m) => m.id)).toEqual(['seo']);
    expect(JSON.stringify(v)).not.toMatch(/Segurança|E-mail|Privacidade/);
  });

  it('solicitado sem nenhum resultado vira "não executado", com o motivo da página', () => {
    const v = buildDiagnosticoView(
      run(
        [{ id: 'seo-title', modulo: 'seo' }],
        [],
        [{ status: 'falhou', motivo: 'Página não carregada: tempo esgotado.' }],
      ),
    );
    const seo = v.modulos[0]!;
    expect(seo.estado).toBe('nao-executado');
    expect(seo.motivo).toBe('Página não carregada: tempo esgotado.');
    expect(seo.verificacoes).toMatchObject({ planejadas: 1, executadas: 0, naoExecutadas: 1 });
    expect(seo.resumo).toMatch(/não rodou/);
    expect(seo.problemas).toEqual([]);
  });

  it('só resultados "não verificado" viram "não verificado", com o motivo registrado', () => {
    const v = buildDiagnosticoView(
      run(
        [{ id: 'seo-title', modulo: 'seo' }],
        [res('seo-title', 'seo', 'nao-verificado', 'Pedido bloqueado pelo servidor (429).')],
      ),
    );
    const seo = v.modulos[0]!;
    expect(seo.estado).toBe('nao-verificado');
    expect(seo.motivo).toBe('Pedido bloqueado pelo servidor (429).');
    expect(seo.verificacoes).toMatchObject({ executadas: 0, naoVerificadas: 1 });
    expect(seo.naoVerificados).toHaveLength(1);
  });

  it('executado sem achados informa a quantidade de verificações; observação não é achado', () => {
    const v = buildDiagnosticoView(
      run(
        [
          { id: 'seo-title', modulo: 'seo' },
          { id: 'seo-canonical', modulo: 'seo' },
        ],
        [res('seo-title', 'seo', 'aprovado'), res('seo-canonical', 'seo', 'observado')],
      ),
    );
    const seo = v.modulos[0]!;
    expect(seo.estado).toBe('sem-achados');
    expect(seo.resumo).toBe('Nenhum achado em 2 de 2 verificações executadas.');
    expect(seo.problemas).toEqual([]);
    expect(seo.informacoes).toHaveLength(1);
    expect(seo.demais).toHaveLength(1);
  });

  it('com achados mostra reprovados e para revisar, e conta verificações não medidas', () => {
    const v = buildDiagnosticoView(
      run(
        [
          { id: 'seo-title', modulo: 'seo' },
          { id: 'seo-canonical', modulo: 'seo' },
        ],
        [res('seo-title', 'seo', 'reprovado'), res('seo-canonical', 'seo', 'revisar')],
      ),
    );
    expect(v.modulos[0]!.estado).toBe('com-achados');
    expect(v.modulos[0]!.problemas).toHaveLength(2);
    const misto = buildDiagnosticoView(
      run(
        [
          { id: 'seo-title', modulo: 'seo' },
          { id: 'seo-canonical', modulo: 'seo' },
        ],
        [res('seo-title', 'seo', 'reprovado')],
      ),
    );
    expect(misto.modulos[0]!.resumo).toBe(
      '1 achado em 1 de 2 verificações executadas. 1 verificação não pôde ser medida.',
    );
  });

  it('identifica uma verificação com resultado parcial entre páginas', () => {
    const v = buildDiagnosticoView(
      run(
        [{ id: 'seo-title', modulo: 'seo' }],
        [
          res('seo-title', 'seo', 'aprovado', 'Título presente.', 'p1'),
          res('seo-title', 'seo', 'nao-verificado', 'Página bloqueada.', 'p2'),
        ],
        [
          { status: 'carregada', motivo: null },
          { status: 'falhou', motivo: 'Página bloqueada.' },
        ],
      ),
    );
    expect(v.modulos[0]!.verificacoes).toMatchObject({ planejadas: 1, executadas: 1, parciais: 1 });
    expect(v.modulos[0]!.resumo).toContain('1 verificação teve resultado parcial entre páginas.');
  });
});

describe('síntese do relatório alinhada à integridade (M9.1, correções)', () => {
  /**
   * Execução de duas páginas recortada do fixture: 'p10' (com reprovações) e 'p2'. Em 'p2', o
   * cenário é uma resposta HTTP 404 ('inacessivel') ou só regras não aplicáveis, todas executadas.
   * Os achados (analysis.issues) são recortados junto, para a síntese não ver páginas removidas.
   */
  async function duasPaginas(
    segunda: 'inacessivel' | 'so-nao-aplicaveis',
  ): Promise<Parameters<typeof buildReportView>[0]> {
    const base = AuditRunSchema.parse(
      JSON.parse(
        await readFile(
          new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
          'utf8',
        ),
      ),
    );
    const pageA = base.sampledPages.find((p) => p.pageId === 'p10');
    const pageB = base.sampledPages.find((p) => p.pageId === 'p2');
    if (!pageA || !pageB) throw new Error('fixture sem p2/p10');
    const naoAplicaveis = new Set(
      base.results
        .filter((r) => r.pageId === 'p2' && r.status === 'not-applicable')
        .map((r) => r.unitId),
    );
    // 'inacessivel': p2 mantém as unidades planejadas, todas não executadas (sem resultado).
    const manter = (pageId: string, unitId: string) =>
      pageId === 'p10' ||
      (pageId === 'p2' && (segunda === 'inacessivel' || naoAplicaveis.has(unitId)));
    const units = base.executionPlan.units
      .filter((u) => manter(u.pageId, u.unitId))
      .map((u) =>
        u.pageId === 'p2' && segunda === 'inacessivel'
          ? { ...u, executed: false, notExecutedReason: 'Página respondeu com HTTP 404.' }
          : u,
      );
    // Resultados só da página 'p10' e, no cenário de não aplicáveis, os da página 'p2'.
    const results = base.results.filter(
      (r) => r.pageId === 'p10' || (segunda === 'so-nao-aplicaveis' && naoAplicaveis.has(r.unitId)),
    );
    const erro404 = pageB.loads.map((l) => ({
      ...l,
      status: 'failed' as const,
      finalUrl: null,
      httpStatus: 404,
      contentType: null,
      error: 'a página respondeu com HTTP 404',
    }));
    const issues = base.analysis.issues.filter((i) =>
      i.pages.every((id) => id === 'p10' || (id === 'p2' && segunda === 'so-nao-aplicaveis')),
    );
    const executadas = units.filter((u) => u.executed).length;
    return {
      ...base,
      sampledPages: [pageA, { ...pageB, loads: segunda === 'inacessivel' ? erro404 : pageB.loads }],
      executionPlan: { ...base.executionPlan, units },
      results,
      analysis: { ...base.analysis, issues },
      summary: {
        ...base.summary,
        units: {
          ...base.summary.units,
          planned: units.length,
          executed: executadas,
          notExecuted: units.length - executadas,
        },
      },
    } as Parameters<typeof buildReportView>[0];
  }

  it('regressão: reprovação + HTTP 404 → "em 1 de 1 página analisada", não "1 de 2"', async () => {
    const view = buildReportView(await duasPaginas('inacessivel'));
    expect(view.summary.situacao.codigo).toBe('parcial');
    expect(view.summary.execution.partial).toBe(true);
    expect(view.summary.conclusion).toMatch(/em 1 de 1 página analisada\./);
    expect(view.summary.conclusion).toMatch(/1 página da amostra não pôde ser analisada/);
    expect(view.summary.conclusion).not.toMatch(/de 2 páginas analisadas/);
    expect(view.summary.situacao.paginas.map((p) => p.rotulo)).toEqual(['auditada', 'inacessível']);
  });

  it('regressão: página só com não aplicáveis e nenhuma unidade não executada → parcial, nunca completa', async () => {
    const run = await duasPaginas('so-nao-aplicaveis');
    expect(run.summary.units.notExecuted).toBe(0);
    // Textos de motivo só saem com o saneador informado (o padrão omite o motivo).
    const view = buildReportView(run, { redigirMotivo: textoApresentado });
    expect(view.summary.situacao.codigo).toBe('parcial');
    expect(view.summary.execution.partial).toBe(true);
    expect(view.summary.execution.text).toMatch(
      /^Execução parcial: 1 página da amostra de 2 não foi auditada/,
    );
    expect(view.keyLimits[0]).toBe(view.summary.execution.text);
    expect(view.summary.situacao.paginas.map((p) => p.rotulo)).toEqual([
      'auditada',
      'não auditada',
    ]);
  });
});

describe('investigação guiada das lacunas', () => {
  type Resultado = AuditRun['results'][number];
  const carregarFixture = async (): Promise<AuditRun> =>
    AuditRunSchema.parse(
      JSON.parse(
        await readFile(
          new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url),
          'utf8',
        ),
      ),
    );
  // Troca o resultado de uma unidade e mantém o resto da execução.
  const comResultado = (run: AuditRun, unitId: string, troca: (r: Resultado) => Resultado) => ({
    ...run,
    results: run.results.map((r) => (r.unitId === unitId ? troca(r) : r)),
  });
  const ehLacuna = (r: Resultado) =>
    r.status === 'not-verified' || (r.kind === 'assertion' && r.completeness === 'partial');

  it('três situações: reprovada parcial, indício parcial e não executada, cada uma com rótulos, motivo e próximo passo', async () => {
    const original = await carregarFixture();
    let run = comResultado(
      original,
      'axe-best-practice::p6::loaded::mobile',
      (r) => ({ ...r, completeness: 'partial' }) as Resultado,
    );
    run = comResultado(
      run,
      'content-zoom::p3::loaded::mobile',
      (r) =>
        ({
          ...r,
          status: 'not-verified',
          occurrences: [],
          reason: 'Motivo sintético de verificação parcial não concluída.',
        }) as Resultado,
    );
    const view = buildReportView(run);
    const porId = (id: string) => {
      const item = view.investigacaoGuiada.itens.find((i) => i.unitId === id);
      if (!item) throw new Error(`lacuna ausente: ${id}`);
      return item;
    };

    const reprovada = porId('axe-best-practice::p6::loaded::mobile');
    expect(reprovada.status).toBe('Confirmado no teste automatizado');
    expect(reprovada.completude).toBe('Parcial');
    expect(reprovada.reason).toBe(
      original.results.find((r) => r.unitId === 'axe-best-practice::p6::loaded::mobile')!.reason,
    );

    const indicio = porId('content-zoom::p2::loaded::mobile');
    expect(indicio.status).toBe('Indício: precisa de revisão humana');
    expect(indicio.completude).toBe('Parcial');
    expect(indicio.proximoPasso).toMatch(/^Verificação humana, começando por: /);

    const naoVerificada = porId('content-zoom::p3::loaded::mobile');
    expect(naoVerificada.status).toBe('Não verificado');
    expect(naoVerificada.completude).toBe('Parcial');
    expect(naoVerificada.reason).toBe('Motivo sintético de verificação parcial não concluída.');

    const naoExecutada = porId('axe-wcag::p5::menu-open::mobile');
    expect(naoExecutada.status).toBe('Não verificado');
    expect(naoExecutada.completude).toBe('Não executada');
    expect(naoExecutada.proximoPasso).toMatch(
      /^Verificar manualmente em ambiente seguro, sem preencher nem enviar dados reais; ou manter registrado como não verificado\.$/,
    );
    expect(naoExecutada.pageUrl.href).toBe('http://127.0.0.1:4173/m1/estado-quebrado.html');
  });

  it('unidade parcial e não verificada aparece uma vez e entra uma vez no total', async () => {
    const original = await carregarFixture();
    const run = comResultado(
      original,
      'content-zoom::p3::loaded::mobile',
      (r) => ({ ...r, status: 'not-verified', occurrences: [] }) as Resultado,
    );
    const view = buildReportView(run);
    expect(
      view.investigacaoGuiada.itens.filter((i) => i.unitId === 'content-zoom::p3::loaded::mobile'),
    ).toHaveLength(1);
    expect(view.investigacaoGuiada.total).toBe(run.results.filter(ehLacuna).length);
    expect(view.investigacaoGuiada.total).toBe(view.investigacaoGuiada.itens.length);
  });

  it('contagens e cobertura não mudam com a lista: vêm da execução, não da investigação', async () => {
    const run = await carregarFixture();
    const view = buildReportView(run);
    const c = run.coverage.conclusiveAutomatable;
    expect(view.coverage.numerator).toBe(c.numerator);
    expect(view.coverage.denominator).toBe(c.denominator);
    expect(view.coverage.notVerified).toBe(c.notVerifiedUnits);
    expect(view.coverage.needsReview).toBe(c.needsReviewUnits);
    expect(view.notVerified.total).toBe(
      run.results.filter((r) => r.status === 'not-verified').length,
    );
    // Sem regras informativas não verificadas no fixture, os "Não verificado" da lista são o total.
    expect(view.investigacaoGuiada.itens.filter((i) => i.status === 'Não verificado')).toHaveLength(
      view.notVerified.total,
    );
    expect(view.investigacaoGuiada.total).toBe(run.results.filter(ehLacuna).length);
    expect(view.investigacaoGuiada.itens.filter((i) => i.completude === 'Parcial')).toHaveLength(
      run.results.filter((r) => r.kind === 'assertion' && r.completeness === 'partial').length,
    );
  });

  it('execução sem lacunas: lista vazia e nenhuma contagem alterada', async () => {
    const original = await carregarFixture();
    const semLacunas = { ...original, results: original.results.filter((r) => !ehLacuna(r)) };
    const view = buildReportView(semLacunas);
    expect(view.investigacaoGuiada).toEqual({ total: 0, itens: [] });
    expect(view.notVerified.total).toBe(0);
    expect(view.coverage.notVerified).toBe(
      original.coverage.conclusiveAutomatable.notVerifiedUnits,
    );
    expect(view.coverage.numerator).toBe(original.coverage.conclusiveAutomatable.numerator);
  });

  it('ordenação determinística: regra, página, estado e viewport', async () => {
    const original = await carregarFixture();
    const view = buildReportView(original);
    const chaves = view.investigacaoGuiada.itens.map((i) => i.unitId);
    const esperadas = original.results
      .filter(ehLacuna)
      .map((r) => ({
        id: r.unitId,
        checkId: r.checkId,
        pageId: r.pageId,
        stateId: r.stateId,
        viewportId: r.viewportId,
      }))
      .sort(
        (a, b) =>
          a.checkId.localeCompare(b.checkId) ||
          Number(a.pageId.slice(1)) - Number(b.pageId.slice(1)) ||
          a.stateId.localeCompare(b.stateId) ||
          a.viewportId.localeCompare(b.viewportId),
      )
      .map((r) => r.id);
    expect(chaves).toEqual(esperadas);
    expect(buildReportView(original).investigacaoGuiada).toEqual(view.investigacaoGuiada);
  });

  it('motivo registrado vai inteiro, sem o corte de 160 caracteres das contagens por motivo', async () => {
    const original = await carregarFixture();
    const longo = `Motivo longo: ${'x'.repeat(400)}`;
    const run = comResultado(
      original,
      'axe-wcag::p5::menu-open::mobile',
      (r) => ({ ...r, reason: longo }) as Resultado,
    );
    const item = buildReportView(run).investigacaoGuiada.itens.find(
      (i) => i.unitId === 'axe-wcag::p5::menu-open::mobile',
    );
    expect(item?.reason).toBe(longo);
  });

  it('regra sem item de revisão humana: registra a verificação antes de qualquer conclusão', async () => {
    const original = await carregarFixture();
    const run = {
      ...original,
      checks: original.checks.map((c) =>
        c.id === 'content-zoom' ? { ...c, manualReview: [] } : c,
      ),
    };
    const item = buildReportView(run).investigacaoGuiada.itens.find(
      (i) => i.unitId === 'content-zoom::p2::loaded::mobile',
    );
    expect(item?.proximoPasso).toBe('Registrar verificação humana antes de qualquer conclusão.');
  });

  it('regra de movimento de conteúdo: pergunta o que a regra não distingue e trata interação à parte', async () => {
    const original = await carregarFixture();
    const run = comResultado(
      original,
      'content-zoom::p2::loaded::mobile',
      (r) => ({ ...r, checkId: 'dynamic-moving-content' }) as Resultado,
    );
    const item = buildReportView(run).investigacaoGuiada.itens.find(
      (i) => i.unitId === 'content-zoom::p2::loaded::mobile',
    );
    // A regra observa sem interação: o próximo passo parte disso, sem pedir interação como base.
    expect(item?.proximoPasso).toMatch(/^Confirmar sem interagir: /);
    expect(item?.proximoPasso).toContain('começa sozinho ao carregar a página');
    expect(item?.proximoPasso).toContain('dura mais de 5 s');
    expect(item?.proximoPasso).toContain('aparece junto de outro conteúdo');
    expect(item?.proximoPasso).toContain('controle de pausa');
    // Interação só para ver o que ela dispara; movimento que depende dela é outra condição.
    expect(item?.proximoPasso).toContain('Rolagem ou clique só para ver o que disparam');
    expect(item?.proximoPasso).toContain('é outra condição e deve ser registrado à parte');
    expect(item?.proximoPasso).not.toMatch(/após rolagem e interação/);
  });

  it('motivo publicado: sem dado sensível (URL com query, CPF, e-mail), com regra, página, estado e viewport', async () => {
    const original = await carregarFixture();
    const bruto =
      'Falha ao abrir https://site.exemplo.test/contato?token=abc123 com CPF 123.456.789-09 e contato ana.silva@exemplo.test';
    const run = comResultado(
      original,
      'content-zoom::p3::loaded::mobile',
      (r) => ({ ...r, status: 'not-verified', occurrences: [], reason: bruto }) as Resultado,
    );
    const view = buildReportView(run, { redigirMotivo: textoApresentado });
    const item = view.investigacaoGuiada.itens.find(
      (i) => i.unitId === 'content-zoom::p3::loaded::mobile',
    );
    if (!item) throw new Error('lacuna ausente');
    // O findings.json (reason) fica como está; só o texto publicado é saneado.
    expect(item.reason).toBe(bruto);
    expect(item.motivoPublico).not.toMatch(/abc123|123\.456\.789-09|ana\.silva@/);
    expect(item.motivoPublico).toContain('Falha ao abrir');
    expect(item.motivoPublico).toContain('/contato');
    // A ligação com a evidência continua: regra, página, estado e viewport.
    expect(item.checkId).toBe('content-zoom');
    expect(item.pageUrl.href).toBe(
      run.sampledPages.find((p) => p.pageId === 'p3')?.requestedUrl ?? null,
    );
    expect(item.state).toBeTruthy();
    expect(item.viewport).toMatch(/^Celular/);
    // A mesma redação vale para a tabela de não verificadas.
    const motivos = view.notVerified.reasons.map((r) => r.reason).join('\n');
    expect(motivos).not.toMatch(/abc123|123\.456\.789-09|ana\.silva@/);
    expect(motivos).toContain('Falha ao abrir');
  });

  it('sem saneador informado, o texto publicado omite o motivo: nunca o bruto', async () => {
    const original = await carregarFixture();
    const bruto = 'Falha ao abrir https://site.exemplo.test/contato?token=abc123';
    const run = comResultado(
      original,
      'content-zoom::p3::loaded::mobile',
      (r) => ({ ...r, status: 'not-verified', occurrences: [], reason: bruto }) as Resultado,
    );
    const view = buildReportView(run);
    const item = view.investigacaoGuiada.itens.find(
      (i) => i.unitId === 'content-zoom::p3::loaded::mobile',
    );
    expect(item?.motivoPublico).toBe('[motivo omitido: saneamento não informado]');
    expect(item?.reason).toBe(bruto);
    expect(view.notVerified.reasons.map((r) => r.reason).join('\n')).not.toContain('abc123');
  });

  it('motivos da integridade e erros de carregamento saem saneados no resumo e nas páginas', async () => {
    const original = await carregarFixture();
    const bruto =
      'Falha ao abrir https://site.exemplo.test/contato?token=abc123 com CPF 123.456.789-09';
    // Um motivo de verificação não concluída entra na situação da página (texto da integridade).
    const run = comResultado(
      original,
      'axe-wcag::p5::menu-open::mobile',
      (r) => ({ ...r, reason: bruto }) as Resultado,
    );
    const saneada = buildReportView(run, { redigirMotivo: textoApresentado });
    const texto = JSON.stringify([saneada.summary, saneada.site, saneada.keyLimits]);
    expect(texto).not.toMatch(/abc123|123\.456\.789-09/);
    expect(texto).toContain('Falha ao abrir');
    // Erro de carregamento do navegador (texto com URL e token) também é saneado.
    const comErro: AuditRun = {
      ...run,
      sampledPages: run.sampledPages.map((p) =>
        p.pageId === 'p5'
          ? { ...p, loads: p.loads.map((l) => ({ ...l, status: 'error', error: bruto })) }
          : p,
      ),
    } as AuditRun;
    const carga = buildReportView(comErro, { redigirMotivo: textoApresentado }).site.pages.find(
      (p) => p.pageId === 'p5',
    );
    expect(JSON.stringify(carga?.loads)).toContain('não carregada: Falha ao abrir');
    expect(JSON.stringify(carga?.loads)).not.toContain('abc123');
    // Sem saneador, nenhum motivo bruto aparece no resumo nem nas páginas.
    const padrao = buildReportView(run);
    expect(JSON.stringify([padrao.summary, padrao.site])).not.toContain('abc123');
    expect(
      JSON.stringify(buildReportView(comErro).site.pages.find((p) => p.pageId === 'p5')),
    ).not.toContain('abc123');
  });
});
