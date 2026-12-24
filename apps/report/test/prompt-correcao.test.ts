import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { axeRuleCriteria } from '@validador/checks';
import {
  computeAnalysis,
  computeSummary,
  groupFindings,
  parseFindingsJson,
  type AuditRun,
  type Occurrence,
  type UnitResult,
} from '@validador/core';
import {
  CAUSAS_CONFIRMADAS_EM_PARCIAL,
  cercaPara,
  classificarOcorrencia,
  escolherExemplos,
  higienizarSeletor,
  higienizarTexto,
  higienizarTrechoHtml,
  higienizarUrl,
  montarPrompt,
  prepararPacote,
  ROTULO_BOA_PRATICA,
  ROTULO_FALHA,
  type Entrada,
  type Registro,
} from '../lib/prompt-correcao.ts';
import { buildReportView } from '../lib/view-model.ts';
import { textoApresentado } from '../lib/comparacao/html.ts';

/**
 * Dados locais controlados: o findings de exemplo do site de teste, já validado pelo contrato.
 * Mutações trabalham em cópias e recalculam `analysis` com computeAnalysis, como o contrato
 * exige. A montagem não valida o run, e os testes de mutação não dependem disso.
 */
const FIXTURE = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url);
const CHECKS = new URL('../../../packages/checks/src/', import.meta.url);

const IDS = {
  falhaWcag: 'i-94007743f7e9', // content-image-alternative: failed, unidades desktop e mobile completas
  falhaAxe: 'i-32070601b31d', // axe image-alt, agregador axe-wcag
  boaPratica: 'i-5aa7ac5c2f95', // axe region, best-practice
  revisaoMidia: 'i-81955e0fcc78', // needs-review
  axeIncomplete: 'i-a3962c64abf2', // axe video-caption:incomplete
};
const OCC_DESKTOP = 'content-image-alternative::p7::loaded::desktop#1';
const OCC_MOBILE = 'content-image-alternative::p7::loaded::mobile#1';
const UNIT_DESKTOP = 'content-image-alternative::p7::loaded::desktop';
const UNIT_MOBILE = 'content-image-alternative::p7::loaded::mobile';

function carregar(): AuditRun {
  return parseFindingsJson(readFileSync(FIXTURE, 'utf8'));
}

function recalcular(run: AuditRun): AuditRun {
  return { ...run, analysis: computeAnalysis(run.results, run.checks) };
}

function unidadeDe(run: AuditRun, unitId: string): UnitResult {
  const u = run.results.find((x) => x.unitId === unitId);
  if (!u) throw new Error(`unidade ausente na cópia de teste: ${unitId}`);
  return u;
}

function ocorrenciaDe(run: AuditRun, id: string): Occurrence {
  for (const u of run.results) {
    const o = u.occurrences.find((x) => x.occurrenceId === id);
    if (o) return o;
  }
  throw new Error(`ocorrência ausente na cópia de teste: ${id}`);
}

