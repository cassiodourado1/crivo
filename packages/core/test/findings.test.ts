import { describe, expect, it } from 'vitest';
import {
  AuditRunSchema,
  makeUnitId,
  parseFindingsJson,
  SCHEMA_VERSION,
  serializeAuditRun,
  type AuditRun,
} from '@validador/core';
import {
  assertionMeta,
  buildRun,
  humanMeta,
  informationalMeta,
  result,
  validRun,
} from './helpers.js';

const messages = (run: unknown): string[] => {
  const parsed = AuditRunSchema.safeParse(run);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message);
};

describe('contrato do findings.json 0.4.0', () => {
  it('aceita uma execução coerente', () => {
    expect(messages(validRun())).toEqual([]);
  });

  describe('unicidade da unidade (checkId/pageId/stateId/viewportId)', () => {
    it('rejeita duas unidades com a mesma combinação', () => {
      const run = validRun();
      run.executionPlan.units.push({ ...run.executionPlan.units[0]! });
      expect(messages(run).some((m) => m.startsWith('unidade duplicada'))).toBe(true);
    });

    it('rejeita unitId que não corresponde à combinação', () => {
      const run = validRun();
      run.executionPlan.units[0]!.unitId = 'outro-id';
      expect(messages(run).some((m) => m.startsWith('unitId não corresponde'))).toBe(true);
    });

    it('gera IDs distintos para combinações distintas', () => {
      const ids = new Set<string>();
      for (const page of ['p1', 'p2'])
        for (const viewport of ['mobile', 'desktop'])
          for (const check of ['a', 'b']) ids.add(makeUnitId(check, page, 'loaded', viewport));
      expect(ids.size).toBe(8);
    });
  });

  it('exige exatamente um resultado por unidade planejada', () => {
    const missing = validRun();
    missing.results.pop();
    expect(messages(missing).some((m) => m.startsWith('unidade sem resultado'))).toBe(true);
    const extra = validRun();
    extra.results.push(extra.results[0]!);
    expect(messages(extra).some((m) => m.startsWith('mais de um resultado'))).toBe(true);
  });

  it('rejeita resultado com kind diferente do kind da regra', () => {
    const run = buildRun([assertionMeta], [result('informational', 'observed', assertionMeta.id)]);
    expect(
      messages(run).some((m) => m.startsWith('resultado informational para regra assertion')),
    ).toBe(true);
  });

  it('human-review-required nunca aceita passed nem failed', () => {
    for (const status of ['passed', 'failed']) {
      const run = buildRun([humanMeta], [result('assertion', status, humanMeta.id)]);
      expect(
        messages(run).some((m) => m.startsWith('regra human-review-required não pode ter status')),
      ).toBe(true);
    }
    const ok = buildRun(
      [humanMeta],
      [
        result('assertion', 'needs-review', humanMeta.id, 'mobile', 'p1', {
          completeness: 'complete',
        }),
      ],
    );
    expect(messages(ok)).toEqual([]);
  });

  it('needs-review em regra conclusiva exige completude partial', () => {
    const bad = buildRun(
      [assertionMeta],
      [
        result('assertion', 'needs-review', assertionMeta.id, 'mobile', 'p1', {
          completeness: 'complete',
        }),
      ],
    );
    expect(messages(bad).some((m) => m.startsWith('needs-review em regra conclusiva'))).toBe(true);
  });

  it('unidade não executada: not-verified + not-executed; executada não pode ser not-executed', () => {
    const r = result('assertion', 'passed', assertionMeta.id);
    expect(messages(buildRun([assertionMeta], [r], new Set([r.unitId])))).toContain(
      `unidade não executada deve ser not-verified: ${r.unitId}`,
    );
    const nv = result('assertion', 'not-verified', assertionMeta.id, 'mobile', 'p1', {
      completeness: 'not-executed',
    });
    expect(messages(buildRun([assertionMeta], [nv], new Set([nv.unitId])))).toEqual([]);
    expect(
      messages(buildRun([assertionMeta], [nv])).some((m) =>
        m.startsWith('completeness not-executed'),
      ),
    ).toBe(true);
  });

  it('subResults só em regras agregadoras', () => {
    const r = { ...result('assertion', 'passed', assertionMeta.id), subResults: [] };
    expect(
      messages(buildRun([assertionMeta], [r as never])).some((m) =>
        m.startsWith('subResults deve existir'),
      ),
    ).toBe(true);
    const agg = {
      ...assertionMeta,
      id: 'teste-agregadora',
      family: 'axe' as const,
      aggregator: true,
    };
    const without = result('assertion', 'passed', agg.id);
    expect(
      messages(buildRun([agg], [without])).some((m) => m.startsWith('subResults deve existir')),
    ).toBe(true);
  });

  it('rejeita indicadores que divergem dos resultados', () => {
    const summary = validRun();
    summary.summary.assertion.passed += 1;
    expect(messages(summary)).toContain('summary diverge dos resultados');
    const coverage = validRun();
    coverage.coverage.conclusiveAutomatable.denominator += 1;
    expect(messages(coverage)).toContain('coverage diverge dos resultados');
  });

  it('valida achados agrupados: mesmo elemento e regras distintas', () => {
    const other = { ...assertionMeta, id: 'teste-outra' };
    const a = result('assertion', 'failed', assertionMeta.id, 'mobile', 'p1', {
      selector: 'img',
      cause: 'x',
    });
    const b = result('assertion', 'failed', other.id, 'mobile', 'p1', {
      selector: 'img',
      cause: 'y',
    });
    const run = buildRun([assertionMeta, other], [a, b]);
    run.groupedFindings.push({
      groupId: 'g1',
      cause: 'image-missing-name',
      summary: 'Agrupado.',
      pageId: 'p1',
      stateId: 'loaded',
      viewportId: 'mobile',
      selector: 'img',
      members: [
        { checkId: a.checkId, unitId: a.unitId, occurrenceId: a.occurrences[0]!.occurrenceId },
        { checkId: b.checkId, unitId: b.unitId, occurrenceId: b.occurrences[0]!.occurrenceId },
      ],
    });
    run.summary.groupedFindings = 1;
    expect(messages(run)).toEqual([]);

    const wrong = structuredClone(run);
    wrong.groupedFindings[0]!.selector = 'p';
    expect(messages(wrong).some((m) => m.startsWith('membro em outro elemento'))).toBe(true);
    const same = structuredClone(run);
    same.groupedFindings[0]!.members[1] = same.groupedFindings[0]!.members[0]!;
    expect(messages(same)).toContain('agrupamento exige ocorrências de regras distintas');
  });
});

