import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { CheckMetaSchema, parseAuditRun, runAudit, type AuditRun } from '@validador/core';
import {
  NBR_EDUCACAO,
  pdfTarget,
  createEducacaoChecks,
  EMAG_31,
  readPdfSignals,
  renderEmagMarkdown,
} from '@validador/packs';
import { renderCatalogMarkdown } from '@validador/core';
import { productionChecks } from '@validador/checks';

const pdf = (name: string) =>
  readFileSync(new URL(`../../../fixtures/site/pages/m6/${name}`, import.meta.url));

describe('leitura estrutural de PDF (sem texto do documento)', () => {
  it('distingue marcado, sem marcação, digitalizado e arquivo inválido', () => {
    expect(readPdfSignals(pdf('edital-marcado.pdf'))).toMatchObject({
      valid: true,
      tagged: true,
      structTree: true,
      lang: 'pt-BR',
      hasTitle: true,
      hasFonts: true,
    });
    expect(readPdfSignals(pdf('edital-sem-marcacao.pdf'))).toMatchObject({
      tagged: false,
      structTree: false,
      hasFonts: true,
    });
    expect(readPdfSignals(pdf('edital-digitalizado.pdf'))).toMatchObject({
      hasFonts: false,
      hasImages: true,
    });
    expect(readPdfSignals(Buffer.from('<html>não é pdf</html>')).valid).toBe(false);
  });
});

describe('eMAG 3.1 e metadados', () => {
  it('45 recomendações com cobertura classificada; pacote reduz as ausentes sem criar "real"', () => {
    expect(EMAG_31).toHaveLength(45);
    const count = (pick: (r: (typeof EMAG_31)[number]) => string) => {
      const c: Record<string, number> = {};
      for (const r of EMAG_31) c[pick(r)] = (c[pick(r)] ?? 0) + 1;
      return c;
    };
    // Revisão técnica (D5): nenhuma recomendação é "real" pelos métodos atuais.
    expect(count((r) => r.cobertura)).toEqual({ parcial: 22, ausente: 12, manual: 11 });
    for (const n of ['1.5', '3.1', '4.1', '6.1', '6.2']) {
      const r = EMAG_31.find((x) => x.n === n)!;
      expect(r.cobertura, n).toBe('parcial');
      expect(r.nota, n).toMatch(/^revisão técnica: /);
    }
    // Consistência: "real" exige regra conclusiva listada; "ausente" não lista regra; toda regra
    // própria citada (prefixo de família) existe no catálogo de produção ou no pacote.
    const ids = new Set([...productionChecks, ...createEducacaoChecks()].map((c) => c.meta.id));
    const familia =
      /\b(?:content|keyboard|form|layout|dynamic|media|pointer|brasil|edu)-[a-z0-9-]+/g;
    for (const r of EMAG_31) {
      const base = r.pacote?.cobertura ?? r.cobertura;
      if (base === 'real') expect(r.regras, r.n).toMatch(/\(C\)|axe /);
      if (r.cobertura === 'ausente') expect(r.regras, r.n).toBe('—');
      for (const id of `${r.regras} ${r.pacote?.regras ?? ''}`.match(familia) ?? [])
        expect(ids.has(id), `${r.n}: ${id}`).toBe(true);
    }
    expect(count((r) => r.pacote?.cobertura ?? r.cobertura)).toEqual({
      parcial: 23,
      ausente: 8,
      manual: 14,
    });
    expect(EMAG_31.find((r) => r.n === '3.8')).toMatchObject({ wcag20: [], cobertura: 'ausente' });
  });

  it('regras válidas no contrato, com referência eMAG ou contexto legal; sem campo novo', () => {
    const checks = createEducacaoChecks();
    expect(checks.map((c) => c.meta.id)).toEqual([
      'edu-documento-pdf',
      'edu-inscricao-entrada',
      'edu-inscricao-formulario',
      'edu-video-incorporado',
      'edu-informacao-acessibilidade',
      'edu-tabela-cabecalhos',
    ]);
    for (const c of checks) {
      expect(() => CheckMetaSchema.parse(c.meta), c.meta.id).not.toThrow();
      expect(
        c.meta.references.some((r) => /eMAG 3\.1|LBI/.test(r.title)),
        c.meta.id,
      ).toBe(true);
      expect(c.meta.nbr).toEqual(NBR_EDUCACAO[c.meta.id] ?? []);
    }
    const lbi = checks.find((c) => c.meta.id === 'edu-informacao-acessibilidade')!;
    expect(lbi.meta.kind).toBe('informational');
  });
});