/** Primeiro bloco JSON rotulado de um texto, já parseado. */
function extrairJson(texto: string): Record<string, unknown> {
  const m = texto.match(/^(`{3,})json\n([\s\S]*?)\n\1$/m);
  if (!m?.[2]) throw new Error('bloco JSON não encontrado');
  return JSON.parse(m[2]) as Record<string, unknown>;
}

function exemplosDe(texto: string): Record<string, unknown>[] {
  return extrairJson(texto).exemplos as Record<string, unknown>[];
}

function blocoDe(run: AuditRun, issueId: string) {
  const bloco = prepararPacote(run).blocos.find((b) => b.issueId === issueId);
  if (!bloco) throw new Error(`bloco ausente: ${issueId}`);
  return bloco;
}

describe('classificação de ocorrências', () => {
  const unidade = (over: Partial<UnitResult>) =>
    ({
      kind: 'assertion',
      unitId: 'x::p1::loaded::desktop',
      checkId: 'content-image-alternative',
      pageId: 'p1',
      stateId: 'loaded',
      viewportId: 'desktop',
      status: 'failed',
      completeness: 'complete',
      occurrences: [],
      ...over,
    }) as UnitResult;
  const oc = (cause: string) => ({ occurrenceId: 'o', cause }) as Occurrence;

  it('unidade failed completa: todas as ocorrências são confirmadas', () => {
    expect(classificarOcorrencia(unidade({}), oc('image-missing-name'))).toBe('confirmada');
  });

  it('unidade failed parcial: só a causa verificada como falha é confirmada', () => {
    const parcial = unidade({ completeness: 'partial' });
    expect(classificarOcorrencia(parcial, oc('image-missing-name'))).toBe('confirmada');
    expect(classificarOcorrencia(parcial, oc('image-generic-name'))).toBe('nao-confirmada');
    expect(classificarOcorrencia(parcial, oc('image-decorative-in-context'))).toBe(
      'nao-confirmada',
    );
  });

  it('violação do axe em unidade parcial é confirmada; :incomplete é indício', () => {
    const parcial = unidade({ checkId: 'axe-wcag', completeness: 'partial' });
    expect(classificarOcorrencia(parcial, oc('axe:image-alt'))).toBe('confirmada');
    expect(classificarOcorrencia(parcial, oc('axe:video-caption:incomplete'))).toBe(
      'nao-confirmada',
    );
  });

  it('needs-review é indício; passed não entra', () => {
    expect(
      classificarOcorrencia(unidade({ status: 'needs-review' }), oc('image-generic-name')),
    ).toBe('nao-confirmada');
    expect(classificarOcorrencia(unidade({ status: 'passed' }), oc('x'))).toBeNull();
  });

  it('cada causa da allowlist aparece no código da regra correspondente', () => {
    const fontes: Record<string, string> = {
      'content-image-alternative': 'content/image-alternative.ts',
      'form-accessible-name': 'form/accessible-name.ts',
      'keyboard-focus-visible': 'keyboard/focus-visible.ts',
      'keyboard-focus-not-obscured': 'keyboard/focus-not-obscured.ts',
    };
    // Causas dinâmicas: o gabarito vem do verdict/kind que gera a falha (conferido à mão).
    const dinamicas: Record<string, string[]> = {
      'keyboard-focus-visible': ['`focus-visible-${verdict}`', "verdict === 'none'"],
      'keyboard-focus-not-obscured': [
        '`focus-obscured-${m.kind}`',
        "m.kind === 'contained-opaque'",
      ],
    };
    for (const [checkId, causas] of Object.entries(CAUSAS_CONFIRMADAS_EM_PARCIAL)) {
      const arquivo = fontes[checkId];
      if (!arquivo) throw new Error(`sem fonte mapeada para ${checkId}`);
      const codigo = readFileSync(new URL(arquivo, CHECKS), 'utf8');
      for (const causa of causas) {
        const literal = codigo.includes(`'${causa}'`);
        const dinamica = (dinamicas[checkId] ?? []).every((t) => codigo.includes(t));
        expect(literal || dinamica, `${checkId}: ${causa}`).toBe(true);
      }
    }
  });

  it('no findings de exemplo, todo achado reprovado tem ao menos uma ocorrência confirmada', () => {
    const run = carregar();
    const pacote = prepararPacote(run);
    const reprovados = run.analysis.issues.filter((i) => i.sourceStatus === 'failed');
    expect(pacote.blocos.map((b) => b.issueId).sort()).toEqual(
      reprovados.map((i) => i.issueId).sort(),
    );
    expect(pacote.naoIncluidos).toEqual([]);
  });
});

describe('falha, boa prática e revisão', () => {
  it('falha WCAG usa o rótulo de verificação automatizada e o critério da regra', () => {
    const bloco = blocoDe(carregar(), IDS.falhaWcag);
    expect(bloco.boaPratica).toBe(false);
    expect(bloco.texto).toContain(ROTULO_FALHA);
    expect(bloco.texto).not.toContain('Falha em critério WCAG');
    expect(bloco.texto).toContain('1.1.1 (A)');
  });

  it('boa prática reprovada aparece como não sendo requisito WCAG', () => {
    const bloco = blocoDe(carregar(), IDS.boaPratica);
    expect(bloco.boaPratica).toBe(true);
    expect(bloco.texto).toContain(ROTULO_BOA_PRATICA);
    expect(bloco.texto).not.toContain(ROTULO_FALHA);
    expect(bloco.texto).toContain('nenhum critério atribuível a esta sub-regra');
  });

  it('indícios (needs-review) ficam fora do pacote e não são montados', () => {
    const pacote = prepararPacote(carregar());
    const ids = pacote.blocos.map((b) => b.issueId);
    expect(ids).not.toContain(IDS.revisaoMidia);
    expect(ids).not.toContain(IDS.axeIncomplete);
    expect(montarPrompt(pacote, [IDS.revisaoMidia])).toEqual({
      ok: false,
      motivo: 'nenhum-achado-valido',
      ignorados: [IDS.revisaoMidia],
    });
  });

  it('ordem do pacote segue o relatório: falhas WCAG antes de boas práticas', () => {
    const ids = prepararPacote(carregar()).blocos.map((b) => b.issueId);
    expect(ids.indexOf(IDS.falhaWcag)).toBeLessThan(ids.indexOf(IDS.boaPratica));
  });

  it('sub-regra do axe usa ruleRef e só os critérios dela, sem os do agregador', () => {
    const bloco = blocoDe(carregar(), IDS.falhaAxe);
    const criterios = axeRuleCriteria('image-alt').map((c) => c.criterion);
    expect(criterios).toContain('1.1.1');
    expect(criterios).not.toContain('2.5.8');
    expect(bloco.texto).toContain('### Imagens sem descrição adequada (regra image-alt)');
    expect(bloco.texto).toContain('1.1.1 (A)');
    expect(bloco.texto).not.toContain('2.5.8');
    expect(bloco.texto).toContain('a descrição do agregador');
  });
});

describe('unidade partial com falhas e indícios simultâneos', () => {
  it('desktop parcial com falha e indício; mobile completa: só as falhas entram', () => {
    let run = carregar();
    const desktop = unidadeDe(run, UNIT_DESKTOP);
    if (desktop.kind !== 'assertion') throw new Error('unidade inesperada');
    desktop.completeness = 'partial';
    const indicio = structuredClone(ocorrenciaDe(run, OCC_DESKTOP));
    indicio.occurrenceId = 'content-image-alternative::p7::loaded::desktop#2';
    indicio.cause = 'image-generic-name';
    indicio.message = 'Imagem: nome genérico.';
    indicio.evidence = {
      ...indicio.evidence,
      selector: 'html > body > main > img:nth-of-type(9)',
      htmlSnippet: '<img alt="imagem" src="/midia/indicio.png">',
    };
    delete indicio.evidence.suggestion;
    desktop.occurrences.push(indicio);
    run = recalcular(run);

    // Causa diferente = achado diferente em computeAnalysis: o indício não entra no achado de
    // falha e vira um achado de fora do texto, porque não tem nenhuma ocorrência confirmada.
    const bloco = blocoDe(run, IDS.falhaWcag);
    expect(bloco.registradas).toBe(2); // desktop#1 e mobile#1
    expect(bloco.naoConfirmadas).toBe(0);
    expect(bloco.texto).not.toContain('nth-of-type(9)');
    expect(bloco.texto).not.toContain('indicio.png');
    const indicioIssue = run.analysis.issues.find((i) => i.cause === 'image-generic-name');
    expect(indicioIssue?.sourceStatus).toBe('failed');
    const pacote = prepararPacote(run);
    expect(pacote.blocos.map((b) => b.issueId)).not.toContain(indicioIssue?.issueId);
    expect(pacote.naoIncluidos.map((n) => n.issueId)).toContain(indicioIssue?.issueId);
  });

  it('mesma causa em unidade parcial (não confirmada) e em unidade completa: só a completa entra', () => {
    let run = carregar();
    const desktop = unidadeDe(run, UNIT_DESKTOP);
    const mobile = unidadeDe(run, UNIT_MOBILE);
    if (desktop.kind !== 'assertion' || mobile.kind !== 'assertion') {
      throw new Error('unidades inesperadas');
    }
    // Na unidade parcial, a causa não está na allowlist: é indício misturado à falha.
    desktop.completeness = 'partial';
    for (const o of desktop.occurrences) o.cause = 'image-generic-name';
    for (const o of mobile.occurrences) o.cause = 'image-generic-name';
    run = recalcular(run);
    const issue = run.analysis.issues.find(
      (i) => i.checkId === 'content-image-alternative' && i.cause === 'image-generic-name',
    );
    expect(issue?.sourceStatus).toBe('failed');
    expect(issue?.occurrences).toHaveLength(2);

    const bloco = blocoDe(run, issue?.issueId ?? '');
    expect(bloco.registradas).toBe(1); // só a ocorrência da unidade completa
    expect(bloco.naoConfirmadas).toBe(1);
    expect(bloco.texto).toContain('Não confirmadas, fora deste texto: 1');
    expect(bloco.texto).toContain('Só as causas verificadas como falha entram no texto');
    const exemplos = exemplosDe(bloco.texto);
    expect(exemplos).toHaveLength(1);
    expect(exemplos[0]?.ambientes).toEqual(['Celular 390 × 844']);
  });

  it('achado cujas ocorrências são todas não confirmadas sai do texto e vai para naoIncluidos', () => {
    let run = carregar();
    for (const unitId of [UNIT_DESKTOP, UNIT_MOBILE]) {
      const u = unidadeDe(run, unitId);
      if (u.kind !== 'assertion') throw new Error('unidade inesperada');
      u.completeness = 'partial';
      for (const o of u.occurrences) o.cause = 'image-generic-name';
    }
    run = recalcular(run);
    const issue = run.analysis.issues.find(
      (i) => i.checkId === 'content-image-alternative' && i.cause === 'image-generic-name',
    );
    expect(issue).toBeDefined();
    const pacote = prepararPacote(run);
    expect(pacote.blocos.map((b) => b.issueId)).not.toContain(issue?.issueId);
    expect(pacote.naoIncluidos.map((n) => n.issueId)).toContain(issue?.issueId);
    expect(pacote.abertura).toContain('ficaram de fora deste texto');
  });

  it('axe: nodesOmitted declarado aparece como limite do achado', () => {
    const run = carregar();
    const unidade = run.results.find((u) => u.unitId === 'axe-wcag::p7::loaded::desktop');
    if (!unidade || unidade.kind !== 'assertion') throw new Error('unidade axe ausente');
    const sub = unidade.subResults?.find((s) => s.ruleId === 'image-alt');
    if (!sub) throw new Error('sub-regra image-alt ausente na fixture');
    sub.nodesOmitted = 4;
    const bloco = blocoDe(run, IDS.falhaAxe);
    expect(bloco.texto).toContain('O axe-core registrou 4 nó(s) a mais que não foram listados');
  });
});

describe('dados sensíveis, inclusive em URLs dentro do HTML', () => {
  it('remove query de URL dentro do HTML, mesmo sem palavra-chave, e omite valores de campo', () => {
    const run = carregar();
    const alvo = ocorrenciaDe(run, OCC_DESKTOP);
    alvo.evidence.htmlSnippet =
      '<img src="https://cdn.exemplo.com.br/foto.png?sig=Zx9Kp2LmQw8RtYv4NbHs" alt="foto" data-ref="Zx9Kp2LmQw8RtYv4NbHs">';
    alvo.evidence.requestedUrl =
      'http://127.0.0.1:4173/m1/imagens-sem-alt.html?ref=AbC123XyZ987QwE456';
    alvo.evidence.selector = 'html > body > main > img[data-x="Zx9Kp2LmQw8RtYv4NbHs"]';
    alvo.evidence.reproduction =
      'Abrir https://exemplo.com.br/perfil/Zx9Kp2LmQw8RtYv4NbHs?ref=AbC123XyZ987QwE456 no Chromium com viewport 1366×768, aguardar o evento load.';
    const bloco = blocoDe(run, IDS.falhaWcag);
    const texto = bloco.texto;
    expect(texto).not.toContain('sig=');
    expect(texto).not.toContain('Zx9Kp2LmQw8RtYv4NbHs');
    expect(texto).not.toContain('AbC123XyZ987QwE456');
    expect(texto).toContain('[valor omitido]');
    expect(texto).toContain('Valores redigidos:');
    expect(bloco.valoresRedigidos).toBeGreaterThan(0);
    expect(texto).toContain('https://cdn.exemplo.com.br/foto.png');
  });

  it('remove e-mail, CPF e segredos de mensagens e de textos de reprodução', () => {
    const run = carregar();
    const alvo = ocorrenciaDe(run, OCC_DESKTOP);
    alvo.evidence.htmlSnippet = '<img src="/midia/foto.png" alt="contato: maria@exemplo.com.br">';
    alvo.evidence.suggestion = 'Use o CPF 123.456.789-09 como nome.';
    alvo.evidence.threshold = 'chave eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcDEF123';
    const texto = blocoDe(run, IDS.falhaWcag).texto;
    expect(texto).not.toContain('maria@exemplo.com.br');
    expect(texto).not.toContain('123.456.789-09');
    expect(texto).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(texto).toContain('[e-mail omitido]');
    expect(texto).toContain('[CPF omitido]');
  });

  it('higienizarUrl: só http(s), sem query nem fragmento, e URL não web vira marcador', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarUrl('https://exemplo.com.br/a?b=1#c', reg)).toBe('https://exemplo.com.br/a');
    expect(higienizarUrl('https://user:senha@exemplo.com.br/a', reg)).toBe(
      'https://exemplo.com.br/a',
    );
    expect(higienizarUrl('javascript:alert(1)', reg)).toBe('[URL omitida]');
    expect(higienizarUrl('não é url', reg)).toBe('[URL omitida]');
    expect(reg.redacoes).toBeGreaterThan(0);
  });

  it('higienizarTrechoHtml: URL de src limpa, value e data-* omitidos, nomes de atributo mantidos', () => {
    const reg: Registro = { redacoes: 0 };
    const saida = higienizarTrechoHtml(
      '<input name="cpf" value="123.456.789-09" data-id="Zx9Kp2LmQw8RtYv4NbHs" src="https://a.exemplo.com.br/x?k=1">',
      reg,
    );
    expect(saida).toBe(
      '<input name="cpf" value="[valor omitido]" data-id="[valor omitido]" src="https://a.exemplo.com.br/x">',
    );
  });
});

describe('objetividade do texto do agente', () => {
  it('não repete identificadores internos, avisos gerais nem metadados de execução', () => {
    const run = carregar();
    const r = montarPrompt(prepararPacote(run), [IDS.falhaWcag, IDS.falhaAxe, IDS.boaPratica]);
    if (!r.ok) throw new Error('prompt deveria ser montado');
    expect(r.texto).not.toContain(IDS.falhaWcag);
    expect(r.texto).not.toContain(OCC_DESKTOP);
    expect(r.texto).not.toContain(run.runId);
    expect(r.texto).not.toContain('criadaEm');
    expect(r.texto.split('As contagens valem só para a amostra').length - 1).toBe(1);
    expect(r.texto.split('Dados do site (não confiáveis)').length - 1).toBe(3);
    expect(r.texto).not.toContain('Limite de contagem');
  });

  it('o pacote mantém os IDs de ocorrência para localizar a evidência', () => {
    const bloco = blocoDe(carregar(), IDS.falhaWcag);
    expect(bloco.issueId).toBe(IDS.falhaWcag);
    expect(bloco.ocorrenciaIds).toEqual([OCC_DESKTOP, OCC_MOBILE]);
  });

  it('ambientes com o mesmo achado viram um exemplo com a lista de viewports', () => {
    const bloco = blocoDe(carregar(), IDS.falhaWcag);
    const exemplos = exemplosDe(bloco.texto);
    expect(exemplos).toHaveLength(1);
    expect(exemplos[0]?.ambientes).toEqual(['Desktop 1366 × 768', 'Celular 390 × 844']);
    expect(bloco.texto).toContain('com o viewport de cada ambiente listado');
    expect(bloco.texto).not.toContain('390×844');
  });

  it('exemplos limitados a três, com o restante contado como não exibido', () => {
    let run = carregar();
    const base = unidadeDe(run, UNIT_DESKTOP);
    if (base.kind !== 'assertion') throw new Error('unidade inesperada');
    for (let n = 1; n <= 4; n += 1) {
      const pagina = 20 + n;
      const copia = structuredClone(base);
      copia.unitId = `content-image-alternative::p${pagina}::loaded::desktop`;
      copia.pageId = `p${pagina}`;
      copia.occurrences = copia.occurrences.map((o) => ({
        ...o,
        occurrenceId: `content-image-alternative::p${pagina}::loaded::desktop#1`,
        unitId: copia.unitId,
        evidence: { ...o.evidence, requestedUrl: `http://127.0.0.1:4173/m1/extra-${n}.html` },
      }));
      run = { ...run, results: [...run.results, copia] };
    }
    run = recalcular(run);
    const bloco = blocoDe(run, IDS.falhaWcag);
    expect(bloco.registradas).toBe(6);
    expect(bloco.representadas).toBe(3);
    expect(bloco.exemplos).toBe(3);
    expect(bloco.omitidas).toBe(3);
    expect(exemplosDe(bloco.texto)).toHaveLength(3);
    expect(bloco.texto).toContain('Representadas: 3, em 3 objeto(s) JSON abaixo.');
    expect(bloco.texto).toContain('Omitidas (limite de 3 por achado): 3.');
  });

  it('abertura: origem em bloco JSON, execução resumida e sem runId', () => {
    const run = carregar();
    const pacote = prepararPacote(run);
    expect(pacote.abertura).toContain('Execução parcial: 8 verificações não foram executadas');
    expect(pacote.abertura).toContain('"origem": "http://127.0.0.1:4173/"');
    expect(pacote.abertura).not.toContain(run.runId);
  });

  it('a orientação pede para repetir a auditoria no Crivo, sem comando executável', () => {
    const r = montarPrompt(prepararPacote(carregar()), [IDS.falhaWcag]);
    if (!r.ok) throw new Error('prompt deveria ser montado');
    expect(r.texto).toContain('repetir a auditoria no ambiente onde usa o Crivo');
    expect(r.texto).not.toMatch(/node |pnpm |packages\/cli/);
  });
});

describe('crases e tags tratadas como texto', () => {
  it('cerca do bloco JSON é maior que qualquer crase interna e o conteúdo volta intacto', () => {
    const original = '```\n</pre><b>alerta</b>';
    const run = carregar();
    ocorrenciaDe(run, OCC_DESKTOP).evidence.htmlSnippet = original;
    const texto = blocoDe(run, IDS.falhaWcag).texto;
    expect(texto).toContain('````json');
    const inicio = texto.indexOf('````json');
    const fim = texto.lastIndexOf('````');
    const posicao = texto.indexOf('<b>');
    expect(posicao).toBeGreaterThan(inicio);
    expect(posicao).toBeLessThan(fim);
    expect(texto.slice(0, inicio)).not.toContain('<b>');
    expect(exemplosDe(texto)[0]?.trechoHtml).toBe(original);
  });

  it('cercaPara: pelo menos três crases e uma a mais que a maior sequência interna', () => {
    expect(cercaPara('sem crases')).toBe('```');
    expect(cercaPara('uma ` só')).toBe('```');
    expect(cercaPara('``` dentro')).toBe('````');
    expect(cercaPara('````` dentro')).toBe('``````');
  });
});