describe('serialização e schemaVersion', () => {
  it('serializa e desserializa sem perda', () => {
    const run = validRun();
    const text = serializeAuditRun(run);
    const back: AuditRun = parseFindingsJson(text);
    expect(back).toEqual(run);
    expect(serializeAuditRun(back)).toBe(text);
  });

  it('a versão atual do contrato é 0.4.0 e vem no topo do arquivo', () => {
    expect(SCHEMA_VERSION).toBe('0.4.0');
    const parsed = JSON.parse(serializeAuditRun(validRun())) as Record<string, unknown>;
    expect(Object.keys(parsed)[0]).toBe('schemaVersion');
  });

  it('rejeita schemaVersion ausente, diferente ou antiga (0.1.0, 0.2.0, 0.3.0)', () => {
    const { schemaVersion: _omit, ...without } = validRun();
    expect(AuditRunSchema.safeParse(without).success).toBe(false);
    for (const v of ['0.1.0', '0.2.0', '0.3.0', '0.5.0', 2]) {
      expect(AuditRunSchema.safeParse({ ...validRun(), schemaVersion: v }).success).toBe(false);
    }
  });

  it('serialização redige token com espaço nos campos de URL inteira', () => {
    // requestedUrls/requestedUrl/finalUrl são o campo inteiro: o espaço
    // depois do token é parte do valor e o sufixo não pode sobrar no
    // findings.json compartilhado; o parâmetro seguinte fica.
    const run = validRun();
    run.target.requestedUrls = ['https://exemplo.com.br/?token=abc def&lang=pt'];
    run.sampledPages[0]!.requestedUrl = 'https://exemplo.com.br/?token= SEGREDO&lang=pt';
    run.sampledPages[0]!.loads = [
      {
        viewportId: 'desktop',
        status: 'loaded',
        finalUrl: 'https://exemplo.com.br/?token=abc def&lang=pt',
        httpStatus: 200,
        contentType: 'text/html',
        error: null,
        readiness: null,
      },
    ];
    const texto = serializeAuditRun(run);
    expect(texto).not.toContain('def');
    expect(texto).not.toContain('SEGREDO');
    const gravado = parseFindingsJson(texto);
    expect(gravado.target.requestedUrls[0]).toBe(
      'https://exemplo.com.br/?token=[redigido]&lang=pt',
    );
    expect(gravado.sampledPages[0]?.requestedUrl).toBe(
      'https://exemplo.com.br/?token=[redigido]&lang=pt',
    );
    expect(gravado.sampledPages[0]?.loads[0]?.finalUrl).toBe(
      'https://exemplo.com.br/?token=[redigido]&lang=pt',
    );
  });

  it('serialização redige token com NBSP nos campos de URL inteira, preservando lang', () => {
    // NBSP (U+00A0) logo depois do = não é separador de atributo nem de
    // palavra: faz parte do valor da URL (percent-encodado pelo
    // navegador), então o segredo depois dele não pode sobrar no
    // findings.json; o parâmetro seguinte fica.
    const run = validRun();
    run.target.requestedUrls = ['https://exemplo.com.br/?token=\u00a0SEGREDO&lang=pt'];
    run.sampledPages[0]!.requestedUrl = 'https://exemplo.com.br/?token=\u00a0SEGREDO&lang=pt';
    run.sampledPages[0]!.loads = [
      {
        viewportId: 'desktop',
        status: 'loaded',
        finalUrl: 'https://exemplo.com.br/?token=\u00a0SEGREDO&lang=pt',
        httpStatus: 200,
        contentType: 'text/html',
        error: null,
        readiness: null,
      },
    ];
    const texto = serializeAuditRun(run);
    expect(texto).not.toContain('SEGREDO');
    const gravado = parseFindingsJson(texto);
    expect(gravado.target.requestedUrls[0]).toBe(
      'https://exemplo.com.br/?token=[redigido]&lang=pt',
    );
    expect(gravado.sampledPages[0]?.requestedUrl).toBe(
      'https://exemplo.com.br/?token=[redigido]&lang=pt',
    );
    expect(gravado.sampledPages[0]?.loads[0]?.finalUrl).toBe(
      'https://exemplo.com.br/?token=[redigido]&lang=pt',
    );
  });

  it('rejeita JSON malformado', () => {
    expect(() => parseFindingsJson('{"schemaVersion":')).toThrow();
  });
});

describe('informativas no contrato', () => {
  it('execução só com informativa é válida e sem cobertura', () => {
    const run = buildRun(
      [informationalMeta],
      [result('informational', 'observed', informationalMeta.id)],
    );
    expect(messages(run)).toEqual([]);
    expect(run.coverage.conclusiveAutomatable.ratio).toBeNull();
  });
});