describe('documentos gerados', () => {
  const doc = (name: string) =>
    readFileSync(new URL(`../../../docs/${name}`, import.meta.url), 'utf8');
  it('docs/mapeamento-emag.md e docs/catalogo-educacao.md estão atualizados (pnpm docs:gerar)', () => {
    expect(doc('mapeamento-emag.md')).toBe(renderEmagMarkdown());
    expect(doc('catalogo-educacao.md')).toBe(
      renderCatalogMarkdown(createEducacaoChecks().map((c) => c.meta)),
    );
  });
});

describe('pacote educacional nas fixtures', () => {
  let server: FixtureServer;
  let padrao: AuditRun;
  let autorizado: AuditRun;
  let pdfRequestsAntes: number;
  const files = [
    'simples',
    'documentos',
    'inscricao',
    'inscricao-formulario',
    'inscricao-formulario-ok',
    'contato',
    'videos',
    'tabelas',
    'tabelas-ok',
    'tabelas-ambigua',
  ];
  const status = (run: AuditRun, id: string, file: string, viewport = 'desktop') => {
    const p = run.sampledPages.find((s) => s.requestedUrl.endsWith(`/m6/${file}.html`));
    return run.results.find(
      (r) => r.checkId === id && r.pageId === p?.pageId && r.viewportId === viewport,
    );
  };

  beforeAll(async () => {
    server = await startFixtureServer();
    padrao = await runAudit({
      urls: files.map((f) => `${server.url}m6/${f}.html`),
      checks: createEducacaoChecks(),
    });
    pdfRequestsAntes = server.requests.filter((r) => r.path.endsWith('.pdf')).length;
    autorizado = await runAudit({
      urls: ['documentos', 'inscricao'].map((f) => `${server.url}m6/${f}.html`),
      checks: createEducacaoChecks({ inspecionarPdf: true, instituicaoFederal: true }),
    });
  }, 240_000);
  afterAll(async () => {
    await server.close();
  });

  it('execuções válidas e sem erro de regra', () => {
    for (const run of [padrao, autorizado]) {
      expect(() => parseAuditRun(run)).not.toThrow();
      expect(run.results.filter((r) => r.reason.includes('Erro ao executar'))).toEqual([]);
    }
  });

  const cases: [string, string, string, string?][] = [
    ['edu-documento-pdf', 'documentos', 'not-verified'],
    ['edu-documento-pdf', 'simples', 'not-applicable'],
    ['edu-inscricao-entrada', 'inscricao', 'observed'],
    ['edu-inscricao-entrada', 'simples', 'not-observed'],
    ['edu-inscricao-formulario', 'inscricao-formulario', 'needs-review'],
    ['edu-inscricao-formulario', 'inscricao-formulario-ok', 'not-verified'],
    ['edu-inscricao-formulario', 'contato', 'not-applicable'],
    ['edu-video-incorporado', 'videos', 'needs-review'],
    ['edu-video-incorporado', 'simples', 'not-verified'],
    ['edu-informacao-acessibilidade', 'inscricao', 'observed'],
    ['edu-informacao-acessibilidade', 'simples', 'not-observed'],
    ['edu-tabela-cabecalhos', 'tabelas', 'failed'],
    ['edu-tabela-cabecalhos', 'tabelas-ok', 'passed'],
    ['edu-tabela-cabecalhos', 'tabelas-ambigua', 'needs-review'],
    ['edu-tabela-cabecalhos', 'simples', 'not-applicable'],
    ['edu-tabela-cabecalhos', 'tabelas', 'failed', 'mobile'],
  ];
  for (const [id, file, expected, viewport] of cases) {
    it(`${id} em ${file}${viewport ? ` (${viewport})` : ''}: ${expected}`, () => {
      const r = status(padrao, id, file, viewport);
      expect(r?.status, r?.reason).toBe(expected);
    });
  }

  it('sem autorização nenhum PDF é baixado; com autorização, só os da mesma origem, sem texto', () => {
    expect(pdfRequestsAntes).toBe(0);
    expect(status(padrao, 'edu-documento-pdf', 'documentos')?.reason).toMatch(
      /não autorizada.*nenhum arquivo foi baixado/,
    );
    const r = status(autorizado, 'edu-documento-pdf', 'documentos')!;
    expect(r.status).toBe('needs-review');
    const causes = Object.fromEntries(
      r.occurrences.map((o) => [
        String(o.evidence.measurement?.value).includes('marcado sim') ? 'marcado' : o.cause,
        o.cause,
      ]),
    );
    expect(Object.values(causes).sort()).toEqual(
      ['pdf-sem-marcacao', 'pdf-sem-texto', 'pdf-sinais-presentes'].sort(),
    );
    expect(r.reason).toMatch(/1 PDF\(s\) de outra origem não baixado/);
    expect(r.reason).toMatch(/nao-existe\.pdf: HTTP 404/);
    // Nenhum texto do documento ("Documento sintético…") entra nas evidências.
    expect(JSON.stringify(r)).not.toMatch(/Documento sintético/);
    expect(server.requests.some((q) => q.path.includes('documentos.exemplo.org'))).toBe(false);
  });

  it('entradas de inscrição classificadas; destinos com login ou de outra origem não auditados', () => {
    const r = status(padrao, 'edu-inscricao-entrada', 'inscricao')!;
    const msgs = r.occurrences.map((o) => o.message).join(' | ');
    expect(msgs).toMatch(/Inscreva-se no vestibular.*mesma origem/);
    expect(msgs).toMatch(/Matrícula online.*outra origem \(sistema\.exemplo\.org\)/);
    expect(msgs).toMatch(/inscrição \(login\).*indício de login/);
  });

  it('formulário: grupo sem legenda e CPF sem instrução; sem envio', () => {
    const r = status(padrao, 'edu-inscricao-formulario', 'inscricao-formulario')!;
    expect(r.occurrences.map((o) => o.cause).sort()).toEqual([
      'formato-sem-instrucao',
      'grupo-sem-legenda',
    ]);
    expect(server.requests.some((q) => q.method !== 'GET' && q.method !== 'HEAD')).toBe(false);
  });

  it('vídeo: player por data-src sem carregar; transcrição próxima identificada', () => {
    const r = status(padrao, 'edu-video-incorporado', 'videos')!;
    expect(r.occurrences.map((o) => o.cause).sort()).toEqual([
      'video-com-sinal-de-alternativa',
      'video-sem-sinal-de-alternativa',
    ]);
  });

  it('vídeo por fachada (carregado por clique): detectado sem clicar; link de canal não conta', async () => {
    const run = await runAudit({
      urls: [`${server.url}m6/videos-fachada.html`],
      checks: createEducacaoChecks().filter((c) => c.meta.id === 'edu-video-incorporado'),
    });
    const r = status(run, 'edu-video-incorporado', 'videos-fachada')!;
    expect(r.status).toBe('needs-review');
    expect(r.occurrences).toHaveLength(2);
    expect(r.occurrences.map((o) => o.evidence.measurement?.value).sort()).toEqual(
      ['youtube.com (fachada)', 'www.youtube.com (fachada)'].sort(),
    );
    expect(r.occurrences.map((o) => o.cause).sort()).toEqual([
      'video-com-sinal-de-alternativa',
      'video-sem-sinal-de-alternativa',
    ]);
    // Nenhum pedido ao player: o teste roda sem rede externa e nada foi clicado.
    expect(server.requests.some((q) => /youtube/.test(q.path))).toBe(false);
  });

  it('PDF em http do mesmo host numa página https: lido pelo endereço https; nunca o inverso', () => {
    expect(pdfTarget('http://site.exemplo/a.pdf#p2', 'https://site.exemplo')).toEqual({
      url: 'https://site.exemplo/a.pdf',
      upgraded: true,
    });
    expect(pdfTarget('https://site.exemplo/a.pdf', 'https://site.exemplo')).toEqual({
      url: 'https://site.exemplo/a.pdf',
      upgraded: false,
    });
    // Outro host, porta explícita, credenciais ou rebaixamento https→http: fora.
    expect(pdfTarget('http://www.site.exemplo/a.pdf', 'https://site.exemplo')).toBeNull();
    expect(pdfTarget('http://site.exemplo:8080/a.pdf', 'https://site.exemplo')).toBeNull();
    expect(pdfTarget('http://u:p@site.exemplo/a.pdf', 'https://site.exemplo')).toBeNull();
    expect(pdfTarget('https://site.exemplo/a.pdf', 'http://site.exemplo')).toBeNull();
    expect(pdfTarget('ftp://site.exemplo/a.pdf', 'https://site.exemplo')).toBeNull();
  });

  it('informação de acessibilidade: padrão federal só quando informado; LBI só como contexto', () => {
    const padraoR = status(padrao, 'edu-informacao-acessibilidade', 'inscricao')!;
    expect(padraoR.reason).toMatch(/Padrão federal do eMAG não avaliado/);
    expect(padraoR.reason).toMatch(/não comprova cumprimento da LBI/);
    expect(padraoR.occurrences.map((o) => o.cause)).not.toContain('sinal-barra');
    const fed = status(autorizado, 'edu-informacao-acessibilidade', 'inscricao')!;
    expect(fed.occurrences.map((o) => o.message).join(' ')).toMatch(/barra do governo federal/);
    expect(fed.occurrences.map((o) => o.message).join(' ')).toMatch(/atalhos de teclado/);
  });

  it('tabelas: reprovação com CSP estrita na página (regras sem eval)', () => {
    const r = status(padrao, 'edu-tabela-cabecalhos', 'tabelas')!;
    expect(r.occurrences[0]).toMatchObject({ cause: 'tabela-sem-cabecalho' });
    expect(r.reason).toMatch(/1 de 1 tabela\(s\) sem título/);
  });
});