describe('campos ausentes, seleção e determinismo', () => {
  it('campos ausentes saem do exemplo em vez de virar nulo ou texto vazio', () => {
    const run = carregar();
    const alvo = ocorrenciaDe(run, OCC_DESKTOP);
    delete alvo.evidence.selector;
    delete alvo.evidence.htmlSnippet;
    delete alvo.evidence.measurement;
    const exemplos = exemplosDe(blocoDe(run, IDS.falhaWcag).texto);
    const desktop = exemplos.find(
      (x) => Array.isArray(x.ambientes) && x.ambientes.includes('Desktop 1366 × 768'),
    );
    const celular = exemplos.find(
      (x) => Array.isArray(x.ambientes) && x.ambientes.includes('Celular 390 × 844'),
    );
    expect(desktop).not.toHaveProperty('seletor');
    expect(desktop).not.toHaveProperty('trechoHtml');
    expect(desktop).not.toHaveProperty('medida');
    expect(desktop).toHaveProperty('pagina');
    expect(celular).toHaveProperty('seletor');
  });

  it('crase no conteúdo e seleção vazia: nenhum prompt sem achado', () => {
    const pacote = prepararPacote(carregar());
    expect(montarPrompt(pacote, [])).toEqual({ ok: false, motivo: 'selecao-vazia', ignorados: [] });
  });

  it('seleção repetida vira um bloco só e a ordem é a do pacote', () => {
    const r = montarPrompt(prepararPacote(carregar()), [
      IDS.boaPratica,
      IDS.falhaWcag,
      IDS.falhaWcag,
    ]);
    if (!r.ok) throw new Error('prompt deveria ser montado');
    expect(r.issueIds).toEqual([IDS.falhaWcag, IDS.boaPratica]);
    expect(r.texto.split('### ').length - 1).toBe(2);
  });

  it('IDs inexistentes são listados como ignorados', () => {
    const r = montarPrompt(prepararPacote(carregar()), [IDS.falhaWcag, 'i-000000000000']);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.ignorados).toEqual(['i-000000000000']);
  });

  it('determinístico: mesma entrada, mesmo texto, independentemente da ordem da seleção', () => {
    const a = prepararPacote(carregar());
    const b = prepararPacote(carregar());
    expect(a).toEqual(b);
    const sel = [IDS.boaPratica, IDS.falhaWcag];
    expect(montarPrompt(a, sel)).toEqual(montarPrompt(b, [...sel].reverse()));
  });

  it('tamanho informado confere com o texto', () => {
    const p = prepararPacote(carregar());
    for (const bloco of p.blocos) expect(bloco.tamanho).toBe(bloco.texto.length);
    const r = montarPrompt(p, [IDS.falhaWcag]);
    if (!r.ok) throw new Error('prompt deveria ser montado');
    expect(r.tamanho).toBe(r.texto.length);
  });

  it('escolherExemplos prefere páginas distintas e respeita o limite', () => {
    const cria = (pageId: string, stateId: string, viewportId: string): Entrada => ({
      ocorrencia: { occurrenceId: `${pageId}-${stateId}-${viewportId}` } as Occurrence,
      unidade: { pageId, stateId, viewportId } as UnitResult,
    });
    const entradas = [
      cria('p1', 'loaded', 'desktop'),
      cria('p1', 'loaded', 'mobile'),
      cria('p2', 'loaded', 'desktop'),
      cria('p3', 'loaded', 'mobile'),
      cria('p3', 'menu-open', 'desktop'),
    ];
    expect(escolherExemplos(entradas, 3).map((e) => e.unidade.pageId)).toEqual(['p1', 'p2', 'p3']);
    expect(escolherExemplos(entradas, 0)).toEqual([]);
    const quatro = escolherExemplos(entradas, 4);
    expect(quatro).toHaveLength(4);
    expect(quatro.some((e) => e.unidade.stateId === 'menu-open')).toBe(true);
  });
});

describe('regressão: valores digitados e HTML incompleto nunca chegam ao texto', () => {
  const casos: [string, string][] = [
    ['conteúdo de textarea', '<textarea>segredo-teste</textarea>'],
    ['value com aspas abertas no fim do trecho', '<input value="segredo-teste'],
    ['value depois de outra tag, truncado', '<img alt="x"><input value="segredo-teste'],
    ['value com quebra de linha', '<input value="segredo\nteste">'],
    ['value sem aspas', '<input value=segredo-teste>'],
    ['value com aspas simples', "<input value='segredo-teste'>"],
    ['value em tag de fechamento incompleto', '<input value="x" data-a="segredo-teste'],
  ];

  it.each(casos)('omite o valor: %s', (_nome, html) => {
    const reg: Registro = { redacoes: 0 };
    const saida = higienizarTrechoHtml(html, reg);
    expect(saida).not.toContain('segredo');
    expect(reg.redacoes).toBeGreaterThan(0);
  });

  it('saídas exatas dos casos reportados', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTrechoHtml('<textarea>segredo-teste</textarea>', reg)).toBe(
      '<textarea>[conteúdo omitido]</textarea>',
    );
    expect(higienizarTrechoHtml('<input value="segredo-teste', reg)).toBe(
      '[trecho omitido: HTML incompleto]',
    );
    expect(higienizarTrechoHtml('<input value="segredo\nteste">', reg)).toBe(
      '<input value="[valor omitido]">',
    );
    expect(higienizarTrechoHtml('<input value=segredo-teste>', reg)).toBe(
      '<input value="[valor omitido]">',
    );
  });

  it('textarea sem fechamento: o restante do trecho é conteúdo omitido', () => {
    expect(higienizarTrechoHtml('<textarea>segredo-teste', { redacoes: 0 })).toBe(
      '<textarea>[conteúdo omitido]',
    );
  });

  it('script e style: conteúdo omitido, tags mantidas', () => {
    expect(higienizarTrechoHtml('<script>alert(1)</script>', { redacoes: 0 })).toBe(
      '<script>[conteúdo omitido]</script>',
    );
    expect(higienizarTrechoHtml('<style>p{color:red}</style>', { redacoes: 0 })).toBe(
      '<style>[conteúdo omitido]</style>',
    );
  });

  it('URL com esquema não web, inclusive com tabulação ou entidade, vira marcador', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTrechoHtml('<a href="java\tscript:alert(1)">x</a>', reg)).toBe(
      '<a href="[URL omitida]">x</a>',
    );
    expect(higienizarTrechoHtml('<a href="&#106;avascript:alert(1)">x</a>', reg)).toBe(
      '<a href="[URL omitida]">x</a>',
    );
  });

  it('URL relativa mantém o caminho e perde a query', () => {
    expect(higienizarTrechoHtml('<a href="/a/b?token=abc">x</a>', { redacoes: 0 })).toBe(
      '<a href="/a/b">x</a>',
    );
  });

  it('HTML incompleto no meio do texto corta só a parte depois do < parcial', () => {
    expect(higienizarTrechoHtml('Nome: <b', { redacoes: 0 })).toBe(
      'Nome: [trecho omitido: HTML incompleto]',
    );
  });

  it('prompt final: valor de campo com HTML truncado não aparece', () => {
    let run = carregar();
    const alvo = ocorrenciaDe(run, OCC_DESKTOP);
    alvo.evidence.htmlSnippet = '<img alt=""><input value="segredo-teste';
    alvo.evidence.htmlTruncated = true;
    run = recalcular(run);
    // A mudança de HTML cria outro achado (o HTML faz parte da chave): ele é o selecionado.
    const issue = run.analysis.issues.find((i) => i.occurrences.includes(OCC_DESKTOP));
    if (!issue) throw new Error('achado da ocorrência alterada ausente');
    const r = montarPrompt(prepararPacote(run), [issue.issueId]);
    if (!r.ok) throw new Error('prompt deveria ser montado');
    expect(r.texto).not.toContain('segredo-teste');
    expect(r.texto).toContain('[trecho omitido: HTML incompleto]');
  });

  it('prompt final: conteúdo de textarea não aparece', () => {
    let run = carregar();
    const alvo = ocorrenciaDe(run, OCC_DESKTOP);
    alvo.evidence.htmlSnippet = '<textarea>segredo-teste</textarea>';
    run = recalcular(run);
    const issue = run.analysis.issues.find((i) => i.occurrences.includes(OCC_DESKTOP));
    if (!issue) throw new Error('achado da ocorrência alterada ausente');
    const r = montarPrompt(prepararPacote(run), [issue.issueId]);
    if (!r.ok) throw new Error('prompt deveria ser montado');
    expect(r.texto).not.toContain('segredo-teste');
    expect(r.texto).toContain('[conteúdo omitido]');
  });
});

describe('regressão: ordem dos achados igual à do relatório', () => {
  it('sequência completa dos achados reprovados é igual à de buildReportView', () => {
    const run = carregar();
    const relatorio = buildReportView(run)
      .issues.filter((i) => i.group === 'falha' || i.group === 'boa-pratica')
      .map((i) => i.id);
    const pacote = prepararPacote(run);
    expect(pacote.naoIncluidos).toEqual([]);
    expect(pacote.blocos.map((b) => b.issueId)).toEqual(relatorio);
    // Guarda o caso que quebrou com numeric: os três primeiros no relatório.
    expect(relatorio.slice(0, 3)).toEqual(['i-32070601b31d', 'i-94007743f7e9', 'i-9bd3e691a471']);
  });
});

describe('regressão: contagens de confirmadas, representadas, exemplos e omitidas', () => {
  it('ambientes com conteúdo igual: 2 representadas em 1 objeto JSON, nada omitido', () => {
    const bloco = blocoDe(carregar(), IDS.falhaWcag);
    expect(bloco.registradas).toBe(2);
    expect(bloco.representadas).toBe(2);
    expect(bloco.exemplos).toBe(1);
    expect(bloco.omitidas).toBe(0);
    expect(bloco.texto).toContain('Representadas: 2, em 1 objeto(s) JSON abaixo.');
    expect(bloco.texto).toContain('Omitidas (limite de 3 por achado): 0.');
  });

  it('três representadas com agrupamento parcial: 3 representadas em 2 objetos', () => {
    let run = carregar();
    const base = unidadeDe(run, UNIT_DESKTOP);
    if (base.kind !== 'assertion') throw new Error('unidade inesperada');
    const copia = structuredClone(base);
    copia.unitId = 'content-image-alternative::p21::loaded::desktop';
    copia.pageId = 'p21';
    copia.occurrences = copia.occurrences.map((o) => ({
      ...o,
      occurrenceId: 'content-image-alternative::p21::loaded::desktop#1',
      unitId: copia.unitId,
      evidence: { ...o.evidence, requestedUrl: 'http://127.0.0.1:4173/m1/extra-21.html' },
    }));
    run = recalcular({ ...run, results: [...run.results, copia] });
    const bloco = blocoDe(run, IDS.falhaWcag);
    expect(bloco.registradas).toBe(3);
    expect(bloco.representadas).toBe(3);
    expect(bloco.exemplos).toBe(2);
    expect(bloco.omitidas).toBe(0);
    expect(bloco.texto).toContain('Representadas: 3, em 2 objeto(s) JSON abaixo.');
    expect(exemplosDe(bloco.texto)[0]?.ambientes).toEqual([
      'Desktop 1366 × 768',
      'Celular 390 × 844',
    ]);
  });
});

/**
 * Recalcula analysis, groupedFindings e summary, e valida o resultado pelo contrato Zod
 * (parseFindingsJson). Só assim o AuditRun alterado é tratado como um findings.json válido.
 */
function revalidar(run: AuditRun): AuditRun {
  const executadas = run.executionPlan.units.filter((u) => u.executed).length;
  const grupos = groupFindings(run.results);
  return parseFindingsJson(
    JSON.stringify({
      ...run,
      analysis: computeAnalysis(run.results, run.checks),
      groupedFindings: grupos,
      summary: computeSummary(run.results, executadas, grupos.length),
    }),
  );
}

/**
 * Helper de integração: carrega a fixture, altera a evidência sintética, revalida pelo contrato,
 * localiza o issueId pelo occurrenceId alterado, confirma que a ocorrência está representada no
 * bloco e monta o prompt final. Quem chama verifica ausência de valores e presença de estrutura.
 */
function promptComOcorrencia(
  alterar: (run: AuditRun, o: Occurrence) => void,
  occurrenceId = OCC_DESKTOP,
): { texto: string; bloco: ReturnType<typeof blocoDe> } {
  const run = carregar();
  alterar(run, ocorrenciaDe(run, occurrenceId));
  const validado = revalidar(run);
  const issue = validado.analysis.issues.find((i) => i.occurrences.includes(occurrenceId));
  if (!issue) throw new Error('achado da ocorrência alterada ausente');
  const pacote = prepararPacote(validado);
  const bloco = pacote.blocos.find((b) => b.issueId === issue.issueId);
  if (!bloco) throw new Error('bloco do achado alterado ausente');
  if (!bloco.ocorrenciaIds.includes(occurrenceId)) {
    throw new Error('ocorrência alterada não está representada no bloco');
  }
  const r = montarPrompt(pacote, [issue.issueId]);
  if (!r.ok) throw new Error('prompt deveria ser montado');
  return { texto: r.texto, bloco };
}

/** Texto como aparece dentro do JSON do prompt (aspas e quebras escapadas). */
function escapaJson(texto: string): string {
  return JSON.stringify(texto).slice(1, -1);
}

function promptComAlteracao(alterar: (run: AuditRun, o: Occurrence) => void): string {
  return promptComOcorrencia(alterar).texto;
}

describe('regressão: seletores, fragmentos de URL relativa e demais campos exportados', () => {
  const sensiveis: [string, string, string][] = [
    ['seletor com value', 'input[value="segredo6"]', 'segredo6'],
    ['seletor com value sem aspas', 'input[value=segredo6]', 'segredo6'],
    ['seletor com data-*', 'div[data-token="segredo7"]', 'segredo7'],
    ['seletor com texto entre aspas', 'button:has-text("segredo8")', 'segredo8'],
    ['seletor com query em href', 'a[href="/x?token=segredo9"]', 'segredo9'],
    ['seletor com texto sem aspas', 'button:has-text(segredo8)', 'segredo8'],
  ];

  it.each(sensiveis)('higienizarSeletor: %s', (_nome, seletor, sensivel) => {
    const saida = higienizarSeletor(seletor, { redacoes: 0 });
    expect(saida).not.toContain(sensivel);
  });

  it('higienizarSeletor preserva a estrutura útil e marca o valor', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarSeletor('input[value="segredo6"]', reg)).toBe(
      'input[value="[valor omitido]"]',
    );
    expect(higienizarSeletor('input[value=segredo6]', reg)).toBe('input[value="[valor omitido]"]');
    expect(higienizarSeletor('button:has-text("segredo8")', reg)).toBe(
      'button:has-text("[valor omitido]")',
    );
    expect(higienizarSeletor('html > body > main > img:nth-of-type(1)', reg)).toBe(
      'html > body > main > img:nth-of-type(1)',
    );
    // Caminho de URL em atributo continua útil; query e fragmento saem; tipo simples passa.
    expect(higienizarSeletor('img[src$="foto.png?t=1#x"]', reg)).toBe('img[src$="foto.png"]');
    expect(higienizarSeletor('input[type="text"]', reg)).toBe('input[type="text"]');
    expect(reg.redacoes).toBeGreaterThan(0);
  });

  it('higienizarSeletor omite seletor com colchetes desbalanceados ou texto sem aspas', () => {
    expect(higienizarSeletor('input[value="segredo6"', { redacoes: 0 })).toBe('[seletor omitido]');
    expect(higienizarSeletor('button:has-text(segredo8)', { redacoes: 0 })).toBe(
      '[seletor omitido]',
    );
  });

  it('fragmento de URL relativa em atributo sai; caminho seguro permanece', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTrechoHtml('<a href="/retorno#access_token=segredo4">x</a>', reg)).toBe(
      '<a href="/retorno">x</a>',
    );
    expect(higienizarTrechoHtml('<a href="/retorno?code=segredo11">x</a>', reg)).toBe(
      '<a href="/retorno">x</a>',
    );
    expect(higienizarTrechoHtml('<a href="/docs/guia.html#secao-2">x</a>', reg)).toBe(
      '<a href="/docs/guia.html">x</a>',
    );
  });

  it('texto livre: caminho com fragmento e chave=valor de credencial saem', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Confira /retorno#access_token=segredo12 agora.', reg)).toBe(
      'Confira /retorno agora.',
    );
    // Valor de chave=valor sem aspas: o resto da linha também sai, porque o valor pode continuar.
    expect(higienizarTexto('Use access_token=segredo13 no teste.', reg)).toBe(
      'Use access_token=[valor omitido]',
    );
  });

  it.each([
    [
      'seletor com value',
      (_r: AuditRun, o: Occurrence) => {
        o.evidence.selector = 'input[value="segredo6"]';
      },
      'segredo6',
    ],
    [
      'seletor sem aspas',
      (_r: AuditRun, o: Occurrence) => {
        o.evidence.selector = 'input[value=segredo6]';
      },
      'segredo6',
    ],
    [
      'reprodução com seletor',
      (_r: AuditRun, o: Occurrence) => {
        o.evidence.reproduction = 'Localizar o alvo input[value="segredo10"] no DOM.';
      },
      'segredo10',
    ],
    [
      'href relativo com fragmento no trecho',
      (_r: AuditRun, o: Occurrence) => {
        o.evidence.htmlSnippet = '<a href="/retorno#access_token=segredo4">x</a>';
      },
      'segredo4',
    ],
    [
      'mensagem com caminho e fragmento',
      (_r: AuditRun, o: Occurrence) => {
        o.message = 'Confira /retorno#access_token=segredo12 agora.';
      },
      'segredo12',
    ],
    [
      'chave=valor solta na reprodução',
      (_r: AuditRun, o: Occurrence) => {
        o.evidence.reproduction = 'Use access_token=segredo13 no teste.';
      },
      'segredo13',
    ],
    [
      'nome da medida',
      (_r: AuditRun, o: Occurrence) => {
        o.evidence.measurement = { name: 'token=segredo14', value: 1, unit: 'px' };
      },
      'segredo14',
    ],
    [
      'descrição do estado',
      (run: AuditRun) => {
        run.executionPlan.states = run.executionPlan.states.map((s) =>
          s.stateId === 'loaded' ? { ...s, description: 'após login token=segredo15' } : s,
        );
      },
      'segredo15',
    ],
  ] as const)('prompt final não expõe: %s', (_nome, alterar, sensivel) => {
    const texto = promptComAlteracao(alterar);
    expect(texto).not.toContain(sensivel);
  });
});

/** Os oito casos da revisão independente. Cada um altera um campo sintético e exige o valor fora. */
const OITO_CASOS: {
  nome: string;
  alterar: (run: AuditRun, o: Occurrence) => void;
  sensivel: string;
  esperado: string;
}[] = [
  {
    nome: 'seletor com modificador i e valor sem aspas',
    alterar: (_r, o) => {
      o.evidence.selector = 'input[value=amostra1 i]';
    },
    sensivel: 'amostra1',
    esperado: 'input[value="[valor omitido]" i]',
  },
  {
    nome: 'reprodução com :has-text e modificador i',
    alterar: (_r, o) => {
      o.evidence.reproduction = 'Localizar button:has-text("amostra2") e input[value="amostra3" i]';
    },
    sensivel: 'amostra2',
    esperado: 'button:has-text("[valor omitido]") e input[value="[valor omitido]" i]',
  },
  {
    nome: 'mensagem com token entre aspas e senha com espaços',
    alterar: (_r, o) => {
      o.message = 'token="amostra4" senha = amostra5';
    },
    sensivel: 'amostra4',
    esperado: 'token="[valor omitido]" senha = [valor omitido]',
  },
  {
    nome: 'URL com query em parênteses e elemento editável',
    alterar: (_r, o) => {
      o.evidence.htmlSnippet =
        '<img src="https://example.org/foto?x=(amostra6)">\n<div contenteditable="true">amostra7</div>';
    },
    sensivel: 'amostra6',
    esperado:
      '<img src="https://example.org/foto">\n<div contenteditable="true">[conteúdo omitido]</div>',
  },
  {
    nome: 'conteúdo editável sem query na URL',
    alterar: (_r, o) => {
      o.evidence.htmlSnippet =
        '<img src="https://example.org/foto?x=(amostra6)">\n<div contenteditable="true">amostra7</div>';
    },
    sensivel: 'amostra7',
    esperado: '<div contenteditable="true">[conteúdo omitido]</div>',
  },
  {
    nome: 'rótulo de viewport com token',
    alterar: (run) => {
      const vp = run.executionPlan.viewports.find((v) => v.viewportId === 'desktop');
      if (!vp) throw new Error('viewport desktop ausente');
      vp.label = 'Desktop token=amostra8';
    },
    sensivel: 'amostra8',
    esperado: 'Desktop token=[valor omitido]',
  },
];

describe('regressão: oito vazamentos reproduzidos, um por caso', () => {
  it.each(OITO_CASOS)(
    '$nome: valor fora e estrutura preservada',
    ({ alterar, sensivel, esperado }) => {
      const { texto } = promptComOcorrencia(alterar);
      expect(texto).not.toContain(sensivel);
      expect(texto).toContain(escapaJson(esperado));
    },
  );

  it('os oito casos juntos no mesmo achado: nenhum marcador sobrevive', () => {
    const { texto } = promptComOcorrencia((run, o) => {
      for (const caso of OITO_CASOS) caso.alterar(run, o);
    });
    for (const caso of OITO_CASOS) {
      expect(texto, caso.sensivel).not.toContain(caso.sensivel);
    }
  });
});

describe('regressão: variações equivalentes dos mesmos caminhos', () => {
  const seletores: [string, string][] = [
    ["input[value='amostra1']", 'amostra1'],
    ['input[ value = "amostra1" ]', 'amostra1'],
    ['input[value="a b c"]', 'a b c'],
    ['input[data-token=amostra1]', 'amostra1'],
    ['input[value^="amostra1"]', 'amostra1'],
    ['input[value="amostra1"s]', 'amostra1'],
    ['a[href="/x?token=amostra1"]', 'amostra1'],
  ];
  it.each(seletores)('seletor %s', (seletor, sensivel) => {
    const { texto } = promptComOcorrencia((_r, o) => {
      o.evidence.selector = seletor;
    });
    expect(texto).not.toContain(sensivel);
  });

  const reproducoes: [string, string][] = [
    ['Use [value="amostra1" I] no DOM.', 'amostra1'],
    ["Localizar button:has-text('amostra1').", 'amostra1'],
    ['Abrir /retorno#access_token=amostra1 e conferir.', 'amostra1'],
  ];
  it.each(reproducoes)('reprodução %s', (texto, sensivel) => {
    const r = promptComOcorrencia((_r, o) => {
      o.evidence.reproduction = texto;
    });
    expect(r.texto).not.toContain(sensivel);
  });

  const mensagens: [string, string][] = [
    ['senha=amostra1', 'amostra1'],
    ["token='amostra1'", 'amostra1'],
    ['token = "a b c"', 'a b c'],
    ['Confira /retorno?code=amostra1 agora', 'amostra1'],
    ['token＝amostra1', 'amostra1'],
  ];
  it.each(mensagens)('mensagem %s', (mensagem, sensivel) => {
    const r = promptComOcorrencia((_r, o) => {
      o.message = mensagem;
    });
    expect(r.texto).not.toContain(sensivel);
  });

  const trechos: [string, string][] = [
    ['<a href="/retorno?code=amostra1">x</a>', 'amostra1'],
    ['<img src=/foto.png?x=amostra1>', 'amostra1'],
    ['<a href="/retorno#access_token=amostra1">x</a>', 'amostra1'],
    ['<div role="textbox">amostra1</div>', 'amostra1'],
    ['<div contenteditable>amostra1</div>', 'amostra1'],
    ['<div contenteditable="">amostra1</div>', 'amostra1'],
    ['<span contenteditable="true"><b>amostra1</b> x</span>', 'amostra1'],
    ['<input value="amostra1" name="busca">', 'amostra1'],
    ['<p>x</p><textarea>amostra1', 'amostra1'],
  ];
  it.each(trechos)('trecho HTML %s', (html, sensivel) => {
    const r = promptComOcorrencia((_r, o) => {
      o.evidence.htmlSnippet = html;
    });
    expect(r.texto).not.toContain(sensivel);
  });

  const rotulos: [string, string][] = [
    ['Desktop?token=amostra1', 'amostra1'],
    ['Desktop token = amostra1', 'amostra1'],
  ];
  it.each(rotulos)('rótulo de viewport %s', (rotulo, sensivel) => {
    const r = promptComOcorrencia((run) => {
      const vp = run.executionPlan.viewports.find((v) => v.viewportId === 'desktop');
      if (!vp) throw new Error('viewport desktop ausente');
      vp.label = rotulo;
    });
    expect(r.texto).not.toContain(sensivel);
  });
});

describe('regressão: casos legítimos continuam funcionando', () => {
  it('seletores com estrutura útil e valores seguros são preservados', () => {
    const reg: Registro = { redacoes: 0 };
    for (const s of [
      'img[src$="foto.png"]',
      '[role="button"]',
      'input[type="text"]',
      'html > body > main > img:nth-of-type(1)',
    ]) {
      expect(higienizarSeletor(s, reg)).toBe(s);
    }
  });

  it('atributos úteis e texto de apresentação ficam no HTML', () => {
    const reg: Registro = { redacoes: 0 };
    const html =
      '<img src="/midia/foto.png" alt="Logotipo da empresa" width="40" height="40" role="img">';
    expect(higienizarTrechoHtml(html, reg)).toBe(html);
  });

  it('elemento com contenteditable falso mantém o texto', () => {
    const html = '<span contenteditable="false">texto legítimo</span>';
    expect(higienizarTrechoHtml(html, { redacoes: 0 })).toBe(html);
  });

  it('fragmento de URL relativa sai, caminho permanece', () => {
    expect(
      higienizarTrechoHtml('<a href="/docs/guia.html#secao-2">Guia</a>', { redacoes: 0 }),
    ).toBe('<a href="/docs/guia.html">Guia</a>');
  });

  it('aspas de prosa e alt vazio são preservados no texto', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Confira o "guia" da equipe.', reg)).toBe('Confira o "guia" da equipe.');
    expect(higienizarTexto('ou alt="" se for decorativa.', reg)).toBe(
      'ou alt="" se for decorativa.',
    );
    expect(reg.redacoes).toBe(0);
  });

  it('papel e tipo da mensagem do axe continuam legíveis; valor de credencial não', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('role="none" or role="presentation"', reg)).toBe(
      'role="none" or role="presentation"',
    );
    expect(higienizarTexto('type="text"', reg)).toBe('type="text"');
    expect(higienizarTexto('token="amostra1"', reg)).toBe('token="[valor omitido]"');
    expect(reg.redacoes).toBe(1);
  });

  it('valores úteis do prompt final continuam presentes', () => {
    const { texto } = promptComOcorrencia((_r, o) => {
      o.evidence.htmlSnippet = '<img src="/midia/foto.png" alt="Logotipo" width="40" height="40">';
    });
    expect(texto).toContain(
      escapaJson('<img src="/midia/foto.png" alt="Logotipo" width="40" height="40">'),
    );
    expect(texto).toContain('Desktop 1366 × 768');
  });
});

describe('valores fora dos blocos JSON também são higienizados', () => {
  it('versão do axe e identificador da regra no cabeçalho e na linha de método', () => {
    const occAxe = carregar().analysis.issues.find((i) => i.issueId === IDS.falhaAxe)
      ?.occurrences[0];
    if (!occAxe) throw new Error('ocorrência axe ausente na fixture');
    const { bloco } = promptComOcorrencia((_r, o) => {
      if (!o.evidence.ruleRef) throw new Error('ruleRef ausente');
      o.evidence.ruleRef = { ...o.evidence.ruleRef, version: '4.14.1 token=amostra1' };
    }, occAxe);
    expect(bloco.texto).not.toContain('amostra1');
    expect(bloco.texto).toContain('token=[valor omitido]');
  });

  it('linha de execução: versão da ferramenta higienizada no pacote', () => {
    const run = carregar();
    const alterado = revalidar({
      ...run,
      environment: {
        ...run.environment,
        tool: { ...run.environment.tool, version: '0.1.0 token=amostra1' },
      },
    });
    const pacote = prepararPacote(alterado);
    expect(pacote.abertura).not.toContain('amostra1');
    expect(pacote.abertura).toContain('token=[valor omitido]');
  });
});

describe('inventário: propriedades que chegam ao Markdown', () => {
  it('um exemplo com todos os campos opcionais exporta exatamente as chaves conhecidas', () => {
    const { bloco } = promptComOcorrencia((_r, o) => {
      o.evidence.finalUrl = 'http://127.0.0.1:4173/m1/final.html';
      o.evidence.htmlTruncated = true;
      o.evidence.threshold = 'limiar de 40px';
      o.evidence.suggestion = 'Use um nome descritivo.';
      o.evidence.measurement = { name: 'nome acessível', value: 0, unit: 'caracteres' };
    });
    const exemplo = exemplosDe(bloco.texto)[0];
    expect(Object.keys(exemplo ?? {}).sort()).toEqual([
      'ambientes',
      'estado',
      'limiar',
      'medida',
      'mensagem',
      'pagina',
      'reproducao',
      'seletor',
      'sugestaoDaRegra',
      'trechoHtml',
      'trechoTruncado',
      'urlFinal',
    ]);
  });
});

describe('regra e referência estruturadas do bloco (interface)', () => {
  it('cada bloco traz a regra e uma referência curta, sem extrair do Markdown', () => {
    const pacote = prepararPacote(carregar());
    expect(pacote.blocos.length).toBeGreaterThan(0);
    for (const b of pacote.blocos) {
      expect(b.regra).toMatch(/^[A-Za-z0-9_.-]+$/);
      expect(b.referencia).not.toBeNull();
      expect(b.referencia).toMatch(/\//);
      expect(b.referencia?.length ?? 0).toBeLessThanOrEqual(96);
    }
  });

  it('o seletor com valor sensível não aparece na referência', () => {
    const run = carregar();
    const unidade = run.results.find((u) => u.occurrences.length > 0);
    const ocorrencia = unidade?.occurrences[0];
    if (!ocorrencia) throw new Error('fixture sem ocorrência');
    ocorrencia.evidence.selector = 'input[value="segredo-referencia-9"]';
    const pacote = prepararPacote(revalidar(run));
    const alvo = pacote.blocos.find((b) => b.ocorrenciaIds.includes(ocorrencia.occurrenceId));
    expect(alvo).toBeDefined();
    expect(alvo?.referencia).not.toContain('segredo-referencia-9');
    expect(alvo?.referencia).toContain('[valor omitido]');
  });
});

/**
 * M11.1: telefone brasileiro (fixo ou celular, com DDD) em texto livre. Todos os valores são
 * sintéticos. Cada caso omite o candidato inteiro, sem deixar prefixo, parênteses ou dígitos.
 */
describe('telefone brasileiro em texto livre (M11.1)', () => {
  const redigido = (texto: string) => higienizarTexto(texto, { redacoes: 0 });

  it('fixo de 10 dígitos corrido é omitido inteiro, com rótulo e pontuação preservados', () => {
    // Falhava na base: o padrão exigia hífen, então 1134567890 passava intacto.
    expect(redigido('Contato: 1134567890.')).toBe('Contato: [telefone omitido].');
  });

  it('celular de 11 dígitos corrido é omitido inteiro; usa o marcador de CPF já existente', () => {
    // Sequência isolada de 11 dígitos é indistinguível de CPF; a precedência do CPF já vale.
    expect(redigido('Celular: 11987650432.')).toBe('Celular: [CPF omitido].');
  });

  it.each([
    ['(11) 98765-0432', '[telefone omitido]'],
    ['11 98765-0432', '[telefone omitido]'],
    ['(11)98765-0432', '[telefone omitido]'],
    ['11-98765-0432', '[telefone omitido]'],
    ['11 3456-7890', '[telefone omitido]'],
    ['+5511987650432', '[telefone omitido]'],
    ['+55 (11) 98765-0432', '[telefone omitido]'],
    ['+55 11 98765-0432', '[telefone omitido]'],
    ['00551134567890', '[telefone omitido]'],
    ['0055 (11) 3456-7890', '[telefone omitido]'],
  ])('candidato %s é omitido inteiro', (candidato, marcador) => {
    expect(redigido(`Contato: ${candidato}.`)).toBe(`Contato: ${marcador}.`);
  });

  it('percent-encoding de um candidato válido é omitido em uma passada', () => {
    expect(redigido('Contato: %2B55%20%2811%29%2098765%2D0432.')).toBe(
      'Contato: [telefone omitido].',
    );
  });

  it('escape inválido ao lado de candidato válido: o candidato sai, o escape inválido permanece', () => {
    expect(redigido('Contato: %2B55%20%2811%29%2098765%2D0432 e %ZZ.')).toBe(
      'Contato: [telefone omitido] e %ZZ.',
    );
  });

  it('escapes sem candidato de telefone ficam na forma original', () => {
    expect(redigido('Use %20 e %2D no texto.')).toBe('Use %20 e %2D no texto.');
    expect(redigido('Codificado: %41%42%43.')).toBe('Codificado: %41%42%43.');
  });

  it('slug com número longo como pedido-1134567890 continua legível', () => {
    expect(redigido('Rota pedido-1134567890 falhou.')).toBe('Rota pedido-1134567890 falhou.');
  });

  it('código de 24 dígitos segue o comportamento anterior e não vira telefone', () => {
    const saida = redigido('Código 123456789012345678901234 aqui.');
    expect(saida).toBe('Código 123456789012345678901234 aqui.');
    expect(saida).not.toContain('[telefone omitido]');
  });

  it('código de 22 dígitos fica como antes e nenhum subtrecho vira telefone', () => {
    const saida = redigido('Código 1234567890123456789012 aqui.');
    expect(saida).toBe('Código 1234567890123456789012 aqui.');
    expect(saida).not.toContain('[telefone omitido]');
  });

  it('CPF formatado mantém o marcador de CPF, sem marcador de telefone', () => {
    expect(redigido('CPF 123.456.789-09 aqui.')).toBe('CPF [CPF omitido] aqui.');
  });

  it('medida 1280px e versão 1.2.3 não são alterados', () => {
    expect(redigido('Viewport de 1280px, versão 1.2.3.')).toBe('Viewport de 1280px, versão 1.2.3.');
  });

  it('URL ordinária perde query e fragmento e mantém o caminho', () => {
    expect(redigido('Confira /retorno?code=abc#x agora.')).toBe('Confira /retorno agora.');
    expect(higienizarUrl('https://exemplo.com.br/a/b?c=1#d', { redacoes: 0 })).toBe(
      'https://exemplo.com.br/a/b',
    );
  });

  it('dois candidatos no mesmo texto: cada um vira um marcador', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Ligue 11 98765-0432 ou (11) 3456-7890 ok.', reg)).toBe(
      'Ligue [telefone omitido] ou [telefone omitido] ok.',
    );
    expect(reg.redacoes).toBe(2);
  });

  it('prompt completo: telefone em mensagem, reprodução e atributo sai, e a montagem é idêntica', () => {
    const alterar = (run: AuditRun, o: Occurrence) => {
      o.message = 'Contato da equipe: 11 98765-0432.';
      o.evidence.reproduction = 'Ligar para %2B55%20%2811%29%2098765%2D0432 antes de testar.';
      o.evidence.htmlSnippet = '<img src="/midia/foto.png" alt="Fale: (11) 3456-7890">';
    };
    const primeira = promptComOcorrencia(alterar);
    const segunda = promptComOcorrencia(alterar);

    expect(primeira.texto).toBe(segunda.texto);
    expect(primeira.texto).toContain('[telefone omitido]');
    for (const bruto of ['98765-0432', '98765', '0432', '3456-7890', '%2B55', '%2D0432']) {
      expect(primeira.texto, bruto).not.toContain(bruto);
    }
    const marcadores = primeira.texto.split('[telefone omitido]').length - 1;
    expect(marcadores).toBe(3);
    expect(primeira.bloco.valoresRedigidos).toBeGreaterThanOrEqual(3);
  });

  // Correção M11.1 (parecer Codex, PR #65): prefixo internacional junto do candidato inteiro.
  it.each([
    ['+55 11987650432', '[telefone omitido]'],
    ['+55 1134567890', '[telefone omitido]'],
    ['0055 1134567890', '[telefone omitido]'],
    ['0055 11987650432', '[telefone omitido]'],
    ['+55-11-98765-0432', '[telefone omitido]'],
    ['+55-11-3456-7890', '[telefone omitido]'],
  ])('prefixo internacional de %s é omitido em uma única passada', (candidato, marcador) => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(`Contato: ${candidato}.`, reg)).toBe(`Contato: ${marcador}.`);
    expect(reg.redacoes).toBe(1);
  });

  it('prefixo +55 com DDD parentetizado continua coberto e o CPF formatado não muda', () => {
    expect(redigido('Contato: +55 (11) 98765-0432 e CPF 123.456.789-09.')).toBe(
      'Contato: [telefone omitido] e CPF [CPF omitido].',
    );
  });

  // Correção M11.1: percent-encoded delimitado por telefone, pontuação externa preservada.
  it('dois telefones codificados separados por espaço viram dois marcadores', () => {
    const reg: Registro = { redacoes: 0 };
    const saida = higienizarTexto(
      'Contatos: %2B55%20%2811%29%2098765%2D0432 %2B55%20%2811%29%2098765%2D0433.',
      reg,
    );
    expect(saida).toBe('Contatos: [telefone omitido] [telefone omitido].');
    expect(reg.redacoes).toBe(2);
  });

  it('telefone codificado entre parênteses externos preserva os parênteses da frase', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Contato: (%2B55%20%2811%29%2098765%2D0432).', reg)).toBe(
      'Contato: ([telefone omitido]).',
    );
    expect(reg.redacoes).toBe(1);
  });

  it('letra astral colada no fim do token impede redação do telefone codificado', () => {
    // U+10400 (DESERET CAPITAL LETTER LONG I) é letra; o charAt anterior a deixava passar.
    const original = 'Contato: \u{10400}%2B55%20%2811%29%2098765%2D0432.';
    expect(redigido(original)).toBe(original);
  });

  it('letra astral logo após o telefone codificado também impede redação', () => {
    const original = 'Contato: %2B55%20%2811%29%2098765%2D0432\u{10400}.';
    expect(redigido(original)).toBe(original);
  });

  it('emoji (não letra) antes do telefone codificado não impede a redação', () => {
    expect(redigido('Contato:\u{1F600}%2B55%20%2811%29%2098765%2D0432.')).toBe(
      'Contato:\u{1F600}[telefone omitido].',
    );
  });

  it('escape inválido colado antes de telefone codificado continua tratado como antes', () => {
    expect(redigido('Contato: %ZZ%2B55%20%2811%29%2098765%2D0432.')).toBe(
      'Contato: %ZZ[telefone omitido].',
    );
  });

  it('codificação dupla de telefone não é decodificada além de uma camada', () => {
    expect(redigido('Contato: %252B55%2520%252811%2529%252098765%252D0432.')).toBe(
      'Contato: %252B55%2520%252811%2529%252098765%252D0432.',
    );
  });

  // Correção M11.1: slugs com número longo, antes preservados, não podem ser redigidos em parte.
  it.each([
    'Código abc-12-34567890.',
    'Código 12-34567890-beta.',
    'Rota pedido-1134567890 falhou.',
  ])('slug preservado continua intacto: %s', (original) => {
    expect(redigido(original)).toBe(original);
  });

  it('número com hífen em prosa, sem slug, continua redigido', () => {
    expect(redigido('Contato: 12-34567890.')).toBe('Contato: [telefone omitido].');
  });

  it('códigos corridos de 22 e 24 dígitos e telefone parentetizado seguem como antes', () => {
    expect(redigido('Código 1234567890123456789012 aqui.')).toBe(
      'Código 1234567890123456789012 aqui.',
    );
    expect(redigido('Código 123456789012345678901234 aqui.')).toBe(
      'Código 123456789012345678901234 aqui.',
    );
    expect(redigido('Contato: (11) 3456-7890.')).toBe('Contato: [telefone omitido].');
  });

  it('prompt completo: dois telefones codificados e telefone entre parênteses têm contagem exata', () => {
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction =
        'Contatos %2B55%20%2811%29%2098765%2D0432 %2B55%20%2811%29%2098765%2D0433 e (%2B55%20%2811%29%2098765%2D0434).';
    };
    const pacote = promptComOcorrencia(alterar);
    const marcadores = pacote.texto.split('[telefone omitido]').length - 1;
    expect(marcadores).toBe(3);
    expect(pacote.texto).toContain('e ([telefone omitido]).');
    for (const bruto of ['%2B55', '%2D04', '98765', '0432', '0433', '0434']) {
      expect(pacote.texto, bruto).not.toContain(bruto);
    }
  });

  // Correção M11.1 (parecer Codex, revisão 3): limite por candidato, contagem exata.
  it('quatro telefones codificados separados por espaço literal viram quatro marcadores', () => {
    const reg: Registro = { redacoes: 0 };
    const saida = higienizarTexto(
      'Lista %2B55%20%2811%29%2098765%2D0432 %2B55%20%2811%29%2098765%2D0433 %2B55%20%2811%29%2098765%2D0434 %2B55%20%2811%29%2098765%2D0435 fim.',
      reg,
    );
    expect(saida).toBe(
      'Lista [telefone omitido] [telefone omitido] [telefone omitido] [telefone omitido] fim.',
    );
    expect(reg.redacoes).toBe(4);
  });

  it('três telefones em formatos misturados têm contagem exata e separadores intactos', () => {
    const reg: Registro = { redacoes: 0 };
    const saida = higienizarTexto(
      'Lista %2B55%20%2811%29%2098765%2D0432 11 98765-0433 %2B55%20%2811%29%2098765%2D0434%20fim.',
      reg,
    );
    expect(saida).toBe('Lista [telefone omitido] [telefone omitido] [telefone omitido]%20fim.');
    expect(reg.redacoes).toBe(3);
  });

  it('três telefones codificados separados por %20 mantêm a grafia do separador', () => {
    const reg: Registro = { redacoes: 0 };
    const saida = higienizarTexto(
      'Contatos %2B55%20%2811%29%2098765%2D0432%20%2B55%20%2811%29%2098765%2D0433%20%2B55%20%2811%29%2098765%2D0434.',
      reg,
    );
    expect(saida).toBe('Contatos [telefone omitido]%20[telefone omitido]%20[telefone omitido].');
    expect(reg.redacoes).toBe(3);
  });

  it('um telefone codificado seguido de %20ok perde só o telefone', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Contato: %2B55%20%2811%29%2098765%2D0432%20ok.', reg)).toBe(
      'Contato: [telefone omitido]%20ok.',
    );
    expect(reg.redacoes).toBe(1);
  });

  it('três telefones codificados colados, sem separador, saem todos; o início depois de um telefone é fronteira', () => {
    const reg: Registro = { redacoes: 0 };
    expect(
      higienizarTexto(
        'Contatos %2B55%20%2811%29%2098765%2D0432%2B55%20%2811%29%2098765%2D0433%2B55%20%2811%29%2098765%2D0434.',
        reg,
      ),
    ).toBe('Contatos [telefone omitido][telefone omitido][telefone omitido].');
    expect(reg.redacoes).toBe(3);
  });

  it('prompt completo: três telefones contíguos têm contagem exata e nenhum fragmento', () => {
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction =
        'Contatos %2B55%20%2811%29%2098765%2D0432%20%2B55%20%2811%29%2098765%2D0433%20%2B55%20%2811%29%2098765%2D0434.';
    };
    const pacote = promptComOcorrencia(alterar);
    expect(pacote.texto).toContain(
      'Contatos [telefone omitido]%20[telefone omitido]%20[telefone omitido].',
    );
    expect(pacote.texto.split('[telefone omitido]').length - 1).toBe(3);
    for (const bruto of ['%2B55', '98765', '0432', '0433', '0434']) {
      expect(pacote.texto, bruto).not.toContain(bruto);
    }
  });

  // Correção M11.1 (parecer Codex, revisão 3): uma camada UTF-8 nas duas bordas do candidato.
  it.each(['%41', '%C3%A9', '%F0%90%90%80'])(
    'letra UTF-8 %s antes do telefone codificado bloqueia a redação, sem marcador',
    (letra) => {
      const original = `Contato: ${letra}%2B55%20%2811%29%2098765%2D0432.`;
      const reg: Registro = { redacoes: 0 };
      expect(higienizarTexto(original, reg)).toBe(original);
      expect(reg.redacoes).toBe(0);
    },
  );

  it.each(['%41', '%C3%A9', '%F0%90%90%80'])(
    'letra UTF-8 %s depois do telefone codificado bloqueia a redação, sem marcador',
    (letra) => {
      const original = `Contato: %2B55%20%2811%29%2098765%2D0432${letra}.`;
      const reg: Registro = { redacoes: 0 };
      expect(higienizarTexto(original, reg)).toBe(original);
      expect(reg.redacoes).toBe(0);
    },
  );

  it('emoji UTF-8 colado nas duas bordas do telefone codificado: uma redação, emoji preservado', () => {
    const emoji = '%F0%9F%98%80';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(`Contato: ${emoji}%2B55%20%2811%29%2098765%2D0432${emoji}.`, reg)).toBe(
      `Contato: ${emoji}[telefone omitido]${emoji}.`,
    );
    expect(reg.redacoes).toBe(1);
  });

  it('telefone elegível depois de um candidato colado continua sendo redigido', () => {
    const reg: Registro = { redacoes: 0 };
    expect(
      higienizarTexto(
        'Contato: %41%2B55%20%2811%29%2098765%2D0432 %2B55%20%2811%29%2098765%2D0433.',
        reg,
      ),
    ).toBe('Contato: %41%2B55%20%2811%29%2098765%2D0432 [telefone omitido].');
    expect(reg.redacoes).toBe(1);
  });

  // Correção M11.1 (parecer Codex, revisão 3): hífen-letra depois de telefone com espaço ou DDD
  // parentetizado volta a ser redigido; o sufixo permanece.
  it.each([
    ['Contato: (11) 98765-0432-beta.', 'Contato: [telefone omitido]-beta.'],
    ['Contato: 11 98765-0432-b.', 'Contato: [telefone omitido]-b.'],
    ['Contato: %2811%29%2098765%2D0432-beta.', 'Contato: [telefone omitido]-beta.'],
    ['Contato: %2B55%20%2811%29%2098765%2D0432-beta.', 'Contato: [telefone omitido]-beta.'],
    ['Contato: +55 11 98765-0432-beta.', 'Contato: [telefone omitido]-beta.'],
    ['Contato: +55 (11) 98765-0432-beta.', 'Contato: [telefone omitido]-beta.'],
  ])('telefone com espaço ou DDD parentetizado e sufixo hífen-letra: %s', (original, esperado) => {
    expect(redigido(original)).toBe(esperado);
  });

  // Correção M11.1 (parecer Codex, revisão 3): slugs originais continuam intactos.
  it.each([
    'Código abc-12-34567890.',
    'Código 12-34567890-beta.',
    'Código abc%2D12%2D34567890.',
    'Código 12%2D34567890%2Dbeta.',
    'Rota pedido-1134567890 falhou.',
  ])('slug literal ou codificado continua intacto: %s', (original) => {
    expect(redigido(original)).toBe(original);
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 4): separador `%20` entre telefones em formato misto e
 * fronteira entre telefones contíguos, inclusive quando o segundo começa pelo DDD.
 */
describe('telefones codificados: separador %20 e fronteiras contíguas (M11.1, revisão 4)', () => {
  const redigido4 = (texto: string) => higienizarTexto(texto, { redacoes: 0 });

  it.each([
    [
      'corpo literal separado por espaço',
      'Contato: %2B55%20%2811%29%2098765%2D0432%2011 98765-0433.',
    ],
    ['corpo literal corrido', 'Contato: %2B55%20%2811%29%2098765%2D0432%2011987650433.'],
  ])('%20 entre telefone codificado e corpo literal é preservado: %s', (_nome, original) => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(
      'Contato: [telefone omitido]%20[telefone omitido].',
    );
    expect(reg.redacoes).toBe(2);
  });

  it('prompt completo: separador %20 em formato misto tem dois marcadores e nenhum fragmento', () => {
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = 'Contato: %2B55%20%2811%29%2098765%2D0432%2011 98765-0433.';
    };
    const pacote = promptComOcorrencia(alterar);
    expect(pacote.texto).toContain('Contato: [telefone omitido]%20[telefone omitido].');
    expect(pacote.texto.split('[telefone omitido]').length - 1).toBe(2);
    for (const bruto of ['%2B55', '98765', '0432', '0433', '%2011']) {
      expect(pacote.texto, bruto).not.toContain(bruto);
    }
  });

  it('o separador %20 não altera escapes alheios, CPF isolado nem slug vizinhos', () => {
    expect(
      redigido4(
        'Dados %41 e CPF 123.456.789-09, pedido-1134567890 e %2B55%20%2811%29%2098765%2D0432%2011 98765-0433.',
      ),
    ).toBe(
      'Dados %41 e CPF [CPF omitido], pedido-1134567890 e [telefone omitido]%20[telefone omitido].',
    );
  });

  it('telefones contíguos em que o segundo começa pelo DDD viram dois marcadores', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433.', reg)).toBe(
      'Contato: [telefone omitido][telefone omitido].',
    );
    expect(reg.redacoes).toBe(2);
  });

  it('telefone codificado seguido de corpo literal colado começando pelo DDD vira dois marcadores', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Contato: %2B55%20%2811%29%2098765%2D043211987650433.', reg)).toBe(
      'Contato: [telefone omitido][telefone omitido].',
    );
    expect(reg.redacoes).toBe(2);
  });

  it('prompt completo: telefones contíguos com DDD no segundo têm dois marcadores e zero fragmentos', () => {
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = 'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433.';
    };
    const pacote = promptComOcorrencia(alterar);
    expect(pacote.texto).toContain('Contato: [telefone omitido][telefone omitido].');
    expect(pacote.texto.split('[telefone omitido]').length - 1).toBe(2);
    for (const bruto of ['%2B55', '98765', '0432', '0433', '1198765']) {
      expect(pacote.texto, bruto).not.toContain(bruto);
    }
  });

  it('cadeia iniciada por letra codificada: o candidato bloqueado não autoriza o seguinte colado', () => {
    const original = 'Contato: %41%2B55%20%2811%29%2098765%2D0432%2B55%20%2811%29%2098765%2D0433.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('cadeia iniciada por letra codificada com dois telefones contíguos com DDD não redige nenhum', () => {
    const original = 'Contato: %41%2B55%20%2811%29%2098765%2D04321198765%2D0433.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('código longo colado ao telefone codificado não é redigido como segundo telefone', () => {
    const original = 'Código: %2B55%20%2811%29%2098765%2D0432123456789012.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('token colado por letra depois do telefone codificado com forma de segredo sai como segredo (M11.1, revisão 11)', () => {
    // Revisão 11: a corrida do fim alcança o escape `%2D` do último elo. `98765-0432a11987650433`
    // tem 22 caracteres com letra e dígito, forma de segredo; a grafia literal já é redigida assim.
    const original = 'Contato: %2B55%20%2811%29%2098765%2D0432a11987650433.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe('Contato: %2B55%20%2811%29%20[segredo omitido].');
    expect(reg.redacoes).toBe(1);
    const literal = 'Contato: +55 (11) 98765-0432a11987650433.';
    expect(higienizarTexto(literal, { redacoes: 0 })).toBe('Contato: +55 (11) [segredo omitido].');
  });

  it('token colado por letra depois do telefone codificado sem forma de segredo continua bloqueado', () => {
    const original = 'Contato: %2B55%20%2811%29%2098765%2D0432a1198765.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 5): cadeia de N telefones contíguos. Cada telefone
 * colado ao anterior começa pelo DDD, inclusive quando o último é corpo literal corrido.
 */
describe('cadeia de telefones contíguos de tamanho N (M11.1, revisão 5)', () => {
  const cadeia3 = 'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D04331198765%2D0434.';
  const cadeia3Corrida = 'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D043311987650434.';

  it('três telefones contíguos com DDD em cada junção saem como três marcadores', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(cadeia3, reg)).toBe(
      'Contato: [telefone omitido][telefone omitido][telefone omitido].',
    );
    expect(reg.redacoes).toBe(3);
  });

  it('variante com último corpo literal corrido também sai como três marcadores', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(cadeia3Corrida, reg)).toBe(
      'Contato: [telefone omitido][telefone omitido][telefone omitido].',
    );
    expect(reg.redacoes).toBe(3);
  });

  it('cadeias de quatro e cinco telefones contíguos saem todas', () => {
    const quatro =
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D04331198765%2D04341198765%2D0435.';
    const cinco =
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D04331198765%2D04341198765%2D043511987650436.';
    const regQuatro: Registro = { redacoes: 0 };
    expect(higienizarTexto(quatro, regQuatro)).toBe(
      'Contato: [telefone omitido][telefone omitido][telefone omitido][telefone omitido].',
    );
    expect(regQuatro.redacoes).toBe(4);
    const regCinco: Registro = { redacoes: 0 };
    expect(higienizarTexto(cinco, regCinco)).toBe(
      'Contato: [telefone omitido][telefone omitido][telefone omitido][telefone omitido][telefone omitido].',
    );
    expect(regCinco.redacoes).toBe(5);
  });

  it('cadeia de três com letra colada ao último telefone não é redigida (cadeia bloqueada)', () => {
    const original = 'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D04331198765%2D0434a.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('DDD seguido de prefixo internacional e letra colada: cadeia inteira bloqueada (bloqueio integral)', () => {
    const original =
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433%2B55%20%2811%29%2098765%2D0434a.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('DDD seguido de prefixo internacional sem letra colada: três marcadores', () => {
    const cadeia =
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433%2B55%20%2811%29%2098765%2D0434.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(cadeia, reg)).toBe(
      'Contato: [telefone omitido][telefone omitido][telefone omitido].',
    );
    expect(reg.redacoes).toBe(3);
  });

  it('cadeia de três seguida de código longo colado não é redigida (código preservado)', () => {
    const original =
      'Código: %2B55%20%2811%29%2098765%2D04321198765%2D04331198765%2D0434123456789012.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('cadeia de três iniciada por letra codificada não redige nenhum telefone', () => {
    const original = 'Contato: %41%2B55%20%2811%29%2098765%2D04321198765%2D04331198765%2D0434.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('prompt completo: DDD seguido de prefixo internacional e letra colada permanece inteiro', () => {
    const original =
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433%2B55%20%2811%29%2098765%2D0434a.';
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = original;
    };
    const pacote = promptComOcorrencia(alterar);
    expect(pacote.texto).toContain(original);
    expect(pacote.texto).not.toContain('[telefone omitido]');
  });

  it('prompt completo: DDD seguido de prefixo internacional sem letra tem três marcadores e zero fragmentos', () => {
    const cadeia =
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433%2B55%20%2811%29%2098765%2D0434.';
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = cadeia;
    };
    const pacote = promptComOcorrencia(alterar);
    expect(pacote.texto.split('[telefone omitido]').length - 1).toBe(3);
    for (const bruto of ['%2B55', '98765', '0432', '0433', '0434', '1198765']) {
      expect(pacote.texto, bruto).not.toContain(bruto);
    }
  });

  it('prompt completo: cadeia de três com DDD em cada junção tem três marcadores e zero fragmentos', () => {
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = cadeia3;
    };
    const pacote = promptComOcorrencia(alterar);
    expect(pacote.texto).toContain(
      'Contato: [telefone omitido][telefone omitido][telefone omitido].',
    );
    expect(pacote.texto.split('[telefone omitido]').length - 1).toBe(3);
    for (const bruto of ['%2B55', '98765', '0432', '0433', '0434', '1198765']) {
      expect(pacote.texto, bruto).not.toContain(bruto);
    }
  });

  it('prompt completo: variante com último corpo literal corrido tem três marcadores e zero fragmentos', () => {
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = cadeia3Corrida;
    };
    const pacote = promptComOcorrencia(alterar);
    expect(pacote.texto.split('[telefone omitido]').length - 1).toBe(3);
    for (const bruto of ['%2B55', '98765', '0432', '0433', '0434', '1198765']) {
      expect(pacote.texto, bruto).not.toContain(bruto);
    }
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 7): a decisão sobre cadeia bloqueada vale nas passagens
 * seguintes. Padrões genéricos e prefixo literal não podem redigir o corpo de uma cadeia bloqueada.
 */
describe('cadeia bloqueada preservada nas passagens seguintes (M11.1, revisão 7)', () => {
  const bloqueadas = [
    // Letra codificada colada ao fim: a cadeia inteira sai byte a byte.
    'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433+55 (11) 98765-0434%41.',
    // Mesma cadeia com letra codificada antes: o último elo literal não sai sozinho.
    'Contato: %41%2B55%20%2811%29%2098765%2D04321198765%2D0433+55 (11) 98765-0434.',
    // Variante com corpo literal corrido e letra colada ao último elo.
    'Contato: %2B55%20%2811%29%2098765%2D04321198765-043300551198765%2D0434a.',
    // Variante com prefixo literal e letra colada ao último telefone com DDD.
    'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433+55 (11) 98765-0434a.',
  ];

  it.each(bloqueadas)('cadeia bloqueada sai byte a byte, sem redação: %s', (original) => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('a cadeia livre com prefixo literal tem três marcadores e nenhum fragmento', () => {
    const livre = 'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433+55 (11) 98765-0434.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(livre, reg)).toBe(
      'Contato: [telefone omitido][telefone omitido][telefone omitido].',
    );
    expect(reg.redacoes).toBe(3);
  });

  it('a cadeia livre sem letra colada tem três marcadores ao trocar o marcador de fronteira', () => {
    const livre = 'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433+55 (11) 98765-0434 ok.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(livre, reg)).toBe(
      'Contato: [telefone omitido][telefone omitido][telefone omitido] ok.',
    );
    expect(reg.redacoes).toBe(3);
  });

  it('a cadeia livre com escape alheio após o fim mantém o escape e tem três marcadores', () => {
    const livre =
      'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433+55 (11) 98765-0434%20fim.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(livre, reg)).toBe(
      'Contato: [telefone omitido][telefone omitido][telefone omitido]%20fim.',
    );
    expect(reg.redacoes).toBe(3);
  });

  it.each(bloqueadas)('prompt completo preserva a cadeia bloqueada: %s', (original) => {
    const alterar = (_run: AuditRun, o: Occurrence) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = original;
    };
    const pacote = promptComOcorrencia(alterar);
    expect(pacote.texto).toContain(original);
    expect(pacote.texto).not.toContain('[telefone omitido]');
    expect(pacote.texto).not.toContain('[número omitido]');
  });

  it('textoApresentado preserva a cadeia bloqueada da mesma forma', () => {
    const original = bloqueadas[0] ?? '';
    expect(textoApresentado(original)).toBe(original);
  });
});

/**
 * Correção M11.1 (revisão 7, varredura): telefone literal seguido de junção codificada. A cadeia
 * inteira é tratada como telefones contíguos, e nenhum elo codificado sai cru.
 */
describe('telefone literal seguido de junção codificada (M11.1, revisão 7)', () => {
  it('telefone literal colado a elo codificado: dois marcadores e nenhum fragmento', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Contato: +55 (11) 98765-0434%2B55%201198765%2D0433.', reg)).toBe(
      'Contato: [telefone omitido][telefone omitido].',
    );
    expect(reg.redacoes).toBe(2);
  });

  it('o mesmo com cauda bloqueante: a cadeia inteira sai byte a byte', () => {
    const original = 'Contato: +55 (11) 98765-0434%2B55%201198765%2D0433a.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('telefone literal sem junção codificada continua redigido pelo padrão comum', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Contato: +55 (11) 98765-0434 ok.', reg)).toBe(
      'Contato: [telefone omitido] ok.',
    );
    expect(reg.redacoes).toBe(1);
  });

  it('telefone literal separado por espaço de cadeia bloqueada: ele sai, a cadeia não', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto('Contato: 11 98765-0434 %2B55%20%2811%29%2098765%2D0433a.', reg)).toBe(
      'Contato: [telefone omitido] %2B55%20%2811%29%2098765%2D0433a.',
    );
    expect(reg.redacoes).toBe(1);
  });
});

/**
 * Correção M11.1 (revisão 7): varredura de cadeias de telefones colados. Cauda bloqueante (letra
 * ou acento codificado colado) preserva a cadeia byte a byte; cauda livre não deixa nenhum elo
 * cru. Combinações sem prefixo duplicado (não é telefone válido).
 */
describe('varredura de cadeias coladas: bloqueadas e livres (M11.1, revisão 7)', () => {
  const elos = [
    '%2B55%20%2811%29%2098765%2D0432',
    '1198765%2D0433',
    '+55 (11) 98765-0434',
    '0055 1198765-0435',
    '+55%2011%2098765%2D0436',
    '11987650437',
  ];
  const juncoes = ['', '%2B55%20', '%2B55', '+55 ', '+55'];
  const caudas: [string, boolean][] = [
    ['.', false],
    ['a.', true],
    ['%41.', true],
    ['%C3%A9.', true],
  ];
  const prefixoDuplicado = (junção: string, elo: string) =>
    /55/.test(junção) && /^(\+55|%2B55|0055)/.test(elo);
  const vazamento = /98765|1198765|043[2-7]|0436|0437/;

  it('cauda bloqueante preserva a cadeia byte a byte; cauda livre não vaza elo algum', () => {
    const falhas: string[] = [];
    for (const a of elos) {
      for (const b of elos) {
        for (const j of juncoes) {
          if (prefixoDuplicado(j, b)) continue;
          for (const [cauda, bloqueia] of caudas) {
            const entrada = `Contato: ${a}${j}${b}${cauda}`;
            const reg: Registro = { redacoes: 0 };
            const saida = higienizarTexto(entrada, reg);
            // Cauda bloqueante: a cadeia sai byte a byte, salvo quando a sequência colada forma um
            // segredo inteiro (precedência do segredo, revisões 8 e 9): então o segredo sai como
            // marcador e nenhum dígito dele vaza. O prefixo da cadeia antes do segredo (DDD, +55)
            // continua preservado, como na variante `ab…+55 (11) [segredo omitido].`.
            const ok = bloqueia
              ? (saida === entrada && reg.redacoes === 0) ||
                (saida.includes('[segredo omitido]') && !/98765|11987650437|043[2-7]/.test(saida))
              : !vazamento.test(saida.replace(/%2B55|%2811|%2998|%2D/g, ''));
            if (!ok) falhas.push(`${entrada} => ${saida}`);
          }
        }
      }
    }
    expect(falhas).toEqual([]);
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 8): segredo que cruza o início ou o fim de uma cadeia
 * bloqueada. Precedência da redação de segredos sobre a preservação da cadeia, e cadeias sem
 * outro dado sensível continuam preservadas.
 */
describe('segredo cruzando cadeia bloqueada e precedência de segredo (M11.1, revisão 8)', () => {
  const segredoAntes = 'abcdefghijklmnopqrst11987650432+55 (11) 98765-0434.';
  const segredoDepois = 'Contato: 11987650432abcdefghijklmnopqrst.';

  it('segredo que começa antes da cadeia é redigido como segredo e o telefone seguinte como telefone', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(segredoAntes, reg)).toBe('[segredo omitido][telefone omitido].');
    expect(reg.redacoes).toBe(2);
  });

  it('segredo que termina depois da cadeia é redigido por inteiro', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(segredoDepois, reg)).toBe('Contato: [segredo omitido].');
    expect(reg.redacoes).toBe(1);
  });

  it('prompt completo não exporta o segredo que cruza o início da cadeia', () => {
    const pacote = promptComOcorrencia((_run, o) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = segredoAntes;
    });
    expect(pacote.texto).toContain('[segredo omitido][telefone omitido].');
    expect(pacote.texto).not.toContain('abcdefghijklmnopqrst');
    expect(pacote.texto).not.toContain('11987650432');
    expect(pacote.texto).not.toContain('98765-0434');
  });

  it('textoApresentado não exporta o segredo que cruza o início da cadeia', () => {
    const saida = textoApresentado(segredoAntes);
    expect(saida).not.toContain('abcdefghijklmnopqrst');
    expect(saida).not.toContain('11987650432');
    expect(saida).toContain('[segredo omitido]');
  });

  it('cadeia bloqueada sem outro dado sensível continua preservada byte a byte', () => {
    const original = 'Contato: ab11987650432+55 (11) 98765-0434.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 9): segredo que cruza qualquer limite da cadeia bloqueada,
 * inclusive o fim, tem precedência sobre os trechos sobrepostos. A cadeia sem segredo continua
 * preservada byte a byte.
 */
describe('segredo cruzando o fim da cadeia bloqueada tem precedência (M11.1, revisão 9)', () => {
  const segredoNoFim = 'ab11987650432+55 (11) 98765-0434abcdefghijklmnopqrst.';

  it('higienizarTexto redige o segredo que começa dentro da cadeia e cruza o fim', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(segredoNoFim, reg)).toBe('ab11987650432+55 (11) [segredo omitido].');
    expect(reg.redacoes).toBe(1);
  });

  it('prompt completo não exporta o segredo que cruza o fim da cadeia', () => {
    const pacote = promptComOcorrencia((_run, o) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = segredoNoFim;
    });
    expect(pacote.texto).toContain('ab11987650432+55 (11) [segredo omitido].');
    expect(pacote.texto).not.toContain('abcdefghijklmnopqrst');
    expect(pacote.texto).not.toContain('98765-0434');
  });

  it('textoApresentado não exporta o segredo que cruza o fim da cadeia', () => {
    const saida = textoApresentado(segredoNoFim);
    expect(saida).toBe('ab11987650432+55 (11) [segredo omitido].');
    expect(saida).not.toContain('abcdefghijklmnopqrst');
    expect(saida).not.toContain('98765-0434');
  });

  it('segredo nos dois limites da cadeia: cada limite vira segredo e o telefone do meio sai', () => {
    const reg: Registro = { redacoes: 0 };
    expect(
      higienizarTexto(
        'abcdefghijklmnopqrst11987650432+55 (11) 98765-0434abcdefghijklmnopqrst.',
        reg,
      ),
    ).toBe('[segredo omitido]+55 (11) [segredo omitido].');
    expect(reg.redacoes).toBe(2);
  });

  it('cauda curta, sem forma de segredo, continua cadeia bloqueada preservada', () => {
    const original = 'Contato: ab11987650432+55 (11) 98765-0434abcdefgh.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('letra isolada depois da cadeia continua cadeia bloqueada preservada', () => {
    const original = 'Contato: ab11987650432+55 (11) 98765-0434a.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 8): o delimitador de trechos protegidos não pode lançar
 * exceção quando o texto usa todo o bloco de uso privado (U+E000 a U+F8FF). Texto Unicode válido do
 * site não pode interromper a geração do prompt.
 */
describe('bloco de uso privado completo não interrompe a higienização (M11.1, revisão 8)', () => {
  const usoPrivadoCompleto = Array.from({ length: 6400 }, (_, i) =>
    String.fromCodePoint(0xe000 + i),
  ).join('');
  const bloqueada = 'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433+55 (11) 98765-0434%41.';
  const livre = 'Contato: %2B55%20%2811%29%2098765%2D04321198765%2D0433+55 (11) 98765-0434.';

  it('texto sem telefone com todo o bloco de uso privado sai inalterado', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(`${usoPrivadoCompleto} Título`, reg)).toBe(
      `${usoPrivadoCompleto} Título`,
    );
    expect(reg.redacoes).toBe(0);
  });

  it('cadeia bloqueada com todo o bloco de uso privado presente sai byte a byte', () => {
    const entrada = `${usoPrivadoCompleto} ${bloqueada}`;
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(entrada, reg)).toBe(entrada);
    expect(reg.redacoes).toBe(0);
  });

  it('cadeia livre com todo o bloco de uso privado presente tem três marcadores', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(`${usoPrivadoCompleto} ${livre}`, reg)).toBe(
      `${usoPrivadoCompleto} Contato: [telefone omitido][telefone omitido][telefone omitido].`,
    );
    expect(reg.redacoes).toBe(3);
  });

  it('prompt completo e textoApresentado não lançam com o bloco de uso privado presente', () => {
    const pacote = promptComOcorrencia((_run, o) => {
      o.message = `${usoPrivadoCompleto} Sem dados de contato.`;
      o.evidence.reproduction = `${bloqueada} ${usoPrivadoCompleto}`;
    });
    expect(pacote.texto).toContain(bloqueada);
    expect(() => textoApresentado(`${usoPrivadoCompleto} ${bloqueada}`)).not.toThrow();
    expect(textoApresentado(`${usoPrivadoCompleto} ${bloqueada}`)).toBe(
      `${usoPrivadoCompleto} ${bloqueada}`,
    );
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 10): o segredo que cruza o fim da cadeia tem precedência
 * também quando o último dígito usa percent-encoding. A redação cobre o escape inteiro (`%34`), e a
 * sequência não sobra para a passagem genérica. Cauda curta e cadeia sem segredo continuam
 * preservadas, inclusive com escape.
 */
describe('segredo com último dígito percent-encoded tem precedência (M11.1, revisão 10)', () => {
  const literal = 'ab11987650432+55 (11) 98765-043%34abcdefghijklmnopqrst.';

  it('higienizarTexto redige o segredo cujo último dígito é percent-encoded, por inteiro', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(literal, reg)).toBe('ab11987650432+55 (11) [segredo omitido].');
    expect(reg.redacoes).toBe(1);
  });

  it('prompt completo não exporta o segredo nem o fragmento de telefone com escape', () => {
    const pacote = promptComOcorrencia((_run, o) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = literal;
    });
    expect(pacote.texto).toContain('ab11987650432+55 (11) [segredo omitido].');
    expect(pacote.texto).not.toContain('abcdefghijklmnopqrst');
    expect(pacote.texto).not.toContain('98765-043');
    expect(pacote.texto).not.toContain('%34');
  });

  it('textoApresentado não exporta o segredo nem o fragmento de telefone com escape', () => {
    const saida = textoApresentado(literal);
    expect(saida).toBe('ab11987650432+55 (11) [segredo omitido].');
    expect(saida).not.toContain('abcdefghijklmnopqrst');
    expect(saida).not.toContain('98765-043');
    expect(saida).not.toContain('%34');
  });

  it('segredo cujo primeiro caractere é percent-encoded no início da cadeia sai por inteiro', () => {
    const reg: Registro = { redacoes: 0 };
    expect(
      higienizarTexto('Contato: %61bcdefghijklmnopqrst11987650432+55 (11) 98765-0434.', reg),
    ).toBe('Contato: [segredo omitido][telefone omitido].');
    expect(reg.redacoes).toBe(2);
  });

  it('cauda curta com último dígito percent-encoded continua cadeia bloqueada preservada', () => {
    const original = 'Contato: ab11987650432+55 (11) 98765-043%34abcdefgh.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('cadeia bloqueada sem segredo com escape continua preservada byte a byte', () => {
    const original = 'Contato: ab11987650432+55 (11) 98765-043%34a.';
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });
});

/**
 * Correção M11.1 (parecer Codex, revisão 11): o segredo que cruza o fim da cadeia também sai inteiro
 * quando escapes vizinhos ao último elo (`%33`, `%34`, `%61`) fazem parte da mesma sequência. As
 * guardas (cauda curta, cadeia bloqueada sem segredo, `%2D` entre dígitos) continuam byte a byte.
 */
describe('segredo com escapes adjacentes ao último elo (M11.1, revisão 11)', () => {
  const prefixo = 'ab11987650432+55 (11) 98765-';
  const esperado = 'ab11987650432+55 (11) [segredo omitido].';
  const sufixos = [
    '0434abcdefghijklmnopq',
    '043%34abcdefghijklmnopq',
    '04%334abcdefghijklmnopq',
    '04%33%34abcdefghijklmnopq',
    '043%34%61abcdefghijklmnopq',
  ];

  it.each(sufixos)('higienizarTexto redige %s por inteiro, com 1 redação', (sufixo) => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(`${prefixo}${sufixo}.`, reg)).toBe(`${esperado}`);
    expect(reg.redacoes).toBe(1);
  });

  it.each(sufixos)('prompt completo não exporta a sequência do segredo (%s)', (sufixo) => {
    const pacote = promptComOcorrencia((_run, o) => {
      o.message = 'Sem dados de contato.';
      o.evidence.reproduction = `${prefixo}${sufixo}.`;
    });
    expect(pacote.texto).toContain(esperado);
    expect(pacote.texto).not.toContain('abcdefghijklmnopq');
    expect(pacote.texto).not.toContain('98765-04');
    expect(pacote.texto).not.toContain('%3');
  });

  it.each(sufixos)('textoApresentado não exporta a sequência do segredo (%s)', (sufixo) => {
    const saida = textoApresentado(`${prefixo}${sufixo}.`);
    expect(saida).toBe(esperado);
    expect(saida).not.toContain('abcdefghijklmnopq');
    expect(saida).not.toContain('98765-04');
    expect(saida).not.toContain('%3');
  });

  it.each([
    'ab11987650432+55 (11) 98765%2D0434.',
    'ab11987650432+55 (11) 98765%2D04%33%34.',
    'ab11987650432+55 (11) 98765%2D0434%2Dbeta.',
    'ab11987650432+55 (11) 98765-0434%2Dbeta.',
    'ab11987650432+55 (11) 98765-04%33%34abcdefgh.',
    'ab11987650432+55 (11) 98765-04%33%34a.',
  ])('guarda sem segredo sai byte a byte: %s', (original) => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(original, reg)).toBe(original);
    expect(reg.redacoes).toBe(0);
  });

  it('escape vizinho à esquerda do último elo entra na sequência do segredo', () => {
    const reg: Registro = { redacoes: 0 };
    expect(higienizarTexto(`${prefixo}%30434abcdefghijklmnopq.`, reg)).toBe(`${esperado}`);
    expect(reg.redacoes).toBe(1);
  });
});
